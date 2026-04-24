# MatterX Prospect Agent

Finds prospects at hyperscalers and major AI/GPU buyers for MatterX thermal
interface materials, drafts personalized outreach grounded in your pitch,
and sends it from your Gmail with you approving each send.

## Setup

1. `npm install`
2. `cp .env.example .env` and fill in `ANTHROPIC_API_KEY`, `GMAIL_SENDER`,
   `SENDER_NAME`.
3. Paste your MatterX pitch paragraphs into `config/pitch.md` (replacing
   the `TODO` placeholder). Every email is grounded in this file — claims
   outside it will be refused by the drafter.
4. Create a Google Cloud project → enable Gmail API → create an OAuth 2.0
   Client ID of type **Desktop app** → download `credentials.json` into
   this directory.
5. On first send/draft the CLI opens a browser for consent; `token.json`
   is written alongside `credentials.json` (both gitignored).

## Pipeline

Four commands, run in order:

```
npm run research       # Find named contacts at each company in config/companies.txt
npm run find-emails    # Infer likely emails for contacts that have none
npm run draft          # Generate personalized emails grounded in pitch.md
npm run review         # Interactive CLI: approve / edit / skip each draft, then send
```

Utility:

```
npm run list           # Show all prospects grouped by status
```

## State

All prospect records live in `state/prospects.json` (gitignored). Each has:

```
{ company, name, title, linkedin_url?, source_url, relevance_note,
  email?, email_confidence?, email_source_note?,
  subject?, body_plaintext?,
  status, created_at, sent_at? }
```

Status transitions: `researched` → `email-found` → `drafted` → `sent`.

Dedupe: research skips (company, name) pairs that already exist.

## Safety

- `DAILY_SEND_LIMIT` (default 40) caps sends per calendar day — hit
  the limit and `review` halts with a clear message.
- Approval gate on every send. The Gmail scope is `gmail.send` only —
  the agent can't read your inbox.
- Drafter is instructed to include an unsubscribe line and the MatterX
  address (pulled from the footer of `pitch.md`). CAN-SPAM compliance
  is your responsibility; review drafts accordingly.

## Files

```
config/
  companies.txt   ~15 hyperscalers + AI/GPU buyers (edit freely)
  roles.json      Target role keywords
  pitch.md        YOUR pitch paragraphs + signature/footer
src/
  index.js        CLI entrypoint
  research.js     Claude + web search → named contacts
  email-finder.js Claude → email pattern inference
  drafter.js      Claude → personalized email draft
  gmail.js        OAuth2 + Gmail send
  review-cli.js   Interactive approval loop
  state.js        prospects.json I/O + dedupe
state/
  prospects.json  Created on first run (gitignored)
  send-log.json   Per-day send counts (gitignored)
```
