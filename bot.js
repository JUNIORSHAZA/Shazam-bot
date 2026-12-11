l
import 'dotenv/config';

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';

import pino from 'pino';
import { state, addLog } from './state.js';
import { handleMessage } from './commands.js';

const AUTH_DIR = process.env.AUTH_DIR || 'auth_info_baileys';

const logger = pino({ level: 'silent' });

let starting = false;
let reconnectTimer = null;
let stopped = false;

function getStatusCode(error) {
  return (
    error?.output?.statusCode ||
    error?.statusCode ||
    null
  );
}

function scheduleReconnect() {
  if (stopped || reconnectTimer) return;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;

    startBot().catch(error => {
      addLog(`Reconnect error: ${error.message}`);
      scheduleReconnect();
    });
  }, 5000);
}

export async function startBot() {
  if (starting || stopped || state.connected) return;

  starting = true;

  try {
    addLog('Starting JUNIOR SHAZAM MD...');

    const { state: authState, saveCreds } =
      await useMultiFileAuthState(AUTH_DIR);

    let version;

    try {
      const result = await fetchLatestBaileysVersion();
      version = result.version;
    } catch (error) {
      addLog(`Version lookup failed: ${error.message}`);
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: authState,
      logger,
      printQRInTerminal: false,
      browser: ['JUNIOR SHAZAM MD', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    state.sock = sock;
    state.connected = false;
    state.qr = null;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', update => {
      const { connection, qr, lastDisconnect } = update;

      if (qr) {
        state.qr = qr;
        state.qrUpdatedAt = new Date().toISOString();
        addLog('New WhatsApp QR code generated.');
      }

      if (connection === 'connecting') {
        addLog('Connecting to WhatsApp...');
      }

      if (connection === 'open') {
        state.connected = true;
        state.qr = null;
        addLog('WhatsApp connected successfully!');
      }

      if (connection === 'close') {
        state.connected = false;
        state.qr = null;
        state.sock = null;

        const statusCode = getStatusCode(lastDisconnect?.error);

        addLog(`WhatsApp disconnected. Status: ${statusCode || 'unknown'}`);

        if (statusCode === DisconnectReason.loggedOut) {
          addLog('Session logged out. Remove old session and authenticate again.');
          return;
        }

        scheduleReconnect();
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const message of messages) {
        try {
          if (!message.message) continue;
          if (message.key?.fromMe) continue;

          const jid = message.key?.remoteJid || '';

          if (
            jid === 'status@broadcast' ||
            jid.endsWith('@newsletter')
          ) continue;

          state.messagesHandled++;
          state.lastMessageAt = new Date().toISOString();

          await handleMessage(sock, message);

        } catch (error) {
          addLog(`Message error: ${error.message}`);
        }
      }
    });

    addLog('WhatsApp socket initialized.');

  } catch (error) {
    state.connected = false;
    state.sock = null;

    addLog(`Bot startup failed: ${error.stack || error}`);

    scheduleReconnect();

  } finally {
    starting = false;
  }
}

export async function stopBot() {
  stopped = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    state.sock?.end(undefined);
  } catch (error) {
    addLog(`Shutdown error: ${error.message}`);
  }

  state.sock = null;
  state.connected = false;
  state.qr = null;

  addLog('Bot stopped.');
}
