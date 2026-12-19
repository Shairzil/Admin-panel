// Runs before "npm run dev" / "npm start": installs missing packages automatically.
'use strict';
const {execSync} = require('child_process');
const need = ['pg', 'pdfjs-dist/legacy/build/pdf.js'];
const missing = need.filter(m => { try { require.resolve(m, {paths: [__dirname]}); return false; } catch (e) { return true; } });
if (missing.length) {
  console.log('\n  Installing missing packages (' + missing.map(m => m.split('/')[0]).join(', ') + ') — first time only…\n');
  execSync('npm install --no-audit --no-fund', {cwd: __dirname, stdio: 'inherit'});
}
