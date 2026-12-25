import { useEffect, useRef, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import type { GameMode, Role, RoomView, Settings } from '../shared/protocol.ts';
import { MODE_DETAILS } from '../shared/modes.ts';
import { inviteUrl, isOnline, moderatorNarration } from './game-ui.ts';
import { ROLES, RoleArt, RoleCard } from './cards.tsx';
import { PactNote, type Act, type Panel } from './screens.tsx';

export function Sheet({ title, alert, onClose, children }: { title: string; alert: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); dialog?.focus(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} tabIndex={-1} className="sheet paper" aria-labelledby="sheet-title" onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div className="sheet-body"><header><h2 id="sheet-title">{title}</h2><button className="close-button" aria-label="Close" onClick={onClose}>×</button></header>{alert}{children}</div></dialog>;
}

export function ShareRoom({ url, urls, code }: { url: string; urls: string[]; code: string }) {
  const [image, setImage] = useState('');
  const [message, setMessage] = useState('');
  const [selectedUrl, setSelectedUrl] = useState(url);
  const online = isOnline(url);
  const addresses = online ? [url] : [...new Set([url, ...urls.map(origin => inviteUrl(origin, [], code))])];
  useEffect(() => { let active = true; QRCode.toDataURL(selectedUrl, { width: 240, margin: 2, color: { dark: '#0f1329', light: '#fffaf0' } }).then(image => { if (active) setImage(image); }).catch(() => { if (active) setMessage('QR code unavailable. Share the link below.'); }); return () => { active = false; }; }, [selectedUrl]);
  async function copy() {
    try { await navigator.clipboard.writeText(selectedUrl); setMessage('Room link copied.'); }
    catch { setMessage('Select and copy the room link below.'); }
  }
  return <div className="share-room"><p>{online ? 'Everyone scans this code with their phone’s camera, or opens the room link.' : 'Everyone joins the same Wi-Fi, then scans this code with their phone’s camera.'}</p>{image ? <img className="qr-image" src={image} alt={`Join room ${code} by scanning this QR code`} width="240" height="240" /> : <div className="qr-loading">Preparing QR code…</div>}<p className="share-code">{code}</p><p className="muted">Or enter this room code on the home screen.</p>{addresses.length > 1 && <div className="share-address"><label htmlFor="share-address">Host network address</label><select id="share-address" value={selectedUrl} onChange={e => { setSelectedUrl(e.target.value); setMessage(''); }}>{addresses.map(address => <option key={address} value={address}>{new URL(address).origin}</option>)}</select><p className="footnote">Choose the address on your Wi-Fi network if a VPN address does not work.</p></div>}<label htmlFor="share-link">Room link</label><input id="share-link" readOnly value={selectedUrl} onFocus={e => e.target.select()} /><button className="button" onClick={() => void copy()}>Copy room link</button><p role="status" className="footnote">{message || (online ? '' : 'The host computer must stay on while you play.')}</p></div>;
}

const MODE_ART: Record<GameMode, Role> = { classic: 'seer', 'no-seer': 'witch', infected: 'werewolf', 'secret-pact': 'villager' };

function Stepper({ label, value, options, format = String, disabled, onChange }: { label: string; value: number; options: number[]; format?: (value: number) => string; disabled: boolean; onChange: (value: number) => void }) {
  const lower = options.filter(option => option < value).at(-1);
  const higher = options.find(option => option > value);
  return <div className="setting" role="group" aria-label={label}><span>{label}</span>
    <button aria-label={`Less: ${label}`} disabled={disabled || lower === undefined} onClick={() => onChange(lower!)}>−</button>
    <output>{format(value)}</output>
    <button aria-label={`More: ${label}`} disabled={disabled || higher === undefined} onClick={() => onChange(higher!)}>+</button></div>;
}

export function GameSettings({ room, disabled, action, onClose }: { room: RoomView; disabled: boolean; action: Act; onClose: () => void }) {
  const locked = disabled || room.hostId !== room.youId;
  const set = (settings: Partial<Settings>) => void action({ type: 'settings', settings });
  const { mode, wolves, discussionSeconds, voteSeconds, guard } = room.settings;
  return <div className="settings">
    <div className="mode-cards" role="radiogroup" aria-label="Game mode">{(Object.keys(MODE_DETAILS) as GameMode[]).map(option => <button key={option} role="radio" aria-checked={mode === option} disabled={locked} onClick={() => set({ mode: option })}><RoleArt role={MODE_ART[option]} />{MODE_DETAILS[option].name}</button>)}</div>
    <p>{MODE_DETAILS[mode].description}</p>
    <Stepper label="Werewolves" value={wolves} options={[1, 2, 3, 4].filter(n => n < room.players.length / 2)} disabled={locked} onChange={wolves => set({ wolves })} />
    <Stepper label="Discussion" value={discussionSeconds} options={[60, 120, 180, 300, 600]} format={n => `${n / 60} min`} disabled={locked} onChange={discussionSeconds => set({ discussionSeconds })} />
    <Stepper label="Voting" value={voteSeconds} options={[15, 30, 45, 60, 90]} format={n => `${n} sec`} disabled={locked} onChange={voteSeconds => set({ voteSeconds })} />
    <label className="setting"><span>Include the Guard</span><input type="checkbox" role="switch" checked={guard} disabled={locked} onChange={e => set({ guard: e.target.checked })} /></label>
    {room.hostId !== room.youId && <p>The host chooses these before dealing.</p>}
    <button className="button" onClick={onClose}>Done</button>
  </div>;
}

export function MyCard({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const role = room.ownRole!;
  return <div className="my-card">
    <div className="my-role"><RoleCard role={role} /><div><h3>{ROLES[role].name}</h3><p>{ROLES[role].ability}</p></div></div>
    {room.wasInfected && <div className="note"><p>Only you can see this</p><strong>You are now a Werewolf.</strong><p>You win with the wolves. Your pack appears at night.</p></div>}
    <PactNote room={room} />
    {room.witch && <p>Healing potion: {room.witch.healAvailable ? 'ready' : 'used'}. Poison: {room.witch.killAvailable ? 'ready' : 'used'}.</p>}
    {room.investigations.length > 0 && <div className="note"><p>What you have learned</p>{room.investigations.map(result => <strong key={result.round}>Night {result.round}: {room.players.find(p => p.id === result.targetId)?.name || 'A player'} {result.isWolf ? 'is a Werewolf.' : 'is not a Werewolf.'}</strong>)}</div>}
    <button className="button" onClick={onClose}>Hide my card</button>
  </div>;
}

export function Story({ room, disabled, action, openPanel, onClose, onLeave }: { room: RoomView; disabled: boolean; action: Act; openPanel: (panel: Panel) => void; onClose: () => void; onLeave: () => void }) {
  const playing = room.phase !== 'lobby';
  const host = room.hostId === room.youId;
  const running = host && playing && room.phase !== 'ended';
  const votes = Object.entries(room.voteTally || {}).sort((a, b) => b[1] - a[1]);
  return <div className="story">
    <div className="note"><p>{host ? 'Read this aloud' : 'The story so far'}</p><p className="narration">{moderatorNarration(room)}</p></div>
    {room.events.length > 0 && <ol className="rows">{room.events.slice(-8).map(event => <li key={event.id}><strong>Round {event.round}</strong><span>{event.text}</span></li>)}</ol>}
    {votes.length > 0 && <><h3>Last vote</h3><ul className="rows tally">{votes.map(([id, count]) => <li key={id}><span>{room.players.find(p => p.id === id)?.name || 'Unknown player'}</span><strong>{count} {count === 1 ? 'vote' : 'votes'}</strong></li>)}</ul></>}
    <div className="button-row">{playing && room.ownRole && <button className="button" onClick={() => openPanel('role')}>Your card</button>}<button className="button" onClick={() => openPanel('rules')}>How to play</button></div>
    <div className="button-row">
      <button className="button outline" disabled={disabled} onClick={() => { if (!host || !playing || window.confirm('Leave as host? This match closes, everyone returns to the lobby, and one of the players becomes the host.')) onLeave(); }}>Leave {playing ? 'game' : 'room'}</button>
      {running && <button className="button outline" disabled={disabled} onClick={() => { if (window.confirm('End this match and return everyone to the lobby? Current roles and progress will be discarded.')) void action({ type: 'reset' }, 'Returning to the lobby…').then(ended => { if (ended) onClose(); }); }}>End match</button>}
    </div>
    {playing && <p className="footnote">{host ? 'You are the host. If you leave, one of the players becomes the host.' : `${room.hostName} is the host. Leaving keeps your seat until this match ends.`}</p>}
  </div>;
}

export function Rules({ lanUrls }: { lanUrls: string[] }) {
  return <div className="rules">
    <p className="lead">Most of you want to save the village. A few of you have other plans.</p>
    <ul className="rule-steps">
      <li><RoleArt role="back" /><div><h3>Keep your card secret</h3><p>Look at it privately, then hide it. Hold it any time to peek again.</p></div></li>
      <li><RoleArt role="werewolf" /><div><h3>Act at night</h3><p>Wolves agree on a victim. Other roles use their powers. If you have none, your hunch keeps your phone looking busy.</p></div></li>
      <li><RoleArt role="villager" /><div><h3>Talk, then vote</h3><p>Bluff, accuse and defend. The player with the most votes leaves the village.</p></div></li>
      <li><RoleArt role="seer" /><div><h3>Win as a team</h3><p>Find every wolf, or let the wolves equal everyone else.</p></div></li>
    </ul>
    <details><summary>Roles</summary><div className="rule-roles">{(Object.keys(ROLES) as Role[]).map(role => <div key={role}><RoleArt role={role} /><div><h4>{ROLES[role].name}{role === 'guard' ? ' (optional)' : role === 'witch' || role === 'drunk' ? ' (No Seer)' : ''}</h4><p>{ROLES[role].ability}</p></div></div>)}</div></details>
    <details><summary>Game modes</summary>
    <div className="rule-modes">{(Object.keys(MODE_DETAILS) as GameMode[]).map(mode => <div key={mode}><h4>{MODE_DETAILS[mode].name}</h4><p>{MODE_DETAILS[mode].description}</p></div>)}</div>
    <h3>No Seer: the Witch and the Drunk</h3>
    <p>The Witch replaces the Seer; the Drunk replaces one ordinary Villager, keeping the same player count. There is no Seer investigation. The Drunk belongs to the village, role-plays being tipsy during discussion, and has no special power.</p>
    <ul className="house-rules">
      <li>The Witch has one healing potion and one poison for the entire game, and may use both in the same night.</li>
      <li>The Witch sees the wolves’ raw chosen victim, even if the Guard protects that person. The Witch may heal herself if she is that victim.</li>
      <li>Healing cancels only the wolf attack. A chosen healing potion is spent even if the Guard also protects the victim.</li>
      <li>Poison can target any other living player, including a wolf, but never the Witch herself. Guard protection does not stop poison. A healed and poisoned player still dies from poison.</li>
      <li>Choices may be revised until the stage ends; potions are consumed only at resolution. Skipping uses no potions. A Witch attacked by wolves can still act before the night resolves.</li>
      <li>The Witch’s stage always happens, even after she dies or spends both potions. It never announces whether the Witch acted.</li>
    </ul>
    <h3>The Infected Village</h3>
    <p>This mode uses the Classic starting deck. Once per game, living wolves may all agree to infect the same player instead of killing. They may attempt any living non-wolf; the target’s hidden eligibility is not disclosed.</p>
    <ul className="house-rules">
      <li>Only an ordinary Villager who survives all night effects may become a Werewolf. Seer and Guard are ineligible. Guard protection blocks conversion.</li>
      <li>A unanimous infection attempt is spent even when protection or ineligibility makes it fail. Disagreement on action or target, or a missing wolf choice, means no attack and no spent attempt.</li>
      <li>A converted player privately sees “You are now a Werewolf.” They win with the wolves, learn their living pack, and may act with them starting next night. The pack learns its new member.</li>
      <li>The village receives no conversion announcement. Public deck counts describe the initial deal and do not increase when someone turns.</li>
      <li>Seer checks show the target’s status at dawn, after any conversion that night. An older innocent check may become outdated.</li>
    </ul>
    <h3>The Secret Pact</h3>
    <p>This mode also uses the Classic deck. Two distinct players are linked randomly, independently of their roles. Each privately learns the other’s name. Their teams and victory conditions remain unchanged; this is not a new team.</p>
    <p>If either partner dies during the night or by day vote, their living partner dies too before the victory check. Guard protection may prevent a direct wolf attack, but cannot prevent death through the bond. The partner’s secret role is not revealed by the pact itself.</p>
    </details>
    <details><summary>House rules</summary>
    <h3>A full round</h3>
    <ol>
      <li><strong>Keep your role a secret.</strong><p>The app shuffles the starting deck. Check your card privately, then hide it and confirm. Wolves know their living pack. In Secret Pact, two players privately learn each other’s names, but not roles.</p></li>
      <li><strong>Make your move at night.</strong><p>Living wolves must agree on the same living non-wolf and action. The Seer investigates another living player. If enabled, the Guard protects one other living player. Ordinary Villagers and the Drunk have no night action.</p></li>
      <li><strong>In No Seer, the night continues.</strong><p>The wolves’ choices lock, then the host starts a second night stage. Only the living Witch sees the raw wolf victim and may choose potions. No deaths resolve before this stage ends.</p></li>
      <li><strong>Listen at dawn.</strong><p>All night effects resolve together. Eliminated players’ roles are revealed. Seer results are private and arrive at dawn, even if the Seer died that night. A conversion is announced only on the affected player’s phone.</p></li>
      <li><strong>Talk, then vote.</strong><p>Discuss suspicions aloud. Bluffing and claiming roles are allowed. Each living player votes for one other living player; the Drunk’s vote counts normally. Votes remain hidden until everyone votes or time expires. The most votes means elimination.</p></li>
    </ol>
    <h3>How a team wins</h3>
    <p><strong>Village:</strong> eliminate every werewolf. <strong>Werewolves:</strong> equal or outnumber all other living players. All village roles count toward the village. Eliminated players still share their team’s victory. Infection changes the converted player’s team; a pact does not.</p>
    <h3>Rules at every table</h3>
    <ul className="house-rules">
      <li>A tied day vote gets one runoff among tied players. A second tie, or no votes, means no elimination.</li>
      <li>Wolves see their pack’s choices privately. They must agree on both action and target. Missing or disagreeing choices mean no attack.</li>
      <li>The optional Guard replaces an ordinary Villager in every mode. The Guard cannot protect themselves or the same player on consecutive nights.</li>
      <li>Missing an action means that ability is unused. Missing a vote means it is not counted. Choices can be changed until the phase closes.</li>
      <li>The host runs the game but does not play. They have no card or vote, see every role, and must keep that to themselves.</li>
      <li>Only discussion and voting have a timer. The night has none: it ends when the host says so. The host can also end the discussion early.</li>
      <li>Eliminated players cannot act, vote, or share information. They can watch the public game. Keep private notices and your role card off other people’s screens.</li>
      <li>A refresh or brief disconnection keeps your seat in the same browser. Restarting the host server ends active matches. If the host disconnects, the discussion and voting timers keep running, but everything else waits for them. If the host leaves, the match ends and a connected player gives up their seat to become the host.</li>
    </ul>
    <h3>A good starting deck</h3>
    <p>For 8 players, Classic, Infected Village, and Secret Pact start with 2 Werewolves, 1 Seer, and 5 Villagers. No Seer starts with 2 Werewolves, 1 Witch, 1 Drunk, and 4 Villagers. Adding a Guard replaces one Villager. The lobby always shows the exact starting composition for its settings.</p>
    <p className="footnote left">These are our app’s house rules, inspired by classic Werewolf. Editions differ. <a href="https://beziergames.com/products/ultimate-werewolf" target="_blank" rel="noreferrer">Read the publisher’s game overview ↗</a></p>
    </details>
    {!isOnline(window.location.href) && <details><summary>Hosting from this computer</summary><p>Keep the server running and share its local network address with everyone on the same Wi-Fi.</p>{lanUrls.length ? lanUrls.map(url => <p key={url}><a href={url}>{url}</a></p>) : <p>The host’s address appears here when available. On the host computer, check the terminal used to start the game.</p>}<p>Guest Wi-Fi or device isolation can prevent phones from reaching the host.</p></details>}
  </div>;
}

export function InviteSheet({ room }: { room: RoomView }) {
  return <ShareRoom url={inviteUrl(window.location.origin, room.lanUrls, room.code)} urls={room.lanUrls} code={room.code} />;
}
