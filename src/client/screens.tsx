import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Action, JoinPayload, Phase, PlayerView, RoomView, WolfAction } from '../shared/protocol.ts';
import { MODE_DETAILS, roleDeck } from '../shared/modes.ts';
import { eligibleTargets, hunchTargets, isOnline, lastVerdict, moderatorNarration, packLine, seatLayout } from './game-ui.ts';
import { ROLES, RoleCard } from './cards.tsx';
import { Candle, Dock, PlayerCard, Scene, Seal, Seats, useHideOnBlur } from './table.tsx';

export type Panel = 'menu' | 'rules' | 'share' | 'settings' | 'role';
export type Act = (action: Action, label?: string) => Promise<boolean>;
type ScreenProps = { room: RoomView; newlyInfected: boolean; disabled: boolean; action: Act; openPanel: (panel: Panel) => void };

export function Home({ disabled, banner, onRules, onJoin }: { disabled: boolean; banner: ReactNode; onRules: () => void; onJoin: (payload: JoinPayload, create: boolean) => Promise<boolean> }) {
  const initialCode = new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '';
  const online = isOnline(window.location.href);
  const [joining, setJoining] = useState(!!initialCode);
  const [name, setName] = useState('');
  const [code, setCode] = useState(initialCode);
  function submit(e: FormEvent) {
    e.preventDefault();
    void onJoin({ name: name.trim(), ...(joining ? { code: code.toUpperCase().trim() } : {}) }, !joining);
  }
  const nameField = <><label htmlFor="player-name">What should we call you?</label><input id="player-name" name="name" value={name} onChange={e => setName(e.target.value)} maxLength={20} minLength={1} autoComplete="nickname" placeholder="Your name" required /></>;
  if (joining) return <Scene title="Take a seat" menuLabel="How to play" onMenu={onRules}>
    {banner}
    <div className="invitation-table">
      <form className="invitation paper" onSubmit={submit}>
        <h2>You’re invited to the village</h2>
        <p>{online ? 'Enter the room code from your host.' : 'Join your host’s Wi-Fi, then enter the code on their screen.'}</p>
        {nameField}
        <label htmlFor="room-code">Room code</label>
        <div className="code-tiles">
          <input id="room-code" name="room" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} minLength={6} autoCapitalize="characters" autoComplete="off" spellCheck={false} required />
          <div aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <span key={i} className={i === code.length ? 'next' : ''}>{code[i] || ''}</span>)}</div>
        </div>
        <button className="button" disabled={disabled || !name.trim() || code.length !== 6} type="submit">Join the table</button>
        <button className="link" type="button" onClick={() => setJoining(false)}>Host a game instead</button>
      </form>
    </div>
  </Scene>;
  return <Scene>
    {banner}
    <div className="title-table">
      <h1>Werewolf</h1>
      <div className="card-fan" aria-hidden="true"><RoleCard role="villager" /><RoleCard hidden /><RoleCard role="werewolf" /></div>
      <h2>Good people. Very good liars.</h2>
    </div>
    <form className="dock dock-plain home-form" onSubmit={submit}>
      {nameField}
      <button className="button" disabled={disabled || !name.trim()} type="submit">Host a game</button>
      <button className="button outline" type="button" onClick={() => setJoining(true)}>Join a game</button>
      <p>6 to 16 players plus a host who doesn’t play. One phone each{online ? '' : ', same Wi-Fi'}</p>
      <button className="link" type="button" onClick={onRules}>How to play</button>
      <p className="footnote">Created by <a className="link" href="https://www.facebook.com/markanthonyamicanrodriguez.05" target="_blank" rel="noreferrer">Mark Anthony Rodriguez</a></p>
      <p className="footnote">Version {process.env.APP_VERSION}</p>
    </form>
  </Scene>;
}

const listed = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** Names offline players on screens that do not show the whole table. */
function OfflineNote({ room }: { room: RoomView }) {
  const names = room.players.filter(p => !p.connected && p.id !== room.youId).map(p => p.name);
  return names.length ? <p role="status">{listed(names)} {names.length === 1 ? 'is' : 'are'} offline.</p> : null;
}

/** A host's next button appears where the last one was, so ignore a repeated tap. */
function useSettled() {
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), 1000); return () => clearTimeout(timer); }, []);
  return settled;
}

/** Only the untimed phases wait for the host, so say when a timer is still running. */
export function HostOffline({ room }: { room: RoomView }) {
  return room.hostConnected ? null : <div className="banner" role="status"><p>{room.hostName}, the host, is offline. {room.deadline ? 'The timer is still running.' : 'The game waits for them.'}</p></div>;
}

/** Long labels shrink to two lines, so the button and the dock keep their height. */
const buttonClass = (label: string) => label.length > 20 ? 'button long' : 'button';

export function Lobby({ room, disabled, action, openPanel }: ScreenProps) {
  const self = room.players.find(p => p.id === room.youId);
  const others = room.players.filter(p => p.id !== room.youId);
  const host = room.hostId === room.youId;
  const waiting = room.players.filter(p => !p.ready || !p.connected);
  const missing = 6 - room.players.length;
  const seats = seatLayout(others.length);
  const deck = roleDeck(room.settings, Math.max(6, room.players.length));
  const deckLine = (Object.keys(ROLES) as (keyof typeof ROLES)[]).filter(role => deck.includes(role)).map(role => {
    const count = deck.filter(card => card === role).length;
    return `${count} ${count === 1 ? ROLES[role].name : role === 'werewolf' ? 'Werewolves' : `${ROLES[role].name}s`}`;
  }).join(', ');
  const status = missing > 0 ? `${missing} more ${missing === 1 ? 'person' : 'people'} needed to start.`
    : waiting.length > 3 ? `${room.players.length - waiting.length} of ${room.players.length} ready.`
    : waiting.length ? `${room.players.length - waiting.length} of ${room.players.length} ready. Waiting for ${listed(waiting.map(p => p.id === room.youId ? 'you' : p.name))}.`
    : host ? 'Everyone is ready. Time to deal.' : 'Everyone is ready. Waiting for the host to deal.';
  return <>
    <div className={`lobby-table ${others.length > 7 ? 'crowded' : ''}`}>
      <div className="room-code"><p>Room code</p><strong>{room.code}</strong><button className="button outline" onClick={() => openPanel('share')}>Invite players</button></div>
      <div className="table">
        <ul aria-label="Players">{others.map((player, i) => <li className="seat" key={player.id} style={{ left: `${seats[i].x}%`, top: `${seats[i].y}%`, rotate: `${seats[i].tilt / 2}deg` }}>
          {!player.connected && host ? <button className="place-card away" disabled={disabled} onClick={() => action({ type: 'remove', playerId: player.id })} aria-label={`Remove ${player.name}`}><strong>{player.name}</strong><small>Offline</small><small className="remove">Remove</small></button>
            : <div className={`place-card ${player.connected ? '' : 'away'}`}>
              <strong>{player.name}</strong>
              {!player.connected && <small>Offline</small>}
              {player.connected && player.ready && <><Seal kind="ready" /><span className="sr-only">Ready</span></>}
            </div>}
        </li>)}</ul>
      </div>
    </div>
    <section className="dock dock-plain" aria-label="Game setup">
      <div className="mode-row"><div><h2>{MODE_DETAILS[room.settings.mode].name}</h2><p>{deckLine}</p></div><button className="link" onClick={() => openPanel('settings')}>{host ? 'Change' : 'View'}</button></div>
      <p role="status">{host ? 'You are the host, not a player.' : `${room.hostName} is the host.`} {status}</p>
      <div className="button-row">
        {self && <button className={`button ${self.ready ? 'outline' : ''}`} aria-pressed={self.ready} disabled={disabled} onClick={() => action({ type: 'ready', ready: !self.ready })}>{self.ready ? 'You’re ready' : 'I’m ready'}</button>}
        {host && <button className="button" disabled={disabled || missing > 0 || waiting.length > 0} onClick={() => action({ type: 'start' }, 'Shuffling the deck…')}>Deal the cards</button>}
      </div>
    </section>
  </>;
}

export function PactNote({ room }: { room: RoomView }) {
  const partner = room.players.find(player => player.id === room.pactPartnerId);
  return partner ? <div className="note"><p>Your secret pact</p><strong>Your partner is {partner.name}.</strong><p>If either of you is eliminated, the other dies too. You keep your own teams.</p></div> : null;
}

export function Reveal({ room, disabled, action }: ScreenProps) {
  const [revealed, setRevealed] = useState(false);
  const role = room.ownRole!;
  useHideOnBlur(() => setRevealed(false));
  return <>
    <div className="reveal-table">
      <button className="big-card" onClick={() => setRevealed(!revealed)} aria-label={revealed ? 'Hide your role' : 'Reveal your role'} aria-pressed={revealed}><RoleCard key={String(revealed)} role={role} hidden={!revealed} named /></button>
      {revealed ? <div className="reveal-text"><h2>You’re on the {role === 'werewolf' ? 'werewolf' : 'village'} team</h2><p>{ROLES[role].ability}</p><PactNote room={room} /></div>
        : <div className="reveal-text"><h2>{room.hasAcknowledged ? 'Your secret is safe' : 'Tap to turn it over'}</h2><p>Make sure nobody else can see your screen.</p></div>}
    </div>
    <section className="dock dock-plain" aria-label="Your card">
      <OfflineNote room={room} />
      <p>{revealed ? 'Tap the card again to hide it' : room.hasAcknowledged ? 'The night begins when everyone has seen their card' : 'Look at your card before you continue'}</p>
      <button className="button" disabled={disabled || room.hasAcknowledged} onClick={() => { setRevealed(false); void action({ type: 'acknowledge' }, 'Sealing your secret…'); }}>{room.hasAcknowledged ? 'Waiting for the village' : 'I know my role'}</button>
    </section>
  </>;
}

/** What a player may see only while holding their own card. */
export function Secrets({ room }: { room: RoomView }) {
  const name = (id: string) => room.players.find(p => p.id === id)?.name || 'A player';
  const partner = room.pactPartnerId && name(room.pactPartnerId);
  return <>
    {room.wasInfected && <strong>You are now a Werewolf.</strong>}
    {room.investigations.slice(-3).map(result => <strong key={result.round}>Night {result.round}: {name(result.targetId)} {result.isWolf ? 'is a Werewolf.' : 'is not a Werewolf.'}</strong>)}
    {partner && <strong>Your partner is {partner}.</strong>}
    {room.ownRole && !room.investigations.length && <p>{ROLES[room.ownRole].ability}</p>}
  </>;
}

const SAVED = 'You can still change it.';

function Watching({ room, tall }: { room: RoomView; tall?: boolean }) {
  return <Dock role={room.ownRole} out tall={tall} title="Your story has ended" note="Watch the rest of the game, but keep what you know to yourself." />;
}

/** Tells every phone who the village just sent away. */
function Verdict({ room }: { room: RoomView }) {
  const verdict = room.phase === 'night' && lastVerdict(room);
  return verdict ? <p className="verdict" role="status">{verdict}</p> : null;
}

export function Night({ room, disabled, action }: ScreenProps) {
  const self = room.players.find(p => p.id === room.youId)!;
  const others = room.players.filter(p => p.id !== room.youId);
  const hunches = hunchTargets(room);
  const wolf = room.ownRole === 'werewolf';
  const infected = room.settings.mode === 'infected';
  const tall = infected || room.phase === 'witch';
  const [selected, setSelected] = useState(room.ownTarget || '');
  const [hunch, setHunch] = useState('');
  const [kind, setKind] = useState<WolfAction>(room.ownWolfAction || 'kill');
  if (!self.alive) return <><Verdict room={room} /><Seats players={others} lit /><Watching room={room} tall={tall} /></>;
  if (room.phase === 'witch' && room.witch) return <WitchNight room={room} disabled={disabled} action={action} others={others} />;

  const guessing = hunches.length > 0;
  const targets = guessing ? hunches : eligibleTargets(room);
  const nameOf = (id: string) => room.players.find(p => p.id === id)?.name || '';
  const saved = guessing ? hunch : room.ownTarget || '';
  const infecting = wolf && kind === 'infect';
  const unchanged = !!saved && saved === selected && (!wolf || room.ownWolfAction === kind);
  const verb = guessing ? 'Suspect' : infecting ? 'Infect' : wolf ? 'Mark' : room.ownRole === 'seer' ? 'Check' : 'Protect';
  const label = !targets.length ? 'Nobody to choose' : !selected ? 'Tap a card' : unchanged ? 'Saved' : saved ? `Change to ${infecting ? 'infect ' : ''}${nameOf(selected)}` : `${verb} ${nameOf(selected)}`;
  const title = guessing ? room.phase === 'witch' ? 'The night goes on' : 'Who do you suspect?' : wolf ? 'Choose your prey' : room.ownRole === 'seer' ? 'Whose card will you check?' : 'Who will you protect?';
  const forbidden = room.forbiddenGuardTarget && nameOf(room.forbiddenGuardTarget);
  const hint = guessing ? 'Just a private hunch. It changes nothing.' : room.ownRole === 'seer' ? 'You’ll learn the answer at dawn.' : forbidden ? `Not yourself, or ${forbidden} again.` : 'Anyone but yourself.';
  const note = <><p {...(saved ? { role: 'status' } : {})}>{saved ? `Saved: ${nameOf(saved)}. ` : ''}{wolf && !guessing ? packLine(room) : saved ? SAVED : hint}</p></>;
  function submit() {
    if (guessing) setHunch(selected);
    else void action({ type: 'night', targetId: selected, ...(wolf ? { kind } : {}) }, 'Sending your choice…');
  }
  return <>
    <Verdict room={room} />
    <Seats players={others} lit choice={{ targets, selectedId: selected, seal: 'moon', label: 'Choose your night target', disabled, onSelect: setSelected }} />
    <Dock role={room.ownRole} tall={tall} title={title} note={note} secrets={<Secrets room={room} />}>
      {wolf && !guessing && infected && <div className="button-row toggles" role="radiogroup" aria-label="Pack action">
        <button className="toggle" role="radio" aria-checked={kind === 'kill'} disabled={disabled} onClick={() => setKind('kill')}>Kill</button>
        <button className="toggle" role="radio" aria-checked={kind === 'infect'} disabled={disabled || !room.infectionAvailable} onClick={() => setKind('infect')}>Infect<small>{room.infectionAvailable ? 'Villagers only, one try' : 'Already used'}</small></button>
      </div>}
      <button className={buttonClass(label)} disabled={disabled || unchanged || !targets.some(p => p.id === selected)} onClick={submit}>{label}</button>
    </Dock>
  </>;
}

function Bottle({ colour }: { colour: string }) {
  return <svg viewBox="0 0 28 36" aria-hidden="true"><path d="M3 22q11-4 22 0 1 11-11 11T3 22z" fill={colour} /><path d="M10 2h8v9q8 4 8 13 0 10-12 10T2 24q0-9 8-13z" fill="none" stroke="#f0e3c4" strokeWidth="2" /><path d="M9 3h10" stroke="#a8713c" strokeWidth="5" /></svg>;
}

function WitchNight({ room, disabled, action, others }: { room: RoomView; disabled: boolean; action: Act; others: PlayerView[] }) {
  const witch = room.witch!;
  const [heal, setHeal] = useState(!!witch.choice?.heal);
  const [poisoning, setPoisoning] = useState(!!witch.choice?.poisonTargetId);
  const [target, setTarget] = useState(witch.choice?.poisonTargetId || '');
  const victim = room.players.find(p => p.id === witch.attackTargetId);
  const victimName = victim?.id === room.youId ? 'yourself' : victim?.name;
  const poisonName = room.players.find(p => p.id === target)?.name;
  const poisonTargetId = poisoning && target ? target : null;
  const unchanged = witch.choice?.heal === heal && witch.choice.poisonTargetId === poisonTargetId;
  const label = poisoning && !target ? 'Tap a card to poison' : unchanged ? 'Saved' : heal && poisoning ? 'Use both potions' : heal ? `Save ${victimName}` : poisoning ? `Poison ${poisonName}` : 'Keep my potions';
  return <>
    <Seats players={others} lit choice={{ targets: eligibleTargets(room), selectedId: poisonTargetId || '', seal: 'moon', label: 'Choose who to poison', disabled, onSelect: id => { setTarget(id); setPoisoning(true); } }} />
    <Dock role={room.ownRole} tall title={!victim ? 'No victim tonight' : `The wolves chose ${victim.id === room.youId ? 'you' : victim.name}`} note={<p {...(witch.choice ? { role: 'status' } : {})}>{witch.choice ? `Saved. ${SAVED}` : 'Each works once per game.'}</p>} secrets={<Secrets room={room} />}>
      <div className="button-row toggles">
        <button className="toggle" aria-pressed={heal} disabled={disabled || !witch.healAvailable || !victim} onClick={() => setHeal(!heal)}><Bottle colour="#58a878" /><span>{!witch.healAvailable ? 'Healing used' : victim ? 'Save' : 'Nobody to save'}</span></button>
        <button className="toggle" aria-pressed={poisoning} disabled={disabled || !witch.killAvailable} onClick={() => setPoisoning(!poisoning)}><Bottle colour="#a35bb5" /><span>{!witch.killAvailable ? 'Poison used' : 'Poison'}</span></button>
      </div>
      <button className={buttonClass(label)} disabled={disabled || unchanged || (poisoning && !target)} onClick={() => action({ type: 'witch', choice: { heal, poisonTargetId } }, 'Saving your potion choices…')}>{label}</button>
    </Dock>
  </>;
}

export function Day({ room, newlyInfected, disabled, action }: ScreenProps) {
  const self = room.players.find(p => p.id === room.youId)!;
  const others = room.players.filter(p => p.id !== room.youId);
  const [selected, setSelected] = useState(room.ownTarget || '');
  const secrets = <Secrets room={room} />;

  if (room.phase === 'morning') {
    const dead = room.lastEliminated.flatMap(id => room.players.find(p => p.id === id) || []);
    const result = room.investigations.find(i => i.round === room.round);
    const checked = result && room.players.find(p => p.id === result.targetId)?.name;
    const news = !dead.length ? 'Everyone made it to dawn' : dead.length === 1 ? `${dead[0].name} was ${dead[0].role === 'werewolf' || dead[0].role === 'villager' ? 'a' : 'the'} ${dead[0].role ? ROLES[dead[0].role].name : 'player'}` : `${dead.length} seats are empty`;
    const converted = newlyInfected && self.alive;
    const privateNews = result || converted;
    return <>
      {dead.length ? <div className="reveal-table dawn"><h2>{dead.length > 1 ? `${dead.length} players` : dead[0].name} didn’t make it to dawn</h2><div className={`fallen fallen-${Math.min(dead.length, 3)}`}>{dead.map(p => <figure key={p.id}><div className="big-card"><RoleCard role={p.role} named /></div>{dead.length > 1 && <figcaption>{p.name}</figcaption>}</figure>)}</div></div>
        : <Seats players={others} lit={false} />}
      <Dock role={room.ownRole} out={!self.alive} title={privateNews ? 'Only you can see this' : news} secrets={secrets}
        note={<>{privateNews ? <div className="note">{converted && <><strong>You are now a Werewolf.</strong><p>You win with the wolves.</p></>}{result && <strong>{checked} {result.isWolf ? 'is a Werewolf.' : 'is not a Werewolf.'}</strong>}{!dead.length && <p>Everyone made it to dawn.</p>}</div> : <p>{dead.length ? 'Those still living must decide what to do next.' : 'The reason stays a secret.'}</p>}{dead.length > 0 && <OfflineNote room={room} />}</>} />
    </>;
  }

  if (room.phase === 'discussion') return <>
    <Seats players={others} lit={false} />
    <Dock role={room.ownRole} out={!self.alive} title={self.alive ? 'Someone here is lying' : 'Your story has ended'} note={<p>{self.alive ? 'Talk it out. Who do you suspect, and why?' : 'Listen, but keep what you know to yourself.'} {room.hostName} is the host and can start the vote early.</p>} secrets={secrets} />
  </>;

  const tied = room.runoffCandidates && room.players.filter(p => room.runoffCandidates!.includes(p.id));
  const targets = eligibleTargets(room);
  const name = room.players.find(p => p.id === selected)?.name;
  const saved = room.players.find(p => p.id === room.ownTarget)?.name;
  const choice = self.alive ? { targets, selectedId: selected, seal: 'cross' as const, label: 'Choose your vote', disabled, onSelect: setSelected } : undefined;
  const rivals = tied && listed([...tied.filter(p => p.id !== room.youId).map(p => p.name), ...(tied.some(p => p.id === room.youId) ? ['you'] : [])]);
  const label = !targets.length ? 'Nobody to choose' : !name ? 'Tap a card' : selected === room.ownTarget ? 'Saved' : saved ? `Change to ${name}` : `Vote for ${name}`;
  const hint = tied ? `${tied.length > 3 ? `It’s between ${rivals}. ` : ''}If it ties again, nobody leaves.` : 'Votes stay secret until everyone has voted.';
  return <>
    {tied && tied.length <= 3 ? <div className="reveal-table runoff"><h2>The vote is tied</h2><div className={`fallen fallen-${tied.length}`} {...(choice ? { role: 'radiogroup', 'aria-label': 'Choose your vote' } : {})}>{tied.map(p => <PlayerCard key={p.id} player={p.id === room.youId ? { ...p, name: `${p.name} (you)` } : p} choice={choice} />)}</div></div>
      : <Seats players={others} lit={false} choice={choice} />}
    {self.alive ? <Dock role={room.ownRole} title={tied ? 'One more vote' : 'Who leaves the village?'} note={<><p {...(saved ? { role: 'status' } : {})}>{saved ? `Saved: ${saved}. ${SAVED}` : hint}</p>{tied && tied.length <= 3 && <OfflineNote room={room} />}</>} secrets={secrets}>
      <button className={buttonClass(label)} disabled={disabled || !targets.some(p => p.id === selected) || selected === room.ownTarget} onClick={() => action({ type: 'vote', targetId: selected }, 'Casting your vote…')}>{label}</button>
    </Dock> : <Watching room={room} />}
  </>;
}

function RoleList({ room }: { room: RoomView }) {
  return <ul className="final-roles">{room.players.map(p => <li key={p.id} className={p.alive ? '' : 'out'}><RoleCard role={p.role} out={!p.alive} /><strong>{p.name}{p.id === room.youId ? ' (you)' : ''}</strong><span>{p.role ? ROLES[p.role].name : 'Unknown'}</span>{!p.alive && <span className="sr-only">Eliminated</span>}{!p.connected && <span>Offline</span>}</li>)}</ul>;
}

/** What the host can do next. The deal waits for every player, and the vote for its timer. */
const NEXT_STEP: Partial<Record<Phase, { label: string; note: string }>> = {
  night: { label: 'End the night', note: 'All choices are in.' },
  witch: { label: 'End the night', note: 'All choices are in.' },
  morning: { label: 'Gather the village', note: 'The discussion timer starts when you gather the village.' },
  discussion: { label: 'Bring it to a vote', note: 'Voting opens when the timer runs out, or when you call it.' },
};

/** The host has no seat: they see every role and move the game along. */
export function Host({ room, disabled, action }: ScreenProps) {
  const next = NEXT_STEP[room.phase];
  const pending = room.players.filter(p => room.pending?.includes(p.id));
  const waiting = pending.length > 4 ? `Waiting for ${pending.length} players.` : pending.length ? `Waiting for ${listed(pending.map(p => `${p.name} (${ROLES[p.role!].name})`))}.` : '';
  const tied = room.players.filter(p => room.runoffCandidates?.includes(p.id));
  const settled = useSettled();
  function advance() {
    if (!waiting || window.confirm(`${waiting} Continue without them?`)) void action({ type: 'advance', phase: room.phase as 'night' | 'witch' | 'morning' | 'discussion' });
  }
  return <>
    <div className="ending">
      <Verdict room={room} />
      {tied.length > 0 && <p className="verdict" role="status">The vote is tied between {listed(tied.map(p => p.name))}.</p>}
      <div className="note"><p>Read this aloud</p><p className="narration">{moderatorNarration(room)}</p></div>
      <p>Only you can see these roles. Faded cards were eliminated.</p>
      <RoleList room={room} />
    </div>
    <section className="dock dock-plain dock-host" aria-label="Run the game">
      <p role="status">{waiting || next?.note}</p>
      {next && <button className="button" disabled={disabled || !settled} onClick={advance}>{room.phase === 'night' && room.settings.mode === 'no-seer' ? 'Wake the Witch' : next.label}</button>}
    </section>
  </>;
}

export function Ended({ room, disabled, action }: ScreenProps) {
  const wolves = room.winner === 'wolves';
  const settled = useSettled();
  return <>
    <div className="ending">
      <h2>{wolves ? 'The wolves take the village' : 'The village is safe'}</h2>
      <p>{wolves ? 'The wolves equal or outnumber everyone else.' : 'Every werewolf has been eliminated.'}</p>
      <RoleList room={room} />
      {room.players.length <= 8 && <Candle lit={wolves} />}
    </div>
    <section className="dock dock-plain" aria-label="Next game">
      <p>Faded cards were eliminated.</p>
      {room.hostId === room.youId ? <button className="button" disabled={disabled || !settled} onClick={() => action({ type: 'rematch' }, 'Preparing the next game…')}>Play another round</button> : <p>Waiting for {room.hostName} to start another game.</p>}
    </section>
  </>;
}
