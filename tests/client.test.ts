import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GameSettings, Rules, ShareRoom, Story } from '../src/client/panels.tsx';
import { Ended, Home, Host, HostOffline, Lobby } from '../src/client/screens.tsx';
import { eligibleTargets, hunchTargets, infectedRound, inviteUrl, lastVerdict, moderatorNarration, packLine, parseSession, seatLayout } from '../src/client/game-ui.ts';
import { createGame, submitVote, viewForPlayer } from '../src/game/engine.ts';
import { DEFAULT_SETTINGS, type RoomView } from '../src/shared/protocol.ts';

const room = (overrides: Partial<RoomView> = {}): RoomView => ({
  code: 'ABCDEF', hostId: 'h', hostName: 'Hana', hostConnected: true, youId: 'a', lanUrls: [], phase: 'night', round: 1,
  players: [
    { id: 'a', name: 'Ana', alive: true, connected: true, ready: true },
    { id: 'b', name: 'Bea', alive: true, connected: true, ready: true },
    { id: 'c', name: 'Cal', alive: true, connected: true, ready: true },
    { id: 'd', name: 'Dan', alive: false, connected: true, ready: true },
  ], settings: DEFAULT_SETTINGS, deadline: null, winner: null, events: [],
  ownRole: 'seer', investigations: [], hasSubmitted: false, hasAcknowledged: false,
  runoffCandidates: null, voteTally: null, lastEliminated: [], ...overrides,
});

test('night selectors exclude self, dead players, wolf teammates and last guarded player', () => {
  assert.deepEqual(eligibleTargets(room()).map(p => p.id), ['b', 'c']);
  assert.deepEqual(eligibleTargets(room({ ownRole: 'werewolf', wolfIds: ['a', 'b'] })).map(p => p.id), ['c']);
  assert.deepEqual(eligibleTargets(room({ ownRole: 'guard', forbiddenGuardTarget: 'b' })).map(p => p.id), ['c']);
  assert.deepEqual(eligibleTargets(room({ ownRole: 'villager' })), []);
  assert.deepEqual(eligibleTargets(room({ players: room().players.map(p => p.id === 'a' ? { ...p, alive: false } : p) })), []);
});

test('a runoff selector allows only living tied candidates other than oneself', () => {
  assert.deepEqual(eligibleTargets(room({ phase: 'vote', runoffCandidates: ['a', 'c', 'd'] })).map(p => p.id), ['c']);
  assert.deepEqual(eligibleTargets(room({ phase: 'discussion' })), []);
});

test('localhost invites use the LAN address while phone invites preserve the reachable origin', () => {
  assert.equal(inviteUrl('http://localhost:3000', ['http://192.168.1.8:3000'], 'ABCDEF'), 'http://192.168.1.8:3000/?room=ABCDEF');
  assert.equal(inviteUrl('http://192.168.1.9:3000', ['http://192.168.1.8:3000'], 'ABCDEF'), 'http://192.168.1.9:3000/?room=ABCDEF');
  assert.equal(inviteUrl('http://localhost:3000', [], 'ABCDEF'), 'http://localhost:3000/?room=ABCDEF');
});

test('malformed stored sessions cannot be sent as a resume identity', () => {
  assert.equal(parseSession('{broken'), null);
  assert.equal(parseSession('{"code":"ABCDEF"}'), null);
  assert.equal(parseSession('null'), null);
  assert.deepEqual(parseSession('{"code":"ABCDEF","playerId":"a","token":"private","role":"werewolf"}'), { code: 'ABCDEF', playerId: 'a', token: 'private' });
});

test('only a living Witch selects poison targets in the potion stage, excluding self and dead players', () => {
  assert.deepEqual(eligibleTargets(room({ ownRole: 'witch' })), []);
  assert.deepEqual(eligibleTargets(room({ ownRole: 'drunk' })), []);
  const witch = room({ phase: 'witch', ownRole: 'witch', witch: { healAvailable: true, killAvailable: true, attackTargetId: 'a', choice: null } });
  assert.deepEqual(eligibleTargets(witch).map(p => p.id), ['b', 'c']);
  assert.deepEqual(eligibleTargets({ ...witch, witch: { ...witch.witch!, killAvailable: false } }), []);
  assert.deepEqual(eligibleTargets(room({ phase: 'witch', ownRole: 'villager' })), []);
});

test('infection targets do not disclose hidden special-role eligibility', () => {
  const infected = room({ settings: { ...DEFAULT_SETTINGS, mode: 'infected' }, ownRole: 'werewolf', wolfIds: ['a'], ownWolfAction: 'infect' });
  assert.deepEqual(eligibleTargets(infected).map(p => p.id), ['b', 'c']);
  assert.deepEqual(eligibleTargets({ ...infected, players: infected.players.map(p => p.id === 'b' ? { ...p, role: 'guard' as const } : p) }).map(p => p.id), ['b', 'c']);
});

test('moderator narration is identical for everyone despite infection, Witch and pact secrets', () => {
  const publicRoom = room({ settings: { ...DEFAULT_SETTINGS, mode: 'no-seer' }, phase: 'witch' });
  const privateRoom = { ...publicRoom, ownRole: 'witch' as const, wasInfected: true, pactPartnerId: 'c', ownTarget: 'b', witch: { healAvailable: true, killAvailable: true, attackTargetId: 'b', choice: { heal: true, poisonTargetId: 'c' } } };
  assert.equal(moderatorNarration(privateRoom), moderatorNarration(publicRoom));
  assert.ok(moderatorNarration(publicRoom).length > 25);
  assert.notEqual(moderatorNarration(room({ round: 1 })), moderatorNarration(room({ round: 2 })));
  assert.notEqual(moderatorNarration(room({ phase: 'morning', lastEliminated: [] })), moderatorNarration(room({ phase: 'morning', lastEliminated: ['d'] })));
  assert.notEqual(moderatorNarration(room({ phase: 'night', settings: { ...DEFAULT_SETTINGS, mode: 'classic' } })), moderatorNarration(room({ phase: 'night', settings: { ...DEFAULT_SETTINGS, mode: 'no-seer' } })));
});

test('seats never overlap or leave the table for any player count', () => {
  for (let count = 0; count <= 16; count++) {
    const seats = seatLayout(count);
    assert.equal(seats.length, count);
    for (const [i, a] of seats.entries()) {
      assert.ok(a.x >= 12 && a.x <= 88 && a.y >= 11 && a.y <= 86, `${count}:${i}`);
      for (const b of seats.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= 24 || Math.abs(a.y - b.y) >= 25, `${count}:${i}`);
    }
  }
});

test('only living players without a real action get a hunch', () => {
  assert.deepEqual(hunchTargets(room({ ownRole: 'villager' })).map(p => p.id), ['b', 'c']);
  assert.deepEqual(hunchTargets(room({ ownRole: 'drunk' })).map(p => p.id), ['b', 'c']);
  assert.deepEqual(hunchTargets(room({ ownRole: 'witch' })).map(p => p.id), ['b', 'c']);
  for (const ownRole of ['werewolf', 'seer', 'guard'] as const) {
    assert.deepEqual(hunchTargets(room({ ownRole })), []);
    assert.deepEqual(hunchTargets(room({ ownRole, phase: 'witch' })).map(p => p.id), ['b', 'c']);
  }
  assert.deepEqual(hunchTargets(room({ ownRole: 'witch', phase: 'witch' })), []);
  assert.deepEqual(hunchTargets(room({ ownRole: 'villager', phase: 'vote' })), []);
  assert.deepEqual(hunchTargets(room({ ownRole: 'villager', players: room().players.map(p => p.id === 'a' ? { ...p, alive: false } : p) })), []);
});

test('the pack line reports living packmates and their choices', () => {
  const wolf = (o = {}) => room({ ownRole: 'werewolf', wolfIds: ['a', 'b'], wolfSelections: {}, wolfActionSelections: {}, ...o });
  assert.equal(packLine(room({ ownRole: 'werewolf', wolfIds: ['a'], wolfSelections: {} })), 'You hunt alone.');
  assert.equal(packLine(wolf()), 'Bea is still choosing. You must all agree.');
  assert.equal(packLine(wolf({ wolfSelections: { b: 'c' }, wolfActionSelections: { b: 'kill' } })), 'Bea chose Cal. You must all agree.');
  assert.equal(packLine(wolf({ wolfSelections: { b: 'c' }, wolfActionSelections: { b: 'infect' } })), 'Bea chose to infect Cal. You must all agree.');
});

test('seats above your own card leave room for a long name', () => {
  // Your card reaches 32% across; a name can be 29% wide.
  for (const count of [5, 6, 7]) for (const seat of seatLayout(count)) assert.ok(seat.y < 75 || seat.x - 14.5 >= 32, `${count} others`);
});

test('the infection notice belongs to the first dawn only', () => {
  assert.equal(infectedRound(room({ round: 1 }), '1'), null);
  assert.equal(infectedRound(room({ round: 1, wasInfected: true }), null), '1');
  assert.equal(infectedRound(room({ round: 3, wasInfected: true }), '1'), '1');
});

test('the night opens with the result of the last vote', () => {
  const players = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, name: id.toUpperCase(), connected: true, ready: true }));
  const play = (ballots: string[][]) => {
    const game = createGame(players, DEFAULT_SETTINGS);
    for (const player of game.players) player.role = player.id === 'f' ? 'werewolf' : 'villager';
    game.phase = 'vote'; game.round = 1; game.events.push({ id: 99, round: 1, text: 'Voting is open.' });
    for (const ballot of ballots) ballot.forEach((target, i) => submitVote(game, players[i].id, target));
    assert.equal(game.phase, 'night');
    return lastVerdict({ ...room(), ...viewForPlayer(game, 'b') } as RoomView);
  };
  assert.equal(play([['b', 'a', 'a', 'a', 'a', 'a']]), 'A was eliminated (villager).');
  assert.equal(play([['b', 'a', 'a', 'b', 'a', 'b'], ['b', 'a', 'a', 'b', 'a', 'b']]), 'The runoff tied. Nobody was eliminated.');
  assert.equal(lastVerdict(room({ round: 1, events: [{ id: 1, round: 1, text: 'Night 1 begins.' }] })), '');
});

// Catches online players being told to join a Wi-Fi network or offered an unreachable address.
test('the share screen gives Wi-Fi instructions only for games hosted on a local network', () => {
  const render = (url: string) => renderToStaticMarkup(createElement(ShareRoom, { url, urls: ['http://10.0.0.5:3000'], code: 'ABCDEF' }));
  const online = render('https://werewolf.example/?room=ABCDEF');
  assert.match(online, /https:\/\/werewolf\.example\/\?room=ABCDEF/);
  assert.doesNotMatch(online, /Wi-Fi|host computer|10\.0\.0\.5/);
  const local = render('http://192.168.1.8:3000/?room=ABCDEF');
  assert.match(local, /same Wi-Fi/);
  assert.match(local, /host computer must stay on/);
  assert.match(local, /10\.0\.0\.5/);
});

// Catches online players being sent to a Wi-Fi network before they enter a code.
test('home and rules mention Wi-Fi only for games hosted on a local network', t => {
  t.after(() => { delete (globalThis as { window?: unknown }).window; });
  const render = (href: string) => {
    Object.assign(globalThis, { window: { location: new URL(href) } });
    return renderToStaticMarkup(createElement(Home, { disabled: false, banner: null, onRules() {}, onJoin: async () => true }))
      + renderToStaticMarkup(createElement(Rules, { lanUrls: ['http://10.0.0.5:3000'] }));
  };
  for (const query of ['', '?room=ABCDEF']) {
    assert.doesNotMatch(render(`https://werewolf.example/${query}`), /Wi-Fi|Hosting from this computer|10\.0\.0\.5/);
  }
  assert.match(render('http://192.168.1.8:3000/'), /one phone each, same Wi-Fi/i);
  assert.match(render('http://192.168.1.8:3000/?room=ABCDEF'), /Join your host’s Wi-Fi/);
  assert.match(render('http://192.168.1.8:3000/'), /Hosting from this computer/);
});

// Catches the creator credit going missing or linking to the wrong profile.
test('home credits the creator with a link to their profile', t => {
  t.after(() => { delete (globalThis as { window?: unknown }).window; });
  Object.assign(globalThis, { window: { location: new URL('https://werewolf.example/') } });
  const home = renderToStaticMarkup(createElement(Home, { disabled: false, banner: null, onRules() {}, onJoin: async () => true }));
  assert.match(home, /Created by <a [^>]*href="https:\/\/www\.facebook\.com\/markanthonyamicanrodriguez\.05"[^>]*>Mark Anthony Rodriguez<\/a>/);
});

// Catches players being unable to tell which build their phone has open.
test('home shows the version of the page', t => {
  t.after(() => { delete (globalThis as { window?: unknown }).window; delete process.env.APP_VERSION; });
  Object.assign(globalThis, { window: { location: new URL('https://werewolf.example/') } });
  process.env.APP_VERSION = '1.2.3 (abcdef0)';
  const home = renderToStaticMarkup(createElement(Home, { disabled: false, banner: null, onRules() {}, onJoin: async () => true }));
  assert.match(home, /Version 1\.2\.3 \(abcdef0\)/);
});

const screen = { newlyInfected: false, disabled: false, action: async () => true, openPanel() {} };
const markup = (type: typeof Lobby, view: RoomView) => renderToStaticMarkup(createElement(type, { ...screen, room: view }));

// Catches the host being asked to ready up, or the lobby crashing because the host has no seat.
test('the lobby offers the host the deal and players the ready button', () => {
  const lobby = room({ phase: 'lobby', ownRole: undefined });
  assert.match(markup(Lobby, lobby), /You’re ready<\/button>/);
  assert.doesNotMatch(markup(Lobby, lobby), /Deal the cards/);
  const host = markup(Lobby, { ...lobby, youId: 'h' });
  assert.match(host, /Deal the cards/);
  assert.doesNotMatch(host, /ready<\/button>/);
  assert.match(host, /You are the host, not a player\./);
  assert.match(markup(Lobby, lobby), /Hana is the host\./);
  for (const name of ['Ana', 'Bea', 'Cal', 'Dan']) assert.match(host, new RegExp(name));
});

// Catches the host losing sight of who is still choosing, or having no way to end an untimed phase.
test('the host screen names roles, who is still choosing and the next step', () => {
  const players = room().players.map((p, i) => ({ ...p, role: (['seer', 'werewolf', 'villager', 'villager'] as const)[i] }));
  const host = (o: Partial<RoomView>) => markup(Host, room({ youId: 'h', ownRole: undefined, players, pending: [], ...o }));
  assert.match(host({ pending: ['a', 'b'] }), /Waiting for Ana \(Seer\) and Bea \(Werewolf\)\./);
  assert.match(host({}), /Cal<\/strong><span>Villager</);
  assert.match(host({}), /Read this aloud/);
  assert.match(host({}), /<button[^>]*>End the night</);
  assert.match(host({ settings: { ...DEFAULT_SETTINGS, mode: 'no-seer' } }), /<button[^>]*>Wake the Witch</);
  assert.match(host({ phase: 'witch' }), /<button[^>]*>End the night</);
  assert.match(host({ phase: 'morning' }), /<button[^>]*>Gather the village</);
  assert.match(host({ phase: 'discussion' }), /<button[^>]*>Bring it to a vote</);
  for (const phase of ['reveal', 'vote'] as const) assert.doesNotMatch(host({ phase, pending: ['a'] }), /<button/);
});

test('only discussion and voting can be timed', () => {
  const settings = renderToStaticMarkup(createElement(GameSettings, { room: room({ phase: 'lobby', youId: 'h' }), disabled: false, action: async () => true, onClose() {} }));
  assert.match(settings, /Discussion/); assert.match(settings, /Voting/);
  assert.doesNotMatch(settings, /Night actions/);
});

// Catches players waiting for an absent host while their vote runs out.
test('players are told whether an absent host stops the game', () => {
  const notice = (o: Partial<RoomView>) => renderToStaticMarkup(createElement(HostOffline, { room: room({ hostConnected: false, ...o }) }));
  assert.match(notice({ phase: 'night' }), /Hana, the host, is offline\. The game waits for them\./);
  assert.match(notice({ phase: 'vote', deadline: 1 }), /The timer is still running\./);
  assert.equal(notice({ hostConnected: true }), '');
});

// Catches the host reading out a night stage that never tells the Witch to act.
test('the Witch stage narration calls the Witch', () => {
  assert.match(moderatorNarration(room({ phase: 'witch' })), /Witch, /);
});

// Catches the host reading aloud without knowing who was sent away, who is tied or who is out.
test('the host sees what the vote decided and who is eliminated', () => {
  const players = room().players.map(p => ({ ...p, role: 'villager' as const }));
  const host = (o: Partial<RoomView>) => markup(Host, room({ youId: 'h', ownRole: undefined, players, pending: [], ...o }));
  const events = [{ id: 1, round: 1, text: 'Voting is open.' }, { id: 2, round: 1, text: 'Dan was eliminated (villager).' }];
  assert.match(host({ round: 2, events }), /Dan was eliminated \(villager\)\./);
  assert.match(host({ phase: 'vote', runoffCandidates: ['a', 'c'] }), /The vote is tied between Ana and Cal\./);
  assert.equal(host({}).match(/Eliminated</g)?.length, 1);
});

// Catches a double tap on "End the night" throwing away the final result for everyone.
test('the rematch button ignores a tap meant for the button before it', () => {
  const ended = markup(Ended, room({ phase: 'ended', youId: 'h', ownRole: undefined, winner: 'village' }));
  assert.match(ended, /<button[^>]*disabled=""[^>]*>Play another round</);
});

test('only the host is asked to read the story aloud', () => {
  const story = (youId: string) => renderToStaticMarkup(createElement(Story, { room: room({ youId }), disabled: false, action: async () => true, openPanel() {}, onClose() {}, onLeave() {} }));
  assert.match(story('h'), /Read this aloud/);
  assert.doesNotMatch(story('a'), /aloud/);
});
