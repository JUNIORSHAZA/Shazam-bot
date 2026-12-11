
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
    const { state: authState, saveCreds } =
      await useMultiFileAuthState(AUTH_DIR);

    let version;

    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
      addLog(`Using WhatsApp Web version ${version.join('.')}`);
    } catch {
      addLog('Using default WhatsApp Web version.');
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

      if (qr && !process.env.PAIRING_NUMBER) {
        state.qr = qr;
        state.qrUpdatedAt = new Date().toISOString();
        qrcode.generate(qr, { small: true });
        addLog('WhatsApp QR code is ready.');
      }

      if (connection === 'open') {
        state.connected = true;
        state.qr = null;
        addLog('WhatsApp connected successfully!');
      }

      if (connection === 'close') {
        state.connected = false;

        const code = new Boom(lastDisconnect?.error)
          .output?.statusCode;

        const shouldReconnect =
          code !== DisconnectReason.loggedOut;

        addLog(`Connection closed. Reconnect: ${shouldReconnect}`);

        if (shouldReconnect) {
          reconnecting = false;
          setTimeout(() => {
            startBot().catch(err =>
              addLog(`Reconnect error: ${err.message}`)
            );
          }, 3000);
        } else {
          addLog('WhatsApp logged out. A fresh login is required.');
        }
      }
    });

    const phoneNumber = String(
      process.env.PAIRING_NUMBER || ''
    ).replace(/\D/g, '');

    if (!authState.creds.registered && phoneNumber) {
      if (phoneNumber.length < 8 || phoneNumber.length > 15) {
        addLog('Invalid PAIRING_NUMBER. Include country code, digits only.');
      } else {
        try {
          await new Promise(resolve => setTimeout(resolve, 1500));
          const code = await sock.requestPairingCode(phoneNumber);
          addLog(`YOUR WHATSAPP PAIRING CODE: ${code}`);
          addLog('Enter this code in WhatsApp Linked Devices.');
        } catch (err) {
          addLog(`Pairing code error: ${err.message}`);
        }
      }
    }

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages || []) {
        if (!msg.message || msg.key?.fromMe) continue;

        state.messagesHandled++;
        state.lastMessageAt = new Date().toISOString();

        try {
          await handleMessage(sock, msg);
        } catch (err) {
          addLog(`Message error: ${err?.message || err}`);
        }
      }
    });

  } finally {
    reconnecting = false;
  }
}
