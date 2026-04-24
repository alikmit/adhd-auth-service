const fs = require('fs');
const path = require('path');
const http = require('http');
const { URL } = require('url');
const { google } = require('googleapis');

const CREDENTIALS_PATH = path.join(__dirname, '..', 'credentials.json');
const TOKEN_PATH = path.join(__dirname, '..', 'token.json');
const SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

function loadCredentials() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      `credentials.json not found at ${CREDENTIALS_PATH}. ` +
        'Create a Google Cloud OAuth 2.0 Client ID (type: Desktop app) ' +
        'with the Gmail API enabled, then download it to this path.',
    );
  }
  const raw = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8'));
  const key = raw.installed || raw.web;
  if (!key) throw new Error('credentials.json missing "installed" or "web" key');
  return key;
}

function buildOAuthClient() {
  const creds = loadCredentials();
  // Use loopback redirect for desktop flow.
  const redirectUri = 'http://127.0.0.1:53682/oauth2callback';
  const client = new google.auth.OAuth2(
    creds.client_id,
    creds.client_secret,
    redirectUri,
  );
  return { client, redirectUri };
}

async function waitForAuthCode(expectedPath) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1:53682');
        if (url.pathname !== expectedPath) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        const code = url.searchParams.get('code');
        const error = url.searchParams.get('error');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<html><body><h2>OK — you can close this tab.</h2></body></html>',
        );
        server.close();
        if (error) reject(new Error(`OAuth error: ${error}`));
        else if (!code) reject(new Error('No code in OAuth callback'));
        else resolve(code);
      } catch (err) {
        reject(err);
      }
    });
    server.listen(53682, '127.0.0.1');
    server.on('error', reject);
  });
}

async function getAuthorizedClient() {
  const { client, redirectUri } = buildOAuthClient();
  if (fs.existsSync(TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    client.setCredentials(token);
    return client;
  }

  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
  });

  console.log('\nOpening browser for Gmail authorization...');
  console.log('If the browser does not open, visit this URL manually:');
  console.log(authUrl + '\n');

  // `open` is ESM-only as of v9; use dynamic import.
  try {
    const open = (await import('open')).default;
    await open(authUrl);
  } catch (_) {
    // non-fatal; user can paste the URL manually
  }

  const code = await waitForAuthCode(new URL(redirectUri).pathname);
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log(`Saved token to ${TOKEN_PATH}\n`);
  return client;
}

function buildRawMessage({ from, to, subject, body }) {
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
  ];
  const mime = headers.join('\r\n') + '\r\n\r\n' + body;
  return Buffer.from(mime)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sendEmail({ to, subject, body }) {
  const from = process.env.GMAIL_SENDER;
  if (!from) throw new Error('GMAIL_SENDER not set in .env');
  const auth = await getAuthorizedClient();
  const gmail = google.gmail({ version: 'v1', auth });
  const raw = buildRawMessage({ from, to, subject, body });
  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw },
  });
  return res.data;
}

module.exports = { sendEmail, getAuthorizedClient };
