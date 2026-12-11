
import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { state, addLog } from './state.js';
import { startBot } from './bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const PORT = Number(process.env.PORT || 10000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const PREFIX = process.env.PREFIX || '..';

const tokens = new Set();
let lastPairingRequest = 0;

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

// Serve dashboard files from the public folder.
app.use(express.static(path.join(__dirname, 'public')));

// Homepage
app.get('/', (_req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>JUNIOR SHAZAM MD</title>
<style>
*{box-sizing:border-box}
body{
 margin:0;background:#080d1b;color:white;
 font-family:Arial,sans-serif;min-height:100vh;
 display:flex;align-items:center;justify-content:center;
 padding:20px
}
.card{
 width:100%;max-width:430px;background:#151f35;
 padding:35px 22px;border-radius:20px;
 text-align:center;box-shadow:0 10px 40px #0008
}
h1{color:#22d3ee;font-size:27px}
p{color:#cbd5e1;line-height:1.6}
a{
 display:block;margin:13px auto;padding:14px;
 background:#0891b2;color:white;
 text-decoration:none;border-radius:9px;
 max-width:280px;font-weight:bold
}
.status{color:#4ade80}
small{color:#94a3b8}
</style>
</head>
<body>
<div class="card">
<h1>JUNIOR SHAZAM MD</h1>
<p>WhatsApp Automation Bot</p>
<p class="status">● Server is running</p>
<a href="/admin">Open Admin Dashboard</a>
<a href="/health">Check Server Health</a>
<small>Powered by Baileys</small>
</div>
</body>
</html>`);
});

// Health check
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'JUNIOR SHAZAM MD',
    uptime: Math.floor(process.uptime())
  });
});

// Login configuration status
app.get('/api/login-status', (_req, res) => {
  res.json({ configured: Boolean(ADMIN_PASSWORD) });
});

// Admin login
app.post('/api/login', (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({
      error: 'Set ADMIN_PASSWORD in Render environment variables.'
    });
  }

  const password = String(req.body?.password || '');

  const submittedHash = crypto
    .createHash('sha256')
    .update(password)
    .digest();

  const correctHash = crypto
    .createHash('sha256')
    .update(ADMIN_PASSWORD)
    .digest();

  if (!crypto.timingSafeEqual(submittedHash, correctHash)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  tokens.add(token);

  res.json({ success: true, token });
});

// Admin authentication
function requireAdmin(req, res, next) {
  const token = String(req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  if (!token || !tokens.has(token)) {
    return res.status(401).json({
      error: 'Admin login required.'
    });
  }

  next();
}

// Bot status
app.get('/api/status', requireAdmin, (_req, res) => {
  res.json({
    service: 'JUNIOR SHAZAM MD',
    connected: Boolean(state.connected),
    qrReady: Boolean(state.qr),
    uptimeSeconds: Math.floor(process.uptime()),
    messagesHandled: state.messagesHandled || 0,
    commandsHandled: state.commandCount || 0,
    lastMessageAt: state.lastMessageAt || null,
    prefix: PREFIX,
    channelUrl: process.env.CHANNEL_URL || ''
  });
});

// QR login
app.get('/api/qr', requireAdmin, async (_req, res) => {
  if (!state.qr) {
    return res.status(404).json({
      error: 'No QR available. Check Render logs.'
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
    res.status(500).json({ error: 'Could not generate QR.' });
  }
});

// Request WhatsApp pairing code
app.post('/api/pairing-code', requireAdmin, async (req, res) => {
  const phoneNumber = String(req.body?.phoneNumber || '')
    .replace(/\D/g, '');

  if (phoneNumber.length < 8 || phoneNumber.length > 15) {
    return res.status(400).json({
      error: 'Enter a valid international phone number with country code.'
    });
  }

  if (state.connected) {
    return res.status(400).json({
      error: 'WhatsApp is already connected.'
    });
  }

  if (!state.sock || !state.sock.requestPairingCode) {
    return res.status(503).json({
      error: 'WhatsApp socket is not ready. Wait for the bot to initialize.'
    });
  }

  if (Date.now() - lastPairingRequest < 60000) {
    return res.status(429).json({
      error: 'Please wait one minute before requesting another code.'
    });
  }

  lastPairingRequest = Date.now();

  try {
    const code = await state.sock.requestPairingCode(phoneNumber);

    addLog('WhatsApp pairing code generated.');

    res.json({
      success: true,
      code
    });
  } catch (error) {
    addLog(`Pairing request failed: ${error.message}`);

    res.status(500).json({
      error: 'Could not generate pairing code. Check Render logs.'
    });
  }
});

// View logs
app.get('/api/logs', requireAdmin, (_req, res) => {
  res.json({ logs: state.logs || [] });
});

// Admin logout
app.post('/api/logout', requireAdmin, (req, res) => {
  const token = String(req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  tokens.delete(token);

  res.json({ success: true });
});

// Unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  addLog(`JUNIOR SHAZAM MD listening on port ${PORT}`);

  if (!ADMIN_PASSWORD) {
    addLog('WARNING: ADMIN_PASSWORD is missing.');
  }

  startBot().catch(error => {
    addLog(`Bot startup failed: ${error?.stack || error}`);
  });
});
