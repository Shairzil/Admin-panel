// NextED Application Desk - server (PostgreSQL)
//   npm run dev   -> start + open Chrome
//   npm start     -> start only
// Settings come from .env or settings.env (DATABASE_URL, PORT).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {spawn} = require('child_process');
const {DIR, loadSettings, TABLES, FILES_TABLE, createTables, requirePg, safeUrl, explain} = require('./db');
loadSettings();

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA = path.join(DIR, 'data.json');
const HTML_FILES = [path.join(DIR, 'NextED_Application_Desk.html'), path.join(DIR, 'public', 'index.html')];
const SESSION_DAYS = 7;
const OPEN = process.argv.includes('--open');

/* ================= storage ================= */
let db = {admins: [], students: [], sessions: {}};
let dirty = false, chain = Promise.resolve();
function save() { dirty = true; }
function flush() {
  chain = chain.catch(() => {}).then(async () => {
    if (!dirty) return; dirty = false;
    try { await store.write(db); } catch (e) { dirty = true; throw e; }
  });
  return chain;
}
function fileStore() {
  return {
    kind: 'file', name: 'file ' + DATA,
    async load() { if (!fs.existsSync(DATA)) return null; const d = JSON.parse(fs.readFileSync(DATA, 'utf8')); return {admins: d.admins || [], students: d.students || [], sessions: d.sessions || {}}; },
    async write(d) { fs.writeFileSync(DATA + '.tmp', JSON.stringify(d)); fs.renameSync(DATA + '.tmp', DATA); }
  };
}
function pgStore() {
  const {Pool} = requirePg();
  const pool = new Pool({connectionString: DATABASE_URL, max: 5});
  pool.on('error', e => console.error('PostgreSQL error:', e.message));
  const last = new Map();
  const snap = d => {
    const m = new Map();
    d.admins.forEach(x => m.set(TABLES.admins + ':' + x.id, JSON.stringify(x)));
    d.students.forEach(x => m.set(TABLES.students + ':' + x.id, JSON.stringify(x)));
    Object.entries(d.sessions).forEach(([t, x]) => m.set(TABLES.sessions + ':' + t, JSON.stringify(x)));
    return m;
  };
  return {
    kind: 'postgres', name: 'PostgreSQL ' + safeUrl(DATABASE_URL),
    async load() {
      await createTables(pool);
      const out = {admins: [], students: [], sessions: {}}; let n = 0;
      for (const [k, t] of Object.entries(TABLES)) {
        for (const row of (await pool.query(`SELECT id, data FROM ${t}`)).rows) {
          n++; if (k === 'sessions') out.sessions[row.id] = row.data; else out[k].push(row.data);
          last.set(t + ':' + row.id, JSON.stringify(row.data));
        }
      }
      return n ? out : null;
    },
    async write(d) {
      const cur = snap(d), ups = [], dels = [];
      for (const [k, v] of cur) if (last.get(k) !== v) ups.push([k, v]);
      for (const k of last.keys()) if (!cur.has(k)) dels.push(k);
      if (!ups.length && !dels.length) return;
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        for (const [k, v] of ups) { const i = k.indexOf(':'); await c.query(`INSERT INTO ${k.slice(0, i)} (id, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [k.slice(i + 1), v]); }
        for (const k of dels) { const i = k.indexOf(':'); await c.query(`DELETE FROM ${k.slice(0, i)} WHERE id = $1`, [k.slice(i + 1)]); }
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      ups.forEach(([k, v]) => last.set(k, v)); dels.forEach(k => last.delete(k));
    },
    end() { return pool.end(); },
    pool
  };
}
const store = DATABASE_URL ? pgStore() : fileStore();

/* ================= uploaded documents ================= */
const FILE_MAX = 15 * 1024 * 1024;   // 15 MB per file
const FILE_TYPES = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png'};
const fileBox = store.kind === 'postgres' ? {
  async list(sid) { return (await store.pool.query(`SELECT id, doc, name, mime, size, uploaded_by, created_at FROM ${FILES_TABLE} WHERE student_id = $1 ORDER BY created_at`, [sid])).rows; },
  async add(m, buf) { await store.pool.query(`INSERT INTO ${FILES_TABLE} (id, student_id, doc, name, mime, size, data, uploaded_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [m.id, m.student_id, m.doc, m.name, m.mime, m.size, buf, m.uploaded_by, m.created_at]); },
  async get(id) { return (await store.pool.query(`SELECT id, student_id, name, mime, size, data FROM ${FILES_TABLE} WHERE id = $1`, [id])).rows[0] || null; },
  async del(id) { await store.pool.query(`DELETE FROM ${FILES_TABLE} WHERE id = $1`, [id]); },
  async delStudent(sid) { await store.pool.query(`DELETE FROM ${FILES_TABLE} WHERE student_id = $1`, [sid]); }
} : {
  dir: path.join(DIR, 'uploads'),
  idx() { try { return JSON.parse(fs.readFileSync(path.join(this.dir, 'index.json'), 'utf8')); } catch (e) { return []; } },
  saveIdx(a) { fs.mkdirSync(this.dir, {recursive: true}); fs.writeFileSync(path.join(this.dir, 'index.json'), JSON.stringify(a)); },
  async list(sid) { return this.idx().filter(f => f.student_id === sid); },
  async add(m, buf) { fs.mkdirSync(this.dir, {recursive: true}); fs.writeFileSync(path.join(this.dir, m.id), buf); this.saveIdx([...this.idx(), m]); },
  async get(id) { const m = this.idx().find(f => f.id === id); return m ? {...m, data: fs.readFileSync(path.join(this.dir, id))} : null; },
  async del(id) { try { fs.unlinkSync(path.join(this.dir, id)); } catch (e) {} this.saveIdx(this.idx().filter(f => f.id !== id)); },
  async delStudent(sid) { for (const f of await this.list(sid)) await this.del(f.id); }
};
function sniffType(buf) {
  if (buf.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png';
  return null;
}

/* ================= AI shortlist jobs ================= */
const jobs = new Map();
const memCache = new Map();
const uniCache = {
  async get(key) {
    if (store.kind === 'postgres') { const r = (await store.pool.query(`SELECT data FROM nexted_uni_cache WHERE key = $1 AND updated_at > now() - interval '14 days'`, [key])).rows[0]; return r ? r.data : null; }
    const m = memCache.get(key); return m && Date.now() - m.t < 14 * 864e5 ? m.data : null;
  },
  async set(key, data) {
    if (store.kind === 'postgres') await store.pool.query(`INSERT INTO nexted_uni_cache (key, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [key, JSON.stringify(data)]);
    else memCache.set(key, {t: Date.now(), data});
  }
};
function cvTextFromApp(s) {
  const c = s.cv || {};
  return ['summary', 'experience', 'achievement', 'certs', 'skills', 'languages'].map(k => c[k] ? k.toUpperCase() + ': ' + c[k] : '').filter(Boolean).join('\n');
}

/* ================= helpers ================= */
const uid = () => crypto.randomBytes(6).toString('hex');
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const norm = u => String(u || '').trim().toLowerCase();
class HttpError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const bad = (msg, code = 400, extra) => { throw new HttpError(code, msg, extra); };
function checkUsername(u) { if (!/^[a-z0-9._-]{3,30}$/.test(u)) bad('Username: 3-30 characters, only a-z, 0-9, dot, dash, underscore'); }
function checkPassword(p) { if (typeof p !== 'string' || p.length < 6) bad('Password must be at least 6 characters'); }
function genPassword() { const al = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...crypto.randomBytes(10)].map(n => al[n % al.length]).join(''); }
function makeHash(pw) { const salt = crypto.randomBytes(16).toString('hex'); return {algo: 'scrypt', salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex')}; }
function verifyHash(pw, u) {
  if (!u || !u.hash || !u.salt) return false;
  let h;
  if (u.algo === 'scrypt') h = crypto.scryptSync(pw, u.salt, 32).toString('hex');
  else if (u.algo === 'pbkdf2') h = crypto.pbkdf2Sync(pw, u.salt, 100000, 32, 'sha256').toString('hex');
  else return false;
  const a = Buffer.from(h), b = Buffer.from(String(u.hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const strip = u => { if (!u) return u; const {hash, salt, algo, ...r} = u; return r; };
const publicUser = u => ({id: u.id, name: u.name, username: u.username, role: u.role});
const taken = (un, exceptId) => db.admins.some(x => x.username === un && x.id !== exceptId) || db.students.some(x => x.username === un && x.id !== exceptId);
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const arrOfObj = v => Array.isArray(v) ? v.filter(isObj).slice(0, 100) : [];

// same shape as the browser app
function newStudent(o) {
  const counsellor = String(o.counsellor || '');
  return {
    id: uid(), created: today(), name: o.name, phone: String(o.phone || ''), email: String(o.email || ''), level: o.level || "Bachelor's",
    counsellor, done: {}, counselling: {date: today(), counsellor}, docs: {},
    q: {fullName: o.name, phone: String(o.phone || ''), email: String(o.email || '')}, p: {},
    edu: [{}, {}, {}], companies: [{}], family: [{}, {}], checks: {}, english: {}, profile: '', cv: {}, review: {status: 'Not sent'},
    shortlist: [],
    username: o.username, role: 'student', qStatus: 'draft', qSubmittedAt: null, v: 1, updatedAt: nowIso()
  };
}
// what a student is allowed to see about themselves
function studentView(s) {
  const r = s.review || {};
  return {
    id: s.id, name: s.name, phone: s.phone, email: s.email, level: s.level, username: s.username,
    q: s.q || {}, edu: s.edu || [], companies: s.companies || [], family: s.family || [], checks: s.checks || {}, english: s.english || {},
    qStatus: s.qStatus, qSubmittedAt: s.qSubmittedAt,
    review: {status: r.status || 'Not sent', comments: r.comments || '', sent: r.sent || '', approved: r.approved || ''},
    cv: r.status && r.status !== 'Not sent' ? (s.cv || {}) : null, v: s.v
  };
}
const PROTECTED = ['id', 'username', 'role', 'hash', 'salt', 'algo', 'created'];

/* ================= sessions ================= */
function newSession(u) {
  const token = crypto.randomBytes(32).toString('hex');
  for (const [t, x] of Object.entries(db.sessions)) if (x.exp < Date.now()) delete db.sessions[t];
  db.sessions[token] = {userId: u.id, role: u.role, exp: Date.now() + SESSION_DAYS * 864e5};
  save(); return token;
}
function auth(req) {
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || '');
  if (!m) return null;
  const x = db.sessions[m[1]]; if (!x || x.exp < Date.now()) return null;
  const u = (x.role === 'admin' ? db.admins : db.students).find(y => y.id === x.userId);
  return u ? {user: u, token: m[1]} : null;
}
function killSessions(userId, except) { for (const [t, x] of Object.entries(db.sessions)) if (x.userId === userId && t !== except) delete db.sessions[t]; }
const fails = new Map();
const limited = k => { const f = fails.get(k); return f && f.n >= 10 && Date.now() - f.t < 15 * 60e3; };
const fail = k => { const f = fails.get(k); if (!f || Date.now() - f.t > 15 * 60e3) fails.set(k, {n: 1, t: Date.now()}); else f.n++; };

/* ================= API ================= */
async function api(method, parts, body, req, raw) {
  const ses = auth(req), me = ses && ses.user;
  const needAdmin = () => { if (!me) bad('Please log in', 401); if (me.role !== 'admin') bad('Admin only', 403); return me; };
  const needStudent = () => { if (!me) bad('Please log in', 401); if (me.role !== 'student') bad('Student only', 403); return me; };
  const id = parts[1];
  const route = method + ' ' + parts.map((p, i) => i === 1 && /^(students|admins|files|ai-jobs)$/.test(parts[0]) ? ':id' : p).join('/');
  const findS = () => { const s = db.students.find(x => x.id === id); if (!s) bad('Student not found', 404); return s; };

  switch (route) {
    case 'GET ping': return {ok: true, app: 'nexted-desk-2', storage: store.kind};
    case 'GET status': return {setupNeeded: db.admins.length === 0};
    case 'POST setup': {
      if (db.admins.length) bad('Already set up');
      const un = norm(body.username); checkUsername(un); checkPassword(body.password);
      const name = String(body.name || '').trim(); if (!name) bad('Name required');
      const a = {id: uid(), role: 'admin', name, username: un, createdAt: nowIso(), ...makeHash(body.password)};
      db.admins.push(a); save(); return {token: newSession(a), user: publicUser(a)};
    }
    case 'POST login': {
      const un = norm(body.username), key = un + '|' + req.socket.remoteAddress;
      if (limited(key)) bad('Too many wrong attempts. Try again in 15 minutes.', 429);
      const u = db.admins.find(x => x.username === un) || db.students.find(x => x.username === un);
      if (!u || !verifyHash(String(body.password || ''), u)) { fail(key); bad('Wrong username or password', 401); }
      fails.delete(key);
      if (u.algo !== 'scrypt') Object.assign(u, makeHash(String(body.password)));
      return {token: newSession(u), user: publicUser(u)};
    }
    case 'POST logout': if (ses) { delete db.sessions[ses.token]; save(); } return {ok: true};
    case 'GET me': if (!me) bad('Please log in', 401); return {user: publicUser(me)};
    case 'POST password': {
      if (!me) bad('Please log in', 401);
      if (!verifyHash(String(body.oldPassword || ''), me)) bad('Current password is wrong');
      checkPassword(body.newPassword); Object.assign(me, makeHash(body.newPassword)); killSessions(me.id, ses.token); save(); return {ok: true};
    }

    /* ---- admin ---- */
    case 'GET students': needAdmin(); return db.students.map(strip).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
    case 'GET students/:id': needAdmin(); return strip(findS());
    case 'POST students': {
      needAdmin();
      const name = String(body.name || '').trim(); if (!name) bad('Name is required');
      const un = norm(body.username); checkUsername(un); if (taken(un)) bad('Username already used');
      const s = newStudent({...body, name, username: un}); const pw = genPassword();
      Object.assign(s, makeHash(pw)); db.students.unshift(s); save();
      return {student: strip(s), password: pw};
    }
    case 'PUT students/:id': {
      needAdmin(); const s = findS(); const inc = body.student;
      if (!isObj(inc)) bad('Missing student');
      if (inc.v !== s.v) bad('This student was changed by someone else (or by the student). Latest version loaded.', 409, {student: strip(s)});
      const keep = {}; PROTECTED.forEach(k => { if (k in s) keep[k] = s[k]; });
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, inc, keep, {v: (inc.v || 0) + 1, updatedAt: nowIso()});
      if (s.qStatus === 'submitted' && !s.qSubmittedAt) s.qSubmittedAt = nowIso();
      save(); return {v: s.v, updatedAt: s.updatedAt};
    }
    case 'POST students/:id/reset-password': { needAdmin(); const s = findS(); const pw = genPassword(); Object.assign(s, makeHash(pw)); killSessions(s.id); save(); return {password: pw}; }
    case 'DELETE students/:id': { needAdmin(); findS(); await fileBox.delStudent(id); db.students = db.students.filter(x => x.id !== id); killSessions(id); save(); return {ok: true}; }

    /* ---- uploaded documents (admin) ---- */
    case 'GET students/:id/files': needAdmin(); findS(); return fileBox.list(id);
    case 'POST students/:id/files': {
      const m = needAdmin(); findS();
      if (!raw || !raw.length) bad('Empty file');
      if (raw.length > FILE_MAX) bad('File is too big (max 15 MB)', 413);
      const mime = sniffType(raw); if (!mime) bad('Only PDF, JPG or PNG files can be uploaded');
      let name = ''; try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch (e) {}
      let doc = ''; try { doc = decodeURIComponent(req.headers['x-doc'] || ''); } catch (e) {}
      name = name.replace(/[\\/\r\n"]/g, '_').slice(0, 150) || ('document.' + FILE_TYPES[mime]);
      const meta = {id: uid() + uid(), student_id: id, doc: doc.slice(0, 120) || 'Other', name, mime, size: raw.length, uploaded_by: m.name, created_at: nowIso()};
      await fileBox.add(meta, raw);
      return meta;
    }
    case 'GET files/:id': {
      needAdmin(); const f = await fileBox.get(id); if (!f) bad('File not found', 404);
      return {__raw: {mime: f.mime, name: f.name, data: Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data)}};
    }
    case 'DELETE files/:id': { needAdmin(); const f = await fileBox.get(id); if (!f) bad('File not found', 404); await fileBox.del(id); return {ok: true}; }
    case 'GET admins': needAdmin(); return db.admins.map(strip);
    case 'POST admins': {
      needAdmin(); const un = norm(body.username); checkUsername(un); checkPassword(body.password);
      const name = String(body.name || '').trim(); if (!name) bad('Name required'); if (taken(un)) bad('Username already used');
      const a = {id: uid(), role: 'admin', name, username: un, createdAt: nowIso(), ...makeHash(body.password)};
      db.admins.push(a); save(); return strip(a);
    }
    case 'DELETE admins/:id': { const m = needAdmin(); if (id === m.id) bad("You can't remove yourself"); db.admins = db.admins.filter(x => x.id !== id); killSessions(id); save(); return {ok: true}; }
    case 'GET export': needAdmin(); return {app: 'nexted-desk-2', exportedAt: nowIso(), admins: db.admins, students: db.students};
    case 'POST import': {
      needAdmin();
      if (!Array.isArray(body.students)) bad('Not a valid backup file');
      if (Array.isArray(body.admins) && body.admins.length) {
        db = {admins: body.admins, students: body.students, sessions: {}};
      } else {
        // old browser-only backup (no logins): keep current admins, give each student a login later via "Reset password"
        const used = new Set(db.admins.map(a => a.username));
        db.students = body.students.map(s => {
          let base = norm(s.name).replace(/[^a-z0-9]/g, '').slice(0, 14) || 'student', un = base, i = 1;
          while (used.has(un)) un = base + (++i); used.add(un);
          return {...s, username: s.username || un, role: 'student', qStatus: s.qStatus || 'draft', v: s.v || 1};
        });
      }
      save(); return {ok: true, students: db.students.length};
    }

    /* ---- questionnaire PDF -> answers (admin for a student, or the student for themselves) ---- */
    case 'POST questionnaire-pdf': {
      if (!me) bad('Please log in', 401);
      let s;
      if (me.role === 'admin') { s = db.students.find(x => x.id === String(req.headers['x-student'] || '')); if (!s) bad('Student not found', 404); }
      else { s = me; if (s.qStatus === 'submitted') bad('Your form is already submitted. Ask your counsellor if something must change.'); }
      if (!raw || !raw.length) bad('Empty file');
      if (raw.length > FILE_MAX) bad('File is too big (max 15 MB)', 413);
      if (sniffType(raw) !== 'application/pdf') bad('Please upload the questionnaire as a PDF file');
      let reader;
      try { reader = require('./pdf-import'); } catch (e) { bad('PDF reader is not installed. Run:  npm install', 500); }
      let result;
      try { result = await reader.readQuestionnairePdf(raw); }
      catch (e) {
        // keep what could be read, so the reader can be improved for this kind of PDF
        try { fs.mkdirSync(path.join(DIR, 'pdf-debug'), {recursive: true}); fs.writeFileSync(path.join(DIR, 'pdf-debug', 'last-failed-pdf.txt'), (e.message || '') + '\n\n----- text found in the PDF -----\n' + (e.debugText || '')); fs.writeFileSync(path.join(DIR, 'pdf-debug', 'last-failed.pdf'), raw); } catch (x) {}
        bad(e.message, e.code === 422 ? 422 : 400);
      }
      if (!result.filled) bad('No answers were found in this PDF — it looks like an empty questionnaire. Please upload the filled-in one, or fill the form by hand.', 422);
      let name = ''; try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch (e) {}
      name = name.replace(/[\\/\r\n"]/g, '_').slice(0, 150) || 'questionnaire.pdf';
      // keep the original PDF with the student's documents
      await fileBox.add({id: uid() + uid(), student_id: s.id, doc: 'Questionnaire (PDF)', name, mime: 'application/pdf', size: raw.length, uploaded_by: me.name, created_at: nowIso()}, raw);
      return result;
    }

    /* ---- AI university shortlist (admin) ---- */
    case 'GET ai-status': { needAdmin(); const ai = require('./ai-shortlist'); return {configured: ai.configured(), groq: ai.groqConfigured()}; }
    case 'POST students/:id/ai-cv': {
      needAdmin(); const s = findS();
      // PDFs uploaded with the request (old CV, transcript, certificates…): read their text and keep a copy with the documents
      let docsText = '';
      const pdfs = Array.isArray(body.pdfs) ? body.pdfs.slice(0, 5) : [];
      for (const f of pdfs) {
        const buf = Buffer.from(String(f.data || ''), 'base64');
        if (!buf.length) continue;
        if (buf.length > 10 * 1024 * 1024) bad(`${f.name || 'PDF'} is too big (max 10 MB)`);
        if (sniffType(buf) !== 'application/pdf') bad(`${f.name || 'File'} is not a PDF`);
        let t = ''; try { t = await require('./pdf-import').pdfText(buf); } catch (e) { bad(`Could not read ${f.name || 'the PDF'}`); }
        if (t.replace(/\s/g, '').length < 30) bad(`${f.name || 'The PDF'} has no readable text (it looks like a scan or photo)`);
        docsText += `--- ${String(f.name || 'document.pdf').slice(0, 100)} ---\n${t}\n\n`;
        const name = String(f.name || 'document.pdf').replace(/[\\/\r\n"]/g, '_').slice(0, 150);
        await fileBox.add({id: uid() + uid(), student_id: s.id, doc: 'CV (uploaded)', name, mime: 'application/pdf', size: buf.length, uploaded_by: me.name, created_at: nowIso()}, buf);
      }
      try { return await require('./ai-shortlist').improveCv(JSON.parse(JSON.stringify(strip(s))), String(body.prompt || ''), docsText); }
      catch (e) { bad(e.message || 'AI could not rewrite the CV'); }
    }
    case 'POST students/:id/ai-shortlist': {
      const m = needAdmin(); const s = findS();
      const ai = require('./ai-shortlist');
      if (!ai.configured()) bad('AI is not set up. Add GROQ_API_KEY and TAVILY_API_KEY to settings.env, then restart (Ctrl+C, npm run dev).');
      const opt = {country: String(body.country || ''), level: String(body.level || ''), course: String(body.course || ''), intake: String(body.intake || ''),
        budget: String(body.budget || ''), count: body.count, prompt: String(body.prompt || '').slice(0, 2000)};
      let cv = body.useApp === false ? '' : cvTextFromApp(s);
      if (body.cvPdf) {
        const buf = Buffer.from(String(body.cvPdf), 'base64');
        if (buf.length > 10 * 1024 * 1024) bad('CV PDF is too big (max 10 MB)');
        if (sniffType(buf) !== 'application/pdf') bad('The CV must be a PDF file');
        try { cv = (await require('./pdf-import').pdfText(buf)) + (cv ? '\n\n' + cv : ''); } catch (e) { bad('Could not read the CV PDF'); }
        let name = String(body.cvName || 'cv.pdf').replace(/[\\/\r\n"]/g, '_').slice(0, 150);
        await fileBox.add({id: uid() + uid(), student_id: s.id, doc: 'CV (uploaded)', name, mime: 'application/pdf', size: buf.length, uploaded_by: m.name, created_at: nowIso()}, buf);
      }
      opt.cvText = cv;
      const jobId = uid() + uid();
      const job = {id: jobId, studentId: s.id, status: 'running', log: [], results: null, error: null, started: Date.now(), ctl: new AbortController()};
      jobs.set(jobId, job);
      for (const [k, j] of jobs) if (Date.now() - j.started > 3600e3) jobs.delete(k);
      const snapshot = JSON.parse(JSON.stringify(strip(s)));
      ai.generate(snapshot, opt, {dir: DIR, log: t => job.log.push(t), cacheGet: uniCache.get, cacheSet: uniCache.set, signal: job.ctl.signal})
        .then(r => { if (job.status === 'running') { job.results = r.results; job.stats = r.stats; job.status = 'done'; } })
        .catch(e => { if (e.cancelled || job.status === 'cancelled') { job.status = 'cancelled'; return; } job.error = e.message || String(e); job.status = 'error'; console.error('AI shortlist:', job.error); });
      return {jobId};
    }
    case 'POST ai-jobs/:id/cancel': {
      needAdmin(); const j = jobs.get(id); if (!j) return {ok: true};
      if (j.status === 'running') { j.status = 'cancelled'; j.log.push('Cancelled'); j.ctl.abort(); }
      return {ok: true};
    }
    case 'GET ai-jobs/:id': { needAdmin(); const j = jobs.get(id); if (!j) bad('This search has expired. Please run it again.', 404); return {status: j.status, log: j.log, results: j.results, stats: j.stats || null, error: j.error}; }

    /* ---- student: only their own data ---- */
    case 'GET mine': return studentView(needStudent());
    case 'PUT mine/questionnaire': {
      const s = needStudent();
      if (s.qStatus === 'submitted') bad('Your form is already submitted. Ask your counsellor if something must change.');
      if (isObj(body.q)) s.q = body.q;
      if (Array.isArray(body.edu)) s.edu = arrOfObj(body.edu);
      if (Array.isArray(body.companies)) s.companies = arrOfObj(body.companies);
      if (Array.isArray(body.family)) s.family = arrOfObj(body.family);
      if (isObj(body.checks)) s.checks = body.checks;
      if (isObj(body.english)) s.english = body.english;
      if (body.submit) { s.qStatus = 'submitted'; s.qSubmittedAt = nowIso(); }
      s.v = (s.v || 0) + 1; s.updatedAt = nowIso(); save();
      return studentView(s);
    }
    case 'POST mine/cv-decision': {
      const s = needStudent(); s.review = s.review || {};
      if (s.review.status !== 'Sent to student') bad('There is no CV waiting for your check');
      const comment = String(body.comment || '').trim().slice(0, 5000);
      if (body.decision === 'approve') { s.review.status = 'Approved by student'; s.review.approved = today(); if (comment) s.review.comments = comment; }
      else { if (!comment) bad('Please write what should change'); s.review.status = 'Changes requested'; s.review.comments = comment; }
      s.review.answeredAt = nowIso();
      s.v = (s.v || 0) + 1; s.updatedAt = nowIso(); save();
      return studentView(s);
    }
  }
  bad('Not found', 404);
}

/* ================= HTTP ================= */
function send(res, code, obj) {
  res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  res.end(JSON.stringify(obj));
}
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p.startsWith('/api/')) {
    const parts = p.slice(5).split('/').filter(Boolean).map(decodeURIComponent);
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 20 * 1024 * 1024) { send(res, 413, {error: 'Too large (max 15 MB per file)'}); req.destroy(); } else chunks.push(c); });
    req.on('end', async () => {
      if (res.writableEnded) return;
      const raw = Buffer.concat(chunks);
      const isJson = /json/i.test(req.headers['content-type'] || 'application/json');
      let body = {};
      if (raw.length && isJson) { try { body = JSON.parse(raw.toString('utf8')) || {}; } catch (e) { return send(res, 400, {error: 'Bad JSON'}); } }
      let out;
      try { out = await api(req.method, parts, body, req, isJson ? null : raw); }
      catch (e) {
        if (e instanceof HttpError) return send(res, e.code, {error: e.message, ...(e.extra || {})});
        console.error(e); return send(res, 500, {error: 'Server error'});
      }
      try { await flush(); } catch (e) { console.error('Could not save:', e.message); return send(res, 500, {error: 'Could not save to the database: ' + explain(e)}); }
      if (out && out.__raw) {
        const f = out.__raw;
        res.writeHead(200, {'Content-Type': f.mime, 'Content-Length': f.data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(f.name)});
        return res.end(f.data);
      }
      send(res, 200, out);
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, {error: 'Method not allowed'});
  if (p === '/' || p.endsWith('.html')) {
    const f = HTML_FILES.find(x => fs.existsSync(x));
    if (!f) { res.writeHead(500); return res.end('NextED_Application_Desk.html not found next to server.js'); }
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'});
    return res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(f));
  }
  res.writeHead(404, {'Content-Type': 'text/plain'}); res.end('Not found');
});

function openChrome(url) {
  try {
    if (process.platform === 'win32') {
      const env = process.env;
      const chrome = [env['PROGRAMFILES'], env['PROGRAMFILES(X86)'], env['LOCALAPPDATA']].filter(Boolean)
        .map(b => path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(f => fs.existsSync(f));
      if (chrome) spawn(chrome, [url], {detached: true, stdio: 'ignore'}).unref();
      else spawn('cmd', ['/c', 'start', '', url], {detached: true, stdio: 'ignore'}).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', ['-a', 'Google Chrome', url], {stdio: 'ignore'}).on('error', () => spawn('open', [url]));
    } else spawn('xdg-open', [url], {detached: true, stdio: 'ignore'}).on('error', () => {}).unref();
  } catch (e) { console.log('  Open this in Chrome: ' + url); }
}

async function start() {
  try {
    const loaded = await store.load();
    if (loaded) db = loaded;
  } catch (e) {
    console.error('\n  ✗ Could not open the database (' + store.name + ')\n    ' + explain(e) + '\n');
    process.exit(1);
  }
  server.listen(PORT, HOST, () => {
    const url = 'http://localhost:' + PORT;
    console.log('\n  NextED Application Desk is running');
    console.log('  Open:      ' + url);
    console.log('  Database:  ' + store.name);
    console.log('  Admins: ' + db.admins.length + ' · Students: ' + db.students.length);
    console.log('  Stop: press Ctrl+C\n');
    if (OPEN) openChrome(url);
  });
}
async function stop() { try { await flush(); if (store.end) await store.end(); } catch (e) {} process.exit(0); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`\n  ✗ Port ${PORT} is already in use. Close the other app using it, or set PORT=3001 in settings.env\n`);
  else console.error(e);
  process.exit(1);
});
start();
