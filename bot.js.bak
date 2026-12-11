import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { state, addLog } from './state.js';
import { handleMessage } from './commands.js';

const AUTH_DIR = process.env.AUTH_DIR || 'auth_info_baileys';
let reconnecting = false;

export async function startBot() {
  if (reconnecting) return;
  reconnecting = true;
  try {
    const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
      addLog(`Using WhatsApp Web version ${version.join('.')}`);
    } catch {
      addLog('Could not fetch latest WhatsApp Web version; using library default.');
    }

    const sock = makeWASocket({
      auth: authState,
      version,
      logger: pino({ level: 'silent' }),
      browser: ['JUNIOR SHAZAM MD', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });
    state.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async update => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        state.qr = qr;
        state.qrUpdatedAt = new Date().toISOString();
        qrcode.generate(qr, { small: true });
        addLog('A new QR code is ready. Open the protected admin dashboard to scan it.');
      }
      if (connection === 'open') {
        state.connected = true;
        state.qr = null;
        addLog('WhatsApp connected successfully.');
      }
      if (connection === 'close') {
        state.connected = false;
        const code = new Boom(lastDisconnect?.error).output?.statusCode;
        const shouldReconnect = code !== DisconnectReason.loggedOut;
        addLog(`WhatsApp connection closed. Reconnect: ${shouldReconnect}. Code: ${code || 'unknown'}`);
        if (shouldReconnect) {
          reconnecting = false;
          setTimeout(() => startBot().catch(err => addLog(`Reconnect error: ${err.message}`)), 3000);
        } else {
          addLog('This session was logged out. Remove the auth folder and scan a fresh QR.');
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages || []) {
        if (!msg.message || msg.key?.fromMe) continue;
        state.messagesHandled++;
        state.lastMessageAt = new Date().toISOString();
        try {
          await handleMessage(sock, msg);
        } catch (err) {
          addLog(`Message handler error: ${err?.message || err}`);
        }
      }
    });
  } finally {
    reconnecting = false;
  }
}
