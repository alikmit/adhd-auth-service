#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { loadProspects, statusCounts, sentToday } = require('./state');

function printUsage() {
  console.log(
    'Usage: npm run <command>\n' +
      '  research        Find named contacts at each company in config/companies.txt\n' +
      '  find-emails     Infer likely emails for researched prospects\n' +
      '  draft           Generate personalized emails grounded in config/pitch.md\n' +
      '  review          Interactive approve/edit/skip/send loop\n' +
      '  list            Show prospects grouped by status\n',
  );
}

function listProspects() {
  const all = loadProspects();
  const counts = statusCounts();
  console.log(`Total: ${all.length} prospect(s). Sent today: ${sentToday()}.\n`);
  const order = ['researched', 'email-found', 'drafted', 'sent', 'rejected'];
  for (const status of order) {
    const group = all.filter((p) => p.status === status);
    if (group.length === 0) continue;
    console.log(`[${status}] — ${group.length}`);
    for (const p of group) {
      const email = p.email ? ` <${p.email}>` : '';
      const conf = p.email_confidence ? ` (${p.email_confidence})` : '';
      console.log(`  ${p.company.padEnd(22)} ${p.name} — ${p.title}${email}${conf}`);
    }
    console.log('');
  }
  // Any other statuses we didn't explicitly enumerate
  for (const status of Object.keys(counts)) {
    if (order.includes(status)) continue;
    console.log(`[${status}] — ${counts[status]}`);
  }
}

async function main() {
  const cmd = process.argv[2];
  if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') {
    printUsage();
    return;
  }

  if (cmd === 'list') {
    listProspects();
    return;
  }

  // Commands that hit the Anthropic API need the key.
  const anthropicCmds = ['research', 'find-emails', 'draft'];
  if (anthropicCmds.includes(cmd) && !process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  switch (cmd) {
    case 'research': {
      const { researchAll } = require('./research');
      await researchAll();
      break;
    }
    case 'find-emails': {
      const { findEmails } = require('./email-finder');
      await findEmails();
      break;
    }
    case 'draft': {
      const { draftAll } = require('./drafter');
      await draftAll();
      break;
    }
    case 'review': {
      if (!process.env.GMAIL_SENDER) {
        console.error('GMAIL_SENDER not set in .env.');
        process.exit(1);
      }
      const { reviewAll } = require('./review-cli');
      await reviewAll();
      break;
    }
    default:
      console.error(`Unknown command: ${cmd}`);
      printUsage();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
