# JUNIOR SHAZAM MD WhatsApp Bot

A Baileys-based public-command bot with a protected admin dashboard and QR login.

## Important hosting warning (read first)

Render Free web services can sleep after 15 minutes without inbound HTTP/WebSocket messages, and their local filesystem is temporary. That means the WhatsApp session folder can disappear after a spin-down, restart, or redeploy, requiring a new QR scan. Render's free tier is suitable for testing, not reliable 24/7 WhatsApp operation. See Render's current free-instance documentation.

**Do not put a paid service on your account.** Select the Free instance only. If you need a more dependable free test, run the same project in Android Termux while the phone stays powered and connected to the internet. Android may still stop background apps to save battery.

Baileys is an unofficial WhatsApp Web library, not an official Meta API. It can break when WhatsApp changes its protocol. Use it only with an account you control, avoid bulk messages, and respect WhatsApp's terms.

## Included commands

Default prefix: `..` (change with `PREFIX`).

- General: `..menu`, `..help`, `..ping`, `..alive`, `..info`, `..owner`
- Groups: `..groupinfo`, `..tagall`, `..kick`, `..promote`, `..demote`, `..grouplink`
- Sticker: reply to an image with `..sticker`, or put `..sticker` in the image caption
- Media: `..save` saves replied media to the host; `..fetch URL` retrieves a direct file from an HTTPS host you explicitly allow
- Channel: `..channel`, `..channelinfo` show the configured WhatsApp channel URL
- Auto replies: owner-only `..autoreply on/off`, `..addreply trigger | response`
- Games: `..joke`, `..coin`, `..dice`, `..riddle`, `..answer <text>`
- AI: `..ai <question>` uses a small offline fallback. A compatible AI endpoint/key can be configured optionally.

Moderation commands require the sender to be a group admin. Auto-reply configuration requires the owner number. Public mode does not make dangerous admin commands public.

## Downloader and AI limitations

- `..fetch` is intentionally restricted to HTTPS hostnames listed in `DOWNLOAD_HOSTS`. This prevents a public bot from being used to fetch arbitrary internal/private network addresses. It accepts direct media/document files up to 15 MB, not YouTube/TikTok/Instagram pages.
- Platform downloaders often require external APIs, extraction software, or paid quotas. No paid downloader service is bundled.
- The built-in AI is offline and basic. Open-ended AI needs an external compatible endpoint. Set `AI_API_URL`, `AI_API_KEY`, and `AI_MODEL` only if you have a provider offering a free tier. Never post your key publicly.
- Channel tools display your channel URL. Automated channel-follow or channel-management actions are not included because availability varies by Baileys version and is not guaranteed by the stable API.

## 1. Prepare environment variables

Copy `.env.example` to `.env` for local use. Set:
- `ADMIN_PASSWORD`: a long, unique password for the dashboard
- `OWNER_NUMBER`: your WhatsApp number with country code, digits only (example format: `2567XXXXXXXX`)
- `PREFIX=..`
- `CHANNEL_URL`: your WhatsApp channel link

Keep `.env` and `auth_info_baileys/` private. Never upload them to GitHub or send them in chat.

## 2. Run locally or on Android Termux

Install Node.js 20 or newer. In Termux:
```bash
pkg update -y
pkg install nodejs-lts git -y
```
Extract this project, open its folder, then:
```bash
cp .env.example .env
nano .env
npm install
npm start
```
Open `http://localhost:10000` in your phone browser for the dashboard. Sign in with `ADMIN_PASSWORD`, load the QR, then in WhatsApp open **Settings → Linked devices → Link a device** and scan it. Keep Termux running; disable battery optimization for Termux if Android keeps stopping it.

## 3. Deploy to Render Free using Android

1. Create a GitHub account/repository if you do not already have one.
2. Extract this ZIP on Android (for example with ZArchiver).
3. Create a new **public** GitHub repository and upload the project files and folders. Do not upload `.env`, `node_modules`, or `auth_info_baileys`.
4. Open Render in your browser and choose **New → Web Service**.
5. Connect the GitHub repository.
6. Use:
   - Runtime: Node
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: **Free**
7. Add environment variables in Render:
   - `ADMIN_PASSWORD` = a long unique password
   - `OWNER_NUMBER` = your WhatsApp number with country code, digits only
   - `PREFIX` = `..`
   - `CHANNEL_URL` = your channel link
   - `DOWNLOAD_HOSTS` = leave blank unless you own/approve a direct-file host
   - `AI_API_URL`, `AI_API_KEY`, `AI_MODEL` = leave blank for offline mode
8. Deploy. Open the service's `onrender.com` URL, sign in, and load the QR.
9. Scan using WhatsApp → Settings → Linked devices → Link a device.

**Important:** Render Free storage is ephemeral. If the service restarts or sleeps and loses the auth folder, scan a new QR. Do not treat the free Render plan as a permanent 24/7 WhatsApp host.

## 4. Admin dashboard

Open the service URL in a browser. The dashboard password is `ADMIN_PASSWORD`. It shows connection status, QR login, message/command counters, and recent service logs. It does not expose your WhatsApp session keys.

## 5. Troubleshooting

- **No QR:** check Render logs; confirm the bot started and that WhatsApp is not already linked elsewhere.
- **QR expired:** press Load QR again and scan the newest code.
- **Logged out:** clear the auth folder only if running locally, restart, and scan a new QR.
- **Sticker error:** update dependencies and redeploy; send a normal image, not a view-once image.
- **Group commands fail:** the bot must be in the group and the person issuing the command must be a group admin.
- **Dashboard login fails:** verify `ADMIN_PASSWORD` in Render environment variables and redeploy.
- **Commands do not run:** send the exact prefix plus command, e.g. `..menu`.

## Security checklist

- Never commit `.env` or `auth_info_baileys/`.
- Never share QR codes or linked-device session files.
- Keep the dashboard password private.
- Only link a WhatsApp account you own or are authorized to use.
- Do not use the bot for spam, unsolicited bulk messages, fake followers, or account abuse.
