const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE_DIR = path.join(__dirname, '..', 'state');
const PROSPECTS_PATH = path.join(STATE_DIR, 'prospects.json');
const SEND_LOG_PATH = path.join(STATE_DIR, 'send-log.json');

function ensureStateDir() {
  if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true });
}

function loadProspects() {
  ensureStateDir();
  if (!fs.existsSync(PROSPECTS_PATH)) return [];
  const raw = fs.readFileSync(PROSPECTS_PATH, 'utf8').trim();
  if (!raw) return [];
  return JSON.parse(raw);
}

function saveProspects(prospects) {
  ensureStateDir();
  fs.writeFileSync(PROSPECTS_PATH, JSON.stringify(prospects, null, 2));
}

function dedupeKey(company, name) {
  return `${company.trim().toLowerCase()}::${name.trim().toLowerCase()}`;
}

function newProspectId() {
  return 'p_' + crypto.randomBytes(6).toString('hex');
}

function addProspects(newOnes) {
  const existing = loadProspects();
  const seen = new Set(existing.map((p) => dedupeKey(p.company, p.name)));
  const added = [];
  for (const p of newOnes) {
    const key = dedupeKey(p.company, p.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const record = {
      id: newProspectId(),
      status: 'researched',
      created_at: new Date().toISOString(),
      ...p,
    };
    existing.push(record);
    added.push(record);
  }
  saveProspects(existing);
  return added;
}

function updateProspect(id, patch) {
  const all = loadProspects();
  const idx = all.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Prospect not found: ${id}`);
  all[idx] = { ...all[idx], ...patch };
  saveProspects(all);
  return all[idx];
}

function byStatus(status) {
  return loadProspects().filter((p) => p.status === status);
}

function statusCounts() {
  const counts = {};
  for (const p of loadProspects()) {
    counts[p.status] = (counts[p.status] || 0) + 1;
  }
  return counts;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function loadSendLog() {
  ensureStateDir();
  if (!fs.existsSync(SEND_LOG_PATH)) return {};
  const raw = fs.readFileSync(SEND_LOG_PATH, 'utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function sentToday() {
  const log = loadSendLog();
  return log[todayKey()] || 0;
}

function recordSend() {
  ensureStateDir();
  const log = loadSendLog();
  const key = todayKey();
  log[key] = (log[key] || 0) + 1;
  fs.writeFileSync(SEND_LOG_PATH, JSON.stringify(log, null, 2));
  return log[key];
}

module.exports = {
  loadProspects,
  addProspects,
  updateProspect,
  byStatus,
  statusCounts,
  sentToday,
  recordSend,
};
