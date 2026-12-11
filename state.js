
export const state = {
  sock: null,
  connected: false,
  qr: null,
  qrUpdatedAt: null,
  startedAt: Date.now(),
  lastMessageAt: null,
  messagesHandled: 0,
  commandCount: 0,
  logs: []
};

export function addLog(message) {
  const entry = {
    time: new Date().toISOString(),
    message: String(message).slice(0, 300)
  };

  state.logs.unshift(entry);

  if (state.logs.length > 100) {
    state.logs.length = 100;
  }

  console.log(`[JUNIOR SHAZAM] ${entry.message}`);
}
