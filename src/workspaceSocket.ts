export type WorkspaceUpdate = 'latest' | 'reset';

export function subscribeToWorkspaceEvents(origin: string, token: string, onUpdate: (kind: WorkspaceUpdate) => void) {
  if (!origin.startsWith('https://')) return () => {};
  const url = origin.replace(/^https:/, 'wss:') + '/api/v1/events';
  let connection: WebSocket | undefined;
  let stopped = false;
  let delay = 1000;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  function reconnect() {
    if (stopped) return;
    retry = setTimeout(connect, delay);
    delay = Math.min(delay * 2, 30_000);
  }

  function connect() {
    let socket: WebSocket;
    try { socket = new WebSocket(url); }
    catch { reconnect(); return; }
    connection = socket;
    let authenticated = false;
    function send(payload: { type: string; token?: string }) {
      if (socket.readyState !== WebSocket.OPEN) return false;
      try { socket.send(JSON.stringify(payload)); return true; }
      catch { socket.close(); return false; }
    }
    deadline = setTimeout(() => socket.close(), 10_000);
    socket.onopen = () => {
      if (!stopped && connection === socket) send({ type: 'authenticate', token });
    };
    socket.onmessage = ({ data }) => {
      if (stopped || connection !== socket || typeof data !== 'string') return;
      let type: unknown;
      try { type = JSON.parse(data)?.type; } catch { return; }
      if (type === 'authenticated' && !authenticated) {
        authenticated = true;
        delay = 1000;
        clearTimeout(deadline);
        heartbeat = setInterval(() => {
          if (send({ type: 'ping' })) deadline = setTimeout(() => socket.close(), 10_000);
        }, 20_000);
        onUpdate('reset');
      } else if (type === 'pong') {
        if (authenticated) clearTimeout(deadline);
      } else if (authenticated && typeof type === 'string' && type !== 'authenticated') {
        onUpdate(type === 'messenger.changed' ? 'reset' : 'latest');
      }
    };
    socket.onerror = () => { if (!stopped && connection === socket) socket.close(); };
    socket.onclose = ({ code }) => {
      if (connection !== socket) return;
      connection = undefined;
      clearTimeout(deadline);
      clearInterval(heartbeat);
      if (![1008, 4401, 4403].includes(code)) reconnect();
    };
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(deadline);
    clearInterval(heartbeat);
    connection?.close();
  };
}
