const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const inquirer = require('inquirer').default || require('inquirer');

const { loadProspects, updateProspect, sentToday, recordSend } = require('./state');
const { sendEmail } = require('./gmail');

function dailyLimit() {
  const v = parseInt(process.env.DAILY_SEND_LIMIT || '40', 10);
  return Number.isFinite(v) && v > 0 ? v : 40;
}

function editInEditor(initial) {
  const editor = process.env.EDITOR || process.env.VISUAL || 'nano';
  const tmp = path.join(os.tmpdir(), `matterx-draft-${Date.now()}.txt`);
  fs.writeFileSync(tmp, initial);
  const res = spawnSync(editor, [tmp], { stdio: 'inherit' });
  if (res.status !== 0) {
    console.warn(`editor exited with ${res.status}; keeping original`);
    fs.unlinkSync(tmp);
    return initial;
  }
  const edited = fs.readFileSync(tmp, 'utf8');
  fs.unlinkSync(tmp);
  return edited;
}

function printDraft(p) {
  console.log('\n' + '━'.repeat(72));
  console.log(`To:      ${p.name} <${p.email}>`);
  console.log(`Company: ${p.company}`);
  console.log(`Title:   ${p.title}`);
  console.log(
    `Email confidence: ${p.email_confidence || 'unknown'}` +
      (p.email_pattern ? ` (pattern: ${p.email_pattern})` : ''),
  );
  console.log(`Subject: ${p.subject}`);
  console.log('─'.repeat(72));
  console.log(p.body_plaintext);
  console.log('━'.repeat(72));
}

async function reviewAll() {
  const queue = loadProspects().filter((p) => p.status === 'drafted');
  if (queue.length === 0) {
    console.log('No drafts to review.');
    return;
  }
  const limit = dailyLimit();
  console.log(
    `Reviewing ${queue.length} draft(s). Daily send limit: ${limit}. ` +
      `Sent today so far: ${sentToday()}.\n`,
  );

  for (const original of queue) {
    // Re-load each iteration so status changes stick.
    let p = loadProspects().find((x) => x.id === original.id);
    if (!p || p.status !== 'drafted') continue;

    if (sentToday() >= limit) {
      console.log(
        `\nDaily send limit (${limit}) reached. Stopping. Re-run tomorrow ` +
          'or raise DAILY_SEND_LIMIT in .env.',
      );
      return;
    }

    printDraft(p);
    const { action } = await inquirer.prompt([
      {
        type: 'expand',
        name: 'action',
        message: 'Action:',
        choices: [
          { key: 'a', name: 'Approve & send', value: 'approve' },
          { key: 'e', name: 'Edit body then re-prompt', value: 'edit' },
          { key: 's', name: 'Skip (leave as drafted)', value: 'skip' },
          { key: 'x', name: 'Skip forever (mark rejected)', value: 'reject' },
          { key: 'q', name: 'Quit review', value: 'quit' },
        ],
      },
    ]);

    if (action === 'quit') {
      console.log('Quitting.');
      return;
    }
    if (action === 'skip') continue;
    if (action === 'reject') {
      updateProspect(p.id, { status: 'rejected' });
      continue;
    }
    if (action === 'edit') {
      const edited = editInEditor(p.body_plaintext);
      updateProspect(p.id, { body_plaintext: edited });
      // Re-loop this prospect.
      queue.unshift(original);
      continue;
    }
    if (action === 'approve') {
      try {
        const res = await sendEmail({
          to: p.email,
          subject: p.subject,
          body: p.body_plaintext,
        });
        const count = recordSend();
        updateProspect(p.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          gmail_message_id: res.id,
        });
        console.log(
          `  SENT (gmail id ${res.id}). Today's count: ${count}/${limit}.`,
        );
      } catch (err) {
        console.error(`  SEND FAILED: ${err.message}`);
      }
    }
  }
  console.log('\nReview complete.');
}

module.exports = { reviewAll };
