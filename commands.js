import fs from 'node:fs/promises';
import path from 'node:path';
import { downloadMediaMessage, getContentType } from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import pino from 'pino';
import { state, addLog } from './state.js';

const PREFIX = () => process.env.PREFIX || '..';
const OWNER = () => (process.env.OWNER_NUMBER || '').replace(/\D/g, '');
const CHANNEL = () => process.env.CHANNEL_URL || 'Not configured';
const AUTO_FILE = path.resolve('config/autoreplies.json');
const DOWNLOAD_DIR = path.resolve('downloads');
const rateLimits = new Map();
const mediaLogger = pino({ level: 'silent' });

function textOf(msg) {
  const m = msg.message || {};
  return m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId || '';
}
function senderNumber(jid = '') { return jid.split('@')[0].replace(/\D/g, ''); }
function isOwner(jid) { return Boolean(OWNER()) && senderNumber(jid) === OWNER(); }
function isGroup(jid) { return jid.endsWith('@g.us'); }
function getContext(msg) {
  const type = getContentType(msg.message || {});
  const content = msg.message?.[type] || {};
  return content.contextInfo || msg.message?.extendedTextMessage?.contextInfo || {};
}
function getQuotedMessage(msg) {
  const ctx = getContext(msg);
  if (!ctx.quotedMessage) return null;
  return {
    key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant },
    message: ctx.quotedMessage
  };
}
async function mediaBuffer(sock, msg) {
  return downloadMediaMessage(msg, 'buffer', {}, {
    logger: mediaLogger,
    reuploadRequest: sock.updateMediaMessage
  });
}
async function send(sock, jid, text, quoted) {
  return sock.sendMessage(jid, { text }, quoted ? { quoted } : {});
}
async function isGroupAdmin(sock, jid, sender) {
  if (!isGroup(jid)) return false;
  const meta = await sock.groupMetadata(jid);
  const p = meta.participants.find(x => x.id === sender || x.phoneNumber === sender);
  return Boolean(p?.admin || p?.superadmin);
}
function helpText() {
  const p = PREFIX();
  return `╭─「 *JUNIOR SHAZAM MD* 」
│ Prefix: ${p}
│ Mode: PUBLIC
╰────────────

*GENERAL*
${p}menu  ${p}help  ${p}ping
${p}alive  ${p}info  ${p}owner

*GROUP MANAGEMENT* (group admins)
${p}groupinfo  ${p}tagall
${p}kick @user  ${p}promote @user
${p}demote @user  ${p}grouplink

*STICKER & MEDIA*
Reply to an image with ${p}sticker
${p}save (reply to media)
${p}fetch https://... (approved direct-file hosts only)

*CHANNEL*
${p}channel  ${p}channelinfo

*AUTO REPLIES* (owner)
${p}autoreply on/off
${p}addreply trigger | response

*GAMES & FUN*
${p}joke  ${p}coin  ${p}dice
${p}riddle  ${p}answer <text>

*AI ASSISTANT*
${p}ai <question>

*ADMIN*
Open the protected web dashboard to view status and QR login.

Note: Platform video downloads and channel-follow automation are not enabled. Use commands responsibly; no spam or mass messaging.`;
}
async function loadAuto() {
  try { return JSON.parse(await fs.readFile(AUTO_FILE, 'utf8')); }
  catch { return { enabled: true, items: [] }; }
}
async function saveAuto(data) {
  await fs.mkdir(path.dirname(AUTO_FILE), { recursive: true });
  await fs.writeFile(AUTO_FILE, JSON.stringify(data, null, 2));
}
function mentionsFrom(msg) {
  const ctx = getContext(msg);
  const mentioned = ctx.mentionedJid || [];
  if (mentioned.length) return mentioned;
  return [];
}
function safeUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const allowed = (process.env.DOWNLOAD_HOSTS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(u.hostname.toLowerCase())) return null;
    return u;
  } catch { return null; }
}
async function directFetch(sock, jid, url, quoted) {
  const u = safeUrl(url);
  if (!u) return send(sock, jid, 'Downloads are disabled unless the URL is HTTPS and its hostname is listed in DOWNLOAD_HOSTS on Render. Social/video platform links are not supported by this direct-file command.', quoted);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(u, { signal: controller.signal, redirect: 'manual' });
    if (!response.ok || response.status >= 300) throw new Error('URL did not return a direct file.');
    const type = response.headers.get('content-type') || '';
    if (!/^(image|video|audio|application\/pdf)/i.test(type)) throw new Error('The URL is not a supported media/document file.');
    const len = Number(response.headers.get('content-length') || 0);
    if (len > 15 * 1024 * 1024) throw new Error('File is larger than 15 MB.');
    const array = Buffer.from(await response.arrayBuffer());
    if (array.length > 15 * 1024 * 1024) throw new Error('File is larger than 15 MB.');
    const ext = type.includes('video') ? 'mp4' : type.includes('audio') ? 'mp3' : type.includes('pdf') ? 'pdf' : 'jpg';
    await sock.sendMessage(jid, { document: array, mimetype: type, fileName: `junior-shazam.${ext}` }, { quoted });
  } catch (e) {
    await send(sock, jid, `Download failed: ${e.message}`, quoted);
  } finally { clearTimeout(timer); }
}
async function aiReply(question) {
  const endpoint = process.env.AI_API_URL;
  const key = process.env.AI_API_KEY;
  if (endpoint && key) {
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'default',
          messages: [{ role: 'system', content: 'You are JUNIOR SHAZAM MD, a concise and helpful WhatsApp assistant.' }, { role: 'user', content: question }]
        }),
        signal: AbortSignal.timeout(20000)
      });
      const data = await r.json();
      return data.choices?.[0]?.message?.content || data.output_text || 'The AI provider returned no text.';
    } catch { return 'AI provider is unavailable. Check your optional AI endpoint/key.'; }
  }
  const q = question.toLowerCase();
  if (q.includes('your name') || q.includes('who are you')) return 'I am JUNIOR SHAZAM MD, a WhatsApp assistant.';
  if (q.includes('time')) return `Server time: ${new Date().toLocaleString()}`;
  if (q.includes('commands')) return `Send ${PREFIX()}menu to see my commands.`;
  return 'I am running in free offline mode. For open-ended AI answers, add an AI_API_URL and a free-tier provider key in Render environment variables.';
}
const jokes = [
  'Why did the phone wear glasses? It lost its contacts.',
  'Why was the computer cold? It left its Windows open.',
  'I told my Wi-Fi a joke. It couldn’t connect.'
];
const riddles = [
  { q: 'What has keys but cannot open locks?', a: 'keyboard' },
  { q: 'What gets wetter the more it dries?', a: 'towel' },
  { q: 'What has a face and two hands but no arms or legs?', a: 'clock' }
];
const activeRiddles = new Map();

export async function handleMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  const sender = msg.key.participant || msg.key.remoteJid;
  const body = textOf(msg).trim();
  if (!body) return;

  // Low-frequency built-in auto replies; never sends unsolicited broadcasts.
  if (!body.startsWith(PREFIX())) {
    const auto = await loadAuto();
    if (auto.enabled) {
      const match = auto.items.find(x => body.toLowerCase().includes(String(x.trigger).toLowerCase()));
      if (match) await send(sock, jid, match.reply, msg);
    }
    return;
  }

  const now = Date.now();
  const last = rateLimits.get(sender) || 0;
  if (now - last < 1200) return;
  rateLimits.set(sender, now);
  const [commandRaw, ...args] = body.slice(PREFIX().length).trim().split(/\s+/);
  const command = (commandRaw || '').toLowerCase();
  const argText = args.join(' ');
  state.commandCount++;
  const reply = text => send(sock, jid, text, msg);

  if (['menu', 'help', 'commands'].includes(command)) return reply(helpText());
  if (command === 'ping') return reply('Pong! 🏓');
  if (command === 'alive') return reply(`JUNIOR SHAZAM MD is online.\nUptime: ${Math.floor((Date.now() - state.startedAt) / 1000)} seconds`);
  if (command === 'info') return reply(`JUNIOR SHAZAM MD\nBaileys WhatsApp bot\nPrefix: ${PREFIX()}\nPublic commands with admin-only moderation.`);
  if (command === 'owner') return reply(OWNER() ? `Owner: wa.me/${OWNER()}` : 'Owner number is not configured.');
  if (command === 'channel' || command === 'channelinfo') return reply(`JUNIOR SHAZAM channel:\n${CHANNEL()}\nUse the link to open the channel in WhatsApp.`);
  if (command === 'joke') return reply(jokes[Math.floor(Math.random() * jokes.length)]);
  if (command === 'coin') return reply(`🪙 ${Math.random() < 0.5 ? 'Heads' : 'Tails'}`);
  if (command === 'dice') return reply(`🎲 You rolled ${1 + Math.floor(Math.random() * 6)}.`);
  if (command === 'riddle') {
    const r = riddles[Math.floor(Math.random() * riddles.length)];
    activeRiddles.set(jid, r.a);
    return reply(`🧩 Riddle: ${r.q}\nReply with ${PREFIX()}answer <your answer>`);
  }
  if (command === 'answer') {
    const answer = activeRiddles.get(jid);
    if (!answer) return reply(`Start a riddle with ${PREFIX()}riddle.`);
    activeRiddles.delete(jid);
    return reply(argText.toLowerCase().trim() === answer ? 'Correct! 🎉' : `Not quite. The answer was: ${answer}`);
  }
  if (command === 'ai') return reply(await aiReply(argText || 'Hello!'));

  if (command === 'groupinfo') {
    if (!isGroup(jid)) return reply('This command works in groups only.');
    const meta = await sock.groupMetadata(jid);
    return reply(`Group: ${meta.subject}\nMembers: ${meta.participants.length}\nCreated: ${meta.creation ? new Date(meta.creation * 1000).toLocaleDateString() : 'Unknown'}`);
  }
  if (command === 'grouplink') {
    if (!isGroup(jid)) return reply('This command works in groups only.');
    const meta = await sock.groupMetadata(jid);
    if (!await isGroupAdmin(sock, jid, sender)) return reply('Only group admins can request the invite link.');
    const code = await sock.groupInviteCode(jid);
    return reply(`https://chat.whatsapp.com/${code}`);
  }
  if (['tagall', 'kick', 'promote', 'demote'].includes(command)) {
    if (!isGroup(jid)) return reply('This command works in groups only.');
    if (!await isGroupAdmin(sock, jid, sender)) return reply('Only group admins can use this command.');
    const meta = await sock.groupMetadata(jid);
    if (command === 'tagall') {
      const ids = meta.participants.map(p => p.id);
      return sock.sendMessage(jid, { text: `📢 ${argText || 'Attention everyone'}\n` + ids.map(id => `@${id.split('@')[0]}`).join(' '), mentions: ids });
    }
    const targets = mentionsFrom(msg);
    if (!targets.length) return reply(`Mention the member(s) you want to ${command}.`);
    const botId = sock.user?.id;
    if (targets.includes(botId)) return reply('I will not change my own group role.');
    const action = command === 'kick' ? 'remove' : command;
    await sock.groupParticipantsUpdate(jid, targets, action);
    return reply(`${command} completed for ${targets.length} member(s).`);
  }

  if (command === 'sticker') {
    const quoted = getQuotedMessage(msg);
    const source = msg.message?.imageMessage ? msg : quoted;
    if (!source) return reply(`Send an image with ${PREFIX()}sticker in the caption, or reply to an image with ${PREFIX()}sticker.`);
    const type = getContentType(source.message || {});
    if (type !== 'imageMessage') return reply('Sticker maker currently supports images. Reply to an image, not a text message.');
    try {
      const buffer = await mediaBuffer(sock, source);
      const sticker = await new Sticker(buffer, { pack: 'JUNIOR SHAZAM MD', author: 'Junior Shazam', type: StickerTypes.FULL, quality: 75 }).toBuffer();
      return sock.sendMessage(jid, { sticker }, { quoted: msg });
    } catch (e) { return reply(`Sticker creation failed: ${e.message}`); }
  }
  if (command === 'save') {
    const source = getQuotedMessage(msg) || (msg.message?.imageMessage || msg.message?.videoMessage || msg.message?.documentMessage ? msg : null);
    if (!source) return reply('Reply to an image, video, or document with ..save.');
    try {
      const buffer = await mediaBuffer(sock, source);
      await fs.mkdir(DOWNLOAD_DIR, { recursive: true });
      const type = getContentType(source.message);
      const ext = type === 'videoMessage' ? 'mp4' : type === 'imageMessage' ? 'jpg' : 'bin';
      const filename = `media-${Date.now()}.${ext}`;
      await fs.writeFile(path.join(DOWNLOAD_DIR, filename), buffer);
      return reply(`Saved ${filename} on the bot host. Note: Render Free storage is temporary and can be erased on restart/sleep.`);
    } catch (e) { return reply(`Could not save media: ${e.message}`); }
  }
  if (command === 'fetch') {
    if (!argText) return reply(`Usage: ${PREFIX()}fetch https://your-approved-host/file.mp4`);
    return directFetch(sock, jid, argText, msg);
  }
  if (command === 'autoreply') {
    if (!isOwner(sender)) return reply('Only the configured owner can change auto replies.');
    const auto = await loadAuto();
    const mode = args[0]?.toLowerCase();
    if (!['on', 'off'].includes(mode)) return reply(`Usage: ${PREFIX()}autoreply on or ${PREFIX()}autoreply off`);
    auto.enabled = mode === 'on';
    await saveAuto(auto);
    return reply(`Auto replies ${mode}.`);
  }
  if (command === 'addreply') {
    if (!isOwner(sender)) return reply('Only the configured owner can add auto replies.');
    const [trigger, ...rest] = argText.split('|');
    const response = rest.join('|').trim();
    if (!trigger?.trim() || !response) return reply(`Usage: ${PREFIX()}addreply trigger | response`);
    const auto = await loadAuto();
    auto.items = auto.items.filter(x => x.trigger.toLowerCase() !== trigger.trim().toLowerCase());
    auto.items.push({ trigger: trigger.trim().slice(0, 80), reply: response.slice(0, 500) });
    await saveAuto(auto);
    return reply('Auto reply saved.');
  }

  addLog(`Unknown command from ${sender}: ${command}`);
  return reply(`Unknown command. Send ${PREFIX()}menu for the command list.`);
}
