// Reads a filled "Student Profile Questionnaire" PDF (NextED template) and returns the answers
// in the same shape as the app's questionnaire: {q, edu, companies, family, checks, english}.
'use strict';

let pdfjs = null;
function lib() {
  if (pdfjs) return pdfjs;
  const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {};   // pdfjs prints canvas warnings we don't need
  try { pdfjs = require('pdfjs-dist/legacy/build/pdf.js'); } finally { console.warn = w; console.log = l; }
  return pdfjs;
}

// every fixed text of the questionnaire template, in document order
const TEMPLATE = ["STUDENT PROFILE QUESTIONNAIRE", "For all applicants: Foundation, Bachelor's, Master's, MBA and PhD", "Please answer every question in your own words. Write as much detail as you can: names, dates, numbers, and small stories are all useful. There are no wrong answers here. Your counsellor will use your answers to write your Statement of Purpose or motivation letter, and many of these questions are the same ones a visa officer may ask you at interview. The more real detail you give us, the stronger your letter will be. If a question does not apply to you, write \"Not applicable\" instead of leaving it blank. You may attach extra pages if you need more space.", "1. Personal Details", "Full Name (as per passport)", "Date of Birth", "Phone Number", "Email Address", "Present Address", "Passport Number", "Target Country", "Target Intake (e.g. Fall 2027)", "Target University", "Target Course / Programme", "2. Complete Education History", "List every qualification from SSC onwards. Do not leave anything out, including any course you started but did not finish. Admissions offices and visa officers cross-check this against your certificates.", "Level (SSC / HSC / Diploma / Bachelor's / Master's)", "Institution & Board/University", "Subject / Major", "Years (from - to)", "Result (GPA / CGPA / %)", "After completing your last qualification, why did you decide to study further instead of stopping there or working full time?", "Have you ever withdrawn from, dropped out of, failed, or been required to repeat any course, semester, year, or examination? If yes, state which one, when, what happened, and what you did afterwards to recover. If no, write \"No.\"", "Be completely honest. Hiding this causes visa refusals later. A recovered setback explained well is not a problem.", "Name 2 or 3 courses or subjects you enjoyed most or did best in, and briefly say why.", "Did you complete a thesis, final year project, capstone, or major assignment? Describe what it was about, what you personally did, and what the result or finding was. If not applicable, write \"Not applicable.\"", "3. Work, Internship or Research Experience", "List your jobs, internships, research assistantships, or volunteering, most recent first. Include: job title, organization name, dates (month/year to month/year), and your main responsibilities.", "Describe ONE specific achievement, project, or problem you solved at work or during an internship. Use real numbers or outcomes if you can (team size, budget, users, percentage improvement, awards).", "4. Certifications, Publications, Awards and Activities", "List any certifications, training courses, published papers or articles, conference presentations, competition wins, or leadership roles (clubs, committees, student organizations). Include names and dates.", "5. Study or Work Gaps", "Were there any gaps of 6 months or more between your studies or jobs? If yes, list the dates and honestly explain what you were doing during that time (preparing for exams, working to support family, health reasons, job searching, caring for a family member, running a business). If no gaps, write \"No gaps.\"", "Be honest here. We use this to prepare you for interview questions, not to judge you.", "6. Why Study Abroad Rather Than in Bangladesh", "This section is one of the most important for both admission and visa. Answer in your own words based on your own research, not on what you have heard from others.", "Is your chosen subject available in Bangladesh? If yes, at which universities, and why are you choosing not to study it here? If it is not available or only partly available, explain what is missing.", "Compare studying this subject in Bangladesh versus your chosen country. Cover as many of these as you can: teaching approach (theory-based versus practical and lab-based), course duration, admission requirements, total cost, quality of teaching and facilities, and how employers value the degree.", "What limitations have you personally seen or experienced in the Bangladeshi education system in your field?", "7. Why This Country", "Why have you chosen this country over other popular destinations (for example Canada, Australia, UK, USA, Germany)? Name at least two other countries you considered and explain what made you choose this one instead.", "What do you know about studying and living in this country? Consider: the education system and its international reputation, post-study work rules, safety and support for international students, climate and how you will adapt to it, cost of living, and the local job market in your field.", "How exactly did you research all of this? Name the specific sources you used: official government or immigration websites, university websites, education fairs, ranking sites, people you spoke to (and their relationship to you), webinars, or your counsellor.", "Visa officers ask this directly. Give real names of websites and real names of people where possible.", "8. Why This University", "What is the university's world ranking and/or ranking within that country? If it is not in world rankings, explain how it compares to Bangladeshi universities in facilities, recognition, or industry links.", "Where is the university located (city and region), and why does that location suit you? Consider industry presence, cost of living, transport, and student community.", "What specific facilities attracted you? For example: laboratories, libraries, research centres, career services, student support, campus technology, or industry partnerships.", "What is this university known for, and which of its programmes are most reputed? Did you consider other universities in the same country? Name them and explain why you preferred this one.", "9. Why This Course or Programme", "How does this course connect to your previous education and work experience? If the subject is different from your background, explain clearly why you are changing direction and what you bring to it.", "What modules, subjects, or specializations does this course actually contain? List the ones you found on the university website and say why each one interests you.", "How long is the programme, and how does that duration compare with a similar programme in Bangladesh or in other countries you considered?", "Is the programme professionally accredited or recognised by any body? If yes, name it and explain what benefit that gives you in the job market.", "Does the programme include internships, placements, co-op, industry projects, or a thesis? Describe what is offered and how you plan to use it.", "How is your subject growing in Bangladesh compared to globally? What is the demand, market value, and future prospect of this field in each?", "10. Career Plan After Graduation", "This section needs real research. Take the time to look up actual companies and actual salary figures before answering.", "What specific job titles or roles will you be eligible for immediately after graduating? List 2 or 3.", "List the actual companies or organizations you intend to approach, and the salary currently offered for that role. Include both Bangladeshi and international employers.", "Use LinkedIn, company career pages, Glassdoor, BDJobs, or national salary surveys. Write the currency clearly.", "Company / Organization", "Country", "Target Role / Position", "Current salary offered for that role", "Source of this information", "Based on your research, how does the salary and career progression for this role compare between Bangladesh and abroad, and between someone with this foreign qualification and someone without it?", "What specific skills or knowledge will you gain from this course that you cannot gain from your current qualifications, and how will each one help your career?", "Where do you see yourself in 5 to 10 years, and what role do you want to play in your field in Bangladesh?", "11. Living Arrangements in Your Chosen Country", "Where do you plan to live? State whether it is university halls, private shared accommodation, homestay, or with a relative, and give the approximate monthly rent you have researched.", "What is your estimated monthly budget for rent, food, transport, insurance, and other living costs? How did you arrive at these figures?", "How will you travel to campus, and how will you manage in the first few weeks after arrival (airport pickup, opening a bank account, registering with the university, buying warm clothing if needed)?", "12. Financial Condition and Funding", "Who is funding your studies and living costs? State the sponsor's name, their relationship to you, their occupation, and their annual income.", "What is the source of the funds? For example: family savings, sale of land or property, business income, agricultural income, rental income, education loan, or provident fund. Give details for each source.", "What assets does your family hold (land, property, business, deposits, vehicles)? Approximate values are fine.", "Have you already arranged bank statements, solvency certificates, or a loan sanction letter? State what is ready and what is still pending.", "13. Scholarships", "Have you applied for, been offered, or been awarded any scholarship, tuition waiver, assistantship, or funding for this programme? Give the name, the amount or percentage, and the current status. If none, write \"None.\"", "14. Family and Ties to Bangladesh", "Visa officers assess whether you have strong reasons to return home after your studies. Please complete this carefully.", "Relationship (father / mother / sibling / spouse / child)", "Age", "Occupation & Employer", "City / District where they live", "What responsibilities do you have towards your family, now and in the future? For example: supporting parents, contributing to household income, a family business you are expected to run, or care for a dependent.", "What do you own or hold in Bangladesh that ties you here? For example: property, land, a business, a job you can return to, an employer holding your position, or professional registration.", "What are your specific reasons for returning to Bangladesh after completing your studies? Explain the career and family reasons that make returning the natural choice for you.", "15. Visa and Immigration History", "I have travelled outside Bangladesh before", "I have applied for a visa of any type before (student, visit, work, residence, immigration)", "I have had a visa application refused or withdrawn by any country", "I have overstayed a visa or been refused entry at any border", "I have family members currently living, studying, or working abroad", "I have taken IELTS, PTE, TOEFL or Duolingo", "If you ticked any box above, give full details: which country, visa category, application date, the outcome, and the exact reason given for any refusal. For tests, give the date and your scores including each band. For family abroad, state their relationship to you, their country, and their status there.", "Never hide a previous refusal. It is recorded and will be found. Disclosed and explained is always safer than discovered.", "16. Anything Else We Should Know", "Is there anything else about your background, challenges you have overcome, health matters that may affect your studies, or your motivation that you want included in your letter?", "Thank you. Please return this completed form to your NextED counsellor along with copies of your academic certificates, transcripts, passport, and English test result."];

// questions: [app field, start of the Word-template question, the app's own (short) question label]
const QUESTIONS = [
  ['whyStudy', 'After completing your last', 'After completing your last qualification, why did you decide to study further instead of stopping or working full time?'],
  ['setbacks', 'Have you ever withdrawn', 'Have you ever withdrawn, dropped out, failed, or repeated any course, semester, year or exam? If yes: which, when, what happened, how you recovered.'],
  ['favCourses', 'Name 2 or 3 courses', '2–3 courses or subjects you enjoyed most or did best in, and why.'],
  ['thesis', 'Did you complete a thesis', 'Thesis, final year project, capstone or major assignment — topic, what you did, result.'],
  ['jobs', 'List your jobs', 'Jobs, internships, research assistantships, volunteering (most recent first): title, organization, dates, responsibilities.'],
  ['achievement', 'Describe ONE', 'ONE specific achievement / project / problem you solved — with numbers or outcomes.'],
  ['certs', 'List any certifications', 'Certifications, training, publications, conference presentations, competition wins, leadership roles (names & dates).'],
  ['gaps', 'Were there any gaps', 'Any gaps of 6 months or more? Dates and what you were doing.'],
  ['bdAvailable', 'Is your chosen subject', 'Is your chosen subject available in Bangladesh? Where, and why not study it here?'],
  ['bdCompare', 'Compare studying', 'Compare Bangladesh vs your chosen country: teaching approach, duration, admission, cost, quality, employer value.'],
  ['bdLimits', 'What limitations', 'Limitations you have seen in the Bangladeshi education system in your field.'],
  ['whyCountry', 'Why have you chosen', 'Why this country over others (Canada, Australia, UK, USA, Germany…)? Name 2 others you considered.'],
  ['knowCountry', 'What do you know about studying', 'What you know about studying & living there: system, post-study work, safety, climate, cost of living, job market.'],
  ['research', 'How exactly did you research', 'How exactly did you research this? Specific websites, fairs, people (and relationship), webinars.'],
  ['uniRank', "What is the university's", 'University world / national ranking (or how it compares to BD universities).'],
  ['uniLocation', 'Where is the university', 'City & region, and why that location suits you.'],
  ['uniFacilities', 'What specific facilities', 'Specific facilities that attracted you.'],
  ['uniKnown', 'What is this university known', 'What the university is known for; other universities considered and why this one.'],
  ['courseLink', 'How does this course connect', 'How the course connects to your previous education/work (explain any change of direction).'],
  ['modules', 'What modules', 'Modules / specializations from the university website and why each interests you.'],
  ['duration', 'How long is the programme', 'Programme length vs similar programmes in Bangladesh / other countries.'],
  ['accredit', 'Is the programme professionally', 'Professional accreditation or recognition, and its job-market benefit.'],
  ['placement', 'Does the programme include', 'Internships, placements, co-op, industry projects or thesis offered — how you will use them.'],
  ['fieldGrowth', 'How is your subject growing', 'How is your subject growing in Bangladesh vs globally? Demand, market value, prospects.'],
  ['jobTitles', 'What specific job titles', '2–3 job titles you will be eligible for right after graduating.'],
  ['salaryCompare', 'Based on your research', 'Salary & progression: Bangladesh vs abroad, with vs without this foreign qualification.'],
  ['skillsGain', 'What specific skills', 'Specific skills you will gain that you cannot gain from current qualifications.'],
  ['fiveYears', 'Where do you see yourself', 'Where you see yourself in 5–10 years, and your role in your field in Bangladesh.'],
  ['accommodation', 'Where do you plan to live', 'Where you plan to live (halls / shared / homestay / relative) and researched monthly rent.'],
  ['monthlyBudget', 'What is your estimated monthly', 'Estimated monthly budget (rent, food, transport, insurance, other) and how you calculated it.'],
  ['arrival', 'How will you travel', 'Travel to campus and first weeks plan (pickup, bank account, registration, warm clothing).'],
  ['sponsor', 'Who is funding', 'Who is funding? Sponsor name, relationship, occupation, annual income.'],
  ['fundSource', 'What is the source of the funds', 'Source of funds: savings, land sale, business, agriculture, rental, loan, provident fund — details.'],
  ['assets', 'What assets does', 'Family assets (land, property, business, deposits, vehicles) with approximate values.'],
  ['bankDocs', 'Have you already arranged', 'Bank statement / solvency / loan sanction — what is ready, what is pending.'],
  ['scholarship', 'Have you applied for, been offered', 'Scholarship / waiver / assistantship applied or awarded — name, amount, status.'],
  ['responsibilities', 'What responsibilities', 'Responsibilities towards your family now and in the future.'],
  ['ownBD', 'What do you own or hold', 'What you own or hold in Bangladesh (property, business, job to return to, registration).'],
  ['returnReasons', 'What are your specific reasons', 'Specific career and family reasons for returning after your studies.'],
  ['historyDetails', 'If you ticked any box', 'Details for any ticked box: country, visa category, date, outcome, refusal reason; test date & band scores; family abroad.'],
  ['anythingElse', 'Is there anything else', 'Anything else — background, challenges overcome, health matters, motivation — to include in your letter?']
];
const PERSONAL = [
  ['fullName', ['Full Name (as per passport)', 'Full name']], ['dob', ['Date of Birth']], ['phone', ['Phone Number', 'Phone']], ['email', ['Email Address', 'Email']],
  ['address', ['Present Address']], ['passport', ['Passport Number']], ['targetCountry', ['Target Country']], ['intake', ['Target Intake (e.g. Fall 2027)', 'Target Intake']],
  ['targetUni', ['Target University']], ['targetCourse', ['Target Course / Programme', 'Target Course']]
];
const TABLES = [
  {key: 'edu', cols: [['level', ['Level']], ['inst', ['Institution']], ['subject', ['Subject']], ['years', ['Years', 'Year']], ['result', ['Result']]]},
  {key: 'companies', cols: [['company', ['Company']], ['country', ['Country']], ['role', ['Target role', 'Role']], ['salary', ['Current salary', 'Salary']], ['source', ['Source']]]},
  {key: 'family', cols: [['rel', ['Relationship', 'Relation']], ['age', ['Age']], ['occ', ['Occupation']], ['city', ['City', 'District']]]}
];
const CHECKS = [
  ['travelled', ['I have travelled outside', 'Travelled outside Bangladesh']], ['visaBefore', ['I have applied for a visa', 'Applied for any visa']],
  ['refused', ['I have had a visa application refused', 'Had a visa refused']], ['overstay', ['I have overstayed', 'Overstayed a visa']],
  ['familyAbroad', ['I have family members currently', 'Family members living']], ['englishTest', ['I have taken IELTS', 'Taken IELTS']]
];
const HEADINGS = [
  'A. Academic Background', 'B. Work Experience & Achievements', 'C. Why This Subject', 'D. Why This Country', 'E. Why This University', 'F. Why This Course',
  'G. Career Plan', 'H. Living Plan', 'I. Finance', 'J. Ties to Bangladesh', 'K. Travel & Test History', 'Personal details', 'Target companies & current salaries',
  'Family members in Bangladesh', 'Education (SSC onwards', 'STUDENT PROFILE QUESTIONNAIRE'
];
const APP_NOTES = ['Be honest — hiding this causes visa refusals.', 'Used to prepare interview answers, not to judge.', 'Never hide a previous refusal.', 'LinkedIn, Glassdoor, BDJobs — write currency clearly'];
const TICK = /[☒☑✓✔✗✘■●◼]|\[\s*[xX✓]\s*\]|(^|\s)[xX](\s|$)/;
// NFKC turns ligatures (ﬁ ﬂ), full-width letters etc. into plain letters; also fix common lookalikes
const clean = s => String(s || '').normalize('NFKC').replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '').replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2010-\u2015]/g, '-');
// Some PDFs drop ligature letters (offi-cers -> "ofcers"), others keep them. To compare safely we remove
// ffi/ffl, then fi/fl/ff, then any single f — the same way for the template and for the PDF text.
function squash(chars, map) {
  const out = [], m = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === 'f') {
      if (chars[i + 1] === 'f' && /[il]/.test(chars[i + 2] || '')) { i += 2; continue; }
      if (/[fil]/.test(chars[i + 1] || '')) { i += 1; continue; }
      continue;
    }
    out.push(chars[i]); if (map) m.push(map[i]);
  }
  return {s: out.join(''), map: m};
}
const norm = s => squash([...clean(s).toLowerCase().replace(/[^a-z0-9]/g, '')]).s;
const isNumHeading = t => /^\d{1,2}\.\s/.test(t);
/* ---------- 1. read text with positions ---------- */
async function readLines(buf) {
  const doc = await lib().getDocument({data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0}).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({scale: 1});
    const tc = await page.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({
      str: clean(i.str), x: i.transform[4], top: vp.height - i.transform[5], w: i.width || 0, h: Math.abs(i.transform[3]) || 10
    })).sort((a, b) => a.top - b.top || a.x - b.x);
    let cur = null;
    for (const it of items) {
      if (cur && Math.abs(it.top - cur.top) <= Math.max(2.5, it.h * 0.35)) cur.items.push(it);
      else { cur = {page: p, top: it.top, items: [it]}; lines.push(cur); }
    }
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    let t = '';
    l.items.forEach((it, i) => {
      if (i) { const prev = l.items[i - 1]; const gap = it.x - (prev.x + prev.w); if (gap > 1.5 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' '; }
      it.at = t.length; t += it.str;
    });
    l.text = t.replace(/\s+/g, ' ').trim(); l.n = norm(l.text);
  }
  await doc.destroy();
  return lines.filter(l => l.text);
}

/* ---------- 2. helpers ---------- */
function lineNorm(l) {                       // normalised line text + map back to line.text positions
  if (l._nm) return l._nm;
  const ch = [], mp = [];
  for (let i = 0; i < l.text.length; i++) { const c = l.text[i].toLowerCase(); if (/[a-z0-9]/.test(c)) { ch.push(c); mp.push(i); } }
  const sq = squash(ch, mp); return (l._nm = {n: sq.s, map: sq.map});
}
function itemAtChar(l, ci) { let r = l.items[0]; for (const it of l.items) if (it.at <= ci) r = it; return r; }
function linearText(lines) {
  let T = '', starts = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], nx = lines[i + 1];
    starts.push(T.length); T += l.text;
    const frag = l.items.length === 1 && l.text.length <= 6 && /[A-Za-z]$/.test(l.text) && l.items[0].x > 300 && nx && /^[a-z]/.test(nx.text);
    T += frag ? '' : '\n';
  }
  const N = [], map = [];
  for (let i = 0; i < T.length; i++) { const c = T[i].toLowerCase(); if (/[a-z0-9]/.test(c)) { N.push(c); map.push(i); } }
  const sq = squash(N, map);
  return {T, N: sq.s, map: sq.map, starts};
}
const lineOf = (L, ti) => { let lo = 0, hi = L.starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (L.starts[m] <= ti) lo = m; else hi = m - 1; } return lo; };

/* ---------- 3. page headers / footers and notes ---------- */
function noiseLines(lines) {
  const key = l => norm(l.text.replace(/\d+/g, ''));
  const pages = new Map();
  lines.forEach(l => { const k = key(l); if (k.length >= 8) { if (!pages.has(k)) pages.set(k, new Set()); pages.get(k).add(l.page); } });
  const nNotes = APP_NOTES.map(norm);
  return lines.map(l => {
    const k = key(l);
    if (/^(page\s*)?\d{1,3}(\s*(of|\/)\s*\d{1,3})?$/i.test(l.text.trim())) return true;   // page number (not a year like 2017)
    if (k.length >= 8 && pages.get(k).size >= 2 && l.text.length < 140 && /page|\||questionnaire|confidential|sample|test data/i.test(l.text)) return true;
    if (nNotes.some(n => l.n === n || (l.n.length >= 15 && n.startsWith(l.n)))) return true;
    return false;
  });
}
function softRanges(L) {                     // long notes of the Word template (removed from answers)
  const out = [];
  const isQ = t => QUESTIONS.some(q => t.startsWith(q[1])) || CHECKS.some(c => t.startsWith(c[1][0])) || PERSONAL.some(p => p[1].includes(t)) || isNumHeading(t);
  for (const t of TEMPLATE) {
    if (isQ(t)) continue;
    const n = norm(t); if (n.length < 25) continue;
    const head = n.slice(0, 30); let from = 0, i;
    while ((i = L.N.indexOf(head, from)) !== -1) {
      let e = i + n.length; if (L.N.slice(i, e) !== n) { const tail = n.slice(-20), j = L.N.indexOf(tail, i + head.length); e = j !== -1 && j - i < n.length * 1.4 + 40 ? j + tail.length : i + head.length; }
      out.push([L.map[i], L.map[Math.min(e, L.N.length) - 1] + 1]); from = i + head.length;
    }
  }
  return out;
}

/* ---------- 4. find the questions (a question always starts a line) ---------- */
function findQuestions(L, lines, noise) {
  const hits = [];
  for (const [key, wordStart, appLabel] of QUESTIONS) {
    const variants = [TEMPLATE.find(t => t.startsWith(wordStart)), appLabel].filter(Boolean).map(norm);
    let best = null;
    for (const n of variants) {
      const k = n.slice(0, 10); let from = 0, i;
      while ((i = L.N.indexOf(k, from)) !== -1) {
        from = i + 1;
        const ti = L.map[i], li = lineOf(L, ti);
        if (noise[li] || norm(L.T.slice(L.starts[li], ti).replace(/^[\s\d.)\-–•*#:]*(Q\d*[.):]?)?/, ''))) continue;   // must start the line
        let lcp = 0; while (lcp < n.length && L.N[i + lcp] === n[lcp]) lcp++;
        if (lcp < Math.min(n.length, 10)) continue;
        if (!best || lcp > best.lcp) best = {key, i, lcp, n};
      }
    }
    if (!best) continue;
    const sl = lineOf(L, L.map[best.i]);
    const start = L.starts[sl] + (L.T.slice(L.starts[sl]).match(/^\s*/)[0].length);   // whole line (incl. letters like the F of "Family")
    let endN = best.i + best.lcp;
    {
      const lEnd = lineOf(L, L.map[endN - 1]), lStart = lineOf(L, L.map[best.i]);
      if (lEnd > lStart && best.lcp < best.n.length) {
        const firstOnLast = L.map.findIndex((ti, k) => k >= best.i && lineOf(L, ti) === lEnd);
        if (endN - firstOnLast < 6) endN = firstOnLast;
      }
    }
    if (best.lcp < best.n.length && best.n.length > 40) {       // wording differs in the middle: find where the question ends
      const tail = best.n.slice(-20), j = L.N.indexOf(tail, endN);
      if (j !== -1 && j - endN <= (best.n.length - best.lcp) * 1.4 + 40) endN = j + tail.length;
    }
    let end = L.map[endN - 1] + 1;
    // the rest of the label's last line still belongs to the question if it is short enough (shortened / reworded label)
    const li = lineOf(L, end - 1), lineEnd = L.starts[li] + lines[li].text.length;
    const restN = norm(L.T.slice(end, lineEnd));
    if (restN.length && restN.length <= (best.n.length - best.lcp) + 25 && /[?.:)]\s*$/.test(lines[li].text)) end = lineEnd;
    hits.push({key, start, end, line: lineOf(L, start)});
  }
  // a question found inside another question's text is not real
  return hits.sort((a, b) => a.start - b.start).filter((h, k, arr) => !arr.some((o, j) => j !== k && o.start < h.start && o.end > h.start));
}
function headingLines(lines) {
  const hs = HEADINGS.map(norm);
  const nums = TEMPLATE.filter(isNumHeading).map(norm);
  return lines.map(l => (l.text.length < 90 && hs.some(h => l.n === h || l.n.startsWith(h))) || (l.text.length < 80 && nums.some(h => l.n === h || l.n.startsWith(h))));
}
function checkLines(lines) { return lines.map(l => CHECKS.some(([, vs]) => vs.some(v => l.n.includes(norm(v))))); }

/* ---------- 5. tables (read by column position) ---------- */
function colStarts(l, cols) {
  const {n, map} = lineNorm(l); let pos = 0; const xs = [];
  for (const [, alts] of cols) {
    let best = -1; for (const a of alts) { const j = n.indexOf(norm(a), pos); if (j !== -1 && (best === -1 || j < best)) best = j; }
    if (best === -1) return null;
    xs.push(itemAtChar(l, map[best]).x); pos = best + 1;
  }
  for (let i = 1; i < xs.length; i++) if (xs[i] <= xs[i - 1]) return null;
  return xs;
}
const colOf = (xs, x) => { let c = 0; xs.forEach((cx, i) => { if (x >= cx - 8) c = i; }); return c; };
function readTables(lines, stop, noise) {
  const out = {edu: [], companies: [], family: []}, headerLines = [];
  const headerWords = new Set(TEMPLATE.filter(t => t.length < 70).concat(TABLES.flatMap(t => t.cols.flatMap(c => c[1]))).join(' ').toLowerCase().split(/[^a-z0-9']+/).filter(Boolean)
    .concat(['level', 'institution', 'board', 'university', 'subject', 'major', 'years', 'from', 'to', 'result', 'gpa', 'cgpa', 'and', 'employer', 'district', 'target', 'role']));
  for (const tb of TABLES) {
    for (let i = 0; i < lines.length; i++) {
      const xs = colStarts(lines[i], tb.cols); if (!xs) continue;
      headerLines.push(i);
      let j = i + 1;
      while (j < lines.length && j - i < 4 && !stop[j] && lines[j].text.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean).every(w => headerWords.has(w))) j++;
      // collect the table's lines, then split them into rows where the vertical gap is bigger than a wrapped line
      const body = [];
      for (; j < lines.length; j++) {
        if (stop[j] || TABLES.some(t => colStarts(lines[j], t.cols))) break;
        if (noise[j]) continue;
        body.push(lines[j]);
      }
      const groups = [];
      body.forEach((l, k) => {
        const prev = body[k - 1], h = Math.max(...l.items.map(it => it.h), prev ? Math.max(...prev.items.map(it => it.h)) : 0);
        const firstCol = l.items.some(it => colOf(xs, it.x) === 0), gap = prev ? l.top - prev.top : 0;
        if (!prev || prev.page !== l.page || gap > h * 1.3 || (firstCol && gap > h * 1.05)) groups.push([l]); else groups[groups.length - 1].push(l);
      });
      const rows = groups.map(g => {
        const cells = tb.cols.map(() => '');
        g.flatMap(l => l.items).sort((a, b) => a.top - b.top || a.x - b.x).forEach(it => { const c = colOf(xs, it.x); cells[c] = (cells[c] ? cells[c] + ' ' : '') + it.str.trim(); });
        return cells;
      });
      for (const r of rows) {
        if (!r.some(v => v.replace(/[☐✕×\s]/g, ''))) continue;
        const o = {}; tb.cols.forEach(([k], c) => o[k] = r[c].replace(/\s+/g, ' ').replace(/(\d)\s*-\s+(\d)/g, '$1-$2').replace(/[✕×]\s*$/, '').trim()); out[tb.key].push(o);
      }
      i = j - 1;
    }
  }
  return {out, headerLines};
}

/* ---------- 6. personal details (label and value side by side, or value under the label) ---------- */
function readPersonal(lines, endLine, stop) {
  const tpl = new Set(TEMPLATE.map(norm));
  const isFixed = l => stop[lines.indexOf(l)] || tpl.has(l.n) || [...tpl].some(t => t.length > 30 && l.n.length > 20 && t.startsWith(l.n.slice(0, 30)));
  const res = {};
  const labelsIn = l => {
    const {n} = lineNorm(l), taken = [], found = [];
    for (const [key, vars] of PERSONAL) {
      for (const v of [...vars].sort((a, b) => b.length - a.length)) {
        const vn = norm(v), j = n.indexOf(vn);
        if (j !== -1 && !taken.some(([a, b]) => j < b && j + vn.length > a)) { taken.push([j, j + vn.length]); found.push({key, s: j, e: j + vn.length}); break; }
      }
    }
    return found.sort((a, b) => a.s - b.s);
  };
  for (let i = 0; i < endLine; i++) {
    const l = lines[i], found = labelsIn(l); if (!found.length) continue;
    const {n, map} = lineNorm(l);
    found.forEach((f, k) => {
      const a = map[f.e - 1] + 1, b = k + 1 < found.length ? map[found[k + 1].s] : l.text.length;
      let v = l.text.slice(a, b).replace(/^[\s:\-–)]+/, '').trim();
      if (!v) {                                            // value under the label (Word table)
        const x0 = itemAtChar(l, map[f.s]).x - 15, x1 = k + 1 < found.length ? itemAtChar(l, map[found[k + 1].s]).x - 10 : 1e9, vals = [];
        for (let j = i + 1; j < Math.min(endLine, i + 4); j++) {
          if (labelsIn(lines[j]).length || isFixed(lines[j])) break;
          const t = lines[j].items.filter(it => it.x >= x0 && it.x < x1).map(it => it.str).join(' ').trim(); if (t) vals.push(t);
        }
        v = vals.join(' ');
      }
      else {                                               // value wrapped onto the next line(s) of the same cell
        const x0 = itemAtChar(l, map[f.s]).x - 15, x1 = k + 1 < found.length ? itemAtChar(l, map[found[k + 1].s]).x - 10 : 1e9;
        for (let j = i + 1; j < Math.min(endLine, i + 3); j++) {
          if (labelsIn(lines[j]).length || isFixed(lines[j]) || lines[j].top - lines[j - 1].top > lines[j].items[0].h * 1.6) break;
          const t = lines[j].items.filter(it => it.x >= x0 && it.x < x1).map(it => it.str).join(' ').trim(); if (t) v += ' ' + t;
        }
      }
      v = v.replace(/\s+/g, ' ').trim();
      if (v && !/^(mm\/dd\/yyyy|e\.g\.)/i.test(v) && !res[f.key]) res[f.key] = v;
    });
  }
  return res;
}

/* ---------- 7. tick boxes (☒ before the label, or Yes / No after it) ---------- */
function readChecks(lines, stop) {
  const res = {}, text = {};
  for (const [key, vars] of CHECKS) {
    let li = -1, v;
    for (const vv of vars) { li = lines.findIndex(l => l.n.includes(norm(vv))); if (li !== -1) { v = vv; break; } }
    if (li === -1) continue;
    const l = lines[li], {n, map} = lineNorm(l), j = n.indexOf(norm(v));
    const before = l.text.slice(0, map[j]).replace(/☐/g, '');
    let after = l.text.slice(map[j]).replace(/^.*?(before|any border|by any country|abroad|duolingo|\))\b/i, '').replace(/^[\s:\-–)]+/, '').trim();
    if (!after && li + 1 < lines.length && !stop[li + 1]) after = lines[li + 1].text.trim();
    const yes = TICK.test(before) || /^(yes|y|✓|✔|☑|☒|true)\b/i.test(after) || /^[☒☑✓✔]/.test(after);
    res[key] = yes; text[key] = after;
  }
  return {res, text};
}
function readEnglish(text) {
  const t = String(text || ''); const e = {};
  const m = t.match(/\b(IELTS|PTE|TOEFL|Duolingo)\b/i); if (!m) return e;
  e.test = {ielts: 'IELTS', pte: 'PTE', toefl: 'TOEFL', duolingo: 'Duolingo'}[m[1].toLowerCase()];
  const ov = t.match(/overall\D{0,12}(\d{1,3}(?:\.\d)?)/i) || t.slice(m.index).match(/^\S+\D{0,15}?(\d{1,3}(?:\.\d)?)/);
  if (ov) e.overall = ov[1];
  const four = t.match(/L\s*\/\s*R\s*\/\s*W\s*\/\s*S\D{0,6}(\d{1,2}(?:\.\d)?)\D{1,4}(\d{1,2}(?:\.\d)?)\D{1,4}(\d{1,2}(?:\.\d)?)\D{1,4}(\d{1,2}(?:\.\d)?)/i);
  if (four) e.bands = four.slice(1, 5).join(' / ');
  else {
    const band = k => { const r = t.match(new RegExp('\\b' + k + '(?:istening|eading|riting|peaking)?\\s*[:\\-=]?\\s*(\\d{1,2}(?:\\.\\d)?)', 'i')); return r ? r[1] : ''; };
    const b = ['L', 'R', 'W', 'S'].map(band); if (b.some(Boolean)) e.bands = b.map(x => x || '-').join(' / ');
  }
  return e;
}

/* ---------- main ---------- */
async function readQuestionnairePdf(buf) {
  let lines;
  try { lines = await readLines(buf); } catch (e) { const er = new Error('Could not read this PDF (' + (e.message || e) + ')'); er.code = 400; throw er; }
  const chars = lines.reduce((n, l) => n + l.n.length, 0);
  if (chars < 200) { const er = new Error('This PDF has no readable text (it looks like a scan or a photo). Please fill the form by hand.'); er.code = 422; er.debugText = lines.map(l => l.text).join('\n'); throw er; }
  lines.forEach(l => { l.n = norm(l.text); });
  const noise = noiseLines(lines);
  const L = linearText(lines);
  const qs = findQuestions(L, lines, noise);
  if (qs.length < 4) {
    const er = new Error(`This PDF does not look like the NextED Student Profile Questionnaire (only ${qs.length} of ${QUESTIONS.length} questions were found in it).`);
    er.code = 422; er.debugText = L.T; throw er;
  }
  const heads = headingLines(lines), checks = checkLines(lines);
  const stop = lines.map((l, i) => heads[i] || checks[i] || qs.some(q => q.line === i));
  const {out: tables, headerLines} = readTables(lines, stop, noise);
  // personal block: everything before the first question / table / section heading after it
  const firstQ = Math.min(...qs.map(q => q.line), ...headerLines, lines.length);
  const q = readPersonal(lines, firstQ, stop);
  // long answers: from the end of a question to the next question, heading, table, or tick-box line
  const bounds = [...new Set([
    ...qs.map(x => x.start), ...headerLines.map(i => L.starts[i]),
    ...lines.map((l, i) => heads[i] || checks[i] ? L.starts[i] : -1).filter(x => x >= 0), L.T.length])].sort((a, b) => a - b);
  const soft = softRanges(L).concat(lines.map((l, i) => noise[i] ? [L.starts[i], L.starts[i] + l.text.length] : null).filter(Boolean)).sort((a, b) => a[0] - b[0]);
  for (const h of qs) {
    const stopAt = bounds.find(b => b >= h.end) ?? L.T.length;
    let txt = '', pos = h.end;
    for (const [a, b] of soft) { if (b <= pos || a >= stopAt) continue; if (a > pos) txt += L.T.slice(pos, a) + '\n'; pos = Math.max(pos, b); }
    if (pos < stopAt) txt += L.T.slice(pos, stopAt);
    txt = txt.replace(/[☐✕]/g, '').split('\n').map(s => s.trim()).filter(s => /[A-Za-z0-9\u0980-\u09FF]/.test(s)).join('\n').replace(/^[\s:.?!)"'”\-–]+/, '').trim();
    if (txt) q[h.key] = txt;
  }
  const ck = readChecks(lines, stop);
  const english = readEnglish([ck.text.englishTest, q.historyDetails].filter(Boolean).join('\n'));
  const filled = Object.keys(q).length + ['edu', 'companies', 'family'].filter(k => tables[k].length).length;
  return {q, edu: tables.edu, companies: tables.companies, family: tables.family, checks: ck.res, english, filled, total: PERSONAL.length + QUESTIONS.length + 3};
}

// plain text of any PDF (used for an uploaded CV)
async function pdfText(buf) { const lines = await readLines(buf); return lines.map(l => l.text).join('\n'); }

module.exports = {readQuestionnairePdf, pdfText};
