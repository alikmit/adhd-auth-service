const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');

const { addProspects, loadProspects } = require('./state');

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';

function loadCompanies() {
  const p = path.join(__dirname, '..', 'config', 'companies.txt');
  return fs
    .readFileSync(p, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

function loadRoles() {
  const p = path.join(__dirname, '..', 'config', 'roles.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function rolesPrompt(roles) {
  return Object.entries(roles)
    .map(
      ([key, v]) =>
        `- ${key}: ${v.description}\n  Keywords: ${v.keywords.join(', ')}`,
    )
    .join('\n');
}

function extractJsonArray(text) {
  // Prefer fenced ```json blocks; fall back to the first [...] span.
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('No JSON array found in model output');
  }
  return JSON.parse(raw.slice(start, end + 1));
}

async function researchCompany(client, company, roles) {
  const systemBlocks = [
    {
      type: 'text',
      text:
        'You are a sales prospect researcher for MatterX, a thermal interface ' +
        'materials company. Your job is to find named individuals at a given ' +
        'company whose role matches the target role categories. You use public ' +
        'web sources only (company site, press releases, conference talks, ' +
        'LinkedIn public pages, GitHub public commits, academic papers).\n\n' +
        'Target role categories:\n' +
        rolesPrompt(roles) +
        '\n\nHard rules:\n' +
        '1. NEVER fabricate a name. If you cannot find real named people from ' +
        'public sources, return an empty array [].\n' +
        '2. Every person must have a source_url citing where you found them.\n' +
        '3. The relevance_note must be 1-2 sentences of concrete, specific ' +
        'context (recent paper, product they work on, conference talk, team) — ' +
        'not generic filler.\n' +
        '4. Return 2-5 people per company if available, fewer if that is all ' +
        'you can verify.\n' +
        '5. Output ONLY a JSON array in a ```json fenced block. No prose ' +
        'before or after.',
      cache_control: { type: 'ephemeral' },
    },
  ];

  const userText =
    `Research the company: ${company}\n\n` +
    'Find 2-5 named contacts whose role matches one of the target categories. ' +
    'For each person, return an object with these fields:\n' +
    '- company: string (use the exact company name above)\n' +
    '- name: string (full name)\n' +
    '- title: string (their current title, as precise as you can verify)\n' +
    '- role_category: one of the category keys listed in the system prompt\n' +
    '- linkedin_url: string or null\n' +
    '- source_url: string (the public URL where you verified this person)\n' +
    '- relevance_note: string (1-2 sentences of concrete context)\n\n' +
    'Respond with ONLY a JSON array in a ```json fenced block.';

  const messages = [{ role: 'user', content: userText }];

  // Loop to handle `pause_turn` from server-side web_search tool.
  let response;
  for (let i = 0; i < 5; i++) {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: systemBlocks,
      tools: [{ type: 'web_search_20260209', name: 'web_search' }],
      messages,
    });
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock) {
    console.warn(`  [${company}] model returned no text block`);
    return [];
  }
  try {
    const arr = extractJsonArray(textBlock.text);
    return arr
      .filter((p) => p && p.name && p.company && p.title && p.source_url)
      .map((p) => ({
        company: p.company,
        name: p.name,
        title: p.title,
        role_category: p.role_category || null,
        linkedin_url: p.linkedin_url || null,
        source_url: p.source_url,
        relevance_note: p.relevance_note || '',
      }));
  } catch (err) {
    console.warn(`  [${company}] failed to parse JSON: ${err.message}`);
    return [];
  }
}

async function researchAll() {
  const client = new Anthropic();
  const companies = loadCompanies();
  const roles = loadRoles();
  const existing = loadProspects();
  const companiesWithExisting = new Set(
    existing.map((p) => p.company.trim().toLowerCase()),
  );

  console.log(`Researching ${companies.length} companies with ${MODEL}...\n`);
  let totalAdded = 0;
  for (const company of companies) {
    const tag = companiesWithExisting.has(company.toLowerCase())
      ? '(has existing prospects — will dedupe new finds)'
      : '';
    console.log(`→ ${company} ${tag}`);
    try {
      const candidates = await researchCompany(client, company, roles);
      const added = addProspects(candidates);
      console.log(
        `  found ${candidates.length} candidate(s), added ${added.length} new`,
      );
      totalAdded += added.length;
    } catch (err) {
      console.error(`  ERROR: ${err.message}`);
    }
  }
  console.log(`\nDone. Added ${totalAdded} new prospect(s) total.`);
}

module.exports = { researchAll };
