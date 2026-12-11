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
const tokens = new Set();

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '../public')));

app.get('/health', (_req, res) => res.json({ ok: true, service: 'JUNIOR SHAZAM MD' }));
app.get('/api/login-status', (_req, res) => res.json({ configured: Boolean(ADMIN_PASSWORD) }));

app.post('/api/login', (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Set ADMIN_PASSWORD in Render environment variables first.' });
  const password = String(req.body?.password || '');
  if (!crypto.timingSafeEqual(Buffer.from(password.padEnd(256).slice(0, 256)), Buffer.from(ADMIN_PASSWORD.padEnd(256).slice(0, 256)))) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  tokens.add(token);
  res.json({ token });
});

function requireAdmin(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !tokens.has(token)) return res.status(401).json({ error: 'Admin login required.' });
  next();
}

app.get('/api/status', requireAdmin, (_req, res) => {
  res.json({
    connected: state.connected,
    qrReady: Boolean(state.qr),
    qrUpdatedAt: state.qrUpdatedAt,
    uptimeSeconds: Math.floor((Date.now() - state.startedAt) / 1000),
    messagesHandled: state.messagesHandled,
    commandsHandled: state.commandCount,
    lastMessageAt: state.lastMessageAt,
    prefix: process.env.PREFIX || '..',
    channelUrl: process.env.CHANNEL_URL || ''
  });
});

app.get('/api/qr', requireAdmin, async (_req, res) => {
  if (!state.qr) return res.status(404).json({ error: 'No QR is available. Check the service logs and bot status.' });
  try {
    res.json({ dataUrl: await QRCode.toDataURL(state.qr, { width: 320, margin: 2 }), updatedAt: state.qrUpdatedAt });
  } catch {
    res.status(500).json({ error: 'Could not render QR.' });
  }
});

app.get('/api/logs', requireAdmin, (_req, res) => res.json({ logs: state.logs }));
app.post('/api/logout', requireAdmin, (req, res) => {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  tokens.delete(token);
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {
  addLog(`Dashboard/API listening on port ${PORT}`);
  if (!ADMIN_PASSWORD) addLog('WARNING: ADMIN_PASSWORD is missing. Dashboard login is disabled until configured.');
  startBot().catch(err => addLog(`Bot startup failed: ${err?.stack || err}`));
});
