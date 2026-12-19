// AI university shortlist: Groq (gpt-oss-120b) picks candidate universities, Tavily searches each
// university's official pages, Groq reads the pages and pulls out deadline / fees / requirements.
// Keys come from settings.env:  GROQ_API_KEY, TAVILY_API_KEY   (optional: GROQ_MODEL, TAVILY_DEPTH)
'use strict';
const fs = require('fs');
const path = require('path');

const GROQ_URL = process.env.GROQ_URL || 'https://api.groq.com/openai/v1/chat/completions';
const TAVILY_URL = process.env.TAVILY_URL || 'https://api.tavily.com/search';
const CACHE_DAYS = 14;
const MOCK = process.env.AI_MOCK === '1';             // for offline testing only

const model = () => process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const depth = () => (['basic', 'advanced', 'fast'].includes(process.env.TAVILY_DEPTH) ? process.env.TAVILY_DEPTH : 'advanced');
// several keys can be given, separated by commas: GROQ_API_KEY=key1,key2  (used in turn; on a limit/bad key the next one is tried)
const keysOf = v => String(v || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
const turn = {groq: 0, tavily: 0};
const cool = new Map();                          // key -> time when it may be used again (after a rate limit)
const refused = new Map();                       // key -> time until which it is skipped
const skip = k => (refused.get(k) || 0) > Date.now();
const refuse = k => refused.set(k, Date.now() + 10 * 60e3);
function configured() { return MOCK || !!(process.env.GROQ_API_KEY && process.env.TAVILY_API_KEY); }
function groqConfigured() { return MOCK || !!process.env.GROQ_API_KEY; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const normKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------------- restricted universities ---------------- */
// restricted-universities.txt (one name per line) and/or any .csv with "restrict" in its name (first column)
function restrictedList(dir) {
  const out = new Set();
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (f.toLowerCase() === 'restricted-universities.txt') {
        fs.readFileSync(p, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')).forEach(s => out.add(s));
      } else if (/restrict/i.test(f) && /\.csv$/i.test(f)) {
        const rows = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
        rows.slice(1).forEach(r => { const c = r.match(/^"([^"]*)"|^([^,]*)/); const v = (c[1] || c[2] || '').trim(); if (v) out.add(v); });
      }
    }
  } catch (e) {}
  return [...out];
}
// "University of Leeds" = "Leeds University", but "Leeds Beckett University" is a different one
const core = x => normKey(x).replace(/\b(the|university|univ|of|college|institute|school|uni)\b/g, ' ').replace(/\s+/g, ' ').trim();
const isRestricted = (name, list) => { const n = normKey(name), a = core(name); return list.some(r => { const k = normKey(r); return k && (n === k || (a && a === core(r))); }); };

/* ---------------- HTTP helpers ---------------- */
class Cancelled extends Error { constructor() { super('Search cancelled'); this.cancelled = true; } }
async function post(url, headers, body, ms = 90000, signal) {
  if (signal && signal.aborted) throw new Cancelled();
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  const onStop = () => ctl.abort(); if (signal) signal.addEventListener('abort', onStop);
  try {
    const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body), signal: ctl.signal});
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) {}
    return {status: r.status, json: j, text, retryAfter: r.headers.get('retry-after')};
  } catch (e) {
    if (signal && signal.aborted) throw new Cancelled();
    return {status: 0, json: null, text: e.name === 'AbortError' ? 'timed out' : (e.message || String(e))};
  } finally { clearTimeout(t); if (signal) signal.removeEventListener('abort', onStop); }
}
function parseJson(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) {}
  const m = String(s).match(/\{[\s\S]*\}/); if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}

async function groq(messages, {effort = 'low', maxTokens = 4000, signal} = {}) {
  if (signal && signal.aborted) throw new Cancelled();
  if (MOCK) { await sleep(400); if (signal && signal.aborted) throw new Cancelled(); return mockGroq(messages); }
  let body = {model: model(), messages, temperature: 0.2, max_completion_tokens: maxTokens, response_format: {type: 'json_object'}, reasoning_effort: effort};
  const keys = keysOf(process.env.GROQ_API_KEY), bad = new Set();
  for (let attempt = 0; attempt < 14; attempt++) {
    const usable = keys.filter(k => !bad.has(k) && !skip(k)); if (!usable.length) throw new Error('Groq API key is wrong (GROQ_API_KEY in settings.env)');
    let ready = usable.filter(k => (cool.get(k) || 0) <= Date.now());
    if (!ready.length) {                                   // every key is resting after a rate limit: wait for the first one
      await sleep(Math.min(30000, Math.max(500, Math.min(...usable.map(k => cool.get(k))) - Date.now())));
      if (signal && signal.aborted) throw new Cancelled();
      ready = usable;
    }
    const key = ready[turn.groq++ % ready.length];
    const r = await post(GROQ_URL, {Authorization: 'Bearer ' + key}, body, 90000, signal);
    if (r.status === 200) {
      const out = parseJson(r.json && r.json.choices && r.json.choices[0] && r.json.choices[0].message && r.json.choices[0].message.content);
      if (out) return out;
      if (attempt < 3) continue;
      throw new Error('Groq returned an answer that was not valid JSON');
    }
    if (r.status === 400 && body.reasoning_effort && /reasoning/i.test(r.text)) { delete body.reasoning_effort; continue; }
    if (r.status === 400 && body.response_format && /response_format|json/i.test(r.text)) { delete body.response_format; continue; }
    if (r.status === 429) { const ra = parseFloat(r.retryAfter); cool.set(key, Date.now() + (ra > 0 ? ra * 1000 + 300 : 8000 * Math.min(4, attempt + 1))); continue; }
    if (r.status === 413) throw new Error('Too much text for Groq at once — shorten the instructions or CV');
    if (r.status >= 500 || r.status === 0) { await sleep(3000 * Math.min(4, attempt + 1)); if (signal && signal.aborted) throw new Cancelled(); continue; }
    if (r.status === 401 || r.status === 403) { bad.add(key); refuse(key); console.error('Groq key ' + key.slice(0, 8) + '… was refused'); continue; }
    throw new Error('Groq error ' + r.status + ': ' + String((r.json && r.json.error && r.json.error.message) || r.text).slice(0, 200));
  }
  throw new Error('Groq is busy (rate limit). Try again in a minute.');
}

async function tavily(query, domains, signal) {
  if (signal && signal.aborted) throw new Cancelled();
  if (MOCK) { await sleep(400); if (signal && signal.aborted) throw new Cancelled(); return mockTavily(query, domains); }
  const body = {query, search_depth: depth(), max_results: 5, chunks_per_source: 3, include_answer: false};
  if (domains && domains.length) body.include_domains = domains;
  const keys = keysOf(process.env.TAVILY_API_KEY), bad = new Set();
  for (let attempt = 0; attempt < 3 + keys.length * 2; attempt++) {
    const usable = keys.filter(k => !bad.has(k) && !skip(k));
    if (!usable.length) throw new Error(attempt ? 'Tavily credits are used up / key refused (TAVILY_API_KEY in settings.env)' : 'Tavily API key is missing');
    const key = usable[turn.tavily % usable.length];
    const r = await post(TAVILY_URL, {Authorization: 'Bearer ' + key}, body, 60000, signal);
    if (r.status === 200) return ((r.json && r.json.results) || []).map(x => ({title: x.title, url: x.url, content: String(x.content || '').slice(0, 1500)}));
    if (r.status === 401 || r.status === 403 || r.status === 432 || r.status === 433) { bad.add(key); refuse(key); turn.tavily++; console.error('Tavily key ' + key.slice(0, 9) + '… refused or out of credits'); continue; }
    if (r.status === 429 || r.status >= 500 || r.status === 0) { await sleep(3000 * (attempt + 1)); continue; }
    throw new Error('Tavily error ' + r.status + ': ' + String(r.text).slice(0, 200));
  }
  throw new Error('Tavily did not answer. Try again.');
}

/* ---------------- student summary ---------------- */
function studentSummary(s, opt) {
  const q = s.q || {}, c = s.counselling || {}, e = s.english || {};
  const edu = (s.edu || []).filter(x => x.level || x.inst).map(x => `${x.level || ''} ${x.subject ? 'in ' + x.subject : ''} at ${x.inst || ''} (${x.years || ''}) result ${x.result || '-'}`).join('; ');
  const lines = [
    `Level wanted: ${opt.level || s.level || '-'}`,
    `Course / subject: ${opt.course || q.targetCourse || c.subject || '-'}`,
    `Country: ${opt.country || q.targetCountry || c.countries || '-'}`,
    `Intake: ${opt.intake || q.intake || c.intake || '-'}`,
    `Tuition budget: ${opt.budget || c.budget || '-'}`,
    `Education: ${edu || '-'}`,
    `English: ${e.test ? e.test + ' overall ' + (e.overall || '-') + (e.bands ? ' (L/R/W/S ' + e.bands + ')' : '') : 'no test yet'}`,
    `Work: ${String(q.jobs || '-').replace(/\s+/g, ' ').slice(0, 500)}`,
    `Study gaps / setbacks: ${String([q.gaps, q.setbacks].filter(Boolean).join(' | ') || '-').slice(0, 300)}`,
    `Visa history: ${String(q.historyDetails || '-').slice(0, 300)}${(s.checks || {}).refused ? ' (HAS A VISA REFUSAL)' : ''}`
  ];
  if (opt.cvText) lines.push('CV text:\n' + String(opt.cvText).replace(/\s+\n/g, '\n').slice(0, 3000));
  return lines.join('\n');
}

/* ---------------- main job ---------------- */
async function generate(s, opt, ctx) {
  const log = m => ctx.log(m), signal = ctx.signal;
  if (!configured()) throw new Error('AI is not set up. Add GROQ_API_KEY and TAVILY_API_KEY to settings.env, then restart (Ctrl+C, npm run dev).');
  const count = Math.max(3, Math.min(15, parseInt(opt.count, 10) || 8));
  const country = opt.country || (s.q || {}).targetCountry || (s.counselling || {}).countries || '';
  const intake = opt.intake || (s.q || {}).intake || (s.counselling || {}).intake || '';
  const course = opt.course || (s.q || {}).targetCourse || (s.counselling || {}).subject || '';
  if (!country || !course) throw new Error('Please give at least the country and the course.');
  const summary = studentSummary(s, opt);
  const restricted = restrictedList(ctx.dir);
  if (restricted.length) log(`${restricted.length} restricted universities will be skipped`);

  // 1) candidate universities — ask again if too few are left after removing restricted / repeated ones
  log('Choosing universities that fit the profile…');
  let unis = []; const seenNames = [], seenK = new Set(), skippedR = [];
  for (let round = 0; round < 3 && unis.length < count; round++) {
    const ask = Math.min(25, Math.ceil((count - unis.length) * 1.5) + 2);
    const pick = await groq([
      {role: 'system', content: 'You are an expert study-abroad counsellor for Bangladeshi students. Answer only with JSON.'},
      {role: 'user', content:
`Suggest ${ask} real universities in ${country} that offer a programme matching "${course}" (${opt.level || s.level || ''}) for the ${intake || 'next'} intake and that are realistic for this student (academic result, English score, budget). Mix ambitious, matching and safe choices.
${opt.prompt ? 'Counsellor instructions (follow them exactly; they are more important than anything else here): ' + opt.prompt + '\n' : ''}${seenNames.length ? 'Do NOT include any of these (already listed or not allowed): ' + seenNames.join('; ') + '\n' : ''}
Student:
${summary}

Return JSON: {"universities":[{"name":"official university name","course":"exact programme name if known","domain":"official website domain e.g. leeds.ac.uk","why":"one short reason"}]}`}
    ], {effort: 'medium', maxTokens: 6000, signal});
    let fresh = 0;
    for (const u of (pick.universities || []).filter(u => u && u.name)) {
      const k = core(u.name) || normKey(u.name); if (seenK.has(k)) continue; seenK.add(k); seenNames.push(u.name);   // "Leeds University" = "University of Leeds"
      if (isRestricted(u.name, restricted)) { skippedR.push(u.name); continue; }
      if (unis.length < count) { unis.push(u); fresh++; }
    }
    if (!fresh) break;
    if (unis.length < count) log(`${unis.length} so far — asking for more…`);
  }
  if (skippedR.length) log('Skipped (restricted): ' + skippedR.join(', '));
  if (!unis.length) throw new Error('No universities were suggested. Try a broader instruction.');
  log(`${unis.length} universities to check`);

  // 2) search + 3) read the official pages, a few at a time
  const results = []; let done = 0, searches = 0, cached = 0;
  const one = async u => {
    const prog = u.course || course;
    const query = `${u.name} ${prog} ${intake} international students application deadline tuition fees entry requirements`;
    const ckey = normKey(`${u.name}|${prog}|${intake}`);
    let sources = await ctx.cacheGet(ckey);
    if (sources) cached++;
    else {
      const dom = String(u.domain || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
      sources = await tavily(query, /^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom) ? [dom] : (/united kingdom|\buk\b|england|scotland|wales/i.test(country) ? ['ac.uk'] : []), signal);
      searches++;
      if (!sources.length && u.domain) { sources = await tavily(query, [], signal); searches++; }
      if (sources.length) await ctx.cacheSet(ckey, sources);
    }
    const info = await groq([
      {role: 'system', content: 'You extract facts from web pages. Use ONLY the sources given. Never guess. Answer only with JSON.'},
      {role: 'user', content:
`University: ${u.name}
Programme wanted: ${prog} (${opt.level || s.level || ''}), intake ${intake || 'next available'}

Sources (official pages):
${sources.slice(0, 4).map((x, i) => `[${i + 1}] ${x.title}\nURL: ${x.url}\n${x.content}`).join('\n\n') || '(no sources found)'}

Student:
${summary.split('\nCV text:')[0]}

Return JSON:
{"university":"","course":"programme name as written in the sources","course_url":"URL of the programme page from the sources or empty",
"intake":"intake/start date if stated","deadline":"YYYY-MM-DD only if a date is clearly stated for international students for this intake, else empty",
"deadline_note":"exact deadline wording, or 'Not confirmed' if the sources do not state it","tuition":"international tuition per year with currency, or 'Not confirmed'",
"app_fee":"application fee, or 'Not confirmed'","requirements":"academic + English requirements in one short line, or 'Not confirmed'",
"eligible":"Yes | Maybe | No","eligibility_reason":"one short sentence comparing the student's result and English score with the requirements",
"source_url":"the URL the deadline/fee came from"}`}
    ], {effort: 'low', maxTokens: 2500, signal});
    done++; log(`Checked ${u.name} (${done}/${unis.length})`);
    results.push({
      country: country.split(',')[0].trim(), uni: info.university || u.name, course: info.course || prog, intake: info.intake || intake,
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(info.deadline || '') ? info.deadline : '', deadlineNote: info.deadline_note || 'Not confirmed',
      fee: info.tuition || 'Not confirmed', appFee: info.app_fee || 'Not confirmed', req: info.requirements || 'Not confirmed',
      eligible: ['Yes', 'Maybe', 'No'].includes(info.eligible) ? info.eligible : 'Maybe', reason: info.eligibility_reason || u.why || '',
      link: info.course_url || info.source_url || (sources[0] && sources[0].url) || '', source: info.source_url || (sources[0] && sources[0].url) || '',
      why: u.why || '', found: sources.length
    });
  };
  const queue = [...unis]; const workers = [], failed = [];
  for (let w = 0; w < 2; w++) workers.push((async () => { while (queue.length) { if (signal && signal.aborted) throw new Cancelled(); const u = queue.shift(); try { await one(u); } catch (e) {
    if (e.cancelled || /key is wrong|credits/.test(e.message)) throw e;
    done++; failed.push(u.name); log(`Could not read ${u.name}'s website (${e.message}) — added for you to check`);
    const dom = String(u.domain || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    results.push({country: country.split(',')[0].trim(), uni: u.name, course: u.course || course, intake, deadline: '', deadlineNote: 'Not confirmed',
      fee: 'Not confirmed', appFee: 'Not confirmed', req: 'Not confirmed', eligible: 'Maybe', reason: 'Website could not be read — please check yourself',
      link: dom ? 'https://' + dom : '', source: '', why: u.why || '', found: 0, unchecked: true});
  } } })());
  await Promise.all(workers);
  results.sort((a, b) => (a.deadline || '9999') < (b.deadline || '9999') ? -1 : (a.deadline || '9999') > (b.deadline || '9999') ? 1 : 0);
  log(`Done: ${results.length} universities · ${searches} new web searches${cached ? ' · ' + cached + ' from cache' : ''}`);
  return {results, searches, cached, stats: {asked: count, found: results.length, skipped: skippedR, unchecked: failed}};
}

/* ---------------- offline mock (AI_MOCK=1) ---------------- */
function mockGroq(messages) {
  const u = messages[messages.length - 1].content;
  if (/Rewrite the CV sections/.test(u)) return {summary: 'Software developer applying for MSc study.', experience: 'Tech Lead — NextED (Aug 2025 – Present)\n• Led development', achievement: '• Built a pipeline', certs: '• Contest 2023', skills: 'Programming: Python, JavaScript', languages: 'Bengali (native), English (IELTS 7.0)', linkedin: '', notes: 'Made it concise'};
  if (/Suggest \d+ real universities/.test(u)) return {universities: [
    {name: 'University of Leeds', course: 'MSc Advanced Computer Science', domain: 'leeds.ac.uk', why: 'Strong CS, good fit for GPA'},
    {name: 'University of Sheffield', course: 'MSc Computer Science', domain: 'sheffield.ac.uk', why: 'Matching option'},
    {name: 'Restricted Test University', course: 'MSc CS', domain: 'rtu.ac.uk', why: 'should be removed'},
    {name: 'Coventry University', course: 'MSc Computer Science', domain: 'coventry.ac.uk', why: 'Safe choice'}]};
  const name = (u.match(/University: (.*)/) || [])[1] || 'X';
  const has = /\[1\]/.test(u);
  return {university: name, course: 'MSc Computer Science', course_url: has ? 'https://' + name.split(' ').pop().toLowerCase() + '.ac.uk/msc-cs' : '', intake: 'September 2027',
    deadline: name.includes('Leeds') ? '2027-06-30' : name.includes('Coventry') ? '2027-07-31' : '', deadline_note: name.includes('Sheffield') ? 'Not confirmed' : 'Apply by the stated date',
    tuition: name.includes('Coventry') ? '£17,500' : '£32,750', app_fee: 'Free', requirements: '2:1 or equivalent; IELTS 6.5 (no band below 6.0)',
    eligible: name.includes('Leeds') ? 'Maybe' : 'Yes', eligibility_reason: 'CGPA and IELTS meet or are close to the requirement', source_url: has ? 'https://example.ac.uk/fees' : ''};
}
function mockTavily(query) { return [{title: query.split(' ').slice(0, 3).join(' ') + ' - fees and deadlines', url: 'https://example.ac.uk/' + encodeURIComponent(query.slice(0, 20)), content: 'International students: apply by 30 June 2027. Tuition £32,750 per year. IELTS 6.5.'}]; }

/* ---------------- AI CV rewrite ---------------- */
const CV_FIELDS = ['summary', 'experience', 'achievement', 'certs', 'skills', 'languages', 'linkedin'];
async function improveCv(s, prompt, docsText) {
  if (!groqConfigured()) throw new Error('AI is not set up. Add GROQ_API_KEY to settings.env, then restart (Ctrl+C, npm run dev).');
  const q = s.q || {}, cv = s.cv || {}, e = s.english || {};
  const facts = {
    name: q.fullName || s.name, level_applying_for: s.level, target_course: q.targetCourse, target_country: q.targetCountry,
    education: (s.edu || []).filter(x => x.level || x.inst), english_test: e.test ? `${e.test} overall ${e.overall || '-'}${e.bands ? ' (L/R/W/S ' + e.bands + ')' : ''}` : '',
    jobs_and_experience: q.jobs, key_achievement: q.achievement, certifications_and_leadership: q.certs, thesis_or_project: q.thesis,
    favourite_subjects: q.favCourses, career_goal: [q.jobTitles, q.fiveYears].filter(Boolean).join(' | '), skills_gained_target: q.skillsGain
  };
  const docs = String(docsText || '').trim();
  const out = await groq([
    {role: 'system', content: 'You are an expert CV writer for university applications (UK/EU/Canada/Australia admissions). You write clear, professional British English. You NEVER invent facts: no new employers, dates, numbers, grades, awards or skills that are not in the data. Answer only with JSON.'},
    {role: 'user', content:
`Rewrite the CV sections below so they read well and look professional for a ${s.level || ''} application${q.targetCourse ? ' in ' + q.targetCourse : ''}.
Counsellor's instructions (follow them): ${String(prompt || 'Make it professional, clear and concise.').slice(0, 2000)}

Rules:
- Use only facts from CURRENT CV, STUDENT DATA${docs ? ' and UPLOADED DOCUMENTS' : ''}. If something is missing, leave it out — do not make it up.${docs ? '\n- The UPLOADED DOCUMENTS (e.g. an old CV, transcript, certificates, experience letters) are true facts about the student: use them to add or correct details.' : ''}
- summary: the Europass "About me" paragraph, 3-5 sentences in first person, specific to the target course, warm but professional.
- experience: one entry per role, most recent first, as "Job title — Organisation, City (MM/YYYY – MM/YYYY or Current)" on its own line, then 2-4 bullet lines starting with "• " and a strong verb. If the data has a proof/certificate link for that role, add a last line "Link: <url>". Keep real dates.
- achievement, certs: short bullet lines starting with "• ".
- skills: one group per line as "Group name: skill, skill, skill" (Europass style, e.g. "Communication: …", "Digital skills: …", "Programming languages: …", "Technologies: …"), only skills supported by the data.
- languages: e.g. "Bengali (native), English (IELTS 7.0)".
- linkedin: keep as is (empty if empty).
- Plain text only, no markdown symbols like ** or #.

CURRENT CV:
${JSON.stringify(Object.fromEntries(CV_FIELDS.map(k => [k, cv[k] || ''])), null, 1)}

STUDENT DATA:
${JSON.stringify(facts, null, 1).slice(0, 9000)}
${docs ? '\nUPLOADED DOCUMENTS:\n' + docs.slice(0, 7000) + '\n' : ''}
Return JSON with exactly these keys: {"summary":"","experience":"","achievement":"","certs":"","skills":"","languages":"","linkedin":"","notes":"one short line on what you changed"}`}
  ], {effort: 'medium', maxTokens: 5000});
  const res = {};
  for (const k of CV_FIELDS) res[k] = String(out[k] == null ? (cv[k] || '') : out[k]).replace(/\*\*/g, '').trim().slice(0, 4000);
  if (!res.linkedin && cv.linkedin) res.linkedin = cv.linkedin;
  return {cv: res, notes: String(out.notes || '').slice(0, 300)};
}

module.exports = {generate, configured, groqConfigured, improveCv, restrictedList};
