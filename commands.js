
import { state, addLog } from './state.js';

const PREFIX = process.env.PREFIX || '..';

const MENU = `
╭━━━〔 JUNIOR SHAZAM MD 〕━━━
┃
┃ ..menu
┃ ..ping
┃ ..alive
┃ ..info
┃ ..time
┃ ..owner
┃
╰━━━━━━━━━━━━━━━━━━━━
Powered by JUNIOR SHAZAM
`;

export async function handleMessage(sock, message) {
  const jid = message.key?.remoteJid;

  if (!jid || !message.message) return;

  if (jid === 'status@broadcast') return;
  if (jid.endsWith('@newsletter')) return;

  const msg = message.message;

  const text =
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
    '';

  if (!text) return;

  const body = text.trim();

  if (!body.startsWith(PREFIX)) return;

  const args = body.slice(PREFIX.length).trim().split(/\s+/);
  const command = (args.shift() || '').toLowerCase();

  if (!command) return;

  const sender = message.key.participant || jid;
  const pushName = message.pushName || 'User';

  addLog(`Command ${command} from ${pushName}`);

  try {
    switch (command) {
      case 'menu':
      case 'help':
        await sock.sendMessage(jid, {
          text: MENU
        }, { quoted: message });
        break;

      case 'ping':
        await sock.sendMessage(jid, {
          text: '🏓 Pong! JUNIOR SHAZAM MD is online.'
        }, { quoted: message });
        break;

      case 'alive':
        await sock.sendMessage(jid, {
          text: `✅ JUNIOR SHAZAM MD is alive!\n\nMessages: ${state.messagesHandled}\nCommands: ${state.commandCount}`
        }, { quoted: message });
        break;

      case 'info':
        await sock.sendMessage(jid, {
          text: `🤖 JUNIOR SHAZAM MD\n\nVersion: 1.0.0\nPrefix: ${PREFIX}\nLibrary: Baileys\nStatus: ${state.connected ? 'Connected' : 'Disconnected'}`
        }, { quoted: message });
        break;

      case 'time':
        await sock.sendMessage(jid, {
          text: `🕒 Server time: ${new Date().toLocaleString()}`
        }, { quoted: message });
        break;

      case 'owner': {
        const owner = String(process.env.OWNER_NUMBER || '').replace(/\D/g, '');

        await sock.sendMessage(jid, {
          text: owner
            ? `👑 Bot owner: +${owner}`
            : 'Owner number has not been configured.'
        }, { quoted: message });
        break;
      }

      default:
        await sock.sendMessage(jid, {
          text: `Unknown command: ${command}\nType ${PREFIX}menu to see available commands.`
        }, { quoted: message });
    }

    state.commandCount++;
  } catch (error) {
    addLog(`Command error: ${error.message}`);

    await sock.sendMessage(jid, {
      text: '❌ Command failed. Please try again.'
    }, { quoted: message }).catch(() => {});
  }
}
