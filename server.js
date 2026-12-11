
import 'dotenv/config';

import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

import { state, addLog } from './state.js';
import { startBot, stopBot } from './bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const PORT = Number(process.env.PORT || 10000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const PREFIX = process.env.PREFIX || '..';

const tokens = new Map();
const TOKEN_LIFETIME = 12 * 60 * 60 * 1000;

let lastPairingRequest = 0;

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

app.use(express.static(path.join(__dirname, 'public')));

// Homepage
app.get('/', (_req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>JUNIOR SHAZAM MD</title>
      <style>
        body{margin:0;background:#080d1b;color:white;font-family:Arial;
        display:grid;place-items:center;min-height:100vh}
        .card{background:#151f35;padding:30px;border-radius:18px;
        text-align:center;width:85%;max-width:400px}
        h1{color:#22d3ee}
        a{display:block;background:#0891b2;color:white;padding:14px;
        margin:12px;border-radius:9px;text-decoration:none}
      </style>
    </head>
    <body>
      <div class="card">
        <h1>JUNIOR SHAZAM MD</h1>
        <p>WhatsApp Automation Bot</p>
        <p>● Server is running</p>
        <a href="/admin">Open Admin Dashboard</a>
        <a href="/health">Server Health</a>
      </div>
    </body>
    </html>
  `);
});

// Admin page
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Health
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'JUNIOR SHAZAM MD',
    uptime: Math.floor(process.uptime())
  });
});

// Login configuration
app.get('/api/login-status', (_req, res) => {
  res.json({ configured: Boolean(ADMIN_PASSWORD) });
});

// Login
app.post('/api/login', (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({
      error: 'Set ADMIN_PASSWORD in Render environment variables.'
    });
  }

  const password = String(req.body?.password || '');

  const submitted = crypto.createHash('sha256')
    .update(password).digest();

  const correct = crypto.createHash('sha256')
    .update(ADMIN_PASSWORD).digest();

  if (!crypto.timingSafeEqual(submitted, correct)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  const token = crypto.randomBytes(32).toString('hex');

  tokens.set(token, Date.now() + TOKEN_LIFETIME);

  res.json({ success: true, token });
});

// Admin authentication
function requireAdmin(req, res, next) {
  const token = String(req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  const expiry = tokens.get(token);

  if (!token || !expiry || expiry < Date.now()) {
    tokens.delete(token);

    return res.status(401).json({
      error: 'Admin login required.'
    });
  }

  next();
}

// Status
app.get('/api/status', requireAdmin, (_req, res) => {
  res.json({
    service: 'JUNIOR SHAZAM MD',
    connected: Boolean(state.connected),
    qrReady: Boolean(state.qr),
    uptimeSeconds: Math.floor(process.uptime()),
    messagesHandled: state.messagesHandled,
    commandsHandled: state.commandCount,
    lastMessageAt: state.lastMessageAt,
    prefix: PREFIX,
    channelUrl: process.env.CHANNEL_URL || ''
  });
});

// QR
app.get('/api/qr', requireAdmin, async (_req, res) => {
  if (!state.qr) {
    return res.status(404).json({
      error: 'QR not ready. Check Render logs.'
    });
  }

  try {
    const dataUrl = await QRCode.toDataURL(state.qr, {
      width: 320,
      margin: 2
    });

    res.json({
      dataUrl,
      updatedAt: state.qrUpdatedAt
    });
  } catch {
    res.status(500).json({
      error: 'Could not generate QR code.'
    });
  }
});

// Pairing code
app.post('/api/pairing-code', requireAdmin, async (req, res) => {
  const phoneNumber = String(req.body?.phoneNumber || '')
    .replace(/\D/g, '');

  if (phoneNumber.length < 8 || phoneNumber.length > 15) {
    return res.status(400).json({
      error: 'Enter an international phone number with country code.'
    });
  }

  if (state.connected) {
    return res.status(400).json({
      error: 'WhatsApp is already connected.'
    });
  }

  if (!state.sock || typeof state.sock.requestPairingCode !== 'function') {
    return res.status(503).json({
      error: 'WhatsApp socket is not ready. Check Render logs.'
    });
  }

  if (Date.now() - lastPairingRequest < 60000) {
    return res.status(429).json({
      error: 'Wait one minute before requesting another code.'
    });
  }

  lastPairingRequest = Date.now();

  try {
    const code = await state.sock.requestPairingCode(phoneNumber);

    addLog('Pairing code generated.');

    res.json({ success: true, code });

  } catch (error) {
    addLog(`Pairing error: ${error.message}`);

    res.status(500).json({
      error: 'Pairing code request failed. Check Render logs.'
    });
  }
});

// Logs
app.get('/api/logs', requireAdmin, (_req, res) => {
  res.json({ logs: state.logs });
});

// Logout
app.post('/api/logout', requireAdmin, (req, res) => {
  const token = String(req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  tokens.delete(token);

  res.json({ success: true });
});

// Unknown API
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  addLog(`Server listening on port ${PORT}`);

  if (!ADMIN_PASSWORD) {
    addLog('WARNING: ADMIN_PASSWORD is missing.');
  }

  startBot().catch(error => {
    addLog(`Bot startup error: ${error.message}`);
  });
});

function shutdown() {
  addLog('Shutting down server...');
  server.close();
  stopBot().finally(() => process.exit(0));
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
