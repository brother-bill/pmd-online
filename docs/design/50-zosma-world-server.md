# 50 — Zosma: a public world server for the hub

_Provenance: written 2026-09-29 by the planning run of ticket #1103, from the
owner's vision the same day. **Plan only. No code has changed.** The children
are the tickets filed under #1103; §16 lists them. Two things could not
be read from this run: the api-time source (the submodule is empty in
planning worktrees) and the deployment configuration. Every brief tells its agent to
check the claims below against those before building on them._

_Amended 2026-09-29 by the planning run of ticket #1114 (**plan only, no
code**): parties form **in** the world, embark together and come back to it.
That was phase 3; it is now part of phase 1 as the "1b" tickets. §0, §5.1,
§6, §7, §7a (new), §9, §10, §12, §13, §15 and §16 changed. The operator
settled six calls for the owner (party and world held at once, invite on a
player, chat split, embark/away, return, one cap value); every call this
run made beyond those is marked **Decided (#1114)** with its reason._

_Amended 2026-11-14 by automated job 6076 (#4189's first child, **docs only**):
the relay holds one café per world, in memory only ([doc 75](75-zosma-cafe.md)).
§6, §10.1 and §14 changed, each marked **(doc 75)**. Nothing is built yet.
The contract, relay and client tickets come from #4189._

> **Owner vision (2026-09-29):** "one server process that allows players to
> join a public room with all of each other. Instead of p2p, it would try to
> hold 50 connections at once. The world server would be full (can give it a
> name like Zosma), and players instead of creating a party, can join the
> world of players. It would just be the hub world but all players can
> interact with each other like the usual hub world. Players can be in
> different rooms in Zosma all at the same time, and chat and other
> functionality would work as it does before. … I want the game to feel more
> like an MMO almost."

## §0 In one screen

- **A new in-tree app, `apps/pmd-world`.** It is a small Node WebSocket relay,
  one process, holding several **worlds** of up to 50 players each. Zosma is
  the first world, and the next one opens only when Zosma is full. It is
  **not** part of api-time and it is **not** an SFU.
- **It is only a relay.** It never simulates the game. It stamps who sent each
  frame, fans a frame out to the sender's **room** only, coalesces presence
  into deltas on a 100 ms tick, and enforces caps and rate limits. The
  existing `parse*` validators still run on the receiving client, unchanged.
- **The client seam is a Trystero `Room` look-alike over a WebSocket.** It is
  handed to the existing `PartySessionService` through a `WORLD_ROOM` token
  shaped like the `JOIN_ROOM` seam. A server-side **action allow-list**
  decides which channels ride the world in each phase.
- **The service holds a world room AND a party room at the same time**
  (§7, amended by #1114). Its existing API keeps meaning **the party**, so
  every party consumer (the dungeon, floor sync, tables, spars, the café,
  home visits, rejoin, the sidebar) works unedited. About eight town sites
  (the ghost layers, the presence send gate, emotes, chat) opt in to a new
  world-aware read, and the same person seen in both rooms is shown once.
- **Parties form in Zosma** (§7a). "Invite to party" on a player in the
  world roster sends that one peer a party code, and nobody else sees it.
  "Join by code" still works. Members stay in Zosma, and their ghosts and
  roster rows carry a party tag, so several parties visibly share the town.
- **Dungeons, tables, spars, the café and home visits stay P2P parties.** A
  party embarks exactly as today, with floor sync unchanged. While a member
  is in a dungeon their world socket stays open but idle, and the world
  shows them as *away, in Tiny Woods*. When the run ends they are back in
  Zosma, in the square (the gate's room), still in their party.
- **Auth works like `/auth/sse-token`.** api-time mints a 60-second world
  ticket with a dedicated secret, and the world server verifies it locally.
  The world server never holds `JWT_ACCESS_SECRET`. Guests cannot enter, and
  keep P2P parties.
- **Strangers see pseudonyms, not team names.** The server overwrites
  `presence.name` with the ticket's pseudonym. This follows the owner's
  2026-09-22 rule in `libs/pmd-shared/pmd-contracts/src/pseudonym.ts`.
- **Hosting:** one replica on a cluster node in the EU, `world.pmd-online.com`
  through Cloudflare Tunnel. It needs no new server. The US API server has
  no room for it (§3.3).
- **Fallback is today's game.** If the world is down, closed, full or
  unreachable, the Zosma row says so and P2P parties work exactly as they do
  now.
- **Strangers exchanged Quick Chat and emotes only at launch** (decided
  2026-09-29, §10.4). Free text (Team Talk) worked inside your party, which
  is invite- or code-gated. Since 2026-10-21 (the owner's call, phase 2b,
  §10.4 B) typed lines also reach everyone in the same world room, filtered
  on the relay and on receive. Either of its two flags off returns the world
  to Quick Chat and emotes.
- **The party cap is one number, `BALANCE.partyMaxPlayers` (8).** What
  actually caps a run is the dungeon's own wire ceilings and the WebRTC
  mesh. §7a.6 lists what raising it would take.

## §1 What this reverses, on purpose

Four earlier documents rule out exactly this. The owner's 2026-09-29 vision
supersedes them for the world, but the reasons they gave are still true.
Each one has to be answered here, not ignored.

| Earlier rule | Where | Answered by |
|---|---|---|
| "No shared persistent town, no global lobby." A Trystero mesh falls over past about 8 peers | doc 19 §4, doc 20 §6 | A server relay (§3). The mesh limit was the reason, and a relay removes it |
| "A server-relayed global chat is a moderation surface this project cannot staff" | doc 19 §4, doc 23 §1 | §10. Free text in the world is the one open owner question (§10.4) |
| "No backend in the live session loop" | doc 10, app CLAUDE.md | Still true for dungeons and every table. The world is a second loop with a relay in it. That app CLAUDE.md line gets a Zosma exception when phase 1 ships (ticket 1b-8, which replaces ticket 8) |
| Party scoping is the consent boundary for Team Talk (owner, 2026-09-09) | doc 23 §1, §7 | §10.4, §7a.4. Team Talk rides only the party room, and a party is still entered only by an invite or a code |

## §2 Shape

```
 browser (pmd-online)                         EU cluster node
 ┌──────────────────────────┐   wss://world.pmd-online.com   ┌──────────────────────┐
 │ PartySessionService      │ ─────── Cloudflare Tunnel ───▶ │ pmd-world (1 pod)    │
 │   world = WorldRoom (WS) │                                │  worlds: Zosma(≤50)  │
 │   party = Trystero room  │ ◀── tick deltas / msgs ─────── │          Chertan …   │
 │   (both at once, §7)     │                                │  rooms per world     │
 │ same parse* on receive   │   party ◀──P2P WebRTC──▶ peers │  allow-list, limits  │
 └──────────┬───────────────┘                                └──────────▲───────────┘
            │ POST /api/pmd/world/ticket (cookies)                       │ verify ticket
            ▼                                                            │ (shared HS256 secret,
      api-time (US) ── mints a 60 s ticket {sub, alias, aud:'pmd-world'} ─┘  not JWT_ACCESS_SECRET)
```

## §3 Transport, and where it runs

### §3.1 WebSocket relay, not an SFU and not TURN

What the world carries is small JSON: presence, chat lines and emotes. It has
no media, and nothing needs WebRTC. An SFU (mediasoup, LiveKit) is built to
forward RTP media, and running one here would bring UDP ports that
Cloudflare Tunnel cannot carry (orchestration plan §0a.5). A WebSocket fits
behind the existing tunnel, and brobot already runs one there
(`/api/ashketchum`). Moving the Trystero mesh onto TURN would still be a
mesh: 50 peers means 1,225 connections, with every presence packet sent 49
times by its sender. **Decision: a WebSocket relay.**

### §3.2 A new app, not an api-time module

| | Inside api-time | **New `apps/pmd-world`** |
|---|---|---|
| State | api-time "must not store state in memory", because it runs N replicas (the platform's realtime rule, #723 child 2). A world IS in-memory state that must live on one process | One process owns its worlds. Nothing is shared |
| Deploys | Every API deploy would drop 50 sockets | Deploys only when the relay changes |
| Memory | The US box is the tight one (§3.3); api-time's limit is 768 Mi | Its own pod, sized for itself |
| Auth | Local | A ticket (§8), the `sse-token` pattern |

**Decision: `apps/pmd-world`, in-tree in singularity, as an app of its own.**
It is not a new submodule. It sits next to `libs/pmd-shared/pmd-contracts`, whose wire
contract it shares with the client, and a submodule would add a pointer-bump
ceremony to every protocol change. It is plain Node 22 + `ws` + zod, and has
no NestJS: there is no database, no DI need, and `pnpm new:api` does not
exist yet. It keeps the platform's API shape: `env.schema.ts` (zod, validated
at boot, synced to the config store), `/health`, `/version`, a non-root
Dockerfile, and JSON logs.

### §3.3 Where it runs: EU, for now

- The US server that runs api-time has no memory to spare for another pod,
  and adding one there means a second US node.
- An EU node the cluster already has does have room. **Decision: one EU
  node, region `eu`, one serving pod, plus a standby during a rollout
  (#5546).** The Deployment is `RollingUpdate` with `maxSurge: 1` and
  `maxUnavailable: 0`, so the new pod is up before the old one goes.
  Estimated memory per pod: 64 Mi request, 192 Mi limit.
  - **The split-town rule is held by a lease.** Two pods serving at once
    would split one world in two, which is why this was `replicas: 1`,
    `Recreate` until #5546 (a ~10 s gap on every deploy). Now only the pod
    holding a single-owner Kubernetes `Lease` (`WORLD_LEASE_NAME` in
    `WORLD_LEASE_NAMESPACE`, §14) seats anyone. A standby that does not
    hold it answers every `hello` with `bye{restart}` before any `welcome`,
    so a client the Service routes there retries as it would for a
    restart (§12), and lands once the lease has moved.
  - **The handoff.** The outgoing holder releases the lease on SIGTERM and
    sends its players `bye{restart}`; the standby takes the lease and
    seats them. The client's first retry after a restart comes 0.25–1 s
    later (`restartFirstRetryMs`), so players are back in about 2 s. While
    it waits, the standby's `/worlds` and `/health` mirror the holder's
    counts, so the directory does not read an empty town.
  - **When the API server cannot be reached**, the holder keeps serving
    (fail-static) rather than empty the town over a control-plane blip.
    A standby cannot take an unexpired lease, so in steady state that
    cannot split anything. On a rollout it could (the lease expires, the
    standby takes it, the old holder still serves), so a holder that has
    been told to stop serves unconfirmed for at most 60 s: that is the
    longest a town can be split.
- **Latency cost.** A US player reaches FSN in about 90–150 ms each way. So
  a ghost's position arrives about 200–300 ms late, NA to NA. That is fine for
  walking and talking in a town: the square already interpolates ghosts
  120 ms behind (`GHOST_INTERP_DELAY_MS`). It would not be fine for combat,
  which is one more reason dungeons stay P2P (§6).
- **Moving it later is a values change** (`region: us`), once a second US node
  exists. No client change is needed.
- **Ingress:** Cloudflare Tunnel → the cluster's gateway → a route for
  `world.pmd-online.com` → Service `pmd-world:8080`. Cloudflare closes a
  WebSocket that is idle for 100 s, so the server pings every 30 s.
- **Cost: no new server.** Measured egress with every player walking in
  one room is about 190 KB/s at 50 players and 3.0 MB/s at 200 (§5.3,
  2026-12-18). The 200 figure held all month would be about 7.8 TB, which is the number to
  read against the EU node's included traffic; a real town is spread over
  rooms and mostly standing still.

### §3.4 How far one process goes

The 50 is a **social and bandwidth cap per world**, not a CPU limit. One Node
process relays a few hundred sockets at these rates. The first build runs
`WORLD_MAX_WORLDS=4` (200 players) in one pod. Past that, a StatefulSet whose
ordinal picks a disjoint slice of `WORLD_NAMES` scales out with no protocol
change. The directory (§4) then aggregates across pods. That is future work,
listed under Open items.

## §4 Worlds, capacity and names

- **`WORLD_NAMES`** defaults to the stars of Leo, beginning with **Zosma**:
  `Zosma, Chertan, Denebola, Algieba, Adhafera, Rasalas`. The count is
  capped by `WORLD_MAX_WORLDS`, and each world is capped by
  `WORLD_CAPACITY=50`.
- **Fill order: Zosma first.** A world opens only when every open world is
  full. The directory lists the non-empty worlds plus the next open one. An
  emptied overflow world closes once it is empty.
- **`GET /worlds`** (CORS: pmd-online origins) returns
  `[{ id, name, population, capacity, open }]`. It is public and needs no
  ticket, so the UI can show "Zosma 23/50" before sign-in.
- **`open` is false for a full world too.** The relay sets it to whether a
  `hello` naming the world would be let in right now
  (`WorldRegistry.directoryWith`), and a full world fails that, so the
  client tells the two apart itself: full is `population >= capacity`,
  closed is `open: false` with room (`worldFull` / `worldClosed` in
  `zosma-row-view.ts`). Play Together lists every world the directory
  lists, full and closed ones disabled with their state in words, and
  marks the one `auto` would pick as Recommended (the party's world
  instead when it has room, §7a.2), so each world has one
  Join (owner 2026-12-09: a full Zosma used to vanish from the list).
- **`hello.world = 'auto'`** puts the player in the fullest world that still
  has room. Naming a world asks for that one, and gets `refuse{full}` if it
  is full.
- **One connection per account.** A second `hello` with the same `sub` ends
  the first with `bye{moved}`, the way a second tab would.
- **Moving between worlds keeps the seat until the new one is taken**
  (#6464). The relay answers that second `hello` by choosing its world
  first: a full world is refused (`refuse{full}`) and the first connection
  is never touched; only a seat taken ends it with `bye{moved}`. So
  `PartySessionService.moveWorld(id)` opens the new world's room beside the
  one held, on a fresh ticket, and the held room keeps its peers, roster and
  presence until the new room's `welcome`. Then the new room takes its place
  through the path a join takes: the chat log's world-change wipe (§7a.4),
  the remembered world, `wid` in party presence, and `worldRequested()` set to
  the world now held, so a recovery reopens that one. Refused, or lost before
  its `welcome`, the new room is closed and the held world is as it was;
  `worldMove()` reads `full` or `failed`. `worldState()` stays `in`
  throughout, so a move is never an outage to the Zosma row or
  `WorldAvailabilityService`. The old room's own `bye{moved}` can arrive
  before or after the new `welcome` (two sockets): after, the old room is
  already detached and nothing hears it; before, it is read as the move
  landing, and the new room is held at once. A `bye{moved}` with no move
  pending is still another tab taking the seat. Outside a world, a move is a
  join.

## §5 Interest management: rooms, and why presence needs a tick

### §5.1 A room is the presence location

The server keys fan-out on a **room key** that the client sets with a
`room` frame whenever its presence location changes:

- Town rooms: `hub`, `north`, `south`, `club`, `restaurant`
  (`WORLD_TOWN_ROOMS` in the contract, and `world-contract.spec.ts` pins
  each as a `PresenceLocation`).
- Region rooms (#6491, [doc 68 §5](68-four-act-spine.md)): one per region
  map, `region:<id>` (`WORLD_REGION_ROOMS`, from the closed
  `WORLD_REGION_IDS`). A region map's presence is `location: 'zone'` with
  `zoneId: 'region:<id>'`, and that `zoneId` is the room key.
  `WORLD_PUBLIC_ROOMS` is the town rooms, then the region rooms.
- **The rule** (`worldRoomKeyFor(location, zoneId)`): a town location is its
  own room; `zone` is a room only when its `zoneId` is a region room; every
  other zone (the guild hall, a friend area), `dungeon` and `plot` are in
  **no room**. Walking between the square and a region map sends exactly one
  `room` frame each way. `world-contract.spec.ts` fails when a
  `REGION_MAPS` entry has no id in `WORLD_REGION_IDS`, so a new region map
  cannot ship before its room is in the contract and a relay deploy.
- In a region room the world projection (§6) carries `zoneId` and
  `placeKey` (the region id), so a stranger's ghost lands on that region's
  map (`RegionScene.peersHere` filters on `zoneId`) and their location line
  names the region. Anywhere else both go out as `''`: a friend area's or
  the guild hall's ids stay with the party, and the `''` clears what the
  relay's merge would otherwise keep.
- A region room is **town chat** ([doc 84](84-chat-channels.md)), the
  same as a town room: `chat` and `emote` fan out to it, and it has its own
  `recent` replay.
- **A tab built before region rooms** parses `room` in `peers`, `roster`
  and `recent` with its older `WorldRoomKeySchema`, so it drops a whole
  frame that names a region room until it reloads. It never enters one
  itself, so it loses only the roster rows of peers in regions, and only
  until that reload.
- `dungeon`, `plot` and every zone that is not a region map are in **no
  room**. The socket stays connected, sends
  nothing and receives nothing, so walking back out of a solo dungeon or your
  own plot drops you straight into the town again.
  - **Away (#1114).** Entering a dungeon sends `room { key: null, away:
    <dungeonId> }`. The server keeps that peer in the world's **roster**
    (§13) as away, and in no room. So strangers stop rendering them, and the
    roster reads "away — Tiny Woods". A plot sends `room { key: null }` with
    no `away`. The roster shows that peer as "at home", with no plot owner
    or id.
  - An away peer **keeps its world seat** and is **never idle-kicked**
    (`bye{idle}` applies only to a peer in a public room). A run can last an
    hour, and a returning party must find Zosma with room for it.
- Clients keep filtering by `location` exactly as they do today
  (`peersIn`, `DistrictScene.peersHere`). The server's filter is for
  bandwidth, not correctness.

Friend plots ([doc 22 §6.4](22-home-building.md#64-friend-plots--ticket-2018-design)) never ride Zosma: `plot` is not a world room; `homeSnap` (and the `plotDirty` hint) is party traffic.

### §5.2 Two relay kinds: state and msg

Today a town scene pushes the **full** ~30-field presence record every 50 ms
(`PRESENCE_SEND_MS`, `SQUARE_PRESENCE_SEND_MS`), about 20 Hz, with no check
for changes. That is harmless with seven peers, but in a world it would be:

> 50 players × 49 receivers × 20 Hz × ~450 B ≈ **22 MB/s** out of one pod,
> and ~440 KB/s into every phone.

So the contract has two relay kinds:

| Kind | Channels (phase 1) | Server behavior |
|---|---|---|
| **state** | `presence` | Latest wins, per sender. The client sends only the keys that changed, plus a full record every heartbeat (3 s). The server merges them into that peer's record, and on each `WORLD_TICK_MS` (100 ms, i.e. 10 Hz) sends every room member **one** `tick` frame with each peer's changed keys since the last tick. On a room change it sends the whole room's full records once (`peers`). |
| **msg** | `chat`, `emote` | Relayed at once to the sender's room. Nothing is retained. |

On the client, `WorldRoom` merges each peer's deltas back into a **full**
record and hands that to the `presence` receiver. So `parsePresence` still
sees whole records and does not change. The "everyone re-broadcasts on
`onPeerJoin`" behavior costs nothing either, because the server coalesces
it.

### §5.3 The numbers after the tick (measured 2026-12-08, re-measured 2026-12-18)

_Rewritten 2026-12-08 for #5460 step 1 (measure first). The estimates this
section held (49 × 10 Hz × ~40 B ≈ 20 KB/s per client down, ≈ 1 MB/s out of
the relay, with 50 players walking non-stop) are replaced by two measured
tables: the relay's, from its own harness, and one client's, from the crowd
probe. Both are one run on one box; re-run them rather than trust a row._

_Re-measured 2026-12-18 for #5460's "before/after numbers" on step 2's
client half, the Square's cull (#2922: a ghost out of the camera's view,
plus `BALANCE.townGhostCullMarginPx`, is held and moved but neither drawn
nor animated). The client's crowd now wears 150 species, 5 % of them shiny,
and the client table puts the build from before the cull beside `main`, run
back to back on one box. The relay was re-run too, because it had changed
since 2026-12-08 (the Helper badge stamped on every `state` frame, a room's
chat replayed on entry, region rooms)._

**The crowd.** `apps/pmd-world/scripts/load-sweep.mjs` (#1901): N walkers,
all in `hub` (the worst case), each walking at the client's 160 px/s between
random points of the Square with 1–8 s pauses, sending presence as the
client's pacer does (changed keys at most every 200 ms, a full record every
3 s, quarter-pixel `x`/`y` and whole-degree `hd`), and a Quick Chat line
every 15–45 s. A town spread over five rooms and mostly standing still
costs less than this. What the walkers wear matters to a client, which loads
a sprite sheet per species and per shiny coat: the relay table keeps the
harness's default 7 species in plain coats, comparable with 2026-12-08, and
the client table takes `--species 150 --shiny 0.05` (Bulbasaur to Mewtwo,
one walker in 20 shiny), which looks like a town.

**The bars** (#5460's plan): at N = 200 in `hub`, relay tick p99 ≤ 20 ms,
CPU ≤ 1 core, RSS < 150 MB, no `slowDropped` and ≤ 25 KB/s per client
(p99); and one client's frame p99 with up to 100 ghosts drawn ≤ 1.25× the
empty Square's.

#### The relay

`node apps/pmd-world/scripts/load-sweep.mjs --walkers 30,50,100,200`, the
relay started by the harness with stats every second, 20 s measured per N
after a 10 s warm-up. Fleet box: 4 cores visible, cgroup CPU quota 4,
8.0 GiB (cgroup limit), Node 22. Run 2026-12-18:

| N | relay CPU % | RSS MB | bytes out/s | tick p50 ms | tick p99 ms | event-loop p99 ms | slowDropped | per client KB/s p50 / p99 | disconnects |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 30 | 2.4 | 120.9 | 72.7 KB | 0.26 | 1.27 | 0.90 | 0 | 2.4 / 2.4 | 0 |
| 50 | 2.8 | 121.9 | 189.0 KB | 0.39 | 2.04 | 1.38 | 0 | 3.8 / 3.8 | 0 |
| 100 | 3.3 | 129.4 | 750.6 KB | 0.53 | 1.89 | 1.01 | 0 | 7.5 / 7.5 | 0 |
| 200 | 7.2 | 140.0 | 3015.6 KB | 1.24 | 4.76 | 3.02 | 0 | 15.1 / 15.1 | 0 |

Every relay bar still passes at N = 200, most by a wide margin: tick p99
4.8 ms against 20, a fourteenth of a core against one, 15.1 KB/s per client
against 25. RSS (140 MB against 150) is the closest, and the one that moved:
134.3 MB on 2026-12-08, when tick p99 was 3.1 ms and per-client bytes
14.6 KB/s. Egress grows with N² as the tick fans every mover out to
everyone in the room, about 3.0 MB/s at 200.

#### One client

`cd e2e && npx playwright test --config=perf.config.ts
perf/zosma-crowd.spec.ts` (pmd-online, `e2e/perf/`): one guest in the
Square of the e2e build, joined to a local relay with 200 seats, while the
same harness fills `hub` in `--url` mode with the town crowd above. Each row
is an 8 s window, opened 2 s after the client holds the crowd (or 10 s
after the harness began dialing, whichever is first): frame time from an
in-page `requestAnimationFrame` sampler, Phaser's fps and
`simSecondsPerSecond` from `frameStats()`, the ghosts held
(`worldGhosts()`) and drawn (those of them `inView`), the JS heap in use and
the long tasks (50 ms and over) in the window. N = 200 holds 199 at most:
the world's 200 seats are the client's and 199 walkers', and the 200th
opens the next world. Renderer: SwiftShader (ANGLE on Vulkan, software),
1280×720, a fleet box (4 cores, i9-12900K, 8 GiB cgroup limit), 2026-12-18.

**Before** is pmd-online `b9c19731a`, the commit before the cull, built
from its own worktree with the libraries it pinned; **after** is `main`
(`a7bf6d94e`). Both ran the same probe, three minutes each, one straight
after the other. The before run had the town menu's row named as that build
names it ("Reports & Connection", "Zosma & Reports" since #6979), the one
line that differs. A build without the cull reports no `inView`, so there
drawn = held.

| N walkers | build | ghosts held | ghosts drawn | frame p50 ms | p95 ms | p99 ms | p99 ÷ empty | Phaser fps | sim s/s | JS heap MiB | long tasks |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | before | 0 | 0 | 66.7 | 100.1 | 166.7 | 1.00× | 19 | 0.79 | 76.4 | 77 |
| 0 | after | 0 | 0 | 33.3 | 83.4 | 83.4 | 1.00× | 24 | 1.34 | 74.3 | 80 |
| 30 | before | 30 | 30 | 83.3 | 100.0 | 166.7 | 1.00× | 17 | 1.37 | 106.9 | 79 |
| 30 | after | 30 | 24 | 66.6 | 83.4 | 83.4 | 1.00× | 19 | 1 | 107.9 | 81 |
| 50 | before | 50 | 50 | 83.3 | 166.6 | 183.4 | 1.10× | 14 | 1 | 95.7 | 73 |
| 50 | after | 50 | 35 | 66.7 | 83.4 | 83.4 | 1.00× | 19 | 0.96 | 121.5 | 81 |
| 100 | before | 96 | 96 | 83.4 | 100.1 | 166.8 | 1.00× | 13 | 1.03 | 134.5 | 79 |
| 100 | after | 100 | 81 | 83.3 | 100.0 | 100.1 | 1.20× | 16 | 0.94 | 167.5 | 78 |
| 200 | before | 173 | 173 | 100.0 | 183.3 | 283.4 | 1.70× | 11 | 1.03 | 167.5 | 73 |
| 200 | after | 188 | 149 | 100.0 | 116.7 | 150.1 | 1.80× | 11 | 0.92 | 177.2 | 78 |

How to read it:

- **Software GL sets the floor, so only the ratios mean anything, and two
  runs differ.** The empty Square ran at 19 fps in one run and 24 in the
  other, with nothing to draw and nothing in the cull's path, so the box
  moved that much between two three-minute runs. The before run's empty
  p99 (166.7 ms) is one slow frame in ~130. Read a column down one run,
  and across runs only where the gap is larger than the empty rows' gap.
- **At 1280×720 the cull skips a fifth to a third of the crowd, not most
  of it.** The camera there sees most of the Square, and the cull's 80 px
  margin widens that: 24 of 30 ghosts drawn, 35 of 50, 81 of 100, 149 of
  188. A phone held upright sees far less of the Square and skips more; a
  big, zoomed-out window skips less.
- **The client bar holds after the cull, narrowly:** frame p99 with 81
  ghosts drawn is 1.20× the empty Square's (bar 1.25×). Before it, 96 drawn
  read 1.00×, but against the noisy empty p99 above; its fps fell 19 → 13
  where the after run's fell 24 → 16, about the same share.
- **Past 100 the client is still what gives first.** At N = 200 both
  builds run at 11 fps, and p99 is 1.7–1.8× the empty Square in both, with
  149 or 173 ghosts drawn. Culling a fifth of the crowd does not buy back a
  crowd of 200 on this viewport; the frame is still drawing about 150.
- **150 species cost memory; the frames stay where 7 species had them.**
  The JS heap goes
  from ~75 MiB empty to ~170–180 MiB at 200, against 61 → 90 MiB with 7
  species on 2026-12-08 (the sheets' GPU textures are not in that figure).
  Frame times at 200 are in the same place as that run's (p99 183 ms,
  fps 12). The cull does not lower the heap: an off-screen ghost keeps its
  sprite.
- **The crowd was not all held when two windows opened.** The before run
  held 96 of 100 and 173 of 199, the after run 100 and 188: with 150
  species a ghost takes longer to appear than the 10 s the probe waits.
  The rows are read as held, not as N.
- `simSecondsPerSecond` holds near 1 in every row, so the game clock keeps
  real time under the crowd: a frame is slower, a walk is not.

What the numbers call for: the relay half of step 2 (the view contract, and
slower updates for distant players) is **not** called for. Every relay bar
passes at 200 in one room, per-client bytes with 40 % to spare, and the
cost that grows is the client's drawing. A view contract thins the updates
a client receives, not the ghosts it draws, and at a desktop viewport the
camera already sees four fifths of the Square, so it would thin few
updates there either. The Open items bullet for #5460 gives the condition
that would call for it. On the client, the cull is in and is cheap, but at
1280×720 it is a fifth of the draws. The next client measurement worth
having is this probe on a real GPU, a phone held upright among them (where
the cull should skip most of the crowd), before deciding whether a draw cap
on the nearest ghosts is needed for a full Square on a desktop.

## §6 Authority: a relay, with an allow-list per phase

- **The server simulates nothing.** It knows the envelope (kind, action,
  target, room) and, for two actions, one field each: it stamps `name` on
  `presence` (§9) and reads `k` on `chat` (§10.4). Everything else in a payload
  is opaque, bounded by a byte cap, and validated by the **receiving client's
  unchanged `parse*`**, exactly as P2P does today. **(doc 75)** One exception
  to "holds nothing": the café below. It still simulates no game. It
  arbitrates one role and keeps a small order book.
- **The allow-list is the phase gate.** `WORLD_ACTIONS` in the contract
  lists, for each phase, which of `PartySessionService`'s 38 actions may ride
  the world and as which kind. The server drops anything else and counts a
  strike (§10.1). `WorldRoom` drops it **client-side** first, so party-only
  traffic never leaves the browser. That covers `runStart`, `intent`,
  `tblIntent`, `ckFrame`, `whereReq` and every other party channel.
  - Phase 1: `presence` (state), `chat` (msg), `emote` (msg).
  - Phase 1, added by #1114: `pInvite` (msg, **targeted only**) and
    `pInviteRe` (msg, **targeted only**), the party invite and its answer
    (§7a.2). The server drops a targeted-only action sent without `to`, or
    with a `to` that is not in the sender's world, and counts a strike. So an
    invite's party code can never be broadcast, even by a modified client.
  - Phase 1, added for the Stadium: `rhythm` (msg, **room-scoped**, not
    targeted). The name is the party's `RHYTHM_ACTIONS.message`, so it means
    the same on both transports. The Stadium is the public `club` room, which
    is the authorization for carrying it. A message goes to the sender's
    room, or with `to` to one peer **in that room**: that is how clock replies
    and a targeted hello travel. The relay still simulates nothing: Stadium
    payloads are opaque to it and parsed by the client
    (`rhythm-protocol.ts`). **Deploy order:** an older relay strikes the
    unknown action (20 strikes a minute is `bye{abuse}`), so the relay that
    allows `rhythm` ships before any client that sends it on the world.
  - **The presence projection (#1114).** The world carries a *town*
    record, never the party one. `WORLD_PRESENCE_KEYS` (contract) is: `name,
    species, badge, rankTier, accessories, location, x, y, z, dir, hd, mv,
    inCutscene, fs, fl, fc, fcs, vf, shiny, lk, sp, tm, pt, helper, gm, zoneId,
    placeKey` (`z` and `hd` since doc 73
    phase P, §13; `helper`, the Helper badge's 0/1, since #5812; `fl`, `fc` and
    `fcs`, what an angler does and holds up at the pond's lake, since doc 108
    §5). The client sends only these to the world, and
    the server drops any other key in a `state` frame.
    A relay or a game from before `fl`, `fc` and `fcs` drops them without a
    strike, so its strangers are not on the shared pier and nothing else
    changes. They are the sender's claim, and nothing gives a reward for them.
    `helper` is **owner-granted, relay-stamped from the ticket** (owner
    2026-12-08): the relay never takes it from the client, and writes the
    ticket's `helper` claim (§8) over it on every `state` frame, `1` with
    the claim and `0` without, the way it writes `alias` over `name` (§9). So
    a modified client cannot wear the badge in Zosma. P2P party presence
    stays client-claimed: a party is people who swapped a code, and no relay
    sits between them. That keeps the
    party-only fields (`floor`, `hp`, `st`/`stg`, `atk`…`spd`, `rc`,
    `homeOwner`, `homeRoom`) away from strangers. `shiny` (0/1, the
    leader's coat) joined on 2026-09-30 so a stranger's avatar wears it; the
    mega forme (`mega`) stays party-only, since town never shows one. `WorldRoom` fills the
    missing keys with `parsePresence`'s defaults before the receiver sees the
    record.
  - Per-peer `rttProbe`/`rttReply` is O(n²) and **off**. The world's RTT is
    the socket's own ping, which `WorldRoom` reports.
- **Why emotes are in phase 1.** The ticket text put emotes "later", but the
  emote-wheel emotes already ride the `chat` channel (`ChatPayload.k = 'e'`),
  so leaving them out would take extra work, not less. The move-flourish
  `emote` channel is one more allow-list line, and cosmetic.
- **What stays P2P, and why.** Dungeon runs (floor host, turn rotation and
  the determinism guard in `combat-replay.golden.spec.ts`), Play Yard tables,
  the dojo and spars, the café kitchen, and home visits. They all depend on
  `electHost()` over a small, code-gated set of peers, and they are fine on
  P2P. A relay adds nothing to them in phase 1. Forming a party *in* the
  world and launching from it is phase 1 (§7a, #1114). The party's own
  traffic still never touches the relay; only the invite does.
- **The café: one per world, held by the relay, in memory only (doc 75).**
  - **What it holds.** pmd-world holds one café per public world: its head
    chef, waitlist, crew, settings (name, menu, theme, open) and order book,
    plus the crew's party code. It lives in memory, and a restart wipes it
    like every session.
  - **The wire.** A `{ t: 'cafe' }` client frame carries ops. It is a frame
    type of its own, not a `WORLD_ACTIONS` msg, because the relay acts on
    it. The relay answers with a snapshot to a player entering the
    `restaurant` room and deltas on the tick to that room only. An offer,
    the crew's party code and the idle prompt go to one connection. The name
    is held to 24 characters and run through `filterChatText` on the relay,
    as free text is (§10.4).
  - **The kitchen stays P2P.** The relay never carries `ck*` or `tbl*`: the
    crew cooks over its own party room, whose share code the relay mints and
    hands only to the crew (doc 75 §3.1–§3.2). A keyframe `ckSnap`, 7.5 KB,
    would not fit this relay's 4 KB frame cap anyway.
  - **Why the relay awards the role, and not P2P or api-time.** The award
    must order volunteers who arrive together, see who is present, idle or
    disconnected, and hold a tenure clock, among strangers who share no
    room but the world.
    - P2P cannot do it fairly. The `restaurant` room's visitors are not
      peers of each other: no P2P room holds them all, so there is nothing
      to run `electHost()` over. If there were, the lowest-peer-id rule is
      not a fair award (Trystero ids are random per session, and a client can
      reconnect until it draws a low one). Every client's own clock and its
      view of who volunteered first differ by its latency. And any client can
      lie about all of it, with no one to arbitrate.
    - api-time is not in the live loop (CLAUDE.md: "no server in THIS
      loop"). It cannot see room membership, idle input or a dropped socket
      without a second presence channel, and its durable state is the wrong
      home for a role that should vanish on a restart.
    - The relay is the one process that already sees every connection in
      the room, holds one authenticated `sub` per connection (one connection
      per account), has the single clock every deadline needs, and can draw
      a crypto-random order.
  - **Deploy order:** the relay first, as with `rhythm`. An older relay
    strikes the unknown frame, and an older client drops the unknown server
    frame, which costs it nothing.

## §7 The client seam

- `features/multiplayer/lib/world-room.ts` gets a `WorldRoom` class that
  implements the parts of Trystero's `Room` that `PartySessionService` uses:
  `makeAction` (send/receive with an optional target), `onPeerJoin`,
  `onPeerLeave`, `getPeers`, `leave` and `ping`. Media methods throw. It
  opens the socket, sends `hello`, does the §5.2 state merge, reconnects with
  jittered backoff, and re-`hello`s with the server's `resume` token (§8).
- `PartySessionService.joinWorld(worldId | 'auto')` opens that room through
  a `WORLD_ROOM` token, the same way `JOIN_ROOM` opens a Trystero one.
  `leaveWorld()` closes it. Neither touches the party room.
- **Two rooms, held at once (amended by #1114; this replaces "world and
  party are mutually exclusive").** The operator's call: the owner wants
  parties formed in Zosma, so a player in the world must also be able to be
  in a party. The world room carries only the §6 allow-list. The party room
  carries every channel, as today.
  - The world side skips the `MAX_PEERS` handshake and the RTT probes. It
    sends `room.setRoom(...)` when the local presence location changes, and
    `room { key: null, away }` on entering a dungeon (§5.1).
  - It keeps its **own** epoch. `connectionEpoch()`, which rejoin uses, stays
    the party's.
- **Shipped (1b-5).** What the build settled beyond the text above:
  - `inWorld()` is true from `joinWorld` (connecting included) until
    `leaveWorld` or a refusal/loss, so a town scene's presence reaches the
    room before `welcome`. `worldState()` reads `connecting` through a
    reconnect and through a socket **parked** while away (§7a.5), so nothing
    about Zosma surfaces mid-run; `refused`/`lost` stay readable until the
    next join or leave.
  - `onChat`/`onEmote` pass `via = 'world'` for the world room and **no third
    argument** for the party room, which is how every party call looked
    before, so party consumers and their specs read unchanged. Absent means
    party.
  - The world presence projection and its receive-side fill live in the
    service; the receive side also drops every key outside
    `WORLD_PRESENCE_KEYS`, so a stranger cannot claim a `wid`, a plot or a
    floor whatever the relay did. A world `chat` whose `k` is not `q`/`e` is
    dropped there too.
  - `sendPartyInvite(to)` takes no code: it sends the **current** party code,
    and refuses when there is no party (creating one is the invite flow's).
  - A rejoin's dungeon answer pins the world away (`holdWorldAway`) until
    presence reaches the dungeon or `BALANCE.worldAwayPinMs` lapses (a
    "Stay behind" on a parked-run prompt).

### §7.1 Which consumers read which room (#1114)

**Decided (#1114): the existing API keeps its party meaning, and the world is
opt-in.** About 60 `isActive()` checks, and every `peers()` read in the
dungeon, the tables, the café and the spar lobby, mean "am I in a party run".
Widening them to "anyone nearby" would put strangers into boss HP, raid
reward candidates, table seats and run entrants. So:

| Unchanged, **party only** | New, **world-aware** |
|---|---|
| `isActive()`, `shareCode()`, `peers()`, `peersIn()`, `peersOnFloor()`, `peersOnPlot()`, `visitorsOnMyPlot()`, `selfId`, `connectionEpoch()`, `maxPlayers`, every `on*`/`send*` party hook | `inWorld()`, `worldId()`, `worldSelfId()`, `worldState()` (connecting / in / refused reason / lost), `hasCompany()` = `isActive() \|\| inWorld()`, `townPeersIn(location)` = the §7.2 deduplicated union, `worldRoster()` (§13 `roster`), `sendPartyInvite` / `onPartyInvite` / `sendPartyInviteReply` / `onPartyInviteReply` |

- **Unedited (party).** These keep reading the party API:
  - the dungeon scene, floor sync, rejoin and shared cutscenes;
  - the table, dojo, spar-betting and spar-arena services and their dialogs;
  - the restaurant session, lobby and kitchen transport (the café 3D view
    that also read it was removed on 2026-10-07);
  - home visits: the store, the dialog and the plot scene;
  - the party dialog, the party status dialog, the sidebar and the rejoin
    banner;
  - dungeon select's `onlineParty`/entrants, and the six `broadcastRunStart`
    sites plus `collectMissionOffers` in the square.
- **Edited to read the world** (tickets 1b-6 and 1b-7):
  - `DistrictScene.syncPresence` and `peersHere`, whose gate and presence
    send become `hasCompany()`;
  - `HubWorldScene.syncPresence`, `reconcileHubGhosts` and the emote send
    gate;
  - `ClubScene`'s ghost gate;
  - the café "N inside" sign in `GuildGroundsScene`, which counts everyone
    visible in the room;
  - `RestaurantScene.peersHere`: lobby ghosts are the union, while kitchen
    chefs stay party;
  - `ChatService` and the chat widget;
  - test-api `stagePeer`.
- **Shipped (1b-6).** What the build settled beyond the text above:
  - One helper decides who a town room draws: `visibleTownPeers`
    (`features/multiplayer/lib/town-peers.ts`), which is `townPeersIn` minus us,
    minus any stranger whose name `ChatService.isMuted`. The districts, the
    square, the café sign and the Stadium all read it. The Stadium is a
    public room, so its ghosts are the union too. So does the pond's lake
    (`PierService`, doc 108 §3), for the anglers of the Landing's room, and the
    count on the pond's prompt there. The plot keeps
    `peersOnPlot`, and a running kitchen still draws no ghosts.
  - "A party member" means a party-room id (`isPartyPeer`), never a matching
    `pt`. A party-mate's world copy that the dedupe has not caught yet counts
    as a stranger for that one heartbeat, so it can be hidden. The party copy
    shows either way.
  - Labels (`townGhostLabel`, the square's `hubGhostLabel`): a stranger in a
    party gets the tag glyph (`◆K`) in the tag color. A party-mate, while
    we are in a world, gets our tag's glyph and color plus
    `story.party.tag.yours` ("your party"). Everyone else, including every
    party-only session and every plot, is drawn as before: the bare name in
    `PMD_INFO`. `PeerGhostLayer`'s `labelFor` rewrites a label only when its
    text or color changes.
  - The mark (`party-tag.config.ts`): the color is `pt mod 8`, the shape
    is the second hex digit mod 8, and the letter is the third, A–P.
  - `__pmdTestApi.stageWorldPeer` stages a stranger (with `pt`) with no
    room behind it. `resetGame` drops it (`unstageWorld`).

### §7.2 One person, two rooms: the dedupe

The same player can be in your party (a Trystero id, their team name) and in
your world room (a server id, their pseudonym).

- **Party presence gains `wid`**, the sender's world peer id (`''` when not
  in a world). Party members already swap a code, so telling them your world
  id adds no exposure.
- **Party presence also carries `wld`**, the id of the world the sender is
  seated in (from their `welcome`, `''` when not in a world; #6464). A member
  away in a dungeon keeps it, since they keep their seat (§5.1). It is how
  the party agrees which world it is in: `PartySessionService.partyWorld()`
  (`features/multiplayer/lib/party-world.ts`) counts the members seated in
  each world, ourselves included, and takes the fullest, a tie going to the
  directory's fill order (Zosma first), then the default names' order, then
  id order, so both sides of a 1–1 split pick the same world. It is
  party-only, like `wid`, and never a `WORLD_PRESENCE_KEYS` entry: the world
  presence projection never sends it and `fromWorldPresence` drops it on
  receive, so a stranger can neither read which world a party sits in nor
  claim one.
- `townPeersIn(location)` is `peersIn(location)` from the party, plus every
  world peer in that location whose id is no party member's `wid`, minus
  `worldSelfId()`. **The party copy wins.** It is P2P, so it arrives sooner,
  and it carries the team name, which a party member is entitled to (§9).
- Before the first party presence carrying `wid` lands, a party-mate can show
  twice for up to one heartbeat. That is accepted, and it converges without
  any extra message.
- Chat and emotes arriving from both rooms are deduplicated on
  (sender, `seq`). A world sender is mapped to their party id through `wid`
  (§7a.4).
- `selfId`: the party keeps Trystero's `selfId`. The world id is
  `worldSelfId()`, from `welcome`. `homeOwner` stays the party id, because
  plots are no world room.

### §7.3 Feature switch

- `environment.worldUrl` (`''` means no world UI at all,
  and that is the value in `environment.prod.ts` until launch). At runtime,
  api-time's ticket endpoint refusing `world_closed` hides the row for users
  not on the allow-list (§8), and the server's `WORLD_OPEN=false` refuses
  everyone. **Launch** means one PR setting `worldUrl` in prod, plus setting
  the allow-list to `*`.
- **Launched 2026-09-30.** `environment.prod.ts` sets
  `worldUrl: 'wss://world.pmd-online.com'`. The owner opened it to every
  signed-in player at once: api-time's `pmd.world.open` feature flag has
  `default_value: true`, with no per-account soft launch. Closing it again is
  that flag set back to `false` (the row hides for everyone, no deploy), or
  pmd-world's `WORLD_OPEN=false` for the server itself.
- **Shipped (1b-8).** What the build settled beyond the text above:
  - The row (`zosma-row/`) is a pure function of `worldState()`, the
    directory and the sign-in state (`zosmaRowView`), and it heads both the
    Party tab of Play Together and the world roster. The roster also opens
    from the town Tab menu, as a row after Co-op that exists only while the
    row is not hidden (since 2026-10-28 both sit on the menu's Online page,
    doc 59 §3.2).
  - A ticket api-time will not mint is an answer, not a failed attempt:
    `WorldTicketService` rejects with `WorldTicketRefusal` (`auth` when
    signed out, `closed` for `world_closed`), and `WorldRoom` ends refused at
    once instead of spending five retries and reading as "lost". That is
    what makes "hidden when closed" and "Sign in to join Zosma" reachable
    from `worldState()`.
  - Hidden: no `worldUrl`, `refused{closed}`, or a directory with no open
    world. Sign in: signed out before a join, or `refused{auth}`.
    Unavailable (with Try again): the directory failed, `lost` for any
    reason, or `refused{banned}`. Full: the next world with room from a
    directory re-read on the refusal, joined by id; with none, "All worlds
    are full; start a party instead".
  - Roster rows: ourselves first, then our party (by `wid`), then everyone
    else by pseudonym. A party row shows the member's team name, read off
    their party presence, and the pseudonym only until that presence lands
    (owner, 2026-12-04, §9). Our own row keeps our pseudonym, the name the
    world knows us by. Mute & hide is offered on strangers only. Our own
    party is never hidden (§10.3), and we hear them by their team name,
    which the party's own mute covers.
  - The roster draws the party tag with the same `partyTagMark` the ghost
    labels use (1b-6's `party-tag.config.ts`, §7.1), so a party looks the
    same on its ghosts and on its roster rows. A row shows it as
    "▲ Party K": the colored shape is decoration, and the words carry it.

## §7a Parties in Zosma (added by #1114)

> **Owner, 2026-09-29:** "players can embark in parties by creating a party in
> Zosma and leaving to dungeons in groups … then returning players at the end
> of the dungeon end up in zosma … i want multiple parties to be able to
> interact with each other in the hub world zosma."

### §7a.1 Forming a party without leaving the world

There are two ways in, and both end in today's `joinParty(code)`:

- **Invite** (new). "Invite to party" on a player's row in the world roster
  (§7a.2).
- **Join by code** (today). The Play Together dialog, unchanged.

Joining a party never leaves the world. Members keep walking around Zosma as
before, and they now also share a P2P room, which is what a dungeon, a table
or Team Talk needs.

### §7a.2 The invite

- **Wire.** `pInvite { c: <share code>, v: 1 }` and `pInviteRe { r:
  'accept' | 'decline' | 'busy' | 'full' }` are world `msg`s, always sent
  with `to`. The server enforces that (§6), and each has its own bucket
  (§10.1). Both are parsed on receive by `parsePartyInvite` /
  `parsePartyInviteReply` in `parse.ts`, like every other channel.
- **Which code.** The inviter's **current** party code. If the inviter has no
  party, they create one first (`createParty()`), which mints a fresh code.
  The code is never broadcast and never appears in presence or the roster.
- **The invitee sees** a prompt: "*Brave Charizard #4821* invites you to their
  party", with Accept and Decline. It is a dialog, not a toast, so keyboard,
  pad and touch all reach it. It names the pseudonym, because a stranger's
  team name is not theirs to see (§9).
  - Accept is `joinParty(c)`. If the invitee is already in a party, the
    prompt says so ("You'll leave your party"), because `joinParty` leaves
    the current party first.
- **Answered without asking the invitee** (**Decided (#1114)**):
  - `busy` when the invitee is away in a dungeon, or at a table, a spar, a
    kitchen shift or a cutscene (doc 54 §11.5, #6465). A prompt mid-fight is
    worse than a retry.
  - `decline`, silently, when the inviter's pseudonym is muted. Mute is the
    block list; no second list exists.
  - Repeats: one open prompt per inviter; a second invite from the same
    inviter replaces the first.
  - `full` comes from the invitee's side after `refusedFull`.
- **The inviter sees** the answer as a one-line status in the roster ("Brave
  Charizard #4821 joined" / "declined" / "is busy"). No answer within
  `BALANCE.partyInviteTimeoutMs` (30 s) reads as "no answer".
- **Entry point, Decided (#1114): the world roster row, not the ghost.** The
  roster is one list that keyboard, pad and touch all reach (WCAG 2.2 AA).
  The `[E]` prompt, by contrast, is station-only (`promptTargets`), and
  making 49 strangers prompt targets would bury the stations in a crowd.
  The walk-up player card on a ghost shipped later (#4541) with Add friend
  and Report, and carries the roster row's Invite and Mute & hide since
  #6461 (below).
- **Invites cannot cross worlds**: the server only delivers to a `to` in the
  sender's world. Join-by-code can join someone in Chertan while you are in
  Zosma. Then party presence still shows each of you to the other (P2P),
  and strangers see only their own world. **Decided (#1114): no automatic
  world move.** Moving someone between worlds unasked is the kind of
  surprise this design avoids. Since #6464 the Zosma row offers the move,
  and a player standing in town is asked once whether to make it; either
  way the player presses it ("Shipped (#6464)" below), and nothing moves
  anyone without a press.
- **Shipped (1b-9).** What the build settled beyond the text above:
  - `PartyInviteService` (`features/multiplayer/services/`) owns both ends and is
    built by `PhaserGameComponent`, like `PartyRejoinService`, because an
    invite can land before the roster was ever opened. The roster row reads
    its `outcomes()`: pending, joined, declined, busy, party full, no answer.
    A late answer replaces "no answer", because the invitee did choose.
  - `WorldRoom` used to drop a `msg` from anyone outside our town room and
    to send nothing from no room. The targeted pair is now exempt both
    ways, matching the relay: an invite reaches a player in another room,
    and a player away in a dungeon can send `busy`.
  - Busy is read, never written: a run or a spar (`DungeonRunService`), a
    table (`TableSessionService`, the café lobby included), a kitchen shift
    (`RestaurantSessionService.active`), or our own roster row being away.
    The mute is checked first, so a muted inviter never learns we are busy.
  - An invite into the party we are already in is answered `accept` without
    a prompt. One from a peer the roster cannot name gets no prompt and no
    answer, since the prompt has to name them (§9).
  - The prompt opens as a prompt (`DialogService.open`'s `prompt` option,
    the `ConfirmGrace` that `confirm()` uses) with focus on Decline. ESC,
    B or a scene handoff closing it reads as a decline. A replaced prompt
    sends no answer.
  - After Accept, the answer waits for the party's verdict: `full` on
    `refusedFull` (and the prompt's pane shows `story.party.full`), `accept`
    once the inviter's own presence is admitted. If neither happens within
    `partyFullRefusalWindowMs`, nothing is sent, and the inviter reads "no
    answer".
- **Shipped (#6464): the Zosma row shows the party's world and offers the
  move.** The row heads Play Together's Party tab and Who's here
  (`features/restaurant/ui/dialog/zosma-row/`), and reads
  `PartySessionService.partyWorld()` (§7.2) and `worldMove()` (§4). What the
  build settled:
  - "Has room" is the directory's: below the cap and not closed
    (`worldHasRoom`). A party world the directory does not list, or lists
    closed, offers nothing; its entry still says the party is there.
  - The party's world's entry in the list says "Your party: 2" (the members
    seated there, ourselves included) in words inside its button, never by
    color alone (WCAG 1.4.1).
  - Outside a world, the party's world is the one marked Recommended when
    it has room, in place of `autoWorld`'s fullest (`preferredWorld`), and
    so is the next world offered after a refused join. Before the directory
    answers, the head's one Join asks for the party's world by id; a full
    one is refused into the full face, which offers the next.
  - Inside another world, a line "Your party is in Chertan" and a "Move to
    Chertan" button in the row's actions. When the party's world is full
    the line says so ("…, which is full") and there is no button. The world
    we are in is never offered.
  - Move and the list's Switch both call `moveWorld(id)` (through the
    online-play gate, as Join does), so the seat here is kept until the new
    world welcomes. While the move is under way the status line says
    "Moving to Chertan…" and the offer steps aside. Refused as full, the
    status line, a polite live region, says "Chertan filled up before you
    got there; you're still in Zosma"; any other failure says it could not
    reach Chertan. Either outcome asks the directory again, so the offer
    reads today's counts.
- **Shipped (#6464): the town asks once.** A player standing in another
  world's town is asked "Your party is in Chertan", Move or Stay, without
  opening anything. `PartyWorldOfferService` (`features/multiplayer/services/`)
  is built by `PhaserGameComponent` beside `PartyInviteService`. What the
  build settled:
  - It asks only while every one of these holds: we are in a world and in a
    party, `partyWorld()` names another world, no move is under way, we
    stand in a public town room (`inTownRoom()`: not away in a dungeon, not
    on a plot), and we are not busy (the invite's `injectActivityBusy`, with
    cutscenes: a run, a spar, a table, a kitchen shift, a cutscene).
  - The party's world has to hold for `BALANCE.partyWorldOfferSettleMs`
    (two presence beats) first, because a party just joined hears its mates
    one presence at a time. Then the online-play gate is read without asking
    (`allowedWithoutAsking`, since the prompt starts by itself), and a fresh
    `GET /worlds` has to list the world with room (`worldHasRoom`, now in
    `features/multiplayer/lib/world-has-room.ts` so the row and the prompt
    read one rule). A stale directory kept through a failed load does not
    count.
  - The prompt is `DialogService.ask` (the `confirm()` prompt, with its
    `ConfirmGrace`), with focus on Stay, as the run's Follow / Stay. It is
    opened closable, so ESC and B answer Stay, and so does a scene handoff
    or the question no longer standing (a run starts, the party leaves).
  - At most once per (party code, world) per session, whatever the answer.
    A new party or another world asks again. A check that found no room is
    not counted, and the same pair is checked again when the conditions
    next come back (back in town, a run over).
  - Move is `moveWorld(id)`, checked again first. A refused move is a
    `ScreenNoticeService` line in the row's words (`story.zosma.row.move-full`,
    `move-failed`); a move that lands says nothing, since the new world's
    welcome is the news. The prompt's words are `story.zosma.party-world.*`.
- **Shipped (#6461): Invite and Mute & hide on the player card.** The card on
  a stranger's ghost (`features/town/ui/player-card/`) offers the roster
  row's two actions, in the roster's words. What the build settled:
  - Offered on a stranger with a world between us only
    (`playerCardWorldActions`): never on our own card, a party-mate
    (`PlayerCardTarget.partyMate`, read off the map when the card opened), a
    pure-P2P peer, or a world peer api-time's card calls our own account
    (`relation: 'self'`). Invite is withheld from a muted name, as on the
    roster. Neither waits on api-time's card, since both go through the
    world and the mute list.
  - Invite is `PartyInviteService.invite`, so the party it may create still
    asks the online-play gate. The answer is the roster's line
    (`PARTY_INVITE_OUTCOME_KEYS`, shared by both), spoken in the card's one
    live region when it changes on that opening; an answer that stood
    before the card opened is the roster's to show. While one is out the
    button is `aria-disabled`, never `disabled`, so the pad keeps focus.
  - Mute & hide is one press, with no confirmation: a safety action that
    asks first is one a player stops using. The ghost is hidden at once, so
    the card closes with it (the map already closed a card whose peer was
    muted), and the page's live region says who was muted and that Who's
    here is where to undo it (`story.player-card.muted`). Unmuting stays on
    the roster, since a muted stranger has no ghost to open a card on.
  - Invite is a stranger's card's first control, so a key or pad opening
    lands focus there rather than on Close. An Invite pressed by mistake
    costs the invitee one prompt they can decline.

### §7a.3 The party tag: many parties, visibly

- Every member computes the same tag from the code, with no coordination:
  `pt = (hashString('pmd-party-tag:' + code) >>> 0) & 0xfff`, as three hex
  digits. `hashString` comes from `@singularity/pmd-contracts` (the RNG
  rule).
- `pt` rides **world** presence (in `WORLD_PRESENCE_KEYS`). The server copies
  it into the roster entry, validated as `^[0-9a-f]{3}$`. It is one of the two
  presence fields the roster reads besides `name`; the other, `helper`, the
  server stamps from the ticket rather than the client (§6).
- **Why a 12-bit hash, not the code or a longer hash.** Share codes are
  32^6 ≈ 2^30. A 12-bit tag leaves about 2^18 codes behind each tag, so it
  cannot be walked back to a joinable code. It is cosmetic. Two parties
  colliding (about 7% for 25 parties in one world) just look alike, and
  nothing reads `pt` for membership.
- **Shown as color AND a glyph**, never color alone (WCAG 1.4.1).
  `pt mod 8` picks a color, and a second hash nibble picks a shape and
  letter, reusing the party sidebar's `teamMarkFor` pattern. The palette
  lives in `ui-colours.config.ts` (`PARTY_TAG_COLOURS`).
- The tag appears on ghost labels (square and districts) and on world-roster
  rows. **Your own** party is marked distinctly ("Your party"), and it is
  identified through `wid`, not `pt`, so a collision can never make a
  stranger look like your teammate.

### §7a.4 Chat inside a party in the world

- Quick Chat and emotes in town go to **both** rooms: the world room reaches
  strangers standing there, and the party room reaches members elsewhere.
  Receivers deduplicate on (sender, `seq`), mapping a world sender to their
  party id through `wid`.
- Team Talk (`k: 't'`) goes to the **party room only**. The widget shows its
  input only while `isActive()` (in a party), labeled as reaching your party.
  In the world with no party it stays hidden (§10.4 A). `ChatService` drops a
  `t` that arrives through the world, whatever the server did.
- **The log.** A **world** change (join, leave, move to another world) wipes
  the log, as a party change does today. A **party** change keeps world lines
  and drops party-only lines (Team Talk). **Decided (#1114):** wiping the
  whole town conversation because you accepted an invite would read as a
  bug, and doc 23's rule (nothing said to one party reaches the next) only
  needs the party's own lines gone.
- A line is tagged with the room it arrived by, as
  `onChat(payload, fromPeerId, via: 'world' | 'party')`. `ChatPayload` does
  not change.
- **Amended 2026-12-04 (doc 84 §3):** with world talk on, a typed line went
  to both rooms with no way to speak to the party alone. The chat log's head
  now has a Team and Town choice while both rooms are held. Team marks the
  line `c: 'p'`, and `sendChat` keeps it off the world room, so the relay
  never sees it; Town is the behavior above, and the default.
- **Shipped (1b-7).** What the build settled beyond the text above:
  - A **world line** is one the world could hear: anything the world room
    carried to us (a party copy included, when the world's copy arrives as
    its duplicate), and our own Quick Chat or emote said while `inWorld()`.
    A party change keeps exactly those. So a party-mate's Quick Chat heard
    only through the party (they were elsewhere in town) goes with the
    party, like Team Talk, and outside a world a party change still wipes
    everything, as doc 23 had it.
  - A world change is a change of `worldId()` while held, or holding one at
    all. The `welcome` of the world being joined (held with no id → an id)
    is not a change. The parked-line queue stamps the same (world, party)
    pair and drops a line flushed under another.
  - A world sender resolves as a party-mate first (`partyPeerForWorldId`,
    logged under the party id and team name), then a stranger here by
    `townPeersIn`, then the roster's alias (no badge). Until a mate's first
    presence carrying `wid` lands, their world copy can show once more.
  - The widget has four states, not three: solo keeps the live
    talk-to-yourself field (owner, 2026-09-15; nothing leaves the machine),
    the world with no party hides the field and says what reaches whom,
    and a party (with or without a world) shows it as reaching the party.

### §7a.5 Embark, away, return

- **Embark is today's party launch.** The starter opens the gate in the
  square, then mission negotiation, `broadcastRunStart`, floor sync. All of
  it rides the party room and is unchanged.
- **Found by #1114 and not anticipated: today only the square listens for a
  run start.** `onRunStart` is registered in `HubWorldScene` alone, so a
  member in north, south, the club, the café or at home silently does not
  follow. In Zosma, where members wander, that would split most parties.
  **Decided (#1114):**
  - Every town scene honors a run start.
  - In the square it follows as today.
  - Anywhere else a prompt asks "Your party is entering *Tiny Woods*:
    Follow / Stay". Follow walks them through the square into the run on
    today's follow path.
  - This does not yank anyone without asking: a kitchen shift, a table or a
    home edit is not ended by someone else's click.
  - **Shipped (#6463): joining a run already in progress from the gate.**
    While a party member is in a run, Set Out Exploring's footer carries a
    Join beside Play Together, one per run (`joinablePartyRuns` in
    `set-out-dialog/footer/party-runs.ts`, read off party presence): "Join
    Ana in Tiny Woods B3F", or "Join your party" for a peer too old to send
    its `dungeonId`. A peer in a dojo bout or a cutscene offers none. The
    press closes the gate with `{ kind: 'join-run', dungeonId }`; the square
    asks the party where that run is (`PartyRejoinService.locatePartyRun`)
    and follows it as a mid-run join (`followPartyRun(run, true)`), saying so
    when nobody answers with a run (§12). The member card of a peer in a
    dungeon names the place and floor too. So a member who chose Stay gets
    back in from the gate, not only through the rejoin after a reload
    (§7a.6).
    Enter itself asks first while any Join is offered (#6691, the #6463
    plan's open question 2): a run started then has a new seed, and the members already
    underground ignore its start, so the party split without a word. The
    question names where the party is ("Your party is in Tiny Woods (B3F)",
    `set_out.alone.*`), answers "Set out alone" or "Back", opens on Back,
    and comes before the under-level and carried-Poké questions, with the
    same check that the selected place has not changed
    (`SetOutDialogComponent.setOutAloneCleared`). Join asks nothing.
- **Found by #1114 and not anticipated: the dungeon counts members who
  stayed in town.** Spawn ranks, boss arena slots, boss HP and raid-prize
  candidates read `peers()` (the whole party). Only floor sync's expected
  peers are swept, after about 12 s. With a Stay option this becomes common,
  so ticket 1b-2 counts the run's entrants instead. The combat golden must
  not move.
  - **Shipped (1b-2):** entrants are self plus the peers whose presence
    says `dungeon`, on any floor (`run-entrants.ts`). That is the set the
    boss cutscene barrier already used. Floor sync's swept roster is not
    that set: it is re-seeded every floor, it also drops a member one floor
    behind, and the sweep lands about 12 s after the boss's max HP is fixed.
  - Boss HP, the boss formation and raid-prize candidates count entrants.
    Spawn ranks do too, from the second floor on. The floor the party sets
    off onto still ranks the whole party, because nobody knows yet who is
    coming, and the round roster seeded from those ranks is the join-race
    guard. A stayer's tile there stays empty and the sweep drops them.
  - Since #7153 the raid prize has no candidates: everyone who cleared
    claims their own (doc 03 §2), and a stayer did not clear.
  - Leader-only runs (no allies whenever any party peer exists) still read
    the whole party. A member can still follow or rejoin at any time, and
    allies already on the floor cannot be taken back.
- **Away.** Entering the dungeon sends `room { key: null, away: dungeonId }`.
  The world side reads the dungeon id from the run, not from presence, which
  carries only `'dungeon'`. Strangers see the ghost leave and the roster row
  read "away — Tiny Woods". Party-mates see today's party presence.
- **Keep the socket, or drop it? Decided (#1114): keep it open and idle.**

  | | Keep open, idle (chosen) | Drop, reconnect on return |
  |---|---|---|
  | Seat | Held. A returning party of eight fits even when Zosma filled while they were away | Lost. A full Zosma sends members back to Chertan, splitting the party from its town |
  | Auth on return | None needed | `resume` lives 10 min, and runs are longer, so it needs a fresh api-time ticket. An api-time outage then strands returners |
  | "away — Tiny Woods" | Server roster, free | Needs a separate way to say it |
  | Cost | One socket, a 30 s ping and nothing else (it is in no room). About 0 B/s | None while away |

  - If the socket dies **during** the run (a phone backgrounding the tab,
    say), `WorldRoom` does **not** reconnect mid-dungeon. Reconnect waits
    until the return to town. No toast about Zosma interrupts a fight.
  - On return it re-`hello`s: with `resume` if that is still valid,
    otherwise with a fresh ticket.
- **Return.** Every run end (clear, defeat, escape, rest) goes through
  `changeScene()` to the square (`from: 'dungeon'`, landing at
  `spawnDefault`). The square **is** the gate's room (`hub`), so the first
  presence beat in town sends `room { key: 'hub' }` and the member reappears
  in Zosma, still in the party. **No spawn change is needed.** Each member
  returns on their own timing, as today; there is no party-wide end-of-run
  message and none is added.

### §7a.6 Rejoin

- **A member who drops mid-dungeon** (a reload) rejoins the party through
  today's `PartyRejoinService`: `recallParty`, then `whereReq`, then a cold
  join into the run.
- **World membership is remembered the same way.** `rememberWorld(worldId)`
  goes in localStorage next to `pmd.party.rejoin`, with the same 30-minute
  TTL, and is forgotten on `leaveWorld()`.
- On boot (entering the square, where rejoin already runs), the world is
  rejoined first. If the party answer is a dungeon, the member follows the
  run **and** the world side goes straight to away. When that run ends they
  land in Zosma like everyone else.
- A rejoin that finds the world full or closed falls back to the party alone,
  and the Zosma row says why (§12).

### §7a.7 Size: one number, and what really caps a run

- **`BALANCE.partyMaxPlayers = 8`** is the one value (ticket 1b-1). These
  derive from it:
  - `MAX_PEERS = partyMaxPlayers - 1` and `maxPlayers`;
  - `dojoMaxSeats`;
  - boss arena `PARTY_SLOT_COUNT`;
  - the cutscene barrier's `MAX_PARTICIPANTS`;
  - `MAX_SHARED_MISSIONS = partyMaxPlayers × maxAcceptedMissions`.
- **Found by #1114, and a bug today:** with 5 or more players, each holding
  8 distinct jobs in one dungeon, the mission plan passes 32 entries. Every
  follower then rejects the whole `runStart` and silently stays behind.
- A spec pins every wire ceiling at or above the cap.
- **What raising it would need.** None of this is in any phase; a party is
  8.
  - **The mesh.** A Trystero party is a full mesh: 8 players is 28
    links, and 16 is 120. Each link carries 20 Hz presence and every floor
    event. Past about 8, the party itself would have to ride a relay (a
    `party:<id>` room kind on pmd-world, with the floor host's events
    fanned out by the server). That is the real project.
  - **Hard parse ceilings.** `MAX_PEERS_IN_SNAPSHOT = 16` rejects the whole
    snapshot past 16 (it does not truncate), and so do the stairs, downed,
    EXP-participant and mission-owner lists that share it.
  - **Gameplay that scales linearly and without bound:** boss HP (+1.5 per
    member, +4.0 in raids), round waits (every engaged player; a 60 s AFK
    backstop), and a fixed 30 s stairs vote.
  - **Spawn.** The ring BFS stacks members on the seed tile once the ring
    runs out.

## §8 Auth: a world ticket

- api-time signs access tokens with a symmetric `JWT_ACCESS_SECRET`
  (HS256 per docs), and there is no JWKS. Handing that secret to the world
  server would let it mint API tokens. **Decision: copy `/auth/sse-token`.**
- `POST /api/pmd/world/ticket`, authenticated by the player's cookie
  session (doc 09 §3: `pmdApiFetch`, `credentials: 'include'`; the bearer
  it took until 2026-11-10 is gone), returns
  `{ ticket, expiresIn: 60 }`. The ticket is an HS256 JWT signed with a new
  secret, **`PMD_WORLD_TICKET_SECRET`**, which is shared only by api-time and
  pmd-world. Its claims are
  `{ sub: <user id>, alias: <pseudonym>, aud: 'pmd-world', iat, exp, jti }`,
  plus `ca` (the account's creation time, for the café) and `helper: 1` (an
  account the owner granted Helper, #5812) when they apply, and the shape is
  `WorldTicketClaimsSchema` in the contract. The relay stamps `helper` over
  presence `helper` (§6), so the badge in Zosma is the ticket's. **Deploy
  order:** api-time issues the claim before the relay that reads it ships,
  or every Helper loses the badge in Zosma until it does.
- **Beta gate:** the endpoint answers `403 { code: 'world_closed' }` unless
  the user is allowed by `PMD_WORLD_ALLOWLIST` (comma-separated user ids, or
  `*`). If api-time's `feature_flag` entity already supports per-user rules,
  the ticket uses that instead (verify in the code).
- **Resume:** `welcome` carries a `resume` token that the world server signs
  with its own key, valid for 10 min. A reconnect uses it, so an api-time
  outage or a world pod restart does not need a fresh ticket from api-time.
  It carries the ticket's `ca` and `helper` down the chain. A token minted
  before the relay read `helper` carries none, so that player reads as not a
  Helper until their next fresh ticket.
- **Guests have no account and so cannot enter.** They keep P2P parties.
  The Zosma row says "Sign in to join Zosma".
- The account id never leaves the world server. Clients see a per-connection
  peer id and the pseudonym.
- **The card token (#4541) is the one place a client reaches the account
  behind a world peer, and it never learns that account's id.** The client
  sends `card { peer }` (§13); the relay answers it alone with a card token
  for that peer, or `token: null` when the peer is not in the asker's world
  and room. The token is an HS256 JWT signed with the same
  `PMD_WORLD_TICKET_SECRET`, `aud: 'pmd-card'` (never `pmd-world`, so a card token is
  never a ticket, nor a ticket a card token), claims `{ sub: <their id>, by: <my id>,
  iat, exp, jti }` (`WorldCardTokenClaimsSchema`), live for at most 60 s.
  The client treats it as opaque and spends it only on api-time, in a POST
  body (never a URL): `POST /api/pmd/players/world-card`
  (`pmdGetWorldPlayerCard`) for the card, `stats` and the caller's
  `relation`, and `POST /api/pmd/friends/world`
  (`pmdSendWorldFriendRequest`) for a friend request. api-time refuses a
  token that does not verify, has expired or names another caller as `by`
  with one `player-gone` 404, and its answer omits `userId`. In the client
  that is `WorldRoom.requestCard` → `PartySessionService.requestWorldCard`
  → `PlayerProfileService.load` (one request per peer, the card reused for
  `BALANCE.playerCard.cacheMs`, under the token's life, so its token still
  sends the friend request) → `FriendsService.sendToWorldPeer(token)` and
  `FriendActionComponent`'s `world` target.

## §9 Names

`libs/pmd-shared/pmd-contracts/src/pseudonym.ts` (owner, 2026-09-22) is the rule: on
every surface another player can read, a player is `Brave Charizard #4821`,
never something they typed. In the world, the server **overwrites
`presence.name` with the ticket's `alias`**, so ghosts, the chat log, bubbles
and the sidebar all show the pseudonym without any client change. A P2P
party still shows team names, because a party is people who swapped a code.
In Zosma the same rule holds per viewer (#1114). Your party-mates' ghosts
come from party presence (§7.2), so **you** see their team names. Strangers
see those same members under their pseudonyms. An invite prompt names the
inviter by pseudonym, because until you accept they are a stranger.

**Party members see team names everywhere** (owner, 2026-12-04, after
players read `Witty Slugma #…` in the roster beside `Eternal Dawn` in their
friends list): a party-mate's roster row, their café name and their Stadium
row are their team name, through their presence `wid`
(`PartySessionService.worldPeerName`). Everyone else, ourselves included in
the roster, stays a pseudonym. Account friends are named by team name in the
friends list, which api-time serves; a friend who is not in your party is a
stranger in the world, because the client cannot tell which world peer they
are (only the relay knows a peer's account, §8).
The client already knows its own pseudonym (`PlayerAliasService`,
`GET /pmd/players/me`).

**A stranger's player card (#4541) shows their team name under their
pseudonym.** Opening the card is a choice to look someone up, and the card
comes from api-time through the card token (§8), so the team name there is
the one their account synced, held to the presence rule (Team Talk's word
filter, then `TEAM_NAME_MAX_LENGTH`, `presenceName` in `parse.ts`) before
it is shown. Nothing else changes: ghosts, bubbles, the chat log and the
sidebar still label a stranger by pseudonym alone.

## §10 Moderation and limits

### §10.1 Server-side (ticket 2)

- **Frame cap:** 4 KB. Anything bigger is dropped with a strike.
- **Token buckets per connection:**
  - `presence`: 30/s, burst 40.
  - `chat`: 1/s, burst 3, matching `chatRateLimitMs`.
  - `emote`: 2/s.
  - `room`: 5/s.
  - `pInvite`: one per 5 s, burst 3 (#1114). `pInviteRe`: 1/s, burst 3. A
    targeted-only action with no `to`, or with a `to` outside the sender's
    world, is dropped with a strike.
  - `report`: one every 5 s, burst 5 (audit WORLD-03, §10.4). The client
    keeps under it on its own (`BALANCE.worldChatReportBurst` in any
    `worldChatReportWindowMs`), so a player reporting a run of lines never
    draws a strike.
  - `rhythm`: 6/s, burst 20 (the Stadium). Its coordinator is the busiest
    sender, about 3–4/s steady (the state heartbeat at 1/s, its own score
    update every 500 ms, hello answers), and a join costs about 10 at once
    (5 clock replies, the state, a row update).
  - `cafe`: 2/s, burst 8 (doc 75). One bucket for every café op.
    - The busiest sender is the kitchen's sim host, marking `cooking` and
      `served` for at most 12 orders over a four-minute service, beside a
      head chef's settings and crew calls. The burst covers a menu, a theme
      and a crew accept pressed together.
    - The activity signal is at most one every 10 s
      (`WORLD_CAFE.actMinIntervalMs`), and the client keeps under it on its
      own.
    - A café name report spends the `report` bucket, not this one.
    - An op from a player not in the `restaurant` room, or one their role
      does not allow (a visitor's `set`, a cook's `order`), is dropped
      without a strike: a role can change between a press and its arrival.
    - A malformed op is a strike, like any malformed frame.
- **Strikes:** an unknown action, a malformed frame or an over-budget send
  each counts one. 20 in a minute ends the connection with `bye{abuse}`.
- **`WORLD_BANNED_USER_IDS`** (config store) is checked on `hello` and on
  reload.
- **Free text is filtered on the relay too** (audit WORLD-03): every
  `k: 't'` line is held to 140 characters (a longer one is dropped) and run
  through `filterChatText` before it is fanned out (§10.4).
- The server never logs message content. A reported line is logged as its
  hash (§10.4, §11).

### §10.2 Client-side, already there

- **Mute is keyed on a name hash** (`ChatService.toggleMute(name)`,
  `profile.settings.chatMutedNameHashes`). A name is a stable pseudonym in the
  world, so muting persists across sessions with no schema change.
- **The word filter** (`chat-filter.ts`) already runs on receive, which is
  the pass that matters. Since audit WORLD-03 it is a re-export of
  pmd-contracts' `filterChatText`, the same list and matching the relay
  runs, so the two ends cannot drift and a reported line hashes the same on
  both.

### §10.3 Client-side, new (tickets 1b-6 and 1b-8)

In world mode, a **muted pseudonym's ghost is hidden too** ("Mute & hide").
Muting a stranger who follows you around should make them go away, not only
their text. The mute list is reused, so no save-schema bump is needed.
Muting and unmuting is done from the world roster (ticket 1b-8). A
stranger's player card mutes too (#6461), and closes as their ghost goes;
unmuting stays on the roster.

Two more rules come with parties (#1114):

- **A mute is also an invite block.** An invite from a muted pseudonym is
  declined without a prompt (§7a.2).
- **Mute is keyed on the name the viewer sees.** Muting a stranger's
  pseudonym does not mute the team name you see once they are in your party.
  Accepting their invite is a choice to hear them. Hiding never applies to
  a member of your own party.

### §10.4 Free text to strangers: **decided 2026-09-29: A — B since 2026-10-21**

> **Amended 2026-10-21 (owner):** "chat should be visible to other players
> in the same room when using Zosma world. needs to feel like club penguin."
> Phase 2b (**B**) is built: the relay's `WORLD_CHAT_KINDS` default is
> `q,e,t` and rejects a `t` over `WORLD_CHAT_TEXT_MAX_CHARS` (140), and the
> client's `BALANCE.worldTeamTalk` is on, so typed lines reach everyone in
> the same world room (square, north, south, club, restaurant) and float as
> bubbles over the speaker there. Either flag off returns the world to A.
> The filter, mute & hide, the Team Talk switch (which gates receiving too)
> and the `chat` bucket apply unchanged. Not built: the separate "Team Talk
> with strangers" opt-in below — the owner asked for the open room, and the
> Team Talk switch already turns all free text off. Homes and plots have no
> world room (§5.1); a visitor there is a party-mate, heard over the party.

> **Amended 2026-11-12 (audit WORLD-03: the relay in singularity #1548, the
> client after it):** two things B left out are built.
>
> - **The filter runs on the relay as well.** Every `k: 't'` line is run
>   through `filterChatText` before anyone hears it, and pmd-online's
>   `chat-filter.ts` re-exports that same function from pmd-contracts. A
>   modified client that skips its send filter is filtered all the same, and
>   the receive-side pass still runs on every client.
> - **A Report action, short of C.** While composing in Zosma, a typed line
>   the world carried (a stranger's, or a party-mate's heard through the
>   world) has a Report button beside its mute row. It sends
>   `{ t: 'report', peer, line }` (`WorldReportFrameSchema`): the line's
>   `from` peer id and its text as shown. The relay never relays or answers
>   it. It logs a `report` warning with the reporter's and the sender's
>   account ids, the world, a SHA-256 of the line (trimmed and filtered) and
>   `matched`, which says whether that peer really sent a line with that hash
>   in the last 10 minutes (`WORLD_REPORT_WINDOW_MS`). The line itself is
>   never logged. An operator holding a player's screenshot hashes the line
>   to compare, and `WORLD_BANNED_USER_IDS` is the remedy. The client marks
>   the line "Reported" itself, since nothing comes back. Quick Chat and
>   emotes have no Report: a closed vocabulary has nothing to report. C's
>   review queue in api-time, and its copy of the last 20 lines, are still
>   not built.
> - **The client reports only to a relay that reads it.** A relay older than
>   WORLD-03 strikes the frame as malformed. The relay deploys first (its
>   image is built from main and rolled out by the deploy pipeline), and
>   `BALANCE.worldChatReport` is the client half: with it off, the rows lose
>   the button.
>
> **The kill switch for free text among strangers is still
> `WORLD_CHAT_KINDS=q,e`** on the relay. It drops every `k: 't'` without a
> client deploy and returns the world to A, and with no free text there is
> nothing to report. `BALANCE.worldTeamTalk` is the client half.


> **Decision (operator for the owner, 2026-09-29, under the owner's
> 2026-09-28 "stability first" delegation):** **A** for phase 1. Strangers
> in Zosma exchange Quick Chat phrases and emotes only. The server drops
> `k: 't'` (`WORLD_CHAT_KINDS = q,e`), and the chat widget hides the Team
> Talk input in world mode. Free text stays inside code-gated P2P parties.
> **B** is designed below as a later, flag-gated phase (§15, phase 2b).
> **C** is out of scope until the owner asks for it.

What the question was:

Team Talk (`k: 't'`) is free text. The owner allowed it on 2026-09-09
**because** a party is code-gated. Zosma removes that gate, while the vision
says chat should "work as it does before". The options:

| | What strangers can send each other in Zosma | Cost |
|---|---|---|
| **A (recommended)** | Quick Chat phrases (keyed, i18n'd) and emotes. The server drops `k: 't'`, and Team Talk stays inside P2P parties | None. It matches every earlier decision |
| B | A, plus free text, with the existing receive-side word filter, mute & hide, and the server rate limit. No report flow | A children's game shows strangers' free text, and nobody reviews it |
| C | B, plus a Report button that sends the last 20 lines to an owner review queue in api-time | A persistence surface, and a commitment that somebody reads the queue |

The difference is one server line (`WORLD_CHAT_KINDS`) and whether the
chat widget shows the Team Talk input in world mode.

**B, as a later phase (2b), designed now and not built:**

- **Flag.** `WORLD_CHAT_KINDS=q,e,t` on the server, plus a client flag
  (`BALANCE.worldTeamTalk`, off by default) that shows the Team Talk input
  in world mode. Both have to be on. Turning either off returns the world to A
  with no deploy of the other side.
- **Filter.** The receive-side `filterChatText` already runs on every
  client, so nothing moves. The server also rejects a `t` longer than
  `chatMaxChars`.
- **Per-profile opt-in.** The existing Team Talk switch gains a separate
  "Team Talk with strangers" setting, off by default. It is a reading
  preference, applied on receive, so a player who leaves it off never sees
  stranger free text even when the world allows it.
- **Rate limit.** `t` shares the `chat` bucket (1/s, burst 3).
- **Mute & hide** as in §10.3.
- **No report flow.** That is C, which stays out of scope until the owner
  asks.

**C** (report queue) is out of scope until the owner asks.

## §11 Persistence and privacy

There is nothing new at rest. The world holds sockets, rooms, merged presence
and rate buckets, all in memory, and all gone on restart. api-time stores
nothing new either: the ticket is derived from existing rows. Logs record
connects, refusals, strikes and populations, **never content**. That keeps
doc 23's promise that nobody stores what a player typed.

Reports (audit WORLD-03, §10.4) add two things, neither of them the words:

- **In memory, for 10 minutes:** for each free-text line it relays, the
  relay keeps the sender's account id and the SHA-256 of the line (trimmed
  and filtered), at most 32 lines a sender and 2,000 senders
  (`apps/pmd-world/src/reports.ts`). Gone on restart, like the rest.
- **In the log, only when someone reports a line:** a `report` warning with
  the reporter's and the sender's account ids, the world, the line's hash and
  `matched`. The hash is the one trace of a typed line that outlives the
  session. It cannot be read back into the line, but anyone holding the line
  can confirm it, which is what makes a screenshot evidence. Doc 23's promise
  carries this exception.

## §12 Failure modes

| Failure | What the player sees | Mechanism |
|---|---|---|
| World pod down, or tunnel down | The Zosma row reads "Zosma is unavailable". Parties work | `GET /worlds` fails, and so does the socket |
| One slow or failed `GET /worlds` | The row keeps the last count, marked "(may be out of date)", for up to 60 s | A failed try (4 s timeout, an HTTP error, a bad body) is tried once more after 1 s; the last good directory stays, stale, for `directoryStaleMs` (`WorldDirectoryService`, owner 2026-12-02) |
| The row reads "unavailable" for any cause | The same face, and it comes back by itself when the cause passes; Try again stays | `WorldAvailabilityService`: a connectivity breadcrumb each time, one Sentry warning "Town world unavailable" per cause per session (`directory-timeout`, `directory-http-<status>`, `directory-parse`, `directory-network`, `socket-lost`, `relay-restart`, `banned`) with the close code, tries, directory ms and `navigator.onLine`. The weather (`socket-lost`, `directory-network`, `directory-timeout`, or any cause but `relay-restart`, `banned`, a directory 5xx or `directory-parse` while `navigator.onLine` is false) is an expected-network kind since 2026-12-12: counted in the daily summary every time and sent only on a sampled share of devices' days (`worldUnavailableBudgetMessage`, `expected-network.ts`); a re-check after 15 s doubling to 60 s for the directory, a restart past its window and a socket the room gave up on (never a ban, `moved`, `abuse` or `idle`). An idle drop (`bye{idle}`: a socket that stopped answering pings, most often a tab frozen in the background) is not an outage, since the next Join opens the world again: it is a breadcrumb only, not counted in the budget, until the session's third (`idleDropsBeforeReport`), and a reconnect after it that fails is reported as any loss, every report carrying `idle_drops` (Sentry PMD-ONLINE-52/5Q, 2026-12-14). The issue report carries the world state and its last five changes |
| Pod restarts mid-session (a deploy) | With a standby up: no notice, ghosts freeze for about 2 s and return. With none: "Zosma restarts in 30 seconds", then the row reads "Zosma is restarting…" until it is back | The outgoing holder hands the lease (§3.3) to the standby and sends `bye{restart}` at once; the 30 s `notice{restart}` (`WORLD_RESTART_NOTICE_MS`) is given only when no standby is up. On `bye{restart}` or a socket closed 1012 (Service Restart), `WorldRoom` reconnects with `resume`: the first try after 0.25–1 s (`restartFirstRetryMs` plus `restartFirstJitterMs`, #5546), then every 2 s (plus up to 0.5 s of jitter) for up to 2 minutes, past the usual five tries; only then "unavailable", reported as `relay-restart` (owner 2026-12-02). A standby that does not hold the lease answers `hello` with `bye{restart}` before any `welcome`, which reads the same. The standby's `/worlds` and `/health` counts are mirrored from the holder. If the API server is unreachable the holder keeps serving (fail-static); on a rollout that is capped at 60 s, the longest a town can be split |
| Connection lost, and 5 reconnect attempts fail | A toast says "Lost connection to Zosma"; you are back to solo in the same spot | `mode` goes to `null`. Nothing to recover, because nothing is persisted |
| api-time down | New joins fail with "Zosma is unavailable". Players already in stay, and reconnects work | `resume` needs no api-time |
| World full | "Zosma is full" plus the next world's row; if all are full, "All worlds are full; start a party instead" | `refuse{full}` |
| A world full when moving to it from another | Nothing changes: still in the world they were in, with its people and its chat. `worldMove()` reads `full` for the Zosma row to say so | `refuse{full}` on the new connection only; the old one never hears of it (§4, moving between worlds) |
| `WORLD_OPEN=false`, or not on the beta list | Row hidden (`world_closed`) or unavailable | §7, §8 |
| An old client after a protocol bump | "Update to join Zosma" | `refuse{version}` on a `v` outside the relay's `SUPPORTED_WORLD_PROTOCOL_VERSIONS`; a bump ships a relay accepting both versions first (LIB-32) |
| A relay newer than the client | Nothing, or "Update to join Zosma" | `parseWorldServerFrame` is lenient (LIB-32): an unreadable roster/peers entry drops that peer until its next readable one, an unknown refuse reason reads as `version`, an unknown bye as `moved` |
| Abusive client | Disconnected; a banned account is refused | §10.1 |
| **Party rows (#1114)** | | |
| World lost while in a party in town | "Lost connection to Zosma". Party-mates stay visible (party presence), and strangers vanish | The two rooms are independent. `leaveWorld` never touches the party |
| Party room lost while in the world | Today's party behavior, and the rejoin banner. Zosma is unaffected | The same, the other way round |
| World socket dies during a dungeon run | Nothing mid-run. On return: back in Zosma, or "Zosma is unavailable" | Reconnect waits until town (§7a.5). The seat is lost if the socket was gone for good |
| Zosma full when an away member returns | Cannot happen while their socket lived: they held their seat. After a lost socket: the §4 overflow row, while party presence still shows the party | §5.1 away seat |
| Invite to someone away, busy or at a table | "is busy" in the inviter's roster | `pInviteRe{busy}` without a prompt (§7a.2) |
| Invite accepted but the party is full | The invitee's prompt reads today's `story.party.full`; the inviter sees "party is full" | `refusedFull`, then `pInviteRe{full}` |
| Invite from a muted player | Nothing, on either side | Silently declined (§10.3) |
| A party-mate in another world (joined by code) | They appear as a party ghost; strangers here do not see them. The Zosma row says "Your party is in Chertan" and offers "Move to Chertan" when it has room, or says it is full; standing in town, they are asked once, Move or Stay; a move refused as full leaves the player where they were, and the row (or the town's notice) says so | §7a.2: `partyWorld()` and `moveWorld`, no automatic world move |
| A member elsewhere in town when the run starts | "Your party is entering Tiny Woods: Follow / Stay" | §7a.5 |
| Join finds no run (the run ended, or nobody answers in time) | After "Asking your party where their run is…", the square says "Your party could not be reached, or is no longer in a run." (`story.hub.party.join.not_found`), and the player stays in the square | The gate's Join asks `locatePartyRun`, which resolves null after `partyWhereaboutsWaitMs` or as soon as the party is left (§7a.5, #6463) |
| Reload mid-dungeon | Back in the party's run (today's rejoin), world away. At the run's end, back in Zosma | §7a.6 |
| A guest (no account) in a party with Zosma members | The guest sees party-mates as party ghosts, and strangers never see the guest | Guests cannot hold a world ticket (§8). Their party works as today |

## §13 The wire (the contract, `libs/pmd-shared/pmd-contracts/src/world.ts`)

Every frame is a JSON text frame, zod-validated on both ends,
`WORLD_PROTOCOL_VERSION = 2`. It was 1 until doc 73 phase P
(`73-continuous-coordinates.md` §4), which gave town presence its pose keys
(table below). By the contract's own rule an older peer could ignore them; the
owner asked for the bump so that every peer in a world draws headings. A
version-1 tab is refused with `version` ("Update to join Zosma") until it
reloads. Since audit LIB-32 the relay accepts a set,
`SUPPORTED_WORLD_PROTOCOL_VERSIONS` (today `[2]`), and the next bump is two
relay deploys around one client deploy: a relay accepting `[2, 3]`, then the
client sending 3, then a relay accepting `[3]`, so neither deploy order
refuses everyone. The client decodes server frames leniently (§12), so a new
room, refuse reason or bye reason needs no bump at all.

| Direction | Frame | Fields |
|---|---|---|
| C→S | `hello` | `v, ticket \| resume, world ('auto' \| id), build` |
| C→S | `room` | `key: WorldRoomKey \| null, away?: string` (a dungeon id, `^[a-z0-9_-]{1,40}$`, meaningful only with `key: null`; #1114) |
| C→S | `state` | `a: 'presence', d: partial record, full?: 1` |
| C→S | `msg` | `a, d, to?: peerId` |
| S→C | `welcome` | `self, world {id, name, capacity}, resume` |
| S→C | `refuse` | `reason: 'auth' \| 'full' \| 'closed' \| 'version' \| 'banned'` |
| S→C | `peers` | `room, join: [{id, d}], leave: [id]` (a full snapshot on each room change) |
| S→C | `tick` | `s: { [peerId]: partial record }` |
| S→C | `msg` | `a, d, from` |
| S→C | `roster` | `full?: 1, set: [{ id, alias, room: WorldRoomKey \| null, away?: string, pt?: string, helper?: 1 }], drop: [id]` (#1114). World-wide, not per room. `helper: 1` is the peer's owner-granted Helper badge (#5812): the relay stamps presence `helper` from the ticket's `helper` claim, never from the client (§6), and copies it here like `pt`. A full snapshot comes after `welcome`, then deltas coalesced onto the tick. It costs about 3 KB at 50 players once, then rare deltas |
| S→C | `bye` | `reason: 'restart' \| 'moved' \| 'abuse' \| 'idle'` (`idle` never for an away peer, §5.1) |
| C→S | `card` | `peer: peerId` (#4541, §8): ask for a card token opening that peer's player card. Never relayed |
| S→C | `card` | `peer, token: string \| null` (#4541): to the asker alone. `token` is opaque, at most `WORLD_CARD_TOKEN_MAX_CHARS` (2048), live at most 60 s; `null` when the peer is not in the asker's world and room. Past the relay's `card` bucket (2/s, burst 10) a request is dropped unanswered and without a strike, so the client gives up after `BALANCE.playerCard.tokenTimeoutMs` |

`card` shipped relay first: a relay older than #4541 strikes it as malformed,
so the client that sends it merged after that relay was deployed, with no
protocol bump (an older client never sends one, and its
`parseWorldServerFrame` drops the unknown `t` of the answer).

The presence pose, inside `d` and opaque to the relay (doc 73 §2–§3). Every
sender quantizes, so the relay's equality merge sends no delta for a peer
standing still; the contract bounds `d`, never a step.

| Key | Meaning | Sent as |
|---|---|---|
| `x`, `y` | scene px, as before | 1/4-px floats from the district, plot, hub and club senders (`townPose`); an integer is still exactly itself |
| `z` | px above the ground the receiver stands the peer on, never terrain height | nothing sends it yet; absent is on the ground |
| `hd` | heading, degrees clockwise from facing down (`down` 0, `left` 90, `up` 180, `right` 270) | whole degrees in `[0, 360)`; `parsePresence` accepts 0..360 |
| `dir` | the 8-way `Direction8` | always sent beside `hd`, derived from it, because an older `parsePresence` nulls a record without a valid one |

A ghost faces by `hd` when present and by `dir` otherwise (`peerFacing`).
Dungeon presence is party-only and stays whole tiles.

The contract also exports:

- `WORLD_PUBLIC_ROOMS`
- `WORLD_ACTIONS` (phase → action → kind), with a `targeted: true` marker on
  `pInvite` / `pInviteRe` (#1114)
- `WORLD_PRESENCE_KEYS` (#1114, §6; `z` and `hd` since doc 73 phase P)
- `WORLD_PARTY_TAG_RE` (`^[0-9a-f]{3}$`) and `WORLD_AWAY_RE` (#1114)
- `WORLD_CHAT_KINDS`
- `WorldTicketClaimsSchema`
- `WorldCardTokenClaimsSchema`, `WORLD_CARD_TOKEN_AUDIENCE`,
  `WORLD_CARD_TOKEN_TTL_S` and `WORLD_CARD_TOKEN_MAX_CHARS` (#4541, §8)
- `WorldDirectoryEntrySchema`
- the default limits: `WORLD_CAPACITY_DEFAULT = 50`, `WORLD_TICK_MS = 100`,
  `WORLD_MAX_FRAME_BYTES = 4096`

## §14 Names shared by parallel children

| Thing | Name |
|---|---|
| App / package | `apps/pmd-world` / `@singularity/pmd-world` |
| Image | `pmd-world`, tags `sha-<unix>-<singularity12>` (the same shape as the other apps' images) |
| Port, health | `8080`; `/health` (population per world), `/version`, `/worlds` |
| Hostname | `world.pmd-online.com` (a proxied CNAME to the Cloudflare Tunnel) |
| k8s | namespace `pmd-world`, region `eu`, one serving pod plus a standby during a rollout, `RollingUpdate` `maxSurge: 1` / `maxUnavailable: 0`, a single-owner `Lease` (§3.3), 64Mi/192Mi per pod |
| Env, the lease (#5546) | `WORLD_LEASE` (whether the relay takes part in the lease; off, it serves alone as before), `WORLD_LEASE_NAME` and `WORLD_LEASE_NAMESPACE` (the `coordination.k8s.io` Lease object), `WORLD_LEASE_IDENTITY` (this pod's holder name, the pod name), `WORLD_LEASE_API_URL` (the Kubernetes API server), `WORLD_HANDOFF_NOTICE_MS` (the notice before a handoff to a standby that is up; 0, the decided value, hands off with no notice, §12), beside `WORLD_RESTART_NOTICE_MS`, which stays the notice when no standby is up |
| Client BALANCE (#5546) | `worldAvailability.restartFirstRetryMs` (250), `restartFirstJitterMs` (750); `restartRetryMs` (2 000), `restartJitterMs` (500), `restartWindowMs` (120 000) unchanged |
| Env (config store `pmd-world`/`prod`) | `PMD_WORLD_TICKET_SECRET` (secret), `WORLD_RESUME_SECRET` (secret), `WORLD_NAMES`, `WORLD_CAPACITY`, `WORLD_MAX_WORLDS`, `WORLD_OPEN`, `WORLD_ALLOWED_ORIGINS`, `WORLD_BANNED_USER_IDS`, `WORLD_BANS_FILE` (a re-read file of banned ids, audit WORLD-02), `WORLD_CHAT_KINDS`, `PORT`, `LOG_LEVEL`, `SENTRY_DSN` (optional; unset or empty sends nothing; errors only) |
| Env, the café (doc 75) | `WORLD_CAFE` (`on` / `off`, default `on`; `off` sends no café snapshot, so clients show no café and the P2P party restaurant is untouched). `WORLD_CAFE_NAMES` (`free` / `preset`, default `free`; `preset` ignores every head chef's name and sends `''`, which clients draw as the theme's default name). `WORLD_CAFE_MIN_ACCOUNT_AGE_H` (hours, default `0` = off; needs a `ca` ticket claim that does not exist yet, doc 75 §5.4, so a non-zero value without it refuses to boot) |
| api-time env | `PMD_WORLD_TICKET_SECRET`, `PMD_WORLD_ALLOWLIST` |
| Client | `environment.worldUrl` (`wss://world.pmd-online.com`; the directory is the same host over https) |
| Client BALANCE (#1114) | `partyMaxPlayers` (8), `partyInviteTimeoutMs` (30 000) |
| Client BALANCE (doc 75) | `worldCafe` (the client's switch), `cafeActivityMinIntervalMs` (10 000, equal to `WORLD_CAFE.actMinIntervalMs`), `cafeMeal` (price, wage, daily wage cap, floors, buffs) |
| Client wire (#1114) | party presence `wid`, `wld` (#6464); world presence `pt`; world actions `pInvite`, `pInviteRe`; localStorage `pmd.world.rejoin` |
| Contract and wire (doc 75) | client and server frame `t: 'cafe'`; `WORLD_CAFE` (the café's timings and bounds), `WORLD_CAFE_THEMES`, the café dish-id pattern; budget `cafe` |

## §15 Phased rollout

| Phase | Scope | Gate |
|---|---|---|
| **1** (the tickets in §16) | Presence, Quick Chat and emotes (no free text, §10.4) in the five public town rooms; Zosma and its overflow worlds; mute & hide; the fallback | `worldUrl` set in prod, and the allow-list, first the owner's accounts, then `*` |
| **1b** (#1114; ships **with** phase 1, before launch) | **Parties in Zosma** (§7a). Both rooms at once, with the dedupe; the world roster (pulled forward from phase 2) with away rows; invites; party tags; Team Talk inside a party; a run start honored anywhere in town; the dungeon counting its entrants; away while in a dungeon; the return to Zosma and rejoin; the cap as one BALANCE value | The same launch PR. Launch waits for ticket 1b-10 (the e2e) to be green |
| 2b | Free text to strangers (§10.4 B): two flags, a per-profile opt-in, the filter already on receive | **Built 2026-10-21** (owner), without the per-profile opt-in (§10.4) |
| 2 | What is left of the old phase 2 and 3 after 1b. Room population badges on the town map. A walk-up player card on a ghost, with Invite and Mute & hide on it (§7a.2). Joining a party's run already in progress from the gate (§7a.5). Moving to your party's world when it has room (§7a.2) | **Checked 2026-12-15:** the player card shipped (#4541), and carries Invite and Mute & hide since #6461, the gate's Join for a party run in progress shipped (#6463), the move to the party's world (#6464), and room population as "N here" on the town menu's Travel page (#6462, the surface the operator chose on 2026-12-14 over the square's road signposts); all of phase 2 is built. Each is a bullet under Open items |
| 4 | Table games visible in the world: spectating a Play Yard table from the room | Owner call |
| — | A party larger than 8 (§7a.7): the party itself on a relay | Not planned |

## §16 Phase 1 tickets

| # | Deliverable | App(s) | Depends on | Runs beside |
|---|---|---|---|---|
| 1 | Wire contract `world.ts` (+ a pmd-online spec pinning it) | singularity, pmd-online | — | — |
| 2 | `apps/pmd-world` relay server, with load script and tests | singularity | 1 | 4, 5, 6 |
| 3 | Deploy wiring: Dockerfile, registry entry, image workflow | singularity | 2 | 5, 6, 7 |
| 4 | Deployment: namespace, HelmRelease, secrets, HTTPRoute, tunnel hostname, DNS | the deployment configuration | — (names from §14) | 2, 5, 6 |
| 5 | api-time world ticket endpoint and allow-list | api-time | 1 | 2, 4, 6 |
| 6 | Client `WorldRoom` adapter | pmd-online | 1 | 2, 4, 5 |
| ~~7~~ | ~~Client world mode in `PartySessionService`~~. **Abandoned by #1114** (it assumed one room). Replaced by 1b-5 | | | |
| ~~8~~ | ~~Client UI~~. **Abandoned by #1114**. Replaced by 1b-8 (and 1b-9 for invites) | | | |
| ~~9~~ | ~~E2E~~. **Abandoned by #1114**. Replaced by 1b-10 | | | |

Tickets 1–6 (#1104–#1109) are unchanged; the 1b tickets that change their
output are follow-ups, filed after they merge. Ticket 3 (#1106, deploy
wiring) was held only for this plan. Nothing in it changes, so it is
released as briefed.

### §16b Phase 1b tickets (#1114)

| # | Deliverable | App(s) | Depends on | Runs beside |
|---|---|---|---|---|
| 1b-1 | The party cap is one BALANCE value, and every wire ceiling holds a full party (incl. the >32-mission `runStart` bug) | pmd-online | — | 1b-2, 1b-3 |
| 1b-2 | Embark from anywhere in town (Follow / Stay outside the square), and the dungeon counts the run's entrants rather than the whole party | pmd-online | — | 1b-1, 1b-3 |
| 1b-3 | Contract follow-up (landed as singularity#624): `pInvite`/`pInviteRe` (targeted), `room.away`, the `roster` frame, `WORLD_PRESENCE_KEYS`, the tag and away regexes | singularity | 2 (so 1 as well) | 1b-1, 1b-2 |
| 1b-4 | Server follow-up (landed as singularity#625): targeted-only enforcement, invite buckets, the key projection, away seats (no idle kick), the roster | singularity | 1b-3 | 1b-5..1b-9 |
| 1b-5 | Client: `PartySessionService` holds world and party (§7), the directory service, the remembered world, and boot rejoin (§7a.6). **Replaces 7** | pmd-online | 1b-3 (and 6, 1b-1) | 1b-4 |
| 1b-6 | Town ghosts and presence read the world: `hasCompany`, `townPeersIn`, party tags on labels, mute & hide | pmd-online | 1b-5 (after 1b-2 by overlap) | 1b-4, 1b-7, 1b-8 |
| 1b-7 | Chat across two rooms: routing, dedupe, the log rule, the Team Talk label | pmd-online | 1b-5 | 1b-4, 1b-6 (queues with 1b-8 on the i18n packs) |
| 1b-8 | Zosma UI: the row, the world roster with away rows and tags, mute & hide, i18n, the CLAUDE.md exception. **Replaces 8** | pmd-online | 1b-5 | 1b-4, 1b-6 |
| 1b-9 | Party invites: `PartyInviteService`, the prompt dialog, the roster-row button | pmd-online | 1b-8 | 1b-4, 1b-6 |
| 1b-10 | E2E: two pages meet in Zosma, one invites the other, tags match, away and back. **Replaces 9** | pmd-online | 1b-9 (and 1b-4, 1b-6, 1b-7) | — |

**The maintainers' part (none of it is on a ticket):** merging the PRs,
the deployment steps (the image workflow, DNS, the two secrets, the deploy)
and the launch PR (`worldUrl`). The operational steps are kept with the
deployment, not in this design.

## Open items

Checked against the code on 2026-12-15, after Zosma's launch (#557). Phase 1,
1b, 2b and 2 are built; what follows is what this design still leaves undone.

- #4541 done: the walk-up player card on a ghost (§7a.2, phase 2): the
  figure, names, rank, the server's records and Add friend, opened by a
  click, a tap, `[E]` or the pad (`features/town/ui/player-card/`), and
  Report since #5820. Invite and Mute & hide on it are the next bullet.
- #6461 done: **Invite and Mute & hide on the player card** (§7a.2, phase 2),
  on a stranger's card, with the roster row's words (the §7a.2 "Shipped
  (#6461)" notes).
- #6462 done: **Room population badges on the town map** (§15, phase 2).
  The surface is the town menu's Travel page (operator decision
  2026-12-14), not the map: while the player is in a world
  (`worldState` is `in`), each stop that is a public room shows "N here"
  inside its row's button, so the count is part of the row's accessible
  name, and it moves while the page is open as roster deltas arrive. The
  count is `worldRoomCounts` (`features/multiplayer/lib/world-room-population.ts`)
  over the §13 world roster, which the client already keeps
  (`PartySessionService.worldRoster`): no relay or contract change. Every
  roster entry in the room counts, the player themselves and anyone they
  muted included, because it is the room's population, not who can be
  seen there; an empty room reads "0 here", and an entry with `room: null`
  (away in a dungeon, on a plot, in the Guild Hall) counts nowhere. A
  stop names its room in `TownTravelStop.room` (`features/town/config/town-travel.ts`):
  the square is `hub`, the Guild Grounds `north`, Spinda's Café
  `restaurant` and the Landing `south`; the Guild Hall and the camp are in
  no room and carry no count. Outside a world no row shows one.
- none (owner's call: Travel page chosen 2026-12-14) What #6462 did not
  build: a count on the square's road signposts, the alternative surface
  that was not chosen; and the Stadium's count, since `club` has no Travel
  row, so its population shows nowhere. The region rooms
  (`region:<id>`) are counted by `worldRoomCounts` too, and no Travel row
  shows those either.
- #6463 done: **Joining a party's run already in progress from the gate**
  (§7a.5, phase 2). Set Out Exploring's footer offers a Join per party run
  in progress, and the square follows the chosen run through
  `PartyRejoinService.locatePartyRun` (the §7a.5 "Shipped (#6463)" bullet).
- #6464 done: **Moving to your party's world when it has room** (§7a.2,
  phase 2). Party presence carries which world each member is in (`wld`,
  §7.2), `PartySessionService.partyWorld()` names the party's world, the
  Zosma row recommends it, counts the party on its entry and offers the move
  from another world, and a player standing in town there is asked once,
  Move or Stay (both "Shipped (#6464)" notes in §7a.2).
- #8008: the shared pier's strangers (doc 108 §10) need `fl`, `fc` and `fcs`
  in the contract of the running relay and of the game.
- none (an owner call that has not been made, §15 phase 4) Table games
  visible in the world: spectating a Play Yard table from the room.
- #5460: the relay half of step 2, the view contract and slower updates
  for distant players, is not built: the 2026-12-18 run (§5.3) does not
  call for it. It is called for when a §5.3 relay run at N = 200 in `hub`
  fails a relay bar (RSS reaching 150 MB is the nearest, at 140; per-client
  p99 over 25 KB/s; tick p99 over 20 ms; any `slowDropped`), or when a
  client profile on a real GPU shows receiving and moving the off-screen
  ghosts' presence, rather than drawing the ghosts in view, as the cost of a
  full Square. Then it is built relay first, under the `world.ts` two-step
  version rules, and shipped as one batched image.
- none (not needed while one pod holds every world, §3.4) Scaling the relay
  past one pod, with a StatefulSet over disjoint slices of `WORLD_NAMES`
  and a directory that aggregates across pods.
