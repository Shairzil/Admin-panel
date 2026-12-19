// npm run db:setup  -> checks the PostgreSQL connection and creates the app tables.
'use strict';
const readline = require('readline');
const {loadSettings, TABLES, createTables, requirePg, safeUrl, explain} = require('./db');
loadSettings();
const URL_ = (process.env.DATABASE_URL || '').trim();
if (!URL_) { console.error('\n  DATABASE_URL is not set. Put it in settings.env (or .env), e.g.\n  DATABASE_URL=postgresql://user:password@localhost:5432/phd_platform\n'); process.exit(1); }
const {Client} = requirePg();
const ask = q => new Promise(r => { const rl = readline.createInterface({input: process.stdin, output: process.stdout}); rl.question(q, a => { rl.close(); r(a.trim()); }); });

(async () => {
  const dbName = decodeURIComponent(new URL(URL_).pathname.replace(/^\//, ''));
  console.log('\n  Database: ' + safeUrl(URL_));
  let c = new Client({connectionString: URL_});
  try { await c.connect(); }
  catch (e) {
    if (e.code !== '3D000') { console.error('  ✗ ' + explain(e) + '\n'); process.exit(1); }
    // database missing -> create it
    const u = new URL(URL_); u.pathname = '/postgres';
    const admin = new Client({connectionString: u.toString()});
    try { await admin.connect(); await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`); await admin.end(); console.log(`  ✓ Created database "${dbName}"`); }
    catch (e2) { console.error(`  ✗ Database "${dbName}" does not exist and could not be created: ${explain(e2)}\n`); process.exit(1); }
    c = new Client({connectionString: URL_}); await c.connect();
  }
  console.log('  ✓ Connected');
  await createTables(c);
  console.log('  ✓ Tables ready: ' + Object.values(TABLES).join(', ') + ', nexted_files');

  // tables left by the earlier version of this app
  const old = (await c.query(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('desk_admins','desk_students','desk_sessions')`)).rows.map(r => r.t);
  if (old.length) {
    console.log('\n  Old tables from the previous app version found: ' + old.join(', '));
    if ((await ask('  Delete them? (y/N): ')).toLowerCase() === 'y') { for (const t of old) await c.query(`DROP TABLE IF EXISTS ${t}`); console.log('  ✓ Deleted'); }
  }
  const others = (await c.query(`SELECT table_schema||'.'||table_name x FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') AND table_name NOT LIKE 'nexted\\_%' AND table_name NOT LIKE 'desk\\_%'`)).rows.map(r => r.x);
  if (others.length) console.log(`\n  Note: "${dbName}" still has ${others.length} other table(s) (e.g. ${others.slice(0, 4).join(', ')}). To wipe them run:  npm run db:reset`);
  const n = (await c.query(`SELECT (SELECT count(*) FROM ${TABLES.admins})::int a, (SELECT count(*) FROM ${TABLES.students})::int s`)).rows[0];
  console.log(`\n  Admins: ${n.a} · Students: ${n.s}`);
  console.log('  Done. Now run:  npm run dev\n');
  await c.end();
})().catch(e => { console.error('  ✗ ' + explain(e)); process.exit(1); });
