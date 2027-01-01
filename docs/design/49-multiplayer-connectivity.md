# 49 — Multiplayer connectivity: signaling, ICE routes and owned infrastructure

_Provenance: written by an automated job on 2026-09-25 as a **measured proposal**.
The relay pin in §2 shipped with it, because it only replaces a proven-dead
default. Everything under §5 and §6 is a recommendation that needs an owner
decision. Nothing in production infrastructure was changed by it._

_**Status, 2026-10-06: decided, and mostly built.** The owner chose **option
D** (a self-hosted coturn), not the C this doc recommended, and placed it in the
EU only, on a server the project already runs (doc 52, 2026-09-30). The diagnostics in §3 reach
players and Sentry. §5 and §6 mark what was decided and what was built, and
§7 records the state and the weak points on 2026-10-06 (#1579)._

This doc builds on doc 10's "Signaling, ICE and region latency" section, which
proposed a measurement matrix and had no numbers yet. The work that came
before it (PR 383/386/389: reconnect, ordered intents, collision) made a bad
link easier to survive. It did not ask what the link rides on.

## §1 The question, answered

> Do Trystero and free servers make multiplayer slow? Would [our own] EU/NA
> hosts help?

A party connection has three legs, and each fails in its own way:

| Leg | What carries it today | Affects | Owned infra would help by |
|---|---|---|---|
| **Signaling** (finding the room, swapping SDP) | Public Nostr relays over WebSocket | How long **joining** takes, and whether it works | Removing the dependence on volunteers (§5 A/B) |
| **ICE route**, direct | Browser to browser. STUN (Google, Cloudflare) only discovers the address | Latency **during play**, fixed by geography | Nothing. No server sits on this path |
| **ICE route**, relayed | coturn 4.18 on one EU server at `turn.pmd-online.com`, UDP and TCP 3478. TURN over TLS is staged off. **Signed-in players only**: api-time mints HMAC credentials on `GET /api/pmd/turn-credentials` (TTL 3600 s, bucketed, 10 a minute), and the party room passes them as `turnConfig` (doc 52 §2; `records/audit/1406-ios-party.md` §5–§6). A guest's strict-NAT pair still does not connect | Whether strict-NAT players can play | Built: option D, EU only (§5). TLS and guests are what is left (§7) |

So the free servers were **not** making play laggy. After `onPeerJoin`,
no game message touches a relay. They **were** making joining slow and
fragile. Four of the five relays the app used could not carry a signaling
event, so every pairing went through one volunteer relay (§2). That part is
fixed in this change.

Hosting in the EU does not make an NA player faster. A direct NA-to-NA link
never touches our hosts. A relay's region changes only the few round trips
of the join. A TURN server's region matters only for pairs that need TURN,
and for those an EU TURN would *add* a transatlantic detour to an NA-to-NA
pair (§5). That is the trade the owner accepted with option D (doc 52 §2.1).

## §2 Signaling: what was broken, and the fix

**How the relays were chosen.** `joinRoom({ appId: 'pmd-online' })` with no
`relayConfig` makes Trystero 0.25.2 shuffle its 47 bundled Nostr relays with
a seed taken from the app id, then keep five (`@trystero-p2p/core`
`utils.mjs#getRelays`, `nostr/dist/index.mjs` `defaultRedundancy = 5`).
Every client derives the same five: strfry.openhoofd.nl,
relay.mostro.network, relay.nostr.place, nostr.data.haus,
relay.libernet.app.

**Probe, 2026-09-25** (`pnpm run probe:signaling`, from a US box). It opens
two sockets per relay and does what Trystero does: subscribe, then publish
a signed ephemeral event (kind 20000-29999). Raw output is in
`records/audit/2026-09-25-signaling-probe.json`.

| Relay the app used | Result |
|---|---|
| strfry.openhoofd.nl | **TLS `unrecognized_name`**. This reproduces the operator's live probes: the host no longer serves that name |
| relay.mostro.network | Socket opens, then **silence**: no `OK`, no `EOSE`, no delivery. It is a Mostro-only relay |
| relay.nostr.place | **Rejects:** `pow: insufficient leading-zero bits` |
| relay.libernet.app | **Rejects:** `blocked: ephemeral events not accepted` |
| nostr.data.haus | Works: 3/3 delivered, echo about 220 ms from the US |

Across all 47 bundled defaults, 21 delivered 3/3. The rest were down,
refused the upgrade, required proof of work, rejected ephemeral kinds, or
said nothing. (A few of those, such as nos.lol, may refuse Node's WebSocket
client and still accept browsers, so treat "refused" in this probe as "not
proven", not "dead".)

**A second trap.** Trystero 0.25.4, already inside our `^0.25.2` range,
prunes the bundled list. With that list the same seed picks a set that
shares only relay.mostro.network with 0.25.2, the relay that relays
nothing. A routine lockfile refresh would have left old and new builds with
no working relay in common.

**The fix** (`features/multiplayer/config/signaling.config.ts`): pass
`relayConfig.urls` explicitly with six relays that each delivered 5/5 in
the probe. They run four different relay implementations (strfry, bucket,
nostr-rs-relay, nogringo) on six separate domains, and all six are in
upstream's pruned 0.25.4 list:

| Relay (pinned) | open (ms) | echo (ms) | Notes |
|---|---|---|---|
| nostr.data.haus | 457 | 248 | **Kept as the legacy bridge** (below) |
| bucket.coracle.social | 320 | 85 | |
| nostr-01.uid.ovh | 287 | 88 | |
| nostr-relay.corb.net | 150 | 46 | |
| relay-can.zombi.cloudrodion.com | 78 | 39 | |
| schnorr.me | 100 | 126 | |

**Mixed versions** (superseded 2026-09-30, see the re-probe below). A build
from before this change still signals on the derived five. The one working
relay in that set, data.haus, is in the new list, so an old client and a new
one still meet. The `mixed` row in §4 shows it. Drop data.haus only once no
pre-2026-09-25 build is expected in a party. `signaling.config.spec.ts`
fails if the list stops sharing a working relay with the legacy set, lists a
relay proven broken, or falls below three hosts.

**Fallback and backoff are Trystero's, and they hold.** Each relay is opened
and announced on separately. One relay that is dead, slow or hanging blocks
none of the others. A closed socket retries after a random delay under a
period that starts at 3.3 s and doubles to a 60 s cap (`makeSocket`), and an
`offline` event pauses the retries. One working relay is enough to pair. The
`dead-first` row in §4 puts openhoofd first in the list and pairs as fast as
without it.

**Upkeep.** Public relays come and go. Re-run `pnpm run probe:signaling`
(and `-- --all` to scout replacements) when joins get slow, and prune.
Move a relay into `KNOWN_BROKEN_SIGNALING_RELAYS` only when the probe shows
it cannot signal, not merely that it is slow.

Singularity's `probe-signaling-relays.yml` runs the probe weekly, five
trials per relay, with `--check`. It fails, and GitHub mails the owner, when
fewer than three domains of the pinned list delivered every trial or any
pinned relay delivered none. The run's JSON is its `signaling-probe`
artifact. It prunes nothing: that is still the re-probe above, by hand.

**Re-probe, 2026-09-30** (doc 52 §3.2 cause 5, ticket 10). Five trials per
relay, from a US machine, pinned list and `--all`. Raw output, the pinned
relays' NIP-11 `software` and a connect-probe run are in
`records/audit/2026-09-30-signaling-probe.json`.

- **All six pinned relays delivered 5/5**, again in a second full run.
  Nothing needed pruning, so the list is unchanged: six domains, four
  implementations (strfry ×2, bucket, nogringo, nostr-rs-relay ×2).
- **The legacy bridge rule is gone.** The owner waived support for older
  clients in a party (doc 52), so `LEGACY_DERIVED_RELAYS` and the spec's
  overlap rule were removed. data.haus stays because it delivered 5/5, not
  for the overlap. It is the slowest of the six (open about 460 ms, echo
  about 210 ms from the US). The `legacy` and `mixed` scenarios are gone from
  `probe-party-connect.mjs`, so the §4 rows for them are history.
- **Known-broken list.** relay-rpi.edufeed.org (`ephemeral kinds are not
  accepted`) and hornetstorage.net/relay (rejects the event) were added.
  Each failed the same way on both dates. relay.mostro.network was
  **removed**: it delivered 10/10 today after its silence on 09-25. It is
  not pinned, because it serves the Mostro app and has been silent once.
- **Across all 47 defaults, 25 delivered 5/5** (21 at 3/3 on 09-25). nos.lol
  now delivers from Node too, which bears out the "not proven, not dead"
  caveat above. relay.damus.io refused some upgrades (2/5), which looks like
  rate limiting.
- **Connect probe:** `pinned` paired 3/3 (242 to 540 ms), `dead-first` paired
  3/3 (264 to 343 ms), and `all-dead` (the five known-broken relays) did not
  pair, as expected.
- The spec now counts **domains** (the last two host labels), not host
  names, toward its floor of three.

## §3 Diagnostics: what a browser can tell us

`PartySessionService.connectionDiagnostics()` returns a sanitized snapshot of
the current party. It is built from the browser's own
`RTCPeerConnection.getStats()` by `features/multiplayer/lib/connection-diagnostics.ts`:

| Field | Source | Honest about |
|---|---|---|
| `route` | Selected candidate pair: `direct-lan` (host/host), `direct-nat` (srflx/prflx), `relayed` (a `relay` candidate), `unknown` | Chromium/Safari via `transport.selectedCandidatePairId`; Firefox via `selected` |
| `iceRttMs` | `candidate-pair.currentRoundTripTime` | STUN consent checks, below SCTP |
| `consentChecks` | `requestsSent` / `responsesReceived` | A **loss proxy**. Data channels have no `packetsLost`: SCTP retransmits silently |
| `pingRttMs`, `pingSpread` | The #819 status screen's own `rttProbe` samples (last 12) | Median, plus a **jitter proxy** (mean change between consecutive pings, RFC 3550 style). Round trip, never halved |
| `firstPeerAfterJoinMs`, `connectedAfterJoinMs` | `joinRoom` to `onPeerJoin` | Time-to-connect. Meaningful when `joinedBy` is `join`. Created rooms wait for someone to arrive |
| `relays` | Trystero's `getRelaySockets()` readyStates | Signaling sockets. **Open does not mean usable**: in §4's `all-dead` run, 3 of 4 sockets were open and nothing paired |

Real packet loss and jitter are RTP-only stats. They exist for audio/video,
not for data channels, so a proxy is the most a browser allows.

**Sanitized by construction.** The reducer copies enums and numbers only. It
never reads `address`, `ip`, `port`, `url`, `relatedAddress` or
`usernameFragment`. A spec feeds it a report full of addresses and asserts
that none of them come out.

**Wired to three surfaces** (doc 52 §4 and its ticket 9, and #1406's
ticket 1):

- **Party Status** (the Connection screen), no longer. Its connection
  diagnostics view showed the snapshot, with Refresh. It stopped copying
  on 2026-12-17 (#6942): Copy diagnostics and **Copy connection report**
  (which had added the round's game state and the latest event-log
  entries) were removed once the bug report below carried all of it, and
  the screen was renamed Connection (doc 59 §3.2). The view itself went
  the same day (#6979), with Play Together's Connection diagnostics button
  that opened it: a read-only history of join attempts that the bug report
  already attaches. The screen keeps the live party (members, ping, the
  weak-link hint), and Report a bug is where the attempts go.
- **The bug report.** `IssueSummaryService.bugReportConnection` reads it
  into the report's connection section (`attempts`, at most four), and the
  Sentry fallback attaches `mp-event-log.json` beside the report (doc 51 §6,
  2026-12-17, #6942). `IssueReportService` is gone.
- **Sentry, sent without asking.** A failed join raises one
  `party/connectivity` warning, `Party connection failed: <category>`
  (`mp-event-log.service.ts:188-195`, `pairingFailure`). It is tagged by
  `failureTags` (`:202-215`) with enums only: `turn`, `intent`,
  `relay_gathered`, `local_types` and `sockets_open`. §7.3 says how to read
  them. A `join` that reaches a relay and finds nobody within
  `BALANCE.partyJoinNoPeerMs` (30 s) is the `no-peer` category (#1627).
- **Sentry outcomes (#1627).** One session in five
  (`BALANCE.connectivityOutcomeSampleRate`) sends an info-level
  `Party connection paired`, tagged `ttfp` (the attempt's first
  `onPeerJoin` since `beginAttempt`, bucketed), `route` and the failure tags
  minus `sockets_open`. A connected peer that leaves is logged as
  `link-drop` (`graceful`, `ice-disconnected`, `ice-failed`, or `unknown`
  with no observed connection), and `link-recovered` if the same id is back
  within `BALANCE.partyLinkRecoverWindowMs` (60 s). When that window closes
  the drop is sent as a `Party link dropped: <cause>` warning tagged
  `route`, `turn`, `recovered`, `recover_ms`, `was_host` and, for the floor
  host, `migration_ms`. Every tag is an enum or a bucket
  (`durationBucket`: `<1s`, `1-3s`, `3-10s`, `10-30s`, `>30s`).

## §4 Time-to-connect, measured end to end

`node docs/audit/probe-party-connect.mjs` runs two Chromium pages with the
shipped Trystero ESM (no bundler) and the app's own stats reducer. Both call
`joinRoom` on a fresh room, and the probe times the join and reads the
route. Both pages are on one machine, so this isolates **signaling and
handshake time**. It cannot show a real NA-to-EU route. Three runs each,
2026-09-25:

| Scenario | Relays | joinMs (3 runs) | Paired |
|---|---|---|---|
| `pinned` | new list, both sides | 298 / 261 / 261 | 3/3 |
| `legacy` | derived five, both sides (every earlier build) | 1445 / 1143 / 1232 | 3/3 |
| `mixed` | one of each | 1021 / 3041 / 1086 | 3/3 |
| `dead-first` | openhoofd + new list | 360 / 234 / 262 | 3/3 |
| `all-dead` | the four broken relays only | none (30 s timeout) | 0/3, as expected |

About 4.5x faster to pair on the pinned list, and with one volunteer relay
removed as a single point of failure. The legacy join still fits inside
`partyRejoinPeerWaitMs` (12 s), which is why the fault showed up as "slow,
sometimes fails" and not as "broken".

## §5 Owned infrastructure: options, costs and upkeep

When this was written, the project's API ran on one small US server that
was already well used, reached only through **Cloudflare Tunnel**, with no
public ports open. There was no EU host for the game.

| Option | Fixes | Cost | Upkeep / constraints |
|---|---|---|---|
| **A. Keep public relays, pinned + probed** (shipped) | Signaling reliability, mostly | 0 | Re-probe when joins degrade. Still volunteers with no SLA |
| **B. Own a Nostr relay (strfry) and add it to the pinned list** | Guarantees one relay we control. Keeps the public ones as fallback, with no client protocol change | About 50-100 MB RAM. Signaling traffic is KBs per join | A WebSocket fits behind the existing Cloudflare Tunnel, so no new public port. Needs a write policy (accept only ephemeral kinds 20000-29999, rate limit) or it becomes a public relay. Sharing the busy API server is the risk; a separate small EU server, or the cluster once it exists, avoids that. Region barely matters: about 1 RTT per signaling message |
| **B'. Own WebSocket signaling (Trystero's non-Nostr strategy, or custom)** | Same as B, fewer moving parts | Similar | A **client protocol change**: old builds cannot reach it, so it would need a dual-strategy transition. Not worth it over B |
| **C. Cloudflare Realtime TURN** | Strict-NAT pairs that fail today | $0.05 per GB relayed (Cloudflare docs). Only relayed pairs cost. A 4-player run's data channel is on the order of KB/s, so real cost is cents | Short-lived credentials need a **backend call** (api-time mints `iceServers` with a TTL; the API token never reaches the client). Anycast picks the nearest PoP, so region is solved. TLS on 443 gets through strict firewalls |
| **D. Self-hosted coturn, per region** | Same as C | One small server per region. Rented servers include a monthly traffic allowance, often much smaller in the US than in the EU, with a per-TB charge above it | Needs **public UDP/TCP ports**, which Cloudflare Tunnel cannot carry. That conflicts with the "no public ports" rule. Needs an NA box for NA pairs (an EU TURN adds a transatlantic detour to an NA-to-NA relayed pair), TURN REST secrets rotated through api-time, and abuse monitoring. The most upkeep of any option |

What STUN already gives: the four configured STUN servers are only asked
for an address, never relay traffic, and are fine as they are.

**Decided, 2026-09-30 (doc 52).** The table above is the option set as it
was proposed. What each option came to:

- **A: shipped, and still the signaling.** The 2026-09-30 re-probe found all
  six pinned relays delivering 5/5 (§2).
- **B and B': not built.** Nothing has needed them yet.
  **Decided again by the owner, 2026-12-23: we do not run our own signaling
  relay for now.** Option B stays unbuilt. It is looked at again only if the
  weekly probe (§2) or the app's own `no-signaling` report (§6 item 5) shows
  the public relays failing real joins.
- **C: not chosen.** Doc 52 §6 keeps the swap cheap: only api-time's
  minting would change.
- **D: chosen and built, in the EU only.** coturn runs on an EU server the
  project already had, not a new one, with no NA server. That server now
  opens the TURN ports, so the "no public ports" constraint above no
  longer holds for it (doc 52 §2.2). §7.1 has the configuration.

## §6 Recommendation and follow-ups (tracked by #1579's children, §7.5)

Each item is marked with what became of it by 2026-10-06.

1. **Done here:** pin the relays (§2), a reproducible probe
   (`probe:signaling`, `probe-party-connect.mjs`), and the sanitized
   diagnostics model and method (§3).
2. _**Decided and built, but the measurement was not run.** The hook
   lives in both candidate places. `__pmdTestApi.partyConnectivity()` sits
   behind the debug-hooks gate (#1406), and Report a bug attaches the join
   attempts (§3). Party Status had a diagnostics view; its Copy connection
   report went on 2026-12-17 (#6942) when Report a bug took it over, and
   the view itself followed the same day (#6979). The owner bought TURN on
   2026-09-30 without waiting for the matrix, and doc 10's matrix has still
   not been run (§7.2, item 1)._
   **Measure before buying TURN.** Wire `connectionDiagnostics()` to
   something a real player can trigger and send us. Then run doc 10's
   matrix (NA-NA, EU-EU, NA-EU; 50 cold joins each) and count
   `route: unknown` joins that never paired, which is the TURN-shaped
   failure. **Owner decision needed:** where the hook lives. Candidates:
   `__pmdTestApi.partyDiagnostics` (a one-liner in `test-api.service.ts`,
   outside this change's file lease, reachable only behind `?debug`), or a
   "copy connection report" row on the #819 party status screen (a UI
   change, with i18n).
3. _**Superseded.** The owner chose D, not C (§5). The rest of this item
   was built as written: `turnConfig` carries the TURN entry and Trystero's
   STUN stays (`party-session.service.ts:1027-1037`), and the ICE policy is
   the default._
   **If more than a few percent of joins fail on route:** option **C**
   (Cloudflare TURN via an api-time credentials endpoint) before D. It is
   pay-per-GB, needs no public ports and no region choice, and costs cents
   at this traffic. Pass it through `turnConfig`, which keeps Trystero's
   STUN, and never force relay-only.
4. _**Not needed so far.** The 2026-09-30 re-probe pruned nothing (§2).
   #1630 runs that probe weekly in CI, so the next rot shows up there._
   **If public relays keep rotting:** option **B**, one strfry with an
   ephemeral-only write policy, placed behind the tunnel on the cluster
   rather than on the API server. Add it to `PARTY_SIGNALING_RELAYS`
   alongside the public ones, never instead of them.
5. _**Done, 2026-12-23.** The bug report's connection section names the
   route (direct LAN, direct through NAT, relayed), and the app now tells the
   player, and us, when no signaling relay works for their room. What it does
   is under **No signaling, in the app** at the end of this section._
   **For #819:** the status screen's `unavailable` state reads
   `signalingUnavailable`, which today is set only when `joinRoom` throws.
   Do not derive it from "relay sockets open", because §4 shows sockets can
   be open and useless. A useful signal is "no peer within
   `partyRejoinPeerWaitMs` while the room is expected to be occupied". Show
   `route` as Direct/Relayed once TURN exists.
6. _**Not done.** The lockfile still resolves Trystero 0.25.2._
   **Trystero upgrade:** 0.25.4 is now safe for relay selection, since the
   list is ours. Its STUN defaults and `getRelays` are byte-identical to
   0.25.2.

### No signaling, in the app (item 5, 2026-12-23)

**How the cases are told apart.** Open sockets prove nothing (§4), and "no
peer yet" does not either, because the room may really be empty. What does is
the relay's echo. Trystero subscribes to the room's topic and then announces
itself on it, and a relay sends an event to every matching subscription, the
sender's own included. So an empty room still hears itself:

| What came back for this room | Reads as | The player sees |
|---|---|---|
| Nothing, from any relay, `BALANCE.partyNoSignalingMs` (15 s) in | `no-signaling` | "Can't reach the party service right now…", with Retry or Try again |
| Only our own announcement | A relay works and nobody is there: `no-peer` at 30 s, as before | "Nobody has answered on party …" |
| A teammate's signal, and ICE then failed | `pairing`, as before | "A teammate answered … could not reach each other" |
| It cannot be told (the sockets cannot be read or listened to) | Never `no-signaling` | As before |

Whether somebody is in the room cannot be known while no relay answers, so
the `no-signaling` words do not say. They name the one party that cannot find
players yet, and nothing about other parties or Zosma, which do not use these
relays once they are connected.

**Measured, 2026-12-23** (from the fleet container). In Chromium, with the
app's own classifier over the shipped Trystero: three empty rooms on the
pinned list each heard themselves back in 254 to 288 ms, on all six relays by
15 s. Two pages in one room heard each other and paired in about 450 ms. On
the known-broken list nothing was delivered. A bare Node socket that published
to itself, three runs per relay, got its event back 0.15 to 2.1 s after the
socket opened on five of the six. relay-can.zombi.cloudrodion.com delivered
in one of its three Node runs, and in all five Chromium pages. The 15 s bound
is five times the slowest pairing in §4 (3.0 s), and leaves room for the
join's own waits (1.5 s) and two of Trystero's socket retries.

**Where it is.** `signaling-delivery.ts` reads the frames `SignalingClock`
already listens to, and `MpEventLogService.checkSignaling` judges the attempt.

- It covers a join, a reload's rejoin, an accepted invite and a party the
  player created, since that one waits for ever in the same way. A room a
  teammate has been linked in is never judged.
- It is not judged while the page is hidden, when a browser throttles the
  announcements. The wait starts again when the page is shown.
- The notice goes the moment a relay delivers, and a join then gets its full
  30 s to find somebody.
- Play Together shows it with Retry. With that dialog closed the rejoin
  banner shows it, with Try again and Dismiss (keyboard, touch, and Y / X on
  a pad). A rejoin says it in its own line while it tries, and ends as
  `offline`, which keeps the code, instead of "no teammate answered".
- It replaces the old `no-relay` notice (no socket open at 30 s) and that
  notice's one automatic reopening: Trystero keeps one socket per relay for
  the page's life and announces again when it reconnects, so a new room would
  wait on the same sockets.

**The report.** `Party connection failed: no-signaling`, on the same path as
the other failures (§7.3): once per session, at most twice a day from one
device, and from every device rather than a sample
(`sentFromEveryDevice`), because the decision in §5 is made on its count. A
device that says it is offline is told, and not reported. Every join failure
now carries `relays_open`, `relays_delivered` and `relays_refused` (positions
in the pinned list, `1,3,6`) and `room_heard` (`peer`, `own` or `none`): no
URL, address, peer id or party code. The bug report carries the same facts as
the event log's `signaling` line, which is always among the entries it sends.

## §7 State on 2026-10-06 (#1579)

_Written 2026-10-06 for #1579, docs only. The server facts are as they stood
on 2026-10-04 (`records/audit/1406-ios-party.md` §5–§6), and were not re-read
for this section. Code lines are
pmd-online at `fa44aa44`, and Trystero's are `@trystero-p2p/core` 0.25.2's
`dist/`._

### §7.1 What is configured

| | State | Source |
|---|---|---|
| Relay | coturn 4.18 (`coturn/coturn:4.18.0`) on one EU server, which also runs other services. Reached at `turn.pmd-online.com`, a DNS-only record | audit §6; doc 52 §2.1–§2.2 |
| Listeners | UDP 3478 and TCP 3478. TURNS (5349, and 443 through `aux-server`) is merged but staged off with `tls.enabled: false` | audit §5; doc 52 §2.2 |
| Relay range | **49152–59151, live since 2026-10-07** (#1626). When this section was written, only 49152–50151 was open (1,000 ports, about **25 signed-in party clients at once**, §7.2 item 7) and `relayPorts.max: 50151` held coturn to that. The range was widened on 2026-10-07; coturn runs `max-port=59151`, and one port in the range is kept for the server's own use, so 9,999 ports are usable | audit §5–§6; doc 52 §2.2 |
| Quotas | `user-quota` 120, `total-quota` 9000. `max-bps` is 262,144 B/s per allocation and `bps-capacity` is 6,250,000 B/s for the server. Both are provisional, because relayed traffic has never been measured | audit §5–§6 |
| Credentials | `GET /api/pmd/turn-credentials` on api-time, bearer only. HMAC-SHA1 TURN REST credentials with a 3600 s TTL. The expiry is bucketed to TTL/4, so a re-fetch inside a bucket reuses the username, and the route allows 10 a minute per user. The client answers within 1.5 s and lets the fetch run on to 8 s. It refreshes at 75% of the TTL and retries every 60 s (`balance.config.ts:360-363`) | doc 52 §2.4; `turn-credentials.service.ts` |
| Client | `turnConfig: [turnServerOf(turn)]` beside the pinned `relayConfig`, under the default ICE policy (`party-session.service.ts:1027-1037`). A late or refreshed set goes in through `applyTurnCredentials` (`:490-492`) | doc 52 §2.4 |
| Acceptance checks | Checks A–D had no recorded results yet: A is the `turnutils_uclient` smoke, then the denied-private-peer and expiry checks, and D is TLS. Recording them is #1626 | audit §5–§6; doc 52 header |
| Production | **The owner's connection report on 2026-10-06 read `turn: ok` on a direct route.** api-time production therefore mints credentials, which answers the audit's open "200 or `503 turn_unconfigured`" question (§5). ICE chose a direct pair because one existed, as designed. No relayed pair has been seen in production yet | the owner's report, in #1579 |

### §7.2 The weak points

1. **Time to first peer is unmeasured in production.** The only numbers are
   from the lab. On one machine, the pinned relays pair in 0.26 s (§4).
   WebKit over a TURN-only relay pairs in 1.39–1.43 s (audit §3.3). A reload
   gets back to a link in 9.7 s (audit §3.5). `firstPeerAfterJoinMs` exists
   (§3), but it leaves a device only when a player copies or sends a report.
   Sentry hears only about failures (§7.3). So the join time and the share
   of relayed pairs have no production sample at all, and a failure count
   has no denominator. #1627 adds the telemetry, and #1632 reads it.
2. **Guests have no relay.** `TurnCredentialsService` returns `signed-out`
   before it fetches (`turn-credentials.service.ts:111-112`), and the
   endpoint is bearer-only by design (doc 52 §2.4). Party play needs no
   sign-in. A guest's strict-NAT pair therefore gathers 0 relay candidates
   and fails exactly as it did before TURN. Every player in the #1406 e2e
   runs read `turn: signed-out` (audit §4). Opening TURN to guests means a
   `@Public()` route with a per-IP throttle. That is a product and cost call
   (doc 52 §6; audit §8), and it is #1633, which waits for #1632's numbers.
3. **TLS is off.** There are 0 TURNS listeners. A network that blocks UDP
   and TCP 3478 but allows 443 gets no relay, even for a signed-in player.
   The chart, the Secret name and the 443 aux listener are all merged. What
   is missing is the certificate (its Cloudflare DNS-01 token) and the
   switch. That is #1631, a maintainer's server step after #1626.
4. **Late credentials miss the 20-offer pool.** Trystero builds 20 pooled
   offers at warmup, using the config of that moment (`offer-pool.mjs:5`,
   `poolSize = 20`). A set that lands after the 1.5 s answer bound reaches
   `config.turnConfig` and the connected peers only
   (`party-session.service.ts:473-489`). Under a forced-relay diagnostic,
   4/4 joins failed whenever the late side's pooled offer was the one used
   (audit §3.4). Under the default policy this needs the far side to have no
   relay either (a guest, item 2), and that case is unmeasured (audit §8,
   E3). #1625 prefetches the credentials before the join, so the pool is
   built with a relay.
5. **No ICE restart.** Trystero closes a connection 5 s after it reads
   `disconnected` (`peer.mjs:4`, `disconnectedCloseDelayMs = 5e3`;
   `:185-189`), and nothing in the app calls `restartIce()`. A Wi-Fi to
   cellular hand-off or a NAT rebinding therefore loses the link. The party
   gets it back only by a fresh pairing inside the rejoin window
   (`partyRejoinWindowMs`, 45 s, `balance.config.ts:283`), never by
   renegotiating the same connection. The refreshed TURN set that
   `setConfiguration` installs for an ICE restart (doc 52 §2.4) has no
   restart to serve.
   _Update 2026-12-20 (the ticket §7.6.4 (c) filed; § Open items): built.
   A link whose ICE reads `disconnected` is restarted at once over the
   link itself (`peer-link-upkeep.ts`): the side that offered the
   connection offers, and the other side asks it to with `ice-ask`, so two
   restarts never cross. Neither page trickles, so the exchange cannot fit
   in Trystero's 5 s: while it runs, the one state handler Trystero
   installs is kept from the `disconnected` (every other listener hears it),
   for at most `partyIceDropRestartHoldMs` (8 s), and the answer gets
   `partyIceDropRestartTimeoutMs` (6 s). A truly dead link therefore closes
   up to 13 s after the drop instead of 5 s. A `failed` is never held. A
   link the restart cannot reach is re-paired over signaling after Trystero
   closes it, and that pairing may take a relay: `PartyRejoinService`
   confirms the room's TURN set (`TurnCredentialsService.ensureFresh`) on
   every lost link, since a page the browser froze in the background
   refreshes its set only after it thaws, which is when its links are
   re-paired. Telemetry for the next read: a link the restart held never
   becomes a drop, so it is reported on its own, `Party link held:
   ice-restart`, on the drops' sampling budget, with `down_ms` and
   `past_close` (down for 5 s or more, Trystero's close). Every drop
   report gains `restart` (`tried` or `none`) and `page` (`hidden` or
   `visible`), and `recovered` and `recover_ms` keep their meaning. So
   (c)'s rate compares like with like as (recovered `ice-*` drops + held
   links with `past_close:yes`) over (`ice-*` drops + held links with
   `past_close:yes`). A held link down less than 5 s is one the last read
   would never have seen. Not verified here: the `@network` rows need
   unprivileged user namespaces, which this agent's container refuses
   (`unshare -rUn`: "Operation not permitted"), so the link-drop row
   still has to go green in the nightly._
6. **Election waits on `onPeerLeave`.** The floor host is the lowest id
   among the peers on the floor (`floor-sync.service.ts:2460-2489`).
   `peersOnFloor()` reads `peers()` (`party-session.service.ts:2433-2437`),
   and a peer leaves that map only in `onPeerLeave` (`:1489`, deleted at
   `:1509-1510`). Stale presence (`partyPresenceStaleMs`, 10 s,
   `balance.config.ts:323`) only marks HP as last-known. A host whose link
   has died keeps the floor until Trystero gives up on it. That takes the
   5 s close in item 5, after however long ICE takes to call the link
   `disconnected`.
   _Update 2027-01-01: a link ICE never calls `disconnected` is bounded too.
   One over which nothing arrives for 15 to 20 s is closed by this side
   (`PartySessionService.letSilentPeerGo`, doc 10 §4), and counts as
   `stalled` in the drop telemetry, beside the sends that stall; the event
   log tells the two apart (`link-silent` or `send-stall` before the drop)._
7. **The hard-coded pool costs 40 allocations per client.** That is 20
   pooled offers × 2 TURN URLs, flat across party sizes 1, 2 and 4 (measured
   2026-09-30, audit §6). `poolSize` is a module constant, and Trystero
   exposes no option for it. The live 1,000 ports therefore hold about 25
   signed-in clients in party rooms at once, whatever `total-quota: 9000`
   says. A third URL (`turns:`, once TLS is on) makes it 60 per client,
   which is about 16 clients on the live range. The 10,000-port range
   #1626 opens holds about 166 (the chart assumes 150).
   _Update 2026-10-07: #1626 applied that range (doc 52 §2.2). Its 9,999
   usable ports hold about 249 clients at 40, or 166 at 60._
8. **One-shot upstream actions.** These are peer-to-host game messages,
   each sent once, with no sequence number, no ack and no resend. Doc 39
   covers this class. Each one is a bare `void x.send(...)` in
   `party-session.service.ts`:
   - `runStart` (`:1075`, `:1081`) and `missionReq` (`:1160`, `:1162`);
   - `stairsVote` and `stairsRdy` (`:1246-1249`);
   - `sparBets` (`:1271-1272`) and `homeSnap` (`:1401-1403`);
   - `emote` (`:1262-1263`) and `chat` (`:1410-1411`).

   A frame lost on a link that drops (item 5), or sent to a host that has
   already gone (item 6), is simply gone, and neither side notices. TURN
   does not change this. A data channel retransmits while its link lives,
   relayed or not, and loses what it held when the link closes.

The server steps are tickets, not weak points: #1626 (the full relay
range, and acceptance checks A–D, including credential expiry) and #1631 (TURN
over TLS). api-time's
`PMD_TURN_SECRET` and `PMD_TURN_URLS` are done: the owner's report read
`turn: ok` (§7.1).

### §7.3 What to measure from Sentry, and how

The only production signal sent without asking is the `party/connectivity`
warning (§3). It comes from `captureDegradation`
(`crash-report.service.ts:327-339`), with fingerprint `[where, message]`, so
each failure category is one issue: `Party connection failed: pairing`,
`password`, `join-error`, `unavailable`, `no-peer` or, since 2026-12-23,
`no-signaling` (§6). One device sends each category at
most once per session, within the cap of 20 distinct reports a session.
Since #1627 the same path carries the sampled info-level
`Party connection paired` and the `Party link dropped: <cause>` warnings
(§3), each once per session per message.

**How.** In the `pmd-online` project, search `where:party/connectivity`. In
Discover, put `count()` against `message`, `turn`, `relay_gathered`,
`local_types`, `sockets_open`, `intent`, `browser.name`, `os.name` and
`release`. Use only releases that carry the tags (`failureTags`, #1406's
ticket 1). No user is ever set, so count events, never users. `turn` is
the outcome of the page's latest credential fetch
(`mp-event-log.service.ts:480-484`), so a join served from the cache carries
the outcome of the fetch that filled it.

**How to read it:**

| Tags | Means | Cure |
|---|---|---|
| `sockets_open: 0` | Signaling never opened | §2, not TURN |
| `reason: no-signaling` | No relay delivered anything for the room (§6). `relays_open` names those that were open and silent, `relays_refused` those that turned our event away | The probe (§2), then the decision in §5 |
| `turn: signed-out` | A guest | None as deployed (item 2). This count is the size of the guest question |
| `turn: ok`, `relay_gathered: no` | Credentials present, but no relay candidate: 3478 blocked, or an allocation refused because the ports or quota ran out | TLS (item 3, #1631), or the relay range (item 7, #1626) |
| `turn: ok`, `relay_gathered: yes`, `pairing` | A relay was gathered and the pair still failed | Look at the far side, then the pool (item 4) |
| `turn: none` (no fetch had ended when the join failed) or `timeout` (no answer within 8 s) | Late or missing credentials | Item 4; run audit E3 |
| `turn: unconfigured` or `error` | api-time | The api-time env |

**What Sentry can answer since #1627.** A failure rate is
`count(Party connection failed: *)` against `count(Party connection paired) / 0.2`
(the paired event is sampled, the failures are not). That held until
2026-12-02, when the paired event became a breadcrumb (`9d3eda319`). Since
2026-12-21 paired links are counted again, in the daily summary rather
than as events, with a round-trip bucket and the time-zone continent
(`paired-outcomes.ts`); §7.6.2 and §7.6.3 say how to read them. `ttfp` gives the
production join time (item 1) and `route` the share of relayed pairs. A wrong
code or dead hosts read as `no-peer`. Link drops read by cause, with
`recovered` and, for a host, `migration_ms`. A drop and a paired event are
each sent once per session, so they count sessions that saw one, not drops.
`Party link degraded: rejoins` (three rejoins in five minutes) is the one
that says a player keeps being dropped. Since 2026-12-20 every device sends
it, at most twice a day (`sample_rate:1`); split it by `browser.name` first.
Breadcrumbs still carry only `{event, attempt}`. #1628 makes the
issue report's connectivity facts searchable tags, and adds intent-delivery
counts. #1632 reads two weeks of both into this section. Until then, the
two-phone matrix (audit §8, E2) is the only way to see a relayed pair work.

### §7.4 Why pmd-world does not carry dungeon parties

The world relay already reaches every signed-in player over 443, so it looks
like a fallback for a pair ICE cannot connect. It is the wrong one:

- **It has the same sign-in gate as TURN.** A world ticket needs a bearer
  (doc 50 §8, `:727`). "Guests have no account and so cannot enter. They
  keep P2P parties" (doc 50 `:740`). The players TURN cannot reach (item 2)
  are the ones pmd-world cannot reach either.
- **It is EU-only.** It runs as one replica in the EU (doc 50 §3.3). A
  US player is 90–150 ms each way, which doc 50 itself calls not fine for
  combat, and "one more reason dungeons stay P2P" (`:147-151`). TURN puts
  that detour only on the pairs that need it. A world relay would put it on
  every pair.
- **Its frames are 4 KB.** A bigger frame is dropped with a strike
  (`WORLD_MAX_FRAME_BYTES = 4096`, doc 50 §10.1, `:764`). The relay fans out
  only the `WORLD_ACTIONS` allow-list (presence, chat, emote, the two invite
  actions and rhythm; `WORLD_ACTIONS` in `@singularity/pmd-contracts`'
  `world.ts`). Floor sync, snapshots and combat
  outcomes are none of those. Carrying them would take chunking and a new
  allow-list on a server whose design is that it never simulates the game.
- **Doc 50 lists it as "Not planned".** "A party larger than 8: the party
  itself on a relay" (§15, `:941`).
- **TURN over TLS on 443 is the cheaper cure** for the case the world relay
  would fix: a network that allows only 443. It is merged and staged off
  (item 3), and turning it on is #1631. It needs a certificate and a values change, not a new transport.

### §7.5 Children of #1579

| Ticket | What | Weak point | After |
|---|---|---|---|
| #1624 | Bring doc 49 up to date: this section | — | — |
| #1625 | Prefetch TURN credentials before a party join, so the offer pool is built with a relay | 4 | — |
| #1626 | TURN relay: open the full 49152–59151 port range, and record acceptance checks A–D, including credential expiry. A maintainer's server step | 7 | — |
| #1627 | Connectivity outcome telemetry: sampled success, no-peer, time to first peer, link drops and host migration | 1 | — |
| #1628 | Issue report: intent-delivery counts and searchable connectivity tags | 1, 8 | — |
| #1629 | Co-op: a quiet sync chip while intents are unacknowledged, and a notice when delivery gives up (doc 39 §2.12) | 8 | — |
| #1630 | Run the signaling-relay probe weekly in CI, and fail when the pinned list rots (§2) | — | — |
| #1631 | TURN over TLS (phase B): TURNS on 5349 and 443. A maintainer's server step | 3 | #1626 |
| #1632 | Read two weeks of connectivity telemetry from Sentry into this section, and decide the next relay steps | 1 | #1627 |
| #1633 | Guest TURN: relay credentials for signed-out players | 2 | #1632 |

**Known weak points that waited for #1632's data**, decided by the
2026-12-19 read (§7.6.4):

- an ICE restart before Trystero's 5 s close (item 5). (c) failed its bar,
  so the ICE-restart / re-pair ticket is proposed (§8 Open items). _Update
  2026-12-19: #2162 restarts ICE once on a relayed link
  (`peer-link-upkeep.ts`), and #5342 keeps that link's TURN transport across
  the restart, so the Co-op hint's TCP or TLS relay line still fires after
  it._ Neither covers a direct link, where most of the drops that never came
  back were;
- the floor election dropping a host whose presence is stale, rather than
  waiting for `onPeerLeave` (item 6). Q5 kept it under its bar: no ticket;
- the 20-offer pool (item 7). It is hard-coded in Trystero 0.25.2, so
  changing it needs an upstream change. (d) found no late credentials at
  all: no ticket.

### §7.6 #1632: the read, set up before the window closes

_Written 2026-10-19 by #1632's first pass. **No Sentry numbers are in this
section yet, by design.** The window is fourteen full production days, and
it is not over until 2026-10-21. This pass checked the preconditions, wrote
each query down, and fixed every threshold in advance, so that seeing the
data cannot move the bar. The collection pass fills in the empty cells in
§7.6.3 and the answers in §7.6.4, and nothing else._

_Collected 2026-12-19, for 2026-12-05 to 2026-12-18 (§7.6.3 says why not the
October window, and what changed in the instrumentation since). The bars in
§7.6.4 were applied as written._

#### §7.6.1 Preconditions, checked 2026-10-19

| | State | How it was checked |
|---|---|---|
| Tunnel | **Live.** An empty `POST https://pmd-online.com/api/pmd/issues` answered `400 issue_envelope_malformed` ("the envelope header is not JSON with a Sentry dsn"), while `POST /api/pmd/nonexistent-route-probe` answered Express's `404 Cannot POST`. The route exists and checks the envelope, so a real send reaches Sentry instead of reading `blocked` (doc 51 §6) | `curl`, 2026-10-19 10:13 UTC. The tunnel is api-time #246, merged 2026-10-06 |
| Telemetry in prod | #1627 (`46b933d4`), #1628 (`d31ebbf0`) and #1625's prefetch (`d904b00c`) first ship together in release tag `2026.10.07+f26b16e`. Every release tag from `2026.10.07+…` on carries all three | `git tag --contains` on each commit |
| Window | Releases `2026.10.07+*` and later, events dated **2026-10-07 to 2026-10-21**. Collect on or after 2026-10-21 | the brief's date hold |
| Sentry access | Read-only, per the brief. This pass did not use it, since the window is open | — |

#### §7.6.2 What the instrumentation can and cannot say

- **Every count is sessions, not attempts.** Each message goes once per
  session (§7.3). A failure count and a paired count therefore both count
  sessions that saw one.
- **Paired is sampled at 0.2** (`BALANCE.connectivityOutcomeSampleRate`).
  Sessions that paired ≈ `count(Party connection paired) / 0.2`. Failures and
  drops are not sampled. (Both changed in December: paired is a breadcrumb
  and the route failures and drops are sampled at 0.1, §7.6.3.)
- **Paired links are counted again since 2026-12-21**, in the daily
  summary (`where:crash-report/foreign`, `extra.paired`), not as events.
  Each join attempt's first link is counted once, per device and UTC day,
  under `route|account|rtt|region` (`paired-outcomes.ts`,
  `MpEventLogService.settlePairedOutcome`). The count is taken once three
  game pings have answered (`BALANCE.pairedOutcomeRttSamples`), or 30 s
  after the pairing (`pairedOutcomeWaitMs`), or earlier if the link, the
  party or the page ends first. So a link that drops at once is counted
  too: nothing about the link decides whether it is counted. The day's
  failures are counted in the same summary (`extra.network`), so the two
  come from the same devices' days and divide with no scaling. The summary
  is sampled per device-day (`sample_rate`, 0.2), and the draw ignores what
  the day holds. Multiply by `1 / sample_rate` only for an absolute count.
  The paired breadcrumb is unchanged. The Sentry budget (owner,
  2026-12-03) is untouched by any new event type. The one added cost is a
  day that only paired, which now sends the summary it used to skip: at
  most one event per device-day, at 0.2. That is fewer than the paired
  event sent before 2026-12-02, which was one per session at 0.2.
- **The counts carry the coarse region and an RTT bucket; no event does.**
  `region` is the continent of the browser's resolved time zone (`na`, `sa`,
  `eu`, `af`, `as`, `oc`, `other`, `unknown`), the same zone the SDK already
  sends whole as `contexts.culture.timezone`. It is the counting device's
  own zone, never the far side's: a pair is counted from both ends, each
  under its own zone. `rtt` is the median of the link's first three game
  pings, bucketed `<50ms`, `50-100ms`, `100-200ms`, `200-300ms`,
  `300-500ms`, `>500ms`, or `none` when no ping answered. That is the same
  data-channel round trip as the link-health reports' `medianMs`. 200 ms is
  a bucket edge because it is (b)'s bar. No IP, city or precise location is
  read.
- **There is no region on any event** (but the browser's time zone is,
  §7.6.3). The tunnel forwards the body only:
  "no client IP, cookie, `Authorization` or forwarding header is sent on"
  (`issue-tunnel.service.ts:38-41` in api-time). The SDK runs with
  `sendDefaultPii: false` (`crash-report.service.ts:167`). So Sentry's geo
  fields name the tunnel host for every event, and NA cannot be told from
  EU.
- **There is no RTT tag** (the paired counts above carry a bucket).
  `Party connection paired` carries `ttfp` and
  `route` (`mp-event-log.service.ts:304-324`), and no round trip. The only
  production RTT is in an issue report's `issue-summary.json` attachment,
  `links[].medianMs` beside `links[].route` (`issue-report.ts:97-106`). It
  is read one report at a time, and only from players who chose to send one.
- `turn` on an outcome is the page's latest credential fetch (§7.3), so a
  join served from the cache carries the outcome of the fetch that filled it.

#### §7.6.3 The queries (fill in on or after 2026-10-21)

All in the `pmd-online` project, Discover, `event.type:default` (the
connectivity events are messages), with release `2026.10.07+*` or later and
the window above unless a row says otherwise. Every column is an enum or a
bucket. Count events, never users, because no user is set.

**Collected 2026-12-19, for 2026-12-05 00:00 to 2026-12-19 00:00 UTC**
(fourteen full days, `environment:production`, releases
`2026.12.04+2589b43` to `2026.12.18+8d6212f`), through the Sentry events
API with the operator's read token. The October window above was never
collected, and it is past Sentry's retention now: the oldest event the
project still holds is from 2026-11-18. Three changes since this section
was written decide how the counts read:

- **`Party connection paired` is no longer an event.** Since `9d3eda319`
  (2026-12-02, first in `2026.12.03+…`) it is a breadcrumb only. The window
  holds 0 of them, so Q2 and Q3 have nothing to count, and every answer
  below that needed a success count says what it used instead.
- **`pairing`, `no-peer` and every link drop are sampled now.** Since
  `6a444f5f6` (2026-12-03, the Sentry budget), an expected-network kind is
  sent on 10 % of device-days (`sample_rate:0.1` on the event), at most
  once per kind per session. `join-error` and `unavailable` are not on that
  list and are not sampled. Every occurrence is still counted in
  the device's daily summary (`where:crash-report/foreign`, "counted N
  expected-network degradations", itself sent for 20 % of device-days).
  The 156 summaries in the window count 41 `pairing`, 40 `no-peer`, 94
  `ice-disconnected`, 53 `ice-failed` and 42 `stalled`, so about five
  times that many occurred.
- **Guests get TURN since 2026-12-06** (owner decision, doc 52 §2.4, fleet
  ticket #5847, `72fa6b530`, first in `2026.12.08+…`). From that release on
  the `account` tag says signed-in or signed-out, and `turn:signed-out`
  means only a server that refused a guest. Before it, `turn:signed-out` is
  the guest.

Two sources were added to the table's own. The browser's time zone is on
every event (`contexts.culture.timezone`, sent by the SDK), which is a
coarse region. The link-health reports (`where:party/link-health`, 238 in
the window) carry the issue report's whole summary in `extra.summary`,
`links[].medianMs` and `route` included.

| # | Query | Columns, `count()` against | Result |
|---|---|---|---|
| Q1 | `where:party/connectivity message:"Party connection failed:*"` | `message`, `turn`, `relay_gathered`, `sockets_open`, `local_types`, `intent`, `browser.name`, `os.name` | **141 failures**: `join-error` 95 (unsampled; 93 with a relay gathered, so not a route failure), `pairing` 27, `no-peer` 18, `unavailable` 1. Of the 45 `pairing` + `no-peer`: `sockets_open:1+` 44 (one `pairing` at 0); `turn:ok` 43, `turn:signed-out` 2 (both before `2026.12.08`, so guests); `account` signed-in 23, signed-out 1, untagged 21 (releases before `2026.12.08`). `relay_gathered:yes` on 24 of 27 `pairing`, and on none of the 18 `no-peer`, 17 of which gathered no candidate at all (`local_types:none`). `intent`: `pairing` join 19, create 8; `no-peer` join 18. `pairing` by browser: Firefox 15 (Windows 12, Linux 3), Chrome 5, Opera 3, Edge 2, Chrome Mobile 1, Mobile Safari 1 |
| Q2 | `where:party/connectivity message:"Party connection paired"` | `turn`, `relay_gathered`, `local_types`, `route`, `ttfp`, `browser.name`, `os.name` | **0 events.** The paired outcome is a breadcrumb since `9d3eda319` (2026-12-02), so this window holds none to count |
| Q3 | Q1 and Q2 together, `message` only: paired ÷ 0.2 vs each failure category | `message` | **Not computable**: no paired count (Q2). The failures alone, scaled by `sample_rate`: about 270 `pairing` and 180 `no-peer` session-kinds, and the daily summaries about 205 and 200 occurrences |
| Q4 | `where:party/connectivity message:"Party link dropped:*"` | `message` (the cause), `route`, `recovered`, `recover_ms`, `was_host` | **80 drops**, all `sample_rate:0.1`: `ice-disconnected` 50, `stalled` 17, `ice-failed` 13. Recovered: `ice-disconnected` 33 of 50, `ice-failed` 13 of 13, `stalled` 17 of 17. `recover_ms` of the 46 recovered `ice-*`: `<1s` 1, `1-3s` 13, `3-10s` 18, `10-30s` 13, `>30s` 1. Route of the 63 `ice-*`: `direct-nat` 31 (10 not recovered), `relayed` 22 (4), `unknown` 6 (0), `direct-lan` 4 (3). Every `stalled` drop was `relayed`. `was_host:yes` on 10 |
| Q5 | Q4 with `was_host:yes` | `migration_ms`, `message` | **10 host drops** (8 `ice-disconnected`, 1 `ice-failed`, 1 `stalled`): `migration_ms` `<1s` 6, `1-3s` 1, `3-10s` 1, `none` 2 (one `ice-disconnected`, one `stalled`) |
| Q6 | `where:party/connectivity turn:timeout` and `turn:none`, split by `message` and `relay_gathered`. Run it twice: once for this window, and once for releases `2026.10.04+*` to `2026.10.06+*` (before the prefetch; failures only, since the `turn` tag dates from #602 and paired from #1627) | `message`, `turn`, `relay_gathered`, `release` | **0 events** with `turn:timeout` or `turn:none` in this window, and 0 in everything the project still holds (from 2026-11-18). Every connectivity event in the window has `turn:ok` (213) or `turn:signed-out` (8). The before-prefetch run (`2026.10.04+*` to `2026.10.06+*`) is past retention and cannot be read |
| Q7 | User Feedback (issue reports), same window | `route.worst`, `intent.giveups`, `turn`, `relay_gathered`, `party.size` | **211 reports** (the `issuePlatform` dataset, title `User Feedback*`). 63 had a live party link: `route.worst` `direct-nat` 44, `relayed` 16, `direct-lan` 3 (and 1 `unknown`; the rest `none`, solo). `intent.giveups:1-2` on 2, `0` or `none` on the rest. Time zones of the 16 relayed: Europe 11, North America 4, Asia 1 |
| Q8 | Q7 rows with `route.worst:relayed`: open each one's `issue-summary.json` and list `links[].medianMs` where `route` is `relayed` | — (read by hand) | **Not read.** 9 of the 16 relayed reports carry the two attachments, and the read token gets `403` on every download (attachments need a token with attachment access). In their place, the link-health reports' summaries (same `links[]` shape, but sent only when a link went bad, so slower than a typical link): 65 relayed links. Median relayed `medianMs` by the reporter's time zone: North America 315 ms over 24 links (23 reports, lowest 229), Europe 117 ms over 22, South America 438 ms over 10, Asia 398 ms over 7. Their `direct-nat` links: North America 74 ms (137), Europe 46 ms (97) |

**Paired counts, from 2026-12-21's build on.** These are the queries for
the next read, for the counted paired outcome (§7.6.2). They replace Q2
and Q3, and answer (b) without the biased sources. Use releases that carry
`paired-outcomes.ts` (`git tag --contains` on the commit that added it).
Select by the event's `day` tag, never its timestamp: a summary goes out
on the device's first record of a LATER day, so it lands a day or more
after the day it counts, and a device that records nothing afterwards
never sends its last day.

| # | Query | Read |
|---|---|---|
| P1 | `where:crash-report/foreign`, `day` in the window, every event's `extra.paired` | Sum each `route\|account\|rtt\|region` key over the events. That is Q2: links paired, by route, account, RTT bucket and continent, in the sample. `× 1 / sample_rate` (5) estimates all of them |
| P2 | The same events' `extra.network` | Q3, with no scaling: `party-failed:pairing ÷ (party-failed:pairing + Σ paired)`, and the same with `no-peer` (which also counts wrong codes and empty rooms). Both sides come from the same devices' days. Split by `account` for (a)'s signed-out rate against signed-in |
| P3 | P1, `route` | The relayed share: `Σ relayed ÷ Σ all`, overall and per `region`. (b)'s first bar (5 %) |
| P4 | P1, `route:relayed`, per `region`, by `rtt` | (b)'s second bar. The median relayed RTT is 200 ms or more exactly when `<50ms` + `50-100ms` + `100-200ms` hold under half of the region's relayed links that have a bucket (`none` set aside). Report the cumulative shares, and the count of links |

#### §7.6.4 The four questions, with the bar set in advance

Below 10 events in the relevant denominator, an answer is **"too few to
tell"**: no ticket is filed and the question carries to the next read. A
ticket filed on fewer would be a guess.

**(a) What share of failures are guests?** Denominator: the
`pairing` and `no-peer` failures with `sockets_open:1+` from Q1. `password`
and `join-error` are not route failures, and `sockets_open:0` is signaling
(§7.3's first row), so neither is TURN-shaped. `no-peer` also counts wrong
codes and empty rooms, so `pairing` alone is reported beside it as the
lower bound. Numerator: those with `turn:signed-out`.
- **≥ 20 % signed-out** (on either count): meaningful. #1633 (guest TURN)
  proceeds as written.
- **5–20 %**: #1633 proceeds only if signed-out also fails at a higher rate
  than signed-in. That is Q1's signed-out share against Q2's signed-out share
  of paired sessions.
- **< 5 %**: #1633 waits for another window.
- _Answer (2026-12-19):_ **6.8 % on the wider count, 3.8 % on `pairing`
  alone: the 5–20 % band, and moot.** Of the 44 `pairing` + `no-peer`
  failures with `sockets_open:1+`, 3 were guests (2 `turn:signed-out` from
  before `2026.12.08`, 1 `account:signed-out` after it); of the 26
  `pairing`, 1. The band asks for the signed-out share of paired sessions,
  and there is no paired count any more (Q2), so the comparison cannot be
  made. It does not need to be: the owner gave guests TURN on 2026-12-06
  (#5847, doc 52 §2.4), which is #1633's work, so #1633 is superseded by
  #5847 and nothing is filed. The one guest failure since then had
  `turn:ok`, a guest set in hand.

**(b) Do relayed NA pairs justify a second, NA TURN box?** As instrumented,
**Sentry cannot answer this.** There is no region on any event and no RTT on
the paired event (§7.6.2). What can be read:
- the relayed share of paired sessions (Q2 `route:relayed`). **Below 5 %,
  the answer is no**, whatever the RTT. A second box serves too few pairs to
  pay for, and the measurement gap does not matter yet;
- at 5 % or more, Q8's relayed `medianMs` values. The bar for an owner-gated
  NA-box ticket is a **median relayed RTT of 200 ms or more** across at
  least 10 reports. That is above an EU–EU relayed pair through the EU relay
  and below an NA–NA pair hair-pinned through it (two transatlantic legs
  each way). Without a region these values can only bound the question.
  So at ≥ 5 % the next step is a telemetry ticket first (a coarse region
  and an RTT bucket on `Party connection paired`), and the box decision
  waits for that read. The box itself costs money, so it would be a new
  owner-gated ticket and is never built under #1632.
- _Answer (2026-12-19):_ **The relayed share is well over 5 %, and the
  box decision now waits on the telemetry ticket, as set.** Q2's share
  cannot be read (no paired events), so it was bounded from what the
  window has, each a sample of links somebody had trouble with: 16 of the
  63 player reports with a live link had a relayed one (25 %), 65 of the
  350 routed links in the link-health summaries were relayed (19 %), and
  22 of the 63 `ice-*` drops. Q8 itself could not be read (attachments,
  `403`). Its stand-in, the link-health summaries, puts the median relayed
  link from a North American time zone at **315 ms over 24 links** (lowest
  229 ms), against 117 ms from Europe. That is over the 200 ms bar on more
  than 10, but from the wrong source: links reported because they went
  bad, and the reporter's zone only, not the far side's. So the step set
  in advance holds: the telemetry ticket (§ Open items) gives an unbiased
  relayed share and RTT, by the time zone the SDK already sends, inside
  the Sentry budget. A second box costs money, so it is the owner's
  decision on that read, and nothing is filed for it here.
- _Update 2026-12-21:_ the telemetry ticket is built: paired links are
  counted in the daily summary with route, account, an RTT bucket and the
  time-zone continent (§7.6.2; queries P1–P4 in §7.6.3). The next read
  applies this question's bars to P3 and P4. Below 5 % relayed, the answer
  is no. At 5 % or more, it reads P4 for `region:na`: with at least 10
  relayed links that have a bucket, and under half of them below
  `200-300ms`, the 200 ms bar is met. The NA box is still the owner's
  decision on that read.

**(c) Do drops recover within the window?** Denominator: the
`ice-disconnected` and `ice-failed` drops in Q4. A `graceful` drop is a
player leaving, and `unknown` is reported but not counted. The window is
`partyRejoinWindowMs`, 45 s.
- **≥ 80 % `recovered:yes`, with `recover_ms:>30s` at most 20 % of those**:
  re-pairing inside the rejoin window is enough. No ticket.
- **Otherwise**: file the ICE-restart / re-pair ticket (§7.2 item 5, the
  first unticketed weak point in §7.5). Q5 says whether the floor-election
  item 6 rides along: if `migration_ms` is `10-30s`, `>30s` or `none` in
  more than 20 % of host drops, it gets its own ticket.
- _Answer (2026-12-19):_ **No. 73 % recovered, under the 80 % bar: the
  ICE-restart / re-pair ticket is filed** (§ Open items). Of the 63
  `ice-disconnected` and `ice-failed` drops, 46 had `recovered:yes`, and
  only 1 of those took `>30s`, so what fails is the drop that never comes
  back, not a slow return. The ones that did not come back were mostly on
  direct routes: `direct-nat` 10 of 31 and `direct-lan` 3 of 4, against
  `relayed` 4 of 22. Item 6 does not ride along: 2 of the 10 host drops
  (20 %, not more) had `migration_ms` `10-30s`, `>30s` or `none`, both
  `none`, so the floor election gets no ticket of its own. Ten is the
  floor of what counts, so the next read checks it again. The 17 `stalled`
  drops (a cause added after this bar was set) all recovered.

**(d) Does the late-credential `turn: timeout` still occur after the
prefetch?** From Q6.
- **Still occurs** if, in this window, `turn:timeout` or `turn:none` with
  `relay_gathered:no` appears on **3 or more failures, or 2 % or more of
  failures**. Then file a ticket to rebuild or top up the offer pool when
  late credentials land (§7.2 item 4; audit §8, E3 is its repro).
- Under that bar it is **gone in practice**. No ticket, and the before-window
  count from Q6 is recorded beside it as the evidence that the prefetch
  is what moved it.
- _Answer (2026-12-19):_ **Gone in practice. No ticket.** No failure in
  the window carries `turn:timeout` or `turn:none` (0 of 141), nor does any
  connectivity event the project still holds, back to 2026-11-18. That
  is not only the sampling: the 95 `join-error` failures are not sampled
  and carry the page's latest credential fetch too, and all of them
  read `turn:ok`. The before-prefetch count is past Sentry's retention, so
  it cannot be recorded beside this one as the bar asked. The 20-offer
  pool (item 7) stays as it is.

## §8 Open items

The state of §7.5's children on 2026-12-20, and what is still undone. Doc 52
carries the relay's own deployment record. The two tickets the 2026-12-19
read (§7.6) calls for were proposed by that pass, which had no `fleet`
login; the board numbers them, and the number replaces the `none` here.

- #1624 done: §7 brought this doc up to date.
- #1625 #1627 #1628 done: the credential prefetch, the outcome telemetry
  and the searchable report tags, all in release `2026.10.07+f26b16e` and
  later (§7.6.1).
- #1626 done: the relay's full 49152–59151 range is live, and acceptance
  checks A–C passed on 2026-10-07 (doc 52 header and §2.2); check D is TLS,
  which goes with #1631.
- #1629 done: the co-op sync chip and give-up line landed on 2026-10-07
  (doc 39 §2.12).
- #1630 done: the signaling-relay probe runs weekly in CI
  (`probe-signaling-relays.yml`, §6 item 4).
- #1631 TURN over TLS (phase B): TURNS on 5349 and 443 is merged and staged
  off; it needs the certificate and the switch, a maintainer's server step
  (§7.2 item 3; doc 52 §2.2 and §7 still read it off on 2026-12-02).
- #1632 done: its first pass (2026-10-19) checked the preconditions, wrote
  queries Q1–Q8 and fixed the bars for questions (a)–(d) in advance; the
  collection pass job 10667 proposed was run on 2026-12-19 over 2026-12-05
  to 2026-12-18, with dated counts in §7.6.3 and an answer to each of
  (a)–(d) in §7.6.4.
- #1633 superseded by #5847: guests get TURN since 2026-12-06 (owner
  decision; api-time's `@Public()` route and the client, doc 52 §2.4),
  built without waiting for #1632's numbers. §7.6.4 (a) is therefore moot.
- none (proposed 2026-12-19; built 2026-12-20 by fleet job 10834, and the
  board's number for that ticket replaces this `none`): **ICE restart /
  re-pair a dropped party link inside the rejoin window**, before
  Trystero's 5 s close on `disconnected` (§7.2 item 5 and its update; doc
  52 §7 added a restart over the link for relayed and silent links, not
  this one, and #2162 and #5342 keep a relayed link's restart on its TURN
  transport). (c): 46 of 63 `ice-*` drops recovered, 73 % against an 80 %
  bar. Left to check: the `@network` link-drop row in the nightly, and the
  next read's comparison as §7.2 item 5 sets it out.
- none ((c) found 2 of 10 host drops slow or unmigrated, not above its
  20 % bar, so no ticket; the next read checks it again) The floor election
  that drops a host on stale presence instead of waiting for
  `onPeerLeave` (§7.2 item 6).
- none (built 2026-12-21 by fleet job 11003, and the board's number for
  that ticket replaces this `none`): **Count paired outcomes again, with
  route, an RTT bucket and the time-zone region, inside the Sentry
  budget** ((b), and Q2 and Q3 for the next read). Paired links are counted
  in the daily summary, `extra.paired`, with no event of their own
  (§7.6.2, queries P1–P4 in §7.6.3). Left: the next read applies (b)'s bars
  to P3 and P4. The NA-box decision is the owner's, on that read.
- none (upstream Trystero, which exposes no option for it) The 20-offer
  pool's 40 relay allocations per client (§7.2 item 7, §7.5).
- none ((d) answered "gone in practice" on 2026-12-19, 0 of 141 failures,
  so no ticket) Rebuilding or topping up the offer pool when late
  credentials land (§7.2 item 4).
- none (proposed 2026-12-23 with the `no-signaling` work; the board numbers
  it): **the relays' facts as a field of their own in the bug report's
  contract.** `BugReportConnectionSchema` (pmd-contracts) is strict, so
  api-time has to take the field before the game sends it. Until then the
  report carries them as the `signaling` event-log line (§6).
- none (a gap left on purpose: that wait ends by itself after 45 s) A link
  lost in play holds the room it is in (`PartyRejoinService.linkLost`), and
  that room's signaling is not judged again, so relays that died since the
  join still read as "no teammate answered" there.
