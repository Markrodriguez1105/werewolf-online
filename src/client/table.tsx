import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { PlayerView, Role } from '../shared/protocol.ts';
import { seatLayout } from './game-ui.ts';
import { ROLES, RoleCard } from './cards.tsx';

export function Scene({ day = false, title, time, lowTime = false, seconds, menuLabel = 'Menu', onMenu, children }: { day?: boolean; title?: string; time?: string; lowTime?: boolean; seconds?: number | null; menuLabel?: string; onMenu?: () => void; children: ReactNode }) {
  return <div className={`app ${day ? 'day' : ''}`}>
    <a className="skip-link" href="#main">Skip to game</a>
    <div className="wood" aria-hidden="true"><div className="daylight" /></div>
    <div className="game">
      {title && <header className="top">
        <h1>{title}</h1>
        {time && <time className={`countdown ${lowTime ? 'time-low' : ''}`} aria-label={`${seconds} seconds remaining`}>{time}</time>}
        {onMenu && <button className="menu-button" aria-label={menuLabel} onClick={onMenu}><svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true"><path d="M0 2h18M0 7h18M0 12h18" stroke="currentColor" strokeWidth="2.4" /></svg></button>}
      </header>}
      <main id="main">{children}</main>
    </div>
  </div>;
}

export function Seal({ kind }: { kind: 'moon' | 'cross' | 'ready' }) {
  return <svg className={`seal seal-${kind}`} viewBox="0 0 46 46" aria-hidden="true">
    <path className="wax" d="M23 2c6 0 8 4 13 6s8 8 7 14 1 10-4 15-9 5-15 7-11-2-16-6S1 29 2 22s2-11 8-15 8-5 13-5z" />
    <circle className="wax-face" cx="23" cy="23" r="14" />
    {kind === 'moon' && <path className="wax-mark" d="M27 13a11 11 0 1 0 6 16 10 10 0 0 1-6-16z" />}
    {kind === 'cross' && <path className="wax-line" d="M16 16l14 14M30 16 16 30" />}
    {kind === 'ready' && <path className="wax-line" d="m16 23 5 6 10-12" />}
  </svg>;
}

export function Candle({ lit, corner = false }: { lit: boolean; corner?: boolean }) {
  return <svg className={`candle ${corner ? 'candle-corner' : ''}`} viewBox="-60 -70 120 140" aria-hidden="true">
    <ellipse cy="42" rx="44" ry="14" fill="#c79349" /><ellipse cy="38" rx="44" ry="14" fill="#e6b866" />
    <path d="M-17 36V-12q17-9 34 0V36q-17 8-34 0z" fill="#f3e3c0" /><path d="M-17-8q3 17 7 2t9 6 9-4 9 0v-8q-17-9-34 0z" fill="#fff4d8" />
    <path d="M0-12v-9" stroke="#3a2415" strokeWidth="3" />
    {lit ? <g className="flame"><path d="M0-58c12 17 13 38 0 40-13-2-12-23 0-40z" fill="#ffab3d" /><path d="M0-42c6 10 6 21 0 22-6-1-6-12 0-22z" fill="#fff0ae" /></g>
      : <path d="M0-24c-10-10 8-14 0-25s4-9 1-16" stroke="#fff6df" strokeWidth="3" fill="none" opacity=".75" strokeLinecap="round" />}
  </svg>;
}

type Choice = { targets: PlayerView[]; selectedId: string; seal: 'moon' | 'cross'; label: string; disabled: boolean; onSelect: (id: string) => void };

export function PlayerCard({ player, choice }: { player: PlayerView; choice?: Choice }) {
  const selected = choice?.selectedId === player.id;
  // Wolves receive their packmates' roles, so only a dead player's card may be turned up.
  const body = <>
    <RoleCard role={player.alive ? undefined : player.role} out={!player.alive} />
    {selected && choice && <Seal kind={choice.seal} />}
    {!player.connected && <span className="offline">Offline</span>}
    <span className="player-name">{player.name}</span>
    {!player.alive && <span className="sr-only">, eliminated{player.role ? `, ${ROLES[player.role].name}` : ''}</span>}
  </>;
  return choice?.targets.some(target => target.id === player.id)
    ? <button className={`player-card ${selected ? 'selected' : ''}`} role="radio" aria-checked={selected} disabled={choice.disabled} onClick={() => choice.onSelect(player.id)}>{body}</button>
    : <div className={`player-card ${player.alive ? '' : 'out'}`}>{body}</div>;
}

export function Seats({ players, lit, choice }: { players: PlayerView[]; lit: boolean; choice?: Choice }) {
  const seats = seatLayout(players.length);
  const crowded = players.length > 7;
  return <div className={`table ${crowded ? 'crowded' : ''}`}>
    <Candle lit={lit} corner={crowded} />
    <div {...(choice ? { role: 'radiogroup', 'aria-label': choice.label } : {})}>
      {players.map((player, i) => <div className="seat" key={player.id} style={{ left: `${seats[i].x}%`, top: `${seats[i].y}%`, rotate: `${seats[i].tilt}deg` }}><PlayerCard player={player} choice={choice} /></div>)}
    </div>
  </div>;
}

/** Turns secrets face down when the phone locks or the player switches apps. */
export function useHideOnBlur(hide: () => void) {
  useEffect(() => {
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => { window.removeEventListener('blur', hide); document.removeEventListener('visibilitychange', hide); };
  });
}

function OwnCard({ role, out, peeking, setPeeking }: { role?: Role; out: boolean; peeking: boolean; setPeeking: (peeking: boolean) => void }) {
  const hide = () => setPeeking(false);
  useHideOnBlur(hide);
  if (out) return <div className="own-card"><RoleCard role={role} out named /><small>You are out</small></div>;
  const key = (down: boolean) => (e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setPeeking(down); } };
  return <button className="own-card" aria-label={peeking && role ? `Your role is ${ROLES[role].name}` : 'Hold to peek at your card'}
    // Touch captures the pointer, which would hide a finger sliding off the card.
    onPointerDown={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); setPeeking(true); }}
    onPointerUp={hide} onPointerCancel={hide} onPointerLeave={hide} onBlur={hide} onKeyDown={key(true)} onKeyUp={key(false)} onContextMenu={e => e.preventDefault()}>
    <RoleCard role={role} hidden={!peeking} named /><small>Hold to peek</small>
  </button>;
}

export function Dock({ role, out = false, tall = false, title, note, secrets, children }: { role?: Role; out?: boolean; tall?: boolean; title: string; note?: ReactNode; secrets?: ReactNode; children?: ReactNode }) {
  const [peeking, setPeeking] = useState(false);
  return <section className={`dock ${tall ? 'dock-tall' : ''}`} aria-label="Your hand">
    <OwnCard role={role} out={out} peeking={peeking} setPeeking={setPeeking} />
    <div className="dock-body">
      {/* Secrets lie over the hidden text so the table never moves, which would give the role away. */}
      {peeking && <div className="secrets" role="status">{secrets}</div>}
      <div className={`dock-text ${peeking ? 'covered' : ''}`}><h2>{title}</h2>{note && <div className="dock-note">{note}</div>}</div>
      <div className={`dock-actions ${peeking ? 'covered' : ''}`}>{children}</div>
    </div>
  </section>;
}
