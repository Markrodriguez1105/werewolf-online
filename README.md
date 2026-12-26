<div align="center">

# Werewolf

**Good people. Very good liars.**

A social deduction game for a room full of friends, one phone each.<br>
6 to 16 players, plus a host who runs the game. Nothing to install on the phones.

**[Play it now: werewolf-online-rsd9.onrender.com](https://werewolf-online-rsd9.onrender.com)**

<sub>The first visit after a quiet spell can take about a minute to load.</sub>

[How to play](#how-to-play) · [Game modes](#game-modes) · [Run it yourself](#run-it-yourself) · [Hosting online](#hosting-online) · [Development](#development)

<p>
<img src="docs/images/home.jpg" width="23%" alt="Home screen with three cards and buttons to host or join a game">
<img src="docs/images/night.jpg" width="23%" alt="Night: face-down player cards around a lit candle, asking whose card to check">
<img src="docs/images/day.jpg" width="23%" alt="Day: the candle is out, one player is eliminated and the discussion timer is running">
<img src="docs/images/host.jpg" width="23%" alt="Host's view: a story to read aloud, every player's role and who still has to act">
</p>

<sub>Left to right: the home screen, a Seer's night, the day discussion and the host's view.</sub>

</div>

## How to play

1. **Host a game.** One person creates the room and becomes the host. They run the game and don't play: no card and no vote.
2. **Invite everyone.** Players scan the room's QR code, open its link or enter the room code.
3. **Get ready.** Once 6 to 16 players have joined and marked themselves ready, the host picks the mode, deck and timers, then starts.
4. **Look at your card.** Hold it to peek, and keep it secret.
5. **Survive the night.** Wolves choose a victim while roles such as the Seer and Guard act in secret. The host sees every role and who still has to act, and ends the night when everyone is done.
6. **Talk, then vote.** At dawn the host gathers the village. Discuss aloud, accuse, bluff and vote someone out. Discussion and voting are timed.

The village wins by eliminating every wolf. The wolves win when they are at least half of the living players. Eliminated players watch silently.

The app handles private actions, timers, votes, role reveals and victory checks, and gives the host a story to read aloud. This is classic Werewolf with repeated nights, not One Night Ultimate Werewolf, and it doesn't claim to match every commercial edition. Read [the complete house rules](docs/RULES.md).

## Game modes

| Mode | What changes |
| --- | --- |
| **Classic** | Werewolves, a Seer, Villagers and an optional Guard |
| **No Seer** | A Witch and a Drunk replace the Seer and one Villager. The Witch gets one heal and one kill per game |
| **The Infected Village** | Once per game, the wolves may secretly turn an unprotected ordinary Villager into a wolf instead of attacking. The village isn't told |
| **The Secret Pact** | Two random players know each other's names, but not roles, and share each other's fate while keeping their teams |

The app suggests how many wolves to use, and the host can change it:

| Players | 6–7 | 8–11 | 12–16 |
| --- | :---: | :---: | :---: |
| **Werewolves** | 1 | 2 | 3 |

For example, eight players in Classic get 2 Werewolves, 1 Seer and 5 Villagers. In No Seer they get 2 Werewolves, 1 Witch, 1 Drunk and 4 Villagers. The optional Guard replaces a Villager.

## Run it yourself

You need a computer with [Node.js](https://nodejs.org) 22.12+ (or 24+), and phones on the same Wi-Fi or hotspot.

```sh
npm install
npm run build
npm start
```

1. Scan the QR code in the terminal with a phone's camera, or type in the address printed next to it. This opens the app.
2. Create a room, then share the **room's** QR code or room code. That one opens your room directly. If you host from the computer, open the printed address there too, not `localhost`.
3. Keep the terminal open and the computer awake while you play. Press **Ctrl+C** to stop.

Only `npm install` needs the internet. The running game uses no cloud service, account, external font or CDN. To use a port other than 3000, run `PORT=3001 npm start`.

<details>
<summary><strong>Phones can't connect?</strong></summary>

<br>

- **Use the computer's network address.** On a phone, `localhost` means the phone itself.
- **Check the Wi-Fi.** Guest networks, client isolation and some hotspots stop devices from reaching each other.
- **Check the firewall.** Allow incoming connections for Node.js if asked. You don't need router port forwarding.
- **Try another address.** If the computer has several network interfaces, pick the one the phones can reach. The room's share dialog lists them.
- **Switched networks?** Stop the server, run `npm start` again and open the new address on each phone. Each player's session belongs to one browser and address.
- **Use the normal camera app** to scan the QR code. The game runs over HTTP on your network and needs no app install or camera permission.

</details>

## Hosting online

Use a host that runs one always-on Node.js server, such as Render or Railway.

| Setting | Value |
| --- | --- |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Instances | Exactly 1. Serverless platforms and multiple instances break games |
| `CLIENT_IP_HEADER` | `cf-connecting-ip` on Render, `x-real-ip` on Railway |

`CLIENT_IP_HEADER` names the header in which the host's proxy puts each player's address. Without it, all players share one limit for creating and joining rooms. Leave it unset for local games, and only name a header that the proxy overwrites, otherwise players can fake it to avoid the limits.

> [!IMPORTANT]
> Rooms live in the server's memory, so restarting or redeploying the server ends every match.

### Deploys and versions

- **Deploys:** [`deploy.yml`](.github/workflows/deploy.yml) tests and builds every push to `main`, then deploys that commit on Render. It skips pushes that change only this README or `docs/`. It needs the service's deploy hook URL (Render: Settings > Deploy Hook) in a GitHub Actions secret named `RENDER_DEPLOY_HOOK`.
- **Versions:** the home screen and `/api/health` show the `version` from `package.json` and the short commit ID, such as `1.1.0 (4331044)`, so you can tell which commit is live. After a skipped push, the live site keeps showing the older commit.
- **Releases:** `npm version <major|minor|patch>` bumps the version, commits it and tags it.

## Disconnects and privacy

- **Lost connection or refresh:** reopen the same address in the same browser to get your seat back. Don't clear site data during a match.
- **Missing players:** their seat stays reserved during a match. A missing vote expires at the deadline, and a missing night action when the host ends the night. Nobody can join a match in progress.
- **Missing host:** the host sees every role, so hosting never passes to a player during a match. Discussion and voting timers keep running, and everything else waits for the host. If the host leaves, the match ends and a connected player gives up their seat to become the host.
- **Stuck match:** the host can end it and return everyone to the lobby. This, or a rematch, removes disconnected seats. The host can also remove them in the lobby.
- **Secrets stay on the server:** it validates every action and sends each player only what they may see. Living players' roles, Seer results and the wolves' choices are filtered out for everyone else.
- **Room codes and links** only let someone into the lobby. The private token that restores your seat stays in your browser and never appears in links or shared room data.

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app and server on port 3000 with live client updates. Restart it after changing server code |
| `npm test` | Runs the tests |
| `npm run check` | Checks the types |
| `npm run build` | Checks the types and builds the app |

React and TypeScript provide the interface. Express and Socket.IO share one HTTP server and port. The game engine is independent of the interface and the network layer.

Headings use Libre Bodoni (OFL-1.1), bundled with the app so it works offline. The role illustrations and the table are original SVG artwork.

<details>
<summary><strong>How the features were built</strong></summary>

<br>

Features were developed by separate agents in separate branches and Git worktrees:

| Branch | Feature |
| --- | --- |
| `feature/game-engine` | Phase machine, roles, action resolution, voting, victory, private views |
| `feature/rooms-networking` | Rooms, sessions, validation, reconnect, host transfer, LAN server |
| `feature/mobile-ui` | Reference-inspired role cards and complete mobile player interface |
| `feature/lan-release` | Integration, verification, local-network documentation |
| `feature/terminal-qr` | Current network URL and scannable QR codes at terminal startup |
| `feature/game-modes-engine` | Witch potions, infection, Secret Pact and mode rules |
| `feature/game-modes-network` | Mode and action validation, private multiplayer payloads |
| `feature/game-modes-ui` | Mode picker, new role cards, private instructions and moderator narration |

</details>

---

<div align="center">

Created by [Mark Anthony Rodriguez](https://www.facebook.com/markanthonyamicanrodriguez.05)

</div>
