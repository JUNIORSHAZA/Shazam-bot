
import 'dotenv/config';

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  getContentType
} from '@whiskeysockets/baileys';

import { Boom } from '@hapi/boom';
import pino from 'pino';
import path from 'node:path';

import { state, addLog } from './state.js';
import { handleMessage } from './commands.js';

const PREFIX = process.env.PREFIX || '..';
const AUTH_DIR = process.env.AUTH_DIR || 'auth_info_baileys';

const logger = pino({ level: 'silent' });

let reconnectTimer = null;
let starting = false;
let stopped = false;

function getMessageText(message) {
  if (!message) return '';

  const contentType = getContentType(message.message || {});

  if (!contentType) return '';

  let content = message.message[contentType];

  if (contentType === 'ephemeralMessage') {
    return getMessageText({
      message: content?.message
    });
  }

  if (contentType === 'viewOnceMessage' ||
      contentType === 'viewOnceMessageV2') {
    return getMessageText({
      message: content?.message
    });
  }

  if (typeof content === 'string') return content;

  return (
    content?.text ||
    content?.caption ||
    content?.selectedDisplayText ||
    content?.conversation ||
    ''
  );
}

function scheduleReconnect() {
  if (stopped || reconnectTimer) return;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startBot().catch(error => {
      addLog(`Reconnect failed: ${error.message}`);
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
      addLog(`Baileys version loaded: ${version.join('.')}`);
    } catch (error) {
      addLog(`Using default Baileys version: ${error.message}`);
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: authState,
      logger,
      printQRInTerminal: false,
      browser: ['JUNIOR SHAZAM MD', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false
    });

    state.sock = sock;
    state.connected = false;
    state.qr = null;

    // Save WhatsApp authentication credentials.
    sock.ev.on('creds.update', saveCreds);

    // Connection and QR updates.
    sock.ev.on('connection.update', update => {
      const { connection, lastDisconnect, qr } = update;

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

        const statusCode = new Boom(lastDisconnect?.error)
          .output?.statusCode;

        addLog(`WhatsApp disconnected. Status: ${statusCode || 'unknown'}`);

        if (statusCode === DisconnectReason.loggedOut) {
          addLog('WhatsApp logged out. New QR or pairing login required.');
          return;
        }

        scheduleReconnect();
      }
    });

    // Receive incoming messages.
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

          state.messagesHandled =
            (state.messagesHandled || 0) + 1;

          state.lastMessageAt = new Date().toISOString();

          const text = getMessageText(message).trim();

          if (text.startsWith(PREFIX)) {
            state.commandCount =
              (state.commandCount || 0) + 1;
          }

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

    addLog(`Bot startup error: ${error.stack || error}`);

    scheduleReconnect();

  } finally {
    starting = false;
  }
}

// Graceful shutdown.
export async function stopBot() {
  stopped = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    if (state.sock) {
      state.sock.end(undefined);
    }
  } catch (error) {
    addLog(`Shutdown error: ${error.message}`);
  }

  state.sock = null;
  state.connected = false;
  state.qr = null;

  addLog('JUNIOR SHAZAM MD stopped.');
}
