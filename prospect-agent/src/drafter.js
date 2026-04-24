const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { loadProspects, updateProspect } = require('./state');

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';

function loadPitch() {
  const p = path.join(__dirname, '..', 'config', 'pitch.md');
  const pitch = fs.readFileSync(p, 'utf8');
  if (pitch.includes('TODO: Replace this entire file')) {
    throw new Error(
      'config/pitch.md still contains the TODO placeholder. ' +
        'Replace it with your real pitch paragraphs before drafting.',
    );
  }
  return pitch;
}

function extractJsonObject(text) {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('No JSON object found in model output');
  }
  return JSON.parse(raw.slice(start, end + 1));
}

function buildSystem(pitch) {
  return [
    {
      type: 'text',
      text:
        'You draft short, personalized cold outreach emails for MatterX, a ' +
        'thermal interface materials company. Emails are from a real ' +
        'human sender to a real named prospect.\n\n' +
        'Hard rules:\n' +
        '1. Every factual claim about MatterX (products, specs, positioning, ' +
        'differentiators) MUST be supported by the PITCH_SOURCE block below. ' +
        'Do NOT invent product specs, percentages, customers, case studies, ' +
        'or thermal conductivity numbers. If the pitch does not claim it, ' +
        'the email must not claim it.\n' +
        '2. Keep the email body under 150 words.\n' +
        '3. Open with one concrete, specific personalization hook drawn from ' +
        'the relevance_note the caller provides — not generic flattery.\n' +
        '4. Soft CTA: request a brief 15-minute intro call. Do not attach ' +
        'files, do not ask for internal documents.\n' +
        '5. Include the signature and unsubscribe line from PITCH_SOURCE ' +
        'verbatim as the last part of the body.\n' +
        '6. Write in plain text only (no markdown, no HTML).\n\n' +
        'Output format: ONLY a JSON object in a ```json fenced block with ' +
        'these fields:\n' +
        '- subject: string (under 60 characters, specific, not clickbait)\n' +
        '- body_plaintext: string (the full email body including signature ' +
        'and unsubscribe line, with \\n line breaks)\n\n' +
        'PITCH_SOURCE (source of truth — every claim must ground here):\n' +
        '---\n' +
        pitch +
        '\n---',
      cache_control: { type: 'ephemeral' },
    },
  ];
}

async function draftForProspect(client, systemBlocks, prospect) {
  const userText =
    `Draft a cold outreach email for this prospect:\n\n` +
    `Name: ${prospect.name}\n` +
    `Title: ${prospect.title}\n` +
    `Company: ${prospect.company}\n` +
    `Role category: ${prospect.role_category || 'unknown'}\n` +
    `Relevance note (use for personalization hook): ${prospect.relevance_note}\n\n` +
    'Write the email now. Respond with ONLY the JSON object.';

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 2000,
    system: systemBlocks,
    messages: [{ role: 'user', content: userText }],
  });

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock) throw new Error('no text block');
  return extractJsonObject(textBlock.text);
}

async function draftAll() {
  const client = new Anthropic();
  const pitch = loadPitch();
  const systemBlocks = buildSystem(pitch);

  const queue = loadProspects().filter(
    (p) => p.status === 'email-found' && p.email,
  );
  console.log(`Drafting ${queue.length} email(s) with ${MODEL}...\n`);

  for (const prospect of queue) {
    console.log(`→ ${prospect.name} <${prospect.email}>`);
    try {
      const draft = await draftForProspect(client, systemBlocks, prospect);
      if (!draft.subject || !draft.body_plaintext) {
        console.warn('  model returned incomplete draft; skipping');
        continue;
      }
      updateProspect(prospect.id, {
        subject: draft.subject,
        body_plaintext: draft.body_plaintext,
        status: 'drafted',
      });
      console.log(`  subject: ${draft.subject}`);
    } catch (err) {
      console.error(`  ERROR: ${err.message}`);
    }
  }
  console.log('\nDone.');
}

module.exports = { draftAll };
