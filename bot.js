
import { state, addLog } from './state.js';

// After creating the Baileys socket:
state.sock = sock;

// Inside your existing connection.update handler:
sock.ev.on('connection.update', (update) => {
  const { connection, qr } = update;

  if (qr) {
    state.qr = qr;
    state.qrUpdatedAt = new Date().toISOString();
    addLog('New WhatsApp QR code generated.');
  }

  if (connection === 'open') {
    state.connected = true;
    state.qr = null;
    addLog('WhatsApp connected successfully.');
  }

  if (connection === 'close') {
    state.connected = false;
    state.qr = null;
    addLog('WhatsApp connection closed.');
  }
});
