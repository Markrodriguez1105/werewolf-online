# Card Table Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Werewolf look and play like a game: every phase happens on a candlelit card table instead of a page of text and forms.

**Architecture:** Client only. `App.tsx` keeps the socket, session and request code and hands the current `RoomView` to new screen components. All screens share a few table pieces (scene, card, seal, dock, sheet). Layout and night-choice logic are pure functions in `game-ui.ts`, so they can be tested without a browser.

**Tech Stack:** React 19, TypeScript, Vite, plain CSS. One new package: `@fontsource-variable/libre-bodoni` (OFL-1.1 licence, about 130 KB, bundled into the build so the game still works offline).

**Spec:** The "Approved design" section below and the four reference images beside this file.

## Approved design

| Reference | Screens |
| --- | --- |
| [Getting started](card-table/1-getting-started.png) | Home, join, lobby, invite, settings, card face down, card turned over |
| [Night](card-table/2-night.png) | Werewolf, Seer, Guard, Villager, infecting wolf, Witch, 16 players |
| [Day](card-table/3-day.png) | Dawn (death, Seer result, no death, newly infected), discussion, vote, tied vote, eliminated |
| [Ending and panels](card-table/4-ending-and-panels.png) | Both endings, your card, village story menu, how to play |

- Players are cards on a table. Tap a card and a wax seal lands on it. The gold button always names the action and the person: "Vote for Eli".
- Your own card stays face down in the corner. Hold it to peek; let go to hide it.
- Night is candlelit. Day is pale daylight with the candle out. Eliminated players' cards turn face up and fade.
- Living players with no night action get a "Who do you suspect?" choice. It does nothing and is never sent to the server. It exists so every night screen looks alike.

**Considered and not chosen:** living village, shadow theatre and pixel village (all need more new art), and the Tavern, Blood moon and Deep forest palettes.

**Out of scope:** rules, server, sound, new modes, a separate wide-screen layout.

## Global constraints

- Do not change `src/server/`, `src/game/` or `src/shared/`.
- No role may be recognisable from across a room at night. Same table, same dock height (212px), same gold button and same moon seal for every role. No role-specific colour, sound or movement. The Kill/Infect and potion controls are the only extra shapes, and they stay inside the dock.
- Palette, as CSS variables in `styles.css`:

| Variable | Value | Variable | Value |
| --- | --- | --- | --- |
| `--table` | `#34466f` | `--card-back` | `#0f1329` |
| `--table-day` | `#93a8c4` | `--card-back-art` | `#b9c8ee` |
| `--dock` | `#141a33` | `--card-face` | `#f1efe6` |
| `--trim` | `#8b9cc8` | `--card-face-art` | `#34466f` |
| `--button` | `#f3d687` | `--card-out` | `#a3a8b3` |
| `--button-edge` | `#a07f36` | `--seal` | `#a82843` |
| `--ink` | `#1a1f3a` | `--selected` | `#ffd976` |
| `--paper` | `#f3e6c8` | `--text` | `#f7e6c4` |
| `--text-out` | `#d8c39d` | `--text-day` | `#111733` |
| `--text-day-out` | `#26304d` | `--ready` | `#2f6b4d` |
| `--disabled` | `#4a5270` | `--disabled-text` | `#cfd5e6` |

- Headings, names and buttons use Libre Bodoni. Body text keeps the current system font stack.
- Text contrast at least 4.5:1. Tap targets at least 44px. Visible keyboard focus. The reduced-motion rule in `styles.css` stays.
- The game column is at most 480px wide and centred, with the table continuing behind it on wider screens.
- Keep every current feature: resume and retry, error messages, share address picker, moderator narration, vote tally, chronicle, leave, end match, remove seat, LAN hosting help.
- Copy uses sentence case, with no small all-caps labels above headings and no arrows on buttons.

## File structure

| File | Responsibility |
| --- | --- |
| `src/client/game-ui.ts` (modify) | Adds seat positions, hunch targets and the wolves' summary line |
| `src/client/table.tsx` (create) | `Scene`, `Seats`, `Candle`, `Seal`, `Dock`, `OwnCard` |
| `src/client/screens.tsx` (create) | `Home`, `Lobby`, `Reveal`, `Night`, `Day`, `Ended` |
| `src/client/panels.tsx` (create) | `Sheet`, `ShareRoom`, `GameSettings`, `MyCard`, `Story`, `Rules` |
| `src/client/App.tsx` (modify) | Connection, session, requests, and choosing the screen and panel |
| `src/client/cards.tsx` (modify) | Existing role art and copy; card markup restyled |
| `src/client/styles.css` (rewrite) | Tokens, table, cards, dock, sheets, motion |

## Review focus

1. **A name of 20 characters** is cut with "…" under a card, shown in full in the dock text, and wraps inside the button.
2. **16 players on a 360 × 640 phone:** no cards or names overlap and every card is at least 44px wide and tall.
3. **Peeking is interrupted** (finger slides off, phone locks, app switches, phase changes): the card is face down again.
4. **The phase ends while someone is choosing or has a panel open:** the selection clears and the private card panel closes, as it does today.
5. **A player goes offline:** their card shows "Offline" in every phase, and the host can still remove them in the lobby.

---

### Task 1: Seat positions and night choices

**Files:** Modify `src/client/game-ui.ts`. Test `tests/client.test.ts`.

**Interfaces — produces:**
- `seatLayout(count: number): { x: number; y: number; tilt: number }[]` gives card centres as percentages of the table area, for 0–15 other players.
- `hunchTargets(view: RoomView): PlayerView[]` gives the living others when the viewer is alive and has no real action in `night` or `witch`; otherwise `[]`.
- `packLine(view: RoomView): string` is the wolves' dock text.

- [ ] **Step 1: Write failing tests**

```ts
test('seats never overlap or leave the table for any player count', () => {
  for (let count = 0; count <= 15; count++) {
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
```

- [ ] **Step 2:** Run `node --import tsx --test tests/client.test.ts`. Expected: FAIL, the three functions are not exported.
- [ ] **Step 3: Implement.** Seat positions:
  - 0–5 players, in order: (19, 18), (81, 18), (15, 47), (85, 47), (50, 80).
  - 6: the first four, then (25, 80), (75, 80). 7: the same plus (50, 12) placed second.
  - 8–15: four columns at x 12, 37, 63, 88 and rows at y 11, 36, 61, 86, filled left to right.
  - Tilt cycles through −5, 2, 5, −3.
  - `packLine` joins several packmates as separate sentences, ending once with "You must all agree."
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `Add table seating and night hunch logic`.

### Task 2: The table, home and join screens

**Files:** Create `table.tsx`, `screens.tsx`. Modify `App.tsx`, `cards.tsx`, `styles.css`, `index.html`, `package.json`.

**Interfaces — produces:**
- `Scene({ day, title, time, onMenu, children })`
- `Seats({ players, selectedId, seal, onSelect, disabled })` where `seal` is `'moon' | 'cross'`. With `onSelect` it is a `radiogroup` of `radio` buttons named after the player, as today; without it the cards are not interactive.
- `Candle({ lit })`, `Seal({ kind })`, `Dock({ ownCard, title, note, children })`

- [ ] **Step 1:** Install the font and import it in `main.tsx`. Replace the CSS tokens with the palette above and set `theme-color` to `#141a33`.
- [ ] **Step 2:** Build the table pieces. The wood is one inline SVG, as in the reference. Cards size themselves from the table area: height `min(26cqw, 22cqh)`, or `min(26cqw, 17.5cqh)` with 8 or more others.
- [ ] **Step 3:** Build `Home`. "Host a game" creates a room with the name given; "Join a game" shows the invitation. An invite link opens the invitation with the code filled in. The room code stays one real input, drawn as six tiles, so paste and autofill work.
- [ ] **Step 4:** Move connection, error and pending messages into a banner below the title, keeping the current wording. "Rejoin saved seat" and "Retry" stay.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: all pass. In a browser, check create, join by code, join by link, a wrong code and a duplicate name.
- [ ] **Step 6:** Commit: `Add card table scene with home and join screens`.

### Task 3: Lobby, invite, settings and card reveal

**Files:** Create `panels.tsx`. Modify `screens.tsx`, `App.tsx`, `styles.css`.

**Interfaces — produces:** `Sheet({ title, onClose, children })`, based on the current `Modal` and its native `<dialog>`, so Escape and focus handling stay.

- [ ] **Step 1:** Lobby: name cards around the room code, a green seal when ready, "Offline" plus a Remove button for the host. The dock shows the mode, the deck, who is still not ready, and the two buttons. With more than three people not ready it shows a count instead of names.
- [ ] **Step 2:** Settings sheet: four mode cards, plus steppers limited to today's values: Werewolves 1–4 (below half the players), night and voting 15/30/45/60/90 seconds, discussion 1/2/3/5/10 minutes, and the Guard switch. Guests can open it but not change it.
- [ ] **Step 3:** Invite sheet: move `ShareRoom` across, including the address picker.
- [ ] **Step 4:** Reveal: tap to flip the card (400ms), tap again to hide. "I know my role" works either way, as today, then reads "Waiting for the village". Show the Secret Pact note here. The "5 of 8 players" line in the reference is dropped because the server does not send that count.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: all pass. In a browser, check a guest and a host side by side, and removing an offline player.
- [ ] **Step 6:** Commit: `Move lobby, settings and role reveal onto the table`.

### Task 4: Night

**Files:** Modify `screens.tsx`, `table.tsx`, `styles.css`.

**Interfaces — consumes:** `hunchTargets`, `packLine`, `eligibleTargets`. **Produces:** `OwnCard({ role, out })`.

- [ ] **Step 1:** `OwnCard`: shows its face only while a pointer, Space or Enter is held. Hide it on release, cancel, leave, window blur and phase change. Block the phone's long-press menu and text selection.
- [ ] **Step 2:** Night choices, all with the moon seal:

| Role | Title | Button | After saving |
| --- | --- | --- | --- |
| Werewolf | Choose your prey | Mark Cy / Infect Cy | Change to … |
| Seer | Whose card will you check? | Check Cy | Change to … |
| Guard | Who will you protect? | Protect Cy | Change to … |
| Everyone else | Who do you suspect? | Suspect Cy | Change to … |

After saving, the note reads "Saved: Cy. You can change it until time runs out." The hunch is React state only; it resets each phase and never calls `action`.

- [ ] **Step 3:** Infected Village: Kill and Infect controls in the dock. Infect is disabled once spent.
- [ ] **Step 4:** Witch stage: the dock names the victim, with Save and Poison controls. Turning on Poison lets the Witch pick a card. The button reads "Keep my potions", "Save Dee", "Poison Ben" or "Use both potions". Everyone else gets the hunch choice.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: all pass. In a browser, compare all roles' night screens side by side, and confirm that a hunch sends no socket message.
- [ ] **Step 6:** Commit: `Play the night on the card table`.

### Task 5: Day, voting and endings

**Files:** Modify `screens.tsx`, `styles.css`.

- [ ] **Step 1:** Dawn: a large card turns over for each player who died, side by side when there are two or more. With no deaths, show the table and "Everyone made it to dawn". The Seer's newest result and "You are now a Werewolf." appear as a paper note in the dock. Only the host sees "Gather the village".
- [ ] **Step 2:** Discussion: table, timer, prompt, and "Bring it to a vote" for the host. Keep the Drunk's private reminder.
- [ ] **Step 3:** Vote with the cross seal. A runoff shows the tied players as large cards, or the normal table when four or more are tied.
- [ ] **Step 4:** Eliminated players see their own card face up and faded, with no controls.
- [ ] **Step 5:** Endings: every card face up with its role, four per row, eliminated players faded, daylight for a village win and candlelight for a wolf win.
- [ ] **Step 6:** Run `npm test && npm run build`. Expected: all pass. In a browser, check a death, a quiet dawn, a tie and both endings.
- [ ] **Step 7:** Commit: `Move day, voting and endings onto the table`.

### Task 6: Menu, your card and rules

**Files:** Modify `panels.tsx`, `App.tsx`, `styles.css`.

- [ ] **Step 1:** Village story: the moderator's text to read aloud, the last eight events, the last vote tally, then Your card, How to play, Leave game, and End match for the host, with its current confirmation.
- [ ] **Step 2:** Your card: role, ability, pact or infection note, potion status, and all Seer results. It closes on blur and phase change, as today.
- [ ] **Step 3:** How to play: the four steps in the reference, with Roles, Game modes and House rules sections holding all of today's rules text, plus the LAN hosting help.
- [ ] **Step 4:** Delete the old components from `App.tsx` and every CSS rule that nothing uses.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: all pass.
- [ ] **Step 6:** Commit: `Add village story menu, private card and rules panels`.

### Task 7: Full playthrough and documentation

**Files:** Modify `README.md`, `docs/VERIFICATION.md`.

- [ ] **Step 1:** Update the existing Playwright script and play all four modes in WebKit with six phone-sized players each. Expected: every check passes with no browser errors.
- [ ] **Step 2:** Check the five Review focus items, including 16 players at 360 × 640.
- [ ] **Step 3:** Check 360, 390, 768 and 1440px widths for sideways scrolling, and view screenshots of every screen against the references.
- [ ] **Step 4:** Update the card styling paragraph in the README and record the results in `VERIFICATION.md`.
- [ ] **Step 5:** Commit: `Verify card table redesign`.

Work happens on a `feature/card-table-redesign` branch. Merging to `main` and pushing wait for the user's approval.
