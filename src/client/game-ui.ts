import type { PlayerView, RoomView, Session } from '../shared/protocol.ts';
import { MODE_DETAILS } from '../shared/modes.ts';

export function eligibleTargets(view: RoomView): PlayerView[] {
  if (!view.players.find(p => p.id === view.youId)?.alive) return [];
  if (!['vote', 'night', 'witch'].includes(view.phase)) return [];
  if (view.phase === 'night' && !['werewolf', 'seer', 'guard'].includes(view.ownRole || '')) return [];
  if (view.phase === 'witch' && (view.ownRole !== 'witch' || !view.witch?.killAvailable)) return [];
  return view.players.filter(p => {
    if (!p.alive || p.id === view.youId) return false;
    if (view.phase === 'vote') return !view.runoffCandidates || view.runoffCandidates.includes(p.id);
    if (view.ownRole === 'werewolf') return !view.wolfIds?.includes(p.id);
    if (view.ownRole === 'guard') return p.id !== view.forbiddenGuardTarget;
    return true;
  });
}

// Players with nothing to do still get a choice, so no phone looks idle at night. It never leaves the client.
export function hunchTargets(view: RoomView): PlayerView[] {
  if (!view.players.find(p => p.id === view.youId)?.alive) return [];
  const hasAction = view.phase === 'night' ? ['werewolf', 'seer', 'guard'].includes(view.ownRole || '') : view.ownRole === 'witch';
  if (!['night', 'witch'].includes(view.phase) || hasAction) return [];
  return view.players.filter(p => p.alive && p.id !== view.youId);
}

export function packLine(view: RoomView): string {
  const name = (id?: string) => view.players.find(p => p.id === id)?.name;
  const pack = view.players.filter(p => p.alive && p.id !== view.youId && view.wolfIds?.includes(p.id));
  if (!pack.length) return 'You hunt alone.';
  const choices = pack.map(p => {
    const target = name(view.wolfSelections?.[p.id]);
    return target ? `${p.name} chose ${view.wolfActionSelections?.[p.id] === 'infect' ? 'to infect ' : ''}${target}.` : `${p.name} is still choosing.`;
  });
  return `${choices.join(' ')} You must all agree.`;
}

// The server repeats wasInfected all game, so remember the round it first appeared. Pass the stored round back in.
export function infectedRound(view: RoomView, stored: string | null): string | null {
  return view.wasInfected ? stored ?? String(view.round) : null;
}

/** What the last vote decided, for the start of the next night. */
export function lastVerdict(view: RoomView): string {
  const day = view.events.filter(event => event.round === view.round - 1);
  const vote = day.findIndex(event => event.text === 'Voting is open.');
  return vote < 0 ? '' : day.slice(vote + 1).filter(event => !event.text.includes('A runoff begins')).map(event => event.text).join(' ');
}

// Card centres as percentages of the table. Up to 7 others sit in a ring, clear of your own card at the bottom left; more use a 4 × 4 grid.
export function seatLayout(count: number): { x: number; y: number; tilt: number }[] {
  const corners = [[19, 18], [81, 18], [15, 47], [85, 47]];
  const columns = [12, 37, 63, 88], rows = [11, 36, 61, 86];
  const seats = count <= 5 ? [...corners, [50, 80]]
    : count === 6 ? [...corners, [47, 80], [82, 80]]
    : count === 7 ? [corners[0], [50, 12], ...corners.slice(1), [47, 80], [82, 80]]
    : rows.flatMap(y => columns.map(x => [x, y]));
  return seats.slice(0, count).map(([x, y], i) => ({ x, y, tilt: [-5, 2, 5, -3][i % 4] }));
}

// shortcut: treats https as online and http as local Wi-Fi; revisit if the game is ever hosted publicly over plain http.
export const isOnline = (url: string) => url.startsWith('https:');

export function inviteUrl(origin: string, lanUrls: string[], code: string): string {
  const current = new URL(origin);
  const local = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(current.hostname);
  const url = new URL('/', local && lanUrls.length ? lanUrls[0] : origin);
  url.searchParams.set('room', code);
  return url.toString();
}

export function parseSession(raw: string | null): Session | null {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!value || !['code', 'playerId', 'token'].every(key => typeof value[key] === 'string' && value[key].length > 0)) return null;
    return { code: value.code, playerId: value.playerId, token: value.token };
  } catch { return null; }
}

// Read public fields only: every phone must get the same story, even when its private view differs.
export function moderatorNarration(view: RoomView): string {
  const later = view.round % 2 === 0;
  switch (view.phase) {
    case 'lobby': return `Welcome to ${MODE_DETAILS[view.settings.mode || 'classic'].name}. Gather your village and mark yourselves ready. No one knows yet what the night will bring.`;
    case 'reveal': return 'The cards are dealt. Look at your role in private, then hide it. When every player is ready, the village will fall asleep.';
    case 'night': {
      const opening = later ? 'Darkness returns to the village. Keep your secrets close.' : 'The village closes its eyes. Beyond the windows, the wolves begin to stir.';
      return `${opening} ${view.settings.mode === 'no-seer' ? 'Wolves, make your choice. The night will continue for another stage before dawn.' : 'Wolves and village night roles, make your choices privately. Everyone else, wait quietly for dawn.'}`;
    }
    case 'witch': return 'The night is not over. Witch, choose your potions privately. Everyone else, keep your secrets and wait a little longer for the sun to rise.';
    case 'morning': {
      const names = view.lastEliminated.map(id => view.players.find(player => player.id === id)?.name).filter(Boolean).join(', ');
      return names ? `Dawn breaks over a quieter village. ${names} will no longer join the discussion. Those still living must decide what to do next.` : 'Dawn breaks. No one was lost tonight. What happened in the darkness remains a mystery.';
    }
    case 'discussion': return later ? 'Another day, another story. Speak together, question what you hear, and decide whose account holds up. The village will soon have to vote.' : 'The village gathers. Tell your stories, ask your questions, and listen carefully. One of these familiar voices may be hiding something.';
    case 'vote': return view.runoffCandidates ? 'The village is divided. Vote once more among the tied players. Another tie means the village sends no one away.' : 'The talking is over. Each living player must choose who leaves the village. Keep your vote private until the verdict.';
    case 'ended': return view.winner === 'wolves' ? 'The last doubts arrive too late. The wolves have taken the village. Turn over the cards and discover who was telling the truth.' : 'The village has found every wolf. Morning belongs to the villagers again. Turn over the cards and let every secret be told.';
  }
}
