import assert from 'node:assert/strict';
import { test } from 'node:test';
import { subscribeToWorkspaceEvents } from '../src/workspaceSocket.ts';

function setup(t) {
  const sockets = [];
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    sent = [];
    constructor(url) {
      this.url = url;
      sockets.push(this);
    }
    send(payload) { this.sent.push(JSON.parse(payload)); }
    message(data) { this.onmessage?.({ data }); }
    close(code = 1006) {
      this.readyState = 3;
      this.onclose?.({ code });
    }
  }
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const nativeSocket = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = nativeSocket; });
  const updates = [];
  const stop = subscribeToWorkspaceEvents('https://test.example', 'test-token', kind => updates.push(kind));
  t.after(stop);
  return { sockets, updates, stop };
}

test('authenticates on the secure socket and dispatches updates after authentication only', t => {
  const { sockets, updates } = setup(t);
  const [socket] = sockets;
  assert.equal(socket.url, 'wss://test.example/api/v1/events');
  socket.message('{"type":"message.created"}');
  assert.deepEqual(updates, []);
  socket.onopen();
  assert.deepEqual(socket.sent, [{ type: 'authenticate', token: 'test-token' }]);
  socket.message('{"type":"authenticated"}');
  socket.message('malformed');
  socket.message('{"type":"message.created"}');
  socket.message('{"type":"messenger.changed"}');
  assert.deepEqual(updates, ['reset', 'latest', 'reset']);
});

test('reconnects after a dropped connection and clears timers on unsubscribe', t => {
  const { sockets, updates, stop } = setup(t);
  sockets[0].message('{"type":"authenticated"}');
  sockets[0].close();
  t.mock.timers.tick(1000);
  sockets[1].message('{"type":"authenticated"}');
  assert.deepEqual(updates, ['reset', 'reset']);
  stop();
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 2);
});

test('requires a heartbeat response and waits for a new session after an auth denial', t => {
  const { sockets } = setup(t);
  const [socket] = sockets;
  socket.message('{"type":"authenticated"}');
  t.mock.timers.tick(20_000);
  assert.deepEqual(socket.sent, [{ type: 'ping' }]);
  socket.message('{"type":"pong"}');
  t.mock.timers.tick(20_000);
  assert.equal(socket.sent.length, 2);
  t.mock.timers.tick(10_000);
  assert.equal(socket.readyState, 3);
  t.mock.timers.tick(1000);
  sockets[1].close(4401);
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 2);
});
