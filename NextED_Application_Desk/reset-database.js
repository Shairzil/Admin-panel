// ONE-TIME TOOL: empties the PostgreSQL database in settings.env (DATABASE_URL) so the
// NextED Application Desk can use it. EVERYTHING in that database is deleted.
// A backup is saved first in the folder "db-backup-<name>-<date>".
// Run:  npm run db:reset     (or double-click reset-database.bat)
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline'), {spawnSync} = require('child_process');
const DIR = __dirname;
const {loadSettings, createTables, TABLES} = require('./db');
loadSettings();

const URL_ = (process.env.DATABASE_URL || '').trim();
if (!URL_) { console.error('DATABASE_URL is not set in settings.env'); process.exit(1); }
let pg; try { pg = require('pg'); } catch (e) { console.error('Run  npm install  first (reset-database.bat does it for you).'); process.exit(1); }
const dbName = decodeURIComponent(new URL(URL_).pathname.replace(/^\//, ''));
const ask = q => new Promise(r => { const rl = readline.createInterface({input: process.stdin, output: process.stdout}); rl.question(q, a => { rl.close(); r(a.trim()); }); });
const qi = s => '"' + String(s).replace(/"/g, '""') + '"';

function findPgDump() {
  const c = ['pg_dump'];
  if (process.platform === 'win32') {
    for (const base of ['C:\\Program Files\\PostgreSQL', 'C:\\Program Files (x86)\\PostgreSQL']) {
      try { fs.readdirSync(base).sort((a, b) => parseFloat(b) - parseFloat(a)).forEach(v => c.push(path.join(base, v, 'bin', 'pg_dump.exe'))); } catch (e) {}
    }
  }
  return c.find(x => { const r = spawnSync(x, ['--version'], {encoding: 'utf8'}); return r.status === 0; });
}

(async () => {
  const client = new pg.Client({connectionString: URL_});
  try { await client.connect(); } catch (e) { console.error('\nCould not connect to PostgreSQL: ' + e.message + '\nIs PostgreSQL running? Is DATABASE_URL in settings.env correct?\n'); process.exit(1); }

  const tables = (await client.query(`SELECT table_schema s, table_name t FROM information_schema.tables
      WHERE table_type='BASE TABLE' AND table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2`)).rows;
  console.log(`\nDatabase: ${dbName}`);
  if (!tables.length) console.log('It is already empty.');
  for (const r of tables) { const n = (await client.query(`SELECT count(*)::int n FROM ${qi(r.s)}.${qi(r.t)}`)).rows[0].n; console.log(`  ${r.s}.${r.t}  (${n} rows)`); r.n = n; }
  const deskOnly = tables.every(r => r.t.startsWith('nexted_'));
  if (tables.length && deskOnly) console.log('\nOnly Application Desk tables are here — this database was already reset. Nothing to do.');
  if (!tables.length || deskOnly) { await client.end(); return; }

  console.log(`\n!!! ALL of the tables above and ALL their data will be DELETED from "${dbName}".`);
  console.log('    Stop the old app that uses this database first (e.g. pm2 stop / close its window).');
  const a = await ask(`\nType the database name (${dbName}) to continue, or press Enter to cancel: `);
  if (a !== dbName) { console.log('Cancelled. Nothing was deleted.'); await client.end(); return; }

  // 1) backup
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const bdir = path.join(DIR, `db-backup-${dbName}-${stamp}`); fs.mkdirSync(bdir, {recursive: true});
  const pgd = findPgDump(); let ok = false;
  if (pgd) {
    console.log('\nBacking up with pg_dump…');
    const r = spawnSync(pgd, ['--dbname=' + URL_, '-Fc', '-f', path.join(bdir, dbName + '.dump')], {encoding: 'utf8'});
    ok = r.status === 0; if (!ok) console.log('pg_dump failed: ' + (r.stderr || '').trim() + '\nFalling back to JSON backup…');
    else console.log('Full backup: ' + path.join(bdir, dbName + '.dump') + '  (restore with pg_restore)');
  }
  if (!ok) {
    console.log('\nBacking up every table as JSON…');
    for (const r of tables) {
      const f = path.join(bdir, `${r.s}.${r.t}.jsonl`), out = fs.openSync(f, 'w');
      for (let off = 0; off < r.n; off += 500) {
        const rows = (await client.query(`SELECT * FROM ${qi(r.s)}.${qi(r.t)} LIMIT 500 OFFSET ${off}`)).rows;
        for (const row of rows) fs.writeSync(out, JSON.stringify(row) + '\n');
      }
      fs.closeSync(out); console.log(`  saved ${r.s}.${r.t}`);
    }
    console.log('JSON backup folder: ' + bdir);
  }

  // 2) wipe
  console.log('\nDeleting…');
  const schemas = (await client.query(`SELECT nspname n FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`)).rows.map(r => r.n);
  for (const sc of schemas) {
    try {
      await client.query(`DROP SCHEMA ${qi(sc)} CASCADE`);
      if (sc === 'public') await client.query('CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO CURRENT_USER; GRANT USAGE ON SCHEMA public TO PUBLIC');
    } catch (e) {
      // not the owner of the schema: drop what is inside instead
      if (sc === 'public') await client.query('CREATE SCHEMA IF NOT EXISTS public').catch(() => {});
      const objs = (await client.query(`SELECT c.relname n, c.relkind k FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
         WHERE s.nspname=$1 AND c.relkind IN ('r','p','v','m','S','f')`, [sc])).rows;
      for (const o of objs) {
        const kind = {r: 'TABLE', p: 'TABLE', v: 'VIEW', m: 'MATERIALIZED VIEW', S: 'SEQUENCE', f: 'FOREIGN TABLE'}[o.k];
        await client.query(`DROP ${kind} IF EXISTS ${qi(sc)}.${qi(o.n)} CASCADE`).catch(err => console.log(`  could not drop ${sc}.${o.n}: ${err.message}`));
      }
      const types = (await client.query(`SELECT t.typname n FROM pg_type t JOIN pg_namespace s ON s.oid=t.typnamespace WHERE s.nspname=$1 AND t.typtype IN ('e','d','c') AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.reltype=t.oid)`, [sc])).rows;
      for (const t of types) await client.query(`DROP TYPE IF EXISTS ${qi(sc)}.${qi(t.n)} CASCADE`).catch(() => {});
    }
  }

  // 3) create the Application Desk tables
  await createTables(client);
  const left = (await client.query(`SELECT table_schema||'.'||table_name x FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1`)).rows.map(r => r.x);
  console.log(`\nDone. "${dbName}" now contains: ${left.join(', ')}`);
  console.log('Now run:  npm run dev   (the first admin account is created in the browser)\n');
  await client.end();
})().catch(e => { console.error('\nError: ' + e.message); process.exit(1); });
