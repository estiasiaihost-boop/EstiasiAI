# EstiasiAI

Add your daily tasks, see where your time goes. A short quiz at first login learns who you are and what you are working toward.

- **Login:** Firebase (Google or email and password). The server checks login tokens itself with Node's crypto, so it needs no Firebase secret.
- **Data:** MongoDB (users, tasks, sponsored posts). Every task query is filtered by the logged-in user.
- **AI (OpenAI, key stays on the server):** classifies the goal, writes follow-up questions, and picks a category for each task. If OpenAI fails, keyword rules take over, so nothing breaks.
- **Four graphs (computed by code, never by the AI):** tasks completed per day, time by category, completion %, streak.
- **Sponsored posts:** shown only to people they target (country, situation, goal domain). Text is always shown as plain text.
- **Focus timer:** 25 minutes.

Rules: a task still pending after its day counts as missed. Completion % = done / (done + missed). Time by category = estimated minutes of finished tasks. Streak = days in a row with at least one finished task (today is not a break until it is over).

## Run it

Needs Node 20+.

```bash
# Try everything locally, no keys, no database (data is lost on restart)
npm run demo            # http://127.0.0.1:3000  (test login: any name)

# Real setup
npm install             # installs the MongoDB driver (the only dependency)
cp .env.example .env    # fill in MongoDB, Firebase, OpenAI, ADMIN_TOKEN
node --env-file=.env src/server.js

npm test
```

Firebase console: Authentication > Sign-in method > enable Google and Email/Password, and add your site's domain under Authentication > Settings > Authorized domains.

## Add a sponsored post

```bash
curl -X POST http://localhost:3000/api/admin/posts \
  -H "Content-Type: application/json" -H "x-admin-token: YOUR_ADMIN_TOKEN" \
  -d '{"title":"IT course","description":"Learn IT basics","sponsorName":"Acme","contactLink":"https://example.com",
       "target":{"countries":["Sri Lanka"],"situations":["working"],"domains":["career"]}}'
```
Leave a target list empty to match everyone.

## Not done yet
- Coaching suggestions (planned for after v1)
- Real OpenAI and real Firebase/MongoDB runs: tested here only against fakes (fake OpenAI, fake Google keys, in-memory database)
- Exam and stream level post targeting (domain level works)
