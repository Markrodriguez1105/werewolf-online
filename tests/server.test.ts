import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { io, type Socket } from 'socket.io-client';
import { createAppServer } from '../src/server/app.ts';
import type { Reply, RoomView, Session } from '../src/shared/protocol.ts';

async function setup(t: TestContext, clientIpHeader?: string) {
  const server = createAppServer({ port: 0, host: '127.0.0.1', lanUrls: ['http://192.168.1.2:3000'], clientIpHeader });
  const port = await server.listen();
  const sockets: Socket[] = [];
  t.after(async () => { sockets.forEach(s => s.disconnect()); await server.close(); });
  const connect = async (extraHeaders?: Record<string, string>) => {
    const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], forceNew: true, extraHeaders });
    sockets.push(socket);
    const states: RoomView[] = [];
    socket.on('room:state', state => states.push(state));
    await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    return { socket, states };
  };
  return { connect, port };
}
function emit(socket: Socket, event: string, payload: unknown): Promise<Reply> {
  return new Promise((resolve, reject) => {
    socket.timeout(2000).emit(event, payload, (error: Error | null, reply: Reply) => error ? reject(error) : resolve(reply));
  });
}
async function stateWhere(states: RoomView[], predicate: (s: RoomView) => boolean) {
  const end = Date.now() + 2000;
  while (Date.now() < end) {
    const found = states.slice().reverse().find(predicate);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Expected room state was not received');
}

type Client = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['connect']>>;
/** A host and six ready players, who are separate people. */
async function table(connect: () => Promise<Client>) {
  const host = await connect();
  const hostSession = (await emit(host.socket, 'room:create', { name: 'Hana' })).session!;
  const clients: Client[] = [], sessions: Session[] = [];
  for (const name of ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Flo']) {
    const client = await connect(); clients.push(client);
    const reply = await emit(client.socket, 'room:join', { name, code: hostSession.code });
    assert.equal(reply.ok, true, reply.error); sessions.push(reply.session!);
    assert.equal((await emit(client.socket, 'room:action', { type: 'ready', ready: true })).ok, true);
  }
  return { host, hostSession, clients, sessions };
}

// Catches accidentally public session secrets and bypassed room/name validation.
test('room creation normalizes names and never broadcasts session tokens', async t => {
  const { connect, port } = await setup(t);
  const a = await connect();
  assert.equal((await emit(a.socket, 'room:create', { name: '\u0000bad' })).ok, false);
  const reply = await emit(a.socket, 'room:create', { name: '  Ada   Lovelace  ' });
  assert.equal(reply.ok, true);
  assert.match(reply.session!.code, /^[A-HJ-NP-Z2-9]{6}$/);
  const state = await stateWhere(a.states, s => s.code === reply.session!.code);
  assert.equal(state.hostName, 'Ada Lovelace');
  assert.deepEqual(state.players, [], 'the host does not take a seat');
  assert.equal(state.settings.wolves, 1, 'an empty table suggests the smallest deck');
  assert.equal(state.hostId, reply.session!.playerId);
  assert.equal(JSON.stringify(state).includes(reply.session!.token), false);
  const network = await fetch(`http://127.0.0.1:${port}/api/network`).then(r => r.json());
  assert.deepEqual(network, { urls: ['http://192.168.1.2:3000'] });
  const health = await fetch(`http://127.0.0.1:${port}/api/health`).then(r => r.json()) as { ok: boolean; version: string };
  assert.equal(health.ok, true);
  // The commit is absent when the game runs from a download without Git.
  assert.match(health.version, /^\d+\.\d+\.\d+( \([0-9a-f]{7}\))?$/);
});

test('lobby rejects duplicate names, unauthorized settings and malformed actions', async t => {
  const { connect } = await setup(t);
  const a = await connect(), b = await connect();
  const session = (await emit(a.socket, 'room:create', { name: 'Ada' })).session!;
  assert.equal((await emit(b.socket, 'room:join', { code: session.code, name: ' ada ' })).ok, false);
  assert.equal((await emit(b.socket, 'room:join', { code: session.code.toLowerCase(), name: 'Ben' })).ok, true);
  assert.equal((await emit(b.socket, 'room:action', { type: 'settings', settings: { wolves: 1 } })).ok, false);
  assert.equal((await emit(a.socket, 'room:action', { type: 'settings', settings: { wolves: 99 } })).ok, false);
  assert.equal((await emit(a.socket, 'room:action', { type: 'settings', settings: { unexpected: true } })).ok, false);
  for (const payload of [null, {}, { type: 'ready', ready: 'yes' }, { type: 'night', targetId: 123 }]) {
    assert.equal((await emit(a.socket, 'room:action', payload)).ok, false);
  }
  assert.equal((await emit(a.socket, 'room:action', { type: 'start' })).ok, false);
});

test('resume requires the secret and replaces the previous connection', async t => {
  const { connect } = await setup(t);
  const a = await connect(), b = await connect();
  const session = (await emit(a.socket, 'room:create', { name: 'Ada' })).session!;
  assert.equal((await emit(b.socket, 'room:resume', { ...session, token: 'wrong' })).ok, false);
  const disconnected = new Promise(resolve => a.socket.once('disconnect', resolve));
  assert.equal((await emit(b.socket, 'room:resume', session)).ok, true);
  await disconnected;
  const state = await stateWhere(b.states, s => s.youId === session.playerId);
  assert.equal(state.hostConnected, true);
});

// Catches a dropped connection handing a player the host's view of every role.
test('a host who loses connection keeps the table and can come back to it', async t => {
  const { connect } = await setup(t);
  const { host, hostSession, clients } = await table(connect);
  await emit(host.socket, 'room:action', { type: 'start' });
  host.socket.disconnect();
  const waiting = await stateWhere(clients[0].states, s => !s.hostConnected);
  assert.equal(waiting.hostId, hostSession.playerId);
  assert.equal(waiting.phase, 'reveal');
  const back = await connect();
  assert.equal((await emit(back.socket, 'room:resume', hostSession)).ok, true);
  const state = await stateWhere(back.states, s => s.phase === 'reveal');
  assert.equal(state.players.every(p => p.role), true);
  await stateWhere(clients[0].states, s => s.hostConnected);
});

// Catches a match nobody can run, or a new host who still has a seat.
test('a host who leaves ends the match and hands the table to a connected player', async t => {
  const { connect } = await setup(t);
  const { host, hostSession, clients, sessions } = await table(connect);
  await emit(host.socket, 'room:action', { type: 'start' });
  clients[0].socket.disconnect();
  await stateWhere(host.states, s => s.phase === 'reveal' && s.players.some(p => !p.connected));
  assert.equal((await emit(host.socket, 'room:action', { type: 'leave' })).ok, true);
  const state = await stateWhere(clients[1].states, s => s.phase === 'lobby' && s.hostId === sessions[1].playerId);
  assert.equal(state.hostName, 'Ben');
  assert.deepEqual(state.players.map(p => p.name), ['Cleo', 'Dan', 'Eve', 'Flo']);
  assert.equal(state.players.some(p => p.ready || p.role), false);
  assert.equal((await emit(host.socket, 'room:resume', hostSession)).ok, false);
  assert.equal((await emit(clients[1].socket, 'room:action', { type: 'settings', settings: { guard: true } })).ok, true);
});

// Catches a lobby losing its host to a dropped connection, or being left with a host who has gone.
test('in the lobby, only a host who leaves is replaced, and by a connected player', async t => {
  const { connect } = await setup(t);
  const { host, hostSession, clients, sessions } = await table(connect);
  await emit((await connect()).socket, 'room:join', { name: 'Gus', code: hostSession.code });
  const full = await stateWhere(clients[1].states, s => s.players.length === 7);
  assert.equal(full.settings.wolves, 1, 'the host does not count towards the suggested wolves');
  host.socket.disconnect();
  const waiting = await stateWhere(clients[1].states, s => !s.hostConnected);
  assert.equal(waiting.hostId, hostSession.playerId);
  assert.equal(waiting.players.length, 7);
  const back = await connect();
  assert.equal((await emit(back.socket, 'room:resume', hostSession)).ok, true);
  clients[0].socket.disconnect();
  await stateWhere(back.states, s => s.players.some(p => !p.connected));
  assert.equal((await emit(back.socket, 'room:action', { type: 'leave' })).ok, true);
  const state = await stateWhere(clients[1].states, s => s.hostId === sessions[1].playerId);
  assert.deepEqual(state.players.map(p => p.name), ['Ada', 'Cleo', 'Dan', 'Eve', 'Flo', 'Gus']);
});

// Catches an absent player being made host of a room that nobody present can then run.
test('a room closes when its host leaves and no player is connected', async t => {
  const { connect } = await setup(t);
  const host = await connect(), player = await connect(), late = await connect();
  const { code } = (await emit(host.socket, 'room:create', { name: 'Hana' })).session!;
  await emit(player.socket, 'room:join', { name: 'Ada', code });
  player.socket.disconnect();
  await stateWhere(host.states, s => s.players.some(p => !p.connected));
  assert.equal((await emit(host.socket, 'room:action', { type: 'leave' })).ok, true);
  assert.match((await emit(late.socket, 'room:join', { name: 'Ben', code })).error!, /Room not found/);
});

test('leaving the lobby removes the seat and invalidates its session', async t => {
  const { connect } = await setup(t);
  const a = await connect(), b = await connect();
  const { code } = (await emit(a.socket, 'room:create', { name: 'Ada' })).session!;
  const session = (await emit(b.socket, 'room:join', { name: 'Ben', code })).session!;
  await stateWhere(a.states, s => s.players.length === 1);
  assert.equal((await emit(b.socket, 'room:action', { type: 'leave' })).ok, true);
  await stateWhere(a.states, s => s.players.length === 0 && s === a.states.at(-1));
  assert.equal((await emit(b.socket, 'room:resume', session)).ok, false);
});

test('six ready players start with private roles while the host only supervises', async t => {
  const { connect } = await setup(t);
  const { host, hostSession, clients, sessions } = await table(connect);
  await emit(clients[0].socket, 'room:action', { type: 'ready', ready: false });
  assert.equal((await emit(host.socket, 'room:action', { type: 'start' })).ok, false);
  await emit(clients[0].socket, 'room:action', { type: 'ready', ready: true });
  assert.equal((await emit(clients[1].socket, 'room:action', { type: 'start' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'start' })).ok, true);
  const supervised = await stateWhere(host.states, s => s.phase === 'reveal');
  assert.deepEqual(supervised.players.map(p => p.id), sessions.map(s => s.playerId));
  assert.equal(supervised.players.every(p => p.role), true);
  assert.equal(supervised.ownRole, undefined);
  assert.equal(JSON.stringify(supervised).includes(sessions[0].token), false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'acknowledge' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'reveal' })).ok, false);
  for (const client of clients) {
    const state = await stateWhere(client.states, s => s.phase === 'reveal');
    assert.ok(state.ownRole);
    assert.equal(state.players.some(p => p.id !== state.youId && p.role !== undefined), false);
    assert.equal(state.pending, undefined);
    assert.equal((await emit(client.socket, 'room:action', { type: 'acknowledge' })).ok, true);
  }
  for (const client of [host, ...clients]) await stateWhere(client.states, s => s.phase === 'night');
  assert.equal((await emit(host.socket, 'room:action', { type: 'night', targetId: sessions[0].playerId })).ok, false);
  const extra = await connect();
  assert.equal((await emit(extra.socket, 'room:join', { name: 'Extra', code: hostSession.code })).ok, false);
});

// Catches a night timer coming back, a player ending the night, or a late tap skipping dawn.
test('the night lasts until the host ends it', async t => {
  const { connect } = await setup(t);
  const { host, clients, sessions } = await table(connect);
  await emit(host.socket, 'room:action', { type: 'start' });
  for (const client of clients) await emit(client.socket, 'room:action', { type: 'acknowledge' });
  await stateWhere(host.states, s => s.phase === 'night');
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 60 * 60_000;
    await new Promise(resolve => setTimeout(resolve, 600));
    assert.equal(host.states.at(-1)!.phase, 'night');
  } finally { Date.now = originalNow; }
  assert.equal((await emit(clients[0].socket, 'room:action', { type: 'advance', phase: 'night' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'morning' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'night' })).ok, true);
  const morning = await stateWhere(host.states, s => s.phase === 'morning');
  assert.equal(morning.deadline, null);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'night' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'morning' })).ok, true);
  assert.ok((await stateWhere(host.states, s => s.phase === 'discussion')).deadline);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'discussion' })).ok, true);
  assert.ok((await stateWhere(host.states, s => s.phase === 'vote')).deadline);
  assert.equal((await emit(host.socket, 'room:action', { type: 'vote', targetId: sessions[0].playerId })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'vote' })).ok, false);
});

test('disconnected lobby players block start and active-game leaves preserve seats for reconnection', async t => {
  const { connect } = await setup(t);
  const { host, clients, sessions } = await table(connect);
  clients[5].socket.disconnect();
  await stateWhere(host.states, s => s.players.some(p => p.id === sessions[5].playerId && !p.connected));
  assert.equal((await emit(host.socket, 'room:action', { type: 'start' })).ok, false);
  const replacement = await connect();
  assert.equal((await emit(replacement.socket, 'room:resume', sessions[5])).ok, true);
  assert.equal((await emit(host.socket, 'room:action', { type: 'start' })).ok, true);
  assert.equal((await emit(replacement.socket, 'room:action', { type: 'leave' })).ok, true);
  const state = await stateWhere(host.states, s => s.phase === 'reveal' && s.players.some(p => p.id === sessions[5].playerId && !p.connected));
  assert.equal(state.players.length, 6);
  assert.equal((await emit(replacement.socket, 'room:resume', sessions[5])).ok, true);
});

test('rooms hold a host and 16 players', async t => {
  const { connect } = await setup(t);
  const host = await connect();
  const session = (await emit(host.socket, 'room:create', { name: 'Host' })).session!;
  for (let i = 1; i <= 16; i++) {
    const client = await connect();
    assert.equal((await emit(client.socket, 'room:join', { name: `Player ${i}`, code: session.code })).ok, true);
  }
  const extra = await connect();
  assert.equal((await emit(extra.socket, 'room:join', { name: 'Extra', code: session.code })).ok, false);
});

test('creation attempts are bounded per address', async t => {
  const { connect } = await setup(t);
  const client = await connect();
  let accepted = 0;
  for (let i = 0; i < 11; i++) {
    const result = await emit(client.socket, 'room:create', { name: `Host ${i}` });
    if (result.ok) { accepted++; await emit(client.socket, 'room:action', { type: 'leave' }); }
  }
  assert.equal(accepted, 10);
});

async function createRooms(socket: Socket, count: number) {
  let accepted = 0;
  for (let i = 0; i < count; i++) {
    if ((await emit(socket, 'room:create', { name: 'Host' })).ok) { accepted++; await emit(socket, 'room:action', { type: 'leave' }); }
  }
  return accepted;
}

// Catches every online player sharing one limit because the proxy's address is used.
test('behind a proxy, limits follow the address in the configured header', async t => {
  const { connect } = await setup(t, 'CF-Connecting-IP');
  const first = await connect({ 'cf-connecting-ip': '203.0.113.1' });
  const sameAddress = await connect({ 'cf-connecting-ip': '203.0.113.1' });
  const other = await connect({ 'cf-connecting-ip': '203.0.113.2' });
  assert.equal(await createRooms(first.socket, 11), 10);
  assert.equal(await createRooms(sameAddress.socket, 1), 0);
  assert.equal(await createRooms(other.socket, 1), 1);
});

// Catches players escaping the limit by inventing an address header.
test('address headers are ignored unless configured', async t => {
  const { connect } = await setup(t);
  const first = await connect({ 'cf-connecting-ip': '203.0.113.1' });
  const spoofed = await connect({ 'cf-connecting-ip': '203.0.113.2' });
  assert.equal(await createRooms(first.socket, 10), 10);
  assert.equal(await createRooms(spoofed.socket, 1), 0);
});

test('discovered LAN addresses include the actual assigned server port', async t => {
  const server = createAppServer({ host: '127.0.0.1', port: 0 });
  t.after(() => server.close());
  const port = await server.listen();
  const network = await fetch(`http://127.0.0.1:${port}/api/network`).then(r => r.json()) as { urls: string[] };
  for (const url of network.urls) assert.equal(new URL(url).port, String(port));
});

test('a vote received after its deadline cannot change the resolved ballot', async t => {
  const { connect } = await setup(t);
  const { host, clients, sessions } = await table(connect);
  await emit(host.socket, 'room:action', { type: 'settings', settings: { voteSeconds: 10 } }); // Socket.IO drops a client whose clock jumps 45 seconds.
  await emit(host.socket, 'room:action', { type: 'start' });
  for (const client of clients) await emit(client.socket, 'room:action', { type: 'acknowledge' });
  for (const phase of ['night', 'morning', 'discussion']) assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase })).ok, true);
  const vote = await stateWhere(clients[0].states, s => s.phase === 'vote');
  const originalNow = Date.now;
  const offset = vote.deadline! - originalNow() + 1;
  try {
    Date.now = () => originalNow() + offset;
    const result = await emit(clients[0].socket, 'room:action', { type: 'vote', targetId: sessions[1].playerId });
    assert.equal(result.ok, false, JSON.stringify(result));
    const night = await stateWhere(clients[0].states, s => s.phase === 'night' && s.round === 2);
    assert.deepEqual(night.voteTally, {});
  } finally { Date.now = originalNow; }
});

test('only the host can remove disconnected lobby seats and removed sessions cannot resume', async t => {
  const { connect } = await setup(t);
  const a = await connect(), b = await connect(), c = await connect();
  const host = (await emit(a.socket, 'room:create', { name: 'Ada' })).session!;
  const guest = (await emit(b.socket, 'room:join', { name: 'Ben', code: host.code })).session!;
  await emit(c.socket, 'room:join', { name: 'Cleo', code: host.code });
  assert.equal((await emit(a.socket, 'room:action', { type: 'remove', playerId: guest.playerId })).ok, false);
  b.socket.disconnect();
  await stateWhere(a.states, s => s.players.some(p => p.id === guest.playerId && !p.connected));
  assert.equal((await emit(c.socket, 'room:action', { type: 'remove', playerId: guest.playerId })).ok, false);
  assert.equal((await emit(a.socket, 'room:action', { type: 'remove', playerId: guest.playerId })).ok, true);
  await stateWhere(a.states, s => s.players.length === 1 && s.players[0].name === 'Cleo');
  const replacement = await connect();
  assert.equal((await emit(replacement.socket, 'room:resume', guest)).ok, false);
});

test('host can reset a stalled reveal to a clean lobby while guests cannot', async t => {
  const { connect } = await setup(t);
  const { host, clients, sessions } = await table(connect);
  await emit(host.socket, 'room:action', { type: 'start' });
  clients[5].socket.disconnect();
  await stateWhere(host.states, s => s.phase === 'reveal' && s.players.some(p => !p.connected));
  assert.equal((await emit(clients[1].socket, 'room:action', { type: 'reset' })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'reset' })).ok, true);
  const lobby = await stateWhere(host.states, s => s.phase === 'lobby' && s === host.states.at(-1));
  assert.equal(lobby.players.length, 5);
  assert.equal(lobby.players.some(p => p.ready || p.role !== undefined), false);
  assert.equal(lobby.ownRole, undefined);
  const replacement = await connect();
  assert.equal((await emit(replacement.socket, 'room:resume', sessions[5])).ok, false);
});

// Catches dropped mode updates, unknown modes, and guests changing the host's chosen rules.
test('only the host can choose one of the four supported modes', async t => {
  const { connect } = await setup(t);
  const host = await connect(), guest = await connect();
  const session = (await emit(host.socket, 'room:create', { name: 'Ada' })).session!;
  await emit(guest.socket, 'room:join', { name: 'Ben', code: session.code });
  const initial = await stateWhere(host.states, s => s.phase === 'lobby');
  assert.equal(initial.settings.mode, 'classic');
  assert.equal((await emit(guest.socket, 'room:action', { type: 'settings', settings: { mode: 'no-seer' } })).ok, false);
  for (const mode of ['no-seer', 'infected', 'secret-pact', 'classic']) {
    const result = await emit(host.socket, 'room:action', { type: 'settings', settings: { mode } });
    assert.equal(result.ok, true, result.error);
    await stateWhere(guest.states, s => s.settings.mode === mode);
  }
  for (const mode of ['unknown', '', null, 4, {}, ['classic']]) {
    assert.equal((await emit(host.socket, 'room:action', { type: 'settings', settings: { mode } })).ok, false);
  }
});

async function startMode(t: TestContext, mode: 'classic' | 'no-seer' | 'infected' | 'secret-pact') {
  const { connect } = await setup(t);
  const { host, clients } = await table(connect);
  const settings = await emit(host.socket, 'room:action', { type: 'settings', settings: { mode } });
  assert.equal(settings.ok, true, settings.error);
  assert.equal((await emit(host.socket, 'room:action', { type: 'start' })).ok, true);
  for (const c of clients) await emit(c.socket, 'room:action', { type: 'acknowledge' });
  const views = await Promise.all(clients.map(c => stateWhere(c.states, s => s.phase === 'night')));
  return { host, clients, views };
}

test('wolf action kinds are validated and nonwolves cannot request infection', async t => {
  const { clients, views } = await startMode(t, 'infected');
  const wolfIndex = views.findIndex(s => s.ownRole === 'werewolf');
  const seerIndex = views.findIndex(s => s.ownRole === 'seer');
  const targetId = views[seerIndex].youId;
  for (const kind of ['INVALID', null, 1, {}, ['infect']]) {
    assert.equal((await emit(clients[wolfIndex].socket, 'room:action', { type: 'night', targetId, kind })).ok, false);
  }
  assert.equal((await emit(clients[seerIndex].socket, 'room:action', { type: 'night', targetId: views[wolfIndex].youId, kind: 'infect' })).ok, false);
  const result = await emit(clients[wolfIndex].socket, 'room:action', { type: 'night', targetId, kind: 'infect' });
  assert.equal(result.ok, true, result.error);
  const wolf = await stateWhere(clients[wolfIndex].states, s => s.ownWolfAction === 'infect');
  assert.equal(wolf.infectionAvailable, true);
  for (let i = 0; i < views.length; i++) {
    if (i === wolfIndex) continue;
    const state = clients[i].states.at(-1)!;
    assert.equal(state.wolfActionSelections, undefined);
    assert.equal(state.infectionAvailable, undefined);
    assert.equal(state.ownWolfAction, undefined);
    assert.equal(state.witch, undefined);
  }
});

test('Witch choice payloads are validated and visible only to the Witch', async t => {
  const { host, clients, views } = await startMode(t, 'no-seer');
  const witchIndex = views.findIndex(s => s.ownRole === 'witch');
  const wolfIndex = views.findIndex(s => s.ownRole === 'werewolf');
  const drunkIndex = views.findIndex(s => s.ownRole === 'drunk');
  assert.ok(witchIndex >= 0 && wolfIndex >= 0 && drunkIndex >= 0);
  const witchId = views[witchIndex].youId;
  const wolfId = views[wolfIndex].youId;
  const selected = await emit(clients[wolfIndex].socket, 'room:action', { type: 'night', targetId: witchId });
  assert.equal(selected.ok, true, selected.error);
  assert.equal((await emit(clients[drunkIndex].socket, 'room:action', { type: 'night', targetId: wolfId })).ok, false);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'night' })).ok, true);
  for (const client of clients) await stateWhere(client.states, s => s.phase === 'witch');
  const witch = clients[witchIndex].states.at(-1)!;
  assert.equal(witch.witch?.attackTargetId, witchId);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'night' })).ok, false);
  for (const choice of [null, {}, { heal: 'yes', poisonTargetId: null }, { heal: false }, { heal: true, poisonTargetId: 12 }, { heal: true, poisonTargetId: 'x'.repeat(65) }, { heal: true, poisonTargetId: null, extra: true }]) {
    assert.equal((await emit(clients[witchIndex].socket, 'room:action', { type: 'witch', choice })).ok, false);
  }
  assert.equal((await emit(clients[drunkIndex].socket, 'room:action', { type: 'witch', choice: { heal: true, poisonTargetId: wolfId } })).ok, false);
  const accepted = await emit(clients[witchIndex].socket, 'room:action', { type: 'witch', choice: { heal: true, poisonTargetId: wolfId } });
  assert.equal(accepted.ok, true, accepted.error);
  const chosen = await stateWhere(clients[witchIndex].states, s => s.witch?.choice?.heal === true);
  assert.deepEqual(chosen.witch?.choice, { heal: true, poisonTargetId: wolfId });
  for (let i = 0; i < clients.length; i++) {
    if (i === witchIndex) continue;
    const other = clients[i].states.at(-1)!;
    assert.equal(other.witch, undefined);
    assert.equal(other.phase, 'witch');
    assert.equal(other.players.some(p => p.id !== other.youId && p.role !== undefined), false);
  }
  const cleared = await emit(clients[witchIndex].socket, 'room:action', { type: 'witch', choice: { heal: false, poisonTargetId: null } });
  assert.equal(cleared.ok, true, cleared.error);
  assert.equal((await emit(host.socket, 'room:action', { type: 'advance', phase: 'witch' })).ok, true);
  const late = await emit(clients[witchIndex].socket, 'room:action', { type: 'witch', choice: { heal: true, poisonTargetId: wolfId } });
  assert.equal(late.ok, false);
  const morning = await stateWhere(clients[witchIndex].states, s => s.phase === 'morning');
  assert.equal(morning.players.find(p => p.id === witchId)?.alive, false);
  assert.equal(morning.players.find(p => p.id === wolfId)?.alive, true);
});

test('Secret Pact partner identity is private to exactly the linked pair', async t => {
  const { clients, views } = await startMode(t, 'secret-pact');
  const partners = views.filter(view => view.pactPartnerId !== undefined);
  assert.equal(partners.length, 2);
  assert.equal(partners[0].pactPartnerId, partners[1].youId);
  assert.equal(partners[1].pactPartnerId, partners[0].youId);
  for (const client of clients) {
    const state = client.states.at(-1)!;
    assert.equal('pact' in state, false);
    assert.equal('witchChoice' in state, false);
    assert.equal('infectedIds' in state, false);
    const partner = state.players.find(p => p.id === state.pactPartnerId);
    if (partner && state.ownRole !== 'werewolf') assert.equal(partner.role, undefined);
  }
});
