# NextED Application Desk

Counselling → Documents → Questionnaire → Profile → CV → Student Check → Shortlist → Applications

- **Admin team**: shob student, shob 8 ta step, Team & Backup.
- **Student**: nijer login diye shudhu nijer **Questionnaire** ar **Check your CV** dekhe.
- Data thake **PostgreSQL** e (`nexted_admins`, `nexted_students`, `nexted_sessions` table).
- Questionnaire: shuru te popup ashe. NextED questionnaire er filled PDF upload korle shob uttor nijei form e bose jay (por e thik kora jay), ar **Skip** dile hate fill korte hoy. Scan/photo PDF theke pora jay na.
- Documents step e PDF / JPG / PNG upload kora jay (max 15 MB). File gula `nexted_files` table e thake. Shudhu admin dekhte pare.

## VS Code theke chalano

1. VS Code → **File → Open Folder** → ei folder ta select korun.
2. **Terminal → New Terminal** khulun, tarpor ekta ekta kore likhun:

```bash
npm install          # prothombar ekbar
npm run db:setup     # prothombar ekbar: database check + table toiri
npm run dev          # server chalu + Chrome e app khule
```

3. Chrome e `http://localhost:3000` khulbe. Prothombar admin account banan.

Bondho korte: Terminal e **Ctrl + C**. Porer bar shudhu `npm run dev`.

## AI university shortlist (Groq + Tavily)

University Shortlist step e **✨ Generate shortlist with AI**: AI student er profile/CV + apnar instruction dekhe university bache, Tavily diye prottek university-r official website theke deadline, tuition, application fee, requirement ber kore, ar eligible kina bole. Deadline onujayi sajano list theke tick diye **Add to shortlist**.

1. Key banan: https://console.groq.com/keys ar https://app.tavily.com
2. `settings.env` e boshan: `GROQ_API_KEY=...` ar `TAVILY_API_KEY=...`
3. Restart: Ctrl+C → `npm run dev`

- Ek university-r search result 14 din database e (`nexted_uni_cache`) thake, tai abar search e Tavily credit lage na.
- Official page e na pele "Not confirmed" lekhe, AI anumane kichu boshay na.
- Je university kokhono suggest kora jabe na: `restricted-universities.txt` e ek line e ek ta naam (ba naame "restrict" ache emon CSV folder e rakhun).
- Credit: Tavily advanced search = 2 credit (free 1,000/mash); `TAVILY_DEPTH=basic` dile 1 credit.

## Database setting

`settings.env` file e (chaile `.env` o banate paren):

```
DATABASE_URL=postgresql://nexted:dev_password@localhost:5432/phd_platform
PORT=3000
```

`postgresql://USER:PASSWORD@HOST:PORT/DATABASE` — onno database use korte shudhu ei line bodlan, tarpor `npm run db:setup`.
Database na thakle `db:setup` nijei banate cheshta kore.

## Command gula

| Command | Ki kore |
|---|---|
| `npm run dev` | Server chalu kore Chrome khule |
| `npm start` | Shudhu server chalu (VPS e) |
| `npm run db:setup` | Connection check + table toiri |
| `npm run db:reset` | Database er **shob** table delete (age backup ney), tarpor Desk er table banay |

## Problem hole

- **PostgreSQL is not running** → Windows e `services.msc` → postgresql service **Start**.
- **Wrong PostgreSQL username or password** → `settings.env` e DATABASE_URL thik korun.
- **Port 3000 is already in use** → onno app bondho korun, ba `settings.env` e `PORT=3001`.
- **"pg" package is missing** → `npm install`.

## Backup

App er **Download backup** (.json) e uploaded PDF thake na. Puro backup (PDF shoho): `pg_dump -Fc -d "<DATABASE_URL>" -f desk-backup.dump`

## Purono browser-only version er data

Purono version e **Export** diye je `.json` file paoa jay, sheta **Team & Backup → Restore / import backup** diye ana jay.
Prottek student ke ekta username dey; tar page e **Reset password** diye login toiri korun.

## Online (VPS)

Folder upload korun → `settings.env` e VPS er DATABASE_URL din → `npm install` → `npm run db:setup` →
`pm2 start server.js --name nexted-desk`. Nginx + HTTPS (certbot) diye domain lagaben.
