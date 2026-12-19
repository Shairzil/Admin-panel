// Shared database helpers for NextED Application Desk
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = __dirname;

// Reads .env and settings.env (whichever exists) from this folder
function loadSettings() {
  for (const name of ['.env', 'settings.env']) {
    const file = path.join(DIR, name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue;
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m) continue;
      let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  }
}

const TABLES = {admins: 'nexted_admins', students: 'nexted_students', sessions: 'nexted_sessions'};
const FILES_TABLE = 'nexted_files';

async function createTables(q) {
  for (const t of Object.values(TABLES))
    await q.query(`CREATE TABLE IF NOT EXISTS ${t} (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  // uploaded documents (PDF / images)
  await q.query(`CREATE TABLE IF NOT EXISTS ${FILES_TABLE} (
    id text PRIMARY KEY, student_id text NOT NULL, doc text NOT NULL, name text NOT NULL,
    mime text NOT NULL, size integer NOT NULL, data bytea NOT NULL, uploaded_by text, created_at timestamptz NOT NULL DEFAULT now())`);
  await q.query(`CREATE INDEX IF NOT EXISTS ${FILES_TABLE}_student_idx ON ${FILES_TABLE} (student_id)`);
  // web search results for the AI shortlist (saves Tavily credits)
  await q.query(`CREATE TABLE IF NOT EXISTS nexted_uni_cache (key text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
}

function requirePg() {
  try { return require('pg'); }
  catch (e) { console.error('\n  The "pg" package is missing. Run:  npm install\n'); process.exit(1); }
}

const safeUrl = u => String(u || '').replace(/\/\/([^:@/]+):[^@]*@/, '//$1:****@');

function explain(e) {
  const m = e.message || String(e);
  if (e.code === 'ECONNREFUSED') return 'PostgreSQL is not running (or wrong host/port). Start the PostgreSQL service and try again.';
  if (e.code === '28P01') return 'Wrong PostgreSQL username or password in DATABASE_URL.';
  if (e.code === '3D000') return 'The database in DATABASE_URL does not exist. Run:  npm run db:setup';
  return m;
}

module.exports = {DIR, loadSettings, TABLES, FILES_TABLE, createTables, requirePg, safeUrl, explain};
