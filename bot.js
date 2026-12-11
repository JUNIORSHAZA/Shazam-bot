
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

let starting = false;
let reconnectTimer = null;

export async function startBot() {
  if (starting) return;

  starting = true;

  try {
    const { state: authState, saveCreds } =
      await useMultiFileAuthState(AUTH_DIR);

    let version;

    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
      addLog(`WhatsApp version: ${version.join('.')}`);
    } catch (error) {
      addLog('Could not fetch latest WhatsApp version.');
    }

    const sock = makeWASocket({
      auth: authState,
      ...(version ? { version } : {}),
      logger: pino({ level: 'silent' }),
      browser: ['JUNIOR SHAZAM MD', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    state.sock = sock;
    state.connected = false;
    state.qr = null;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        state.qr = qr;
        state.qrUpdatedAt = new Date().toISOString();

        if (!process.env.PAIRING_NUMBER) {
          qrcode.generate(qr, { small: true });
          addLog('WhatsApp QR code is ready.');
        }
      }

      if (connection === 'connecting') {
        addLog('Connecting to WhatsApp...');
      }

      if (connection === 'open') {
        state.connected = true;
        state.qr = null;
        addLog('JUNIOR SHAZAM MD connected successfully!');
      }

      if (connection === 'close') {
        state.connected = false;
        state.sock = null;

        const statusCode = new Boom(lastDisconnect?.error)
          .output?.statusCode;

        const reconnect =
          statusCode !== DisconnectReason.loggedOut;

        addLog(`WhatsApp disconnected. Reconnect: ${reconnect}`);

        if (reconnect && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startBot().catch(error => {
              addLog(`Reconnect error: ${error.message}`);
            });
          }, 5000);
        } else if (!reconnect) {
          addLog('WhatsApp logged out. Remove old session and pair again.');
        }
      }
    });

    // Register the message handler.
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages || []) {
        if (!msg.message || msg.key?.fromMe) continue;

        state.messagesHandled = (state.messagesHandled || 0) + 1;
        state.lastMessageAt = new Date().toISOString();

        try {
          await handleMessage(sock, msg);
        } catch (error) {
          addLog(`Message error: ${error.message}`);
        }
      }
    });

    // Automatically generate a pairing code if configured.
    const phoneNumber = String(
      process.env.PAIRING_NUMBER || ''
    ).replace(/\D/g, '');

    if (!authState.creds.registered && phoneNumber) {
      if (phoneNumber.length < 8 || phoneNumber.length > 15) {
        addLog('Invalid PAIRING_NUMBER. Use international format.');
      } else {
        try {
          await new Promise(resolve => setTimeout(resolve, 3000));

          const code = await sock.requestPairingCode(phoneNumber);

          addLog('================================');
          addLog(`WHATSAPP PAIRING CODE: ${code}`);
          addLog('Open WhatsApp > Linked devices > Link with phone number.');
          addLog('================================');
        } catch (error) {
          addLog(`Pairing code failed: ${error.message}`);
        }
      }
    }

  } catch (error) {
    addLog(`Bot startup error: ${error.stack || error}`);
    throw error;
  } finally {
    starting = false;
  }
}
