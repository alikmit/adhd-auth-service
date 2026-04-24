const Anthropic = require('@anthropic-ai/sdk');
const { loadProspects, updateProspect } = require('./state');

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';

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

async function findEmailForProspect(client, prospect) {
  const systemText =
    'You infer likely professional emails for people using ONLY public ' +
    'evidence: the company\'s public email pattern (seen on press pages, ' +
    'github commit history, academic papers, conference speaker listings, ' +
    'SEC filings, job posts). Never make up specific emails — you infer ' +
    'from the observed corporate pattern applied to the person\'s name.\n\n' +
    'Output format: ONLY a JSON object in a ```json fenced block with:\n' +
    '- email: string or null (your single best guess; null if you cannot ' +
    'defensibly infer one)\n' +
    '- confidence: "high" | "medium" | "low" | "none"\n' +
    '- pattern: string describing the email pattern used (e.g. ' +
    '"first.last@company.com") or null\n' +
    '- source_note: 1 sentence on how you identified the pattern (what ' +
    'public source proved it) — or why you cannot infer one';

  const userText =
    `Person: ${prospect.name}\n` +
    `Title: ${prospect.title}\n` +
    `Company: ${prospect.company}\n` +
    `LinkedIn: ${prospect.linkedin_url || '(none)'}\n\n` +
    'Search the web for this company\'s public email pattern. Common ' +
    'signals: press contacts, github.com author emails on the company ' +
    'org, conference speaker emails, academic paper footers, SEC filings. ' +
    'Then apply that pattern to the person\'s name. If you cannot find ' +
    'a clearly established pattern, return email=null with confidence ' +
    '"none" — do NOT guess.';

  const messages = [{ role: 'user', content: userText }];
  let response;
  for (let i = 0; i < 5; i++) {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 3000,
      system: systemText,
      tools: [{ type: 'web_search_20260209', name: 'web_search' }],
      messages,
    });
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock) return null;
  try {
    return extractJsonObject(textBlock.text);
  } catch (err) {
    console.warn(`  parse error: ${err.message}`);
    return null;
  }
}

async function findEmails() {
  const client = new Anthropic();
  const needs = loadProspects().filter(
    (p) => p.status === 'researched' && !p.email,
  );
  console.log(`Finding emails for ${needs.length} prospect(s) with ${MODEL}...\n`);

  for (const prospect of needs) {
    console.log(`→ ${prospect.name} (${prospect.company})`);
    try {
      const result = await findEmailForProspect(client, prospect);
      if (!result || !result.email || result.confidence === 'none') {
        console.log('  no email inferred');
        updateProspect(prospect.id, {
          email_confidence: 'none',
          email_source_note: result ? result.source_note : 'no result',
        });
        continue;
      }
      console.log(
        `  ${result.email} [${result.confidence}] — pattern: ${result.pattern}`,
      );
      updateProspect(prospect.id, {
        email: result.email,
        email_confidence: result.confidence,
        email_pattern: result.pattern || null,
        email_source_note: result.source_note || '',
        status: 'email-found',
      });
    } catch (err) {
      console.error(`  ERROR: ${err.message}`);
    }
  }
  console.log('\nDone.');
}

module.exports = { findEmails };
