import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Action, ClientToServerEvents, JoinPayload, Reply, RoomView, ServerToClientEvents, Session } from '../shared/protocol.ts';
import { infectedRound, isOnline, parseSession } from './game-ui.ts';
import { GameSettings, InviteSheet, MyCard, Rules, Sheet, Story } from './panels.tsx';
import { Day, Ended, Home, Host, HostOffline, Lobby, Night, Reveal, type Panel } from './screens.tsx';
import { Scene } from './table.tsx';

const SESSION_KEY = 'werewolf.session';
const INFECTED_KEY = 'werewolf.infected';
type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type RequestEvent = 'room:create' | 'room:join' | 'room:resume' | 'room:action';
class ServerReplyError extends Error {}

function storedSession() {
  try { return parseSession(localStorage.getItem(SESSION_KEY)); } catch { return null; }
}

function saveSession(session: Session | null) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* The current socket still works when browser storage is unavailable. */ }
}

function rememberInfection(view: RoomView) {
  try {
    const round = infectedRound(view, sessionStorage.getItem(INFECTED_KEY));
    if (round) sessionStorage.setItem(INFECTED_KEY, round);
    else sessionStorage.removeItem(INFECTED_KEY);
    return round;
  } catch { return null; } // Without storage, holding your card still tells you.
}

function ask(socket: GameSocket, event: RequestEvent, payload: JoinPayload | Action | Session): Promise<Reply> {
  return new Promise((resolve, reject) => {
    if (!socket.connected) { reject(new Error('Connection lost. Reconnect before trying again.')); return; }
    const done = (error: Error | null, reply: Reply) => {
      if (error) reject(new Error('The server did not respond. Check your connection and try again.'));
      else if (!reply?.ok) reject(new ServerReplyError(reply?.error || 'That action could not be completed.'));
      else resolve(reply);
    };
    switch (event) {
      case 'room:create': socket.timeout(8000).emit(event, payload as JoinPayload, done); break;
      case 'room:join': socket.timeout(8000).emit(event, payload as JoinPayload, done); break;
      case 'room:resume': socket.timeout(8000).emit(event, payload as Session, done); break;
      case 'room:action': socket.timeout(8000).emit(event, payload as Action, done); break;
    }
  });
}

export function App() {
  const [socket] = useState<GameSocket>(() => io({ autoConnect: false }));
  const sessionRef = useRef<Session | null>(storedSession());
  const [room, setRoom] = useState<RoomView | null>(null);
  const [infected, setInfected] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [modal, setModal] = useState<Panel | null>(null);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;
    const connect = async () => {
      setConnected(true);
      setError('');
      if (!sessionRef.current) return;
      setPending('Rejoining your village…');
      try { await ask(socket, 'room:resume', sessionRef.current); }
      catch (e) {
        if (!active) return;
        if (e instanceof ServerReplyError && /^(Invalid session|Session expired)/i.test(e.message)) {
          sessionRef.current = null;
          saveSession(null);
          setRoom(null);
          setError(`${e.message} You can create a room or join again below.`);
        } else {
          setError(`${(e as Error).message} Your saved seat is kept. Retry joining when the connection returns.`);
        }
      } finally { if (active) setPending(''); }
    };
    const state = (view: RoomView) => { if (active) { setRoom(view); setInfected(rememberInfection(view)); setLanUrls(view.lanUrls); } };
    const disconnect = () => { if (active) { setConnected(false); setModal(null); } };
    const connectError = () => { if (active) { setConnected(false); setError(`Cannot reach the game server. ${isOnline(window.location.href) ? 'Check your internet connection.' : 'Make sure the host is running and you are on the same Wi-Fi.'}`); } };
    socket.on('connect', connect);
    socket.on('disconnect', disconnect);
    socket.on('connect_error', connectError);
    socket.on('room:state', state);
    socket.connect();
    fetch('/api/network').then(r => r.ok ? r.json() : null).then(data => {
      if (active && Array.isArray(data?.urls)) setLanUrls(data.urls.filter((url: unknown) => typeof url === 'string'));
    }).catch(() => {});
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    const hide = () => setModal(current => current === 'role' ? null : current);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', hide);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', hide);
      socket.off('connect', connect);
      socket.off('disconnect', disconnect);
      socket.off('connect_error', connectError);
      socket.off('room:state', state);
      socket.disconnect();
    };
  }, [socket]);

  useEffect(() => { setModal(current => current && ['role', 'share', 'settings'].includes(current) ? null : current); }, [room?.phase, room?.round]);

  async function request(event: RequestEvent, payload: JoinPayload | Action | Session, label: string) {
    if (pending) return false;
    setPending(label);
    setError('');
    try {
      const reply = await ask(socket, event, payload);
      if (reply.session) { sessionRef.current = reply.session; saveSession(reply.session); }
      return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setPending(''); }
  }
  const action = (payload: Action, label = 'Saving…') => request('room:action', payload, label);
  const disabled = !!pending || !connected;
  const seconds = room?.deadline ? Math.max(0, Math.ceil((room.deadline - now) / 1000)) : null;
  const time = seconds === null ? '' : `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;

  async function leave() {
    if (!await action({ type: 'leave' }, 'Leaving…')) return;
    sessionRef.current = null;
    saveSession(null);
    setRoom(null);
    setModal(null);
    setError('');
    window.history.replaceState({}, '', window.location.pathname);
  }

  const alert = error && <div className="banner banner-error" role="alert"><p>{error}</p><button aria-label="Dismiss error" className="close-button" onClick={() => setError('')}>×</button></div>;
  const banner = <>
    {!connected && <div className="banner" role="status"><p>Connecting to the village…</p><button className="link" onClick={() => socket.connect()}>Retry</button></div>}
    {room && <HostOffline room={room} />}
    {!modal && alert}
    {/* Only real roles send a night action, so a visible message would give them away. */}
    {pending && room?.phase !== 'night' && room?.phase !== 'witch' && <p className="pending" role="status">{pending}</p>}
    {sessionRef.current && connected && !room && !pending && <div className="banner"><p>You have a seat saved.</p><button className="link" onClick={() => { socket.disconnect(); socket.connect(); }}>Rejoin saved seat</button></div>}
  </>;
  const panel = modal && <Sheet key={modal} title={modal === 'rules' ? 'How to play' : modal === 'share' ? 'Invite players' : modal === 'settings' ? 'Set up the game' : modal === 'role' ? 'Your card' : 'Village story'} alert={alert} onClose={() => setModal(null)}>
    {modal === 'rules' && <Rules lanUrls={lanUrls} />}
    {modal === 'share' && room && <InviteSheet room={room} />}
    {modal === 'settings' && room && <GameSettings room={room} disabled={disabled} action={action} onClose={() => setModal(null)} />}
    {modal === 'role' && room?.ownRole && <MyCard room={room} onClose={() => setModal(null)} />}
    {modal === 'menu' && room && <Story room={room} disabled={disabled} action={action} openPanel={setModal} onClose={() => setModal(null)} onLeave={() => void leave()} />}
  </Sheet>;

  if (!room) return <>
    <Home disabled={disabled} banner={banner} onRules={() => setModal('rules')} onJoin={(payload, create) => request(create ? 'room:create' : 'room:join', payload, create ? 'Creating your village…' : 'Joining the village…')} />
    {panel}
  </>;
  const { phase, round } = room;
  const host = room.hostId === room.youId;
  const Screen = phase === 'lobby' ? Lobby : phase === 'ended' ? Ended : host ? Host : phase === 'reveal' ? Reveal : phase === 'night' || phase === 'witch' ? Night : Day;
  const title = phase === 'lobby' ? 'Your table' : phase === 'reveal' ? host ? 'The deal' : 'Your card' : phase === 'night' || phase === 'witch' ? `Night ${round}` : phase === 'morning' ? `Dawn ${round}` : phase === 'discussion' ? `Day ${round}` : phase === 'vote' ? room.runoffCandidates ? 'Runoff' : 'Vote' : 'The end';
  const day = ['morning', 'discussion', 'vote'].includes(phase) || room.winner === 'village';
  return <>
    <Scene day={day} title={title} time={time} seconds={seconds} lowTime={seconds !== null && seconds <= 10} onMenu={() => setModal('menu')}>
      {banner}
      {/* The key drops every unsent choice when the phase or ballot changes. */}
      <Screen key={`${phase}-${round}-${room.runoffCandidates?.join() ?? ''}`} room={room} newlyInfected={infected === String(round)} disabled={disabled} action={action} openPanel={setModal} />
    </Scene>
    {panel}
  </>;
}
