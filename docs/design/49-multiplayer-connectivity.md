# 49 — Multiplayer connectivity: signaling, ICE routes and owned infrastructure

_Provenance: written by a fleet job on 2026-09-25 as a **measured proposal**.
The relay pin in §2 shipped with it, because it only replaces a proven-dead
default. Everything under §5 and §6 is a recommendation that needs an owner
decision. Nothing in production infra was changed, since singularity-infra
belongs to another lane._

This doc builds on doc 10's "Signaling, ICE and region latency" section, which
proposed a measurement matrix and had no numbers yet. The work that came
before it (PR 383/386/389: reconnect, ordered intents, collision) made a bad
link easier to survive. It did not ask what the link rides on.

## §1 The question, answered

> Do Trystero and free servers make multiplayer slow? Would the Hetzner EU/NA
> hosts help?

A party connection has three legs, and each fails in its own way:

| Leg | What carries it today | Affects | Owned infra would help by |
|---|---|---|---|
| **Signaling** (finding the room, swapping SDP) | Public Nostr relays over WebSocket | How long **joining** takes, and whether it works | Removing the dependence on volunteers (§5 A/B) |
| **ICE route**, direct | Browser to browser. STUN (Google, Cloudflare) only discovers the address | Latency **during play**, fixed by geography | Nothing. No server sits on this path |
| **ICE route**, relayed | Nothing. **No TURN is configured**, so these pairs do not connect at all | Whether strict-NAT players can play | Adding TURN (§5 C/D) |

So the free servers were **not** making play laggy. After `onPeerJoin`,
no game message touches a relay. They **were** making joining slow and
fragile. Four of the five relays the app used could not carry a signaling
event, so every pairing went through one volunteer relay (§2). That part is
fixed in this change.

Hosting in the EU does not make an NA player faster. A direct NA-to-NA link
never touches our hosts. A relay's region changes only the few round trips
of the join. A TURN server's region matters only for pairs that need TURN,
and for those an EU TURN would *add* a transatlantic detour to an NA-to-NA
pair (§5).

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
[`../audit/2026-09-25-signaling-probe.json`](../audit/2026-09-25-signaling-probe.json).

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

**The fix** (`shared/config/signaling.config.ts`): pass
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

**Re-probe, 2026-09-30** (doc 52 §3.2 cause 5, ticket 10). Five trials per
relay, from a US fleet box, pinned list and `--all`. Raw output, the pinned
relays' NIP-11 `software` and a connect-probe run are in
[`../audit/2026-09-30-signaling-probe.json`](../audit/2026-09-30-signaling-probe.json).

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
`RTCPeerConnection.getStats()` by `shared/lib/multiplayer/connection-diagnostics.ts`:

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

**Not wired to a surface yet** (out of this change's scope, see §6):
the method exists and is unit-tested, but nothing calls it outside specs.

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

The existing hosts (guidelines/platform/orchestration-plan-2026-09.md §1.1):
`tahatime-prod` is a Hetzner **Ashburn** cpx11 (2 vCPU / 1.9 GB, about 63%
used) behind **Cloudflare Tunnel**. Its planned firewall is "SSH from you,
nothing public". There is no EU pmd host today. Brobot's k3s is planned in
an EU location.

| Option | Fixes | Cost | Upkeep / constraints |
|---|---|---|---|
| **A. Keep public relays, pinned + probed** (shipped) | Signaling reliability, mostly | 0 | Re-probe when joins degrade. Still volunteers with no SLA |
| **B. Own a Nostr relay (strfry) and add it to the pinned list** | Guarantees one relay we control. Keeps the public ones as fallback, with no client protocol change | About 50-100 MB RAM. Signaling traffic is KBs per join | A WebSocket fits behind the existing Cloudflare Tunnel, so no new public port. Needs a write policy (accept only ephemeral kinds 20000-29999, rate limit) or it becomes a public relay. Sharing the 63%-used prod box is the risk; a separate €4-6 EU box, or the k3s cluster once it exists, avoids that. Region barely matters: about 1 RTT per signaling message |
| **B'. Own WebSocket signaling (Trystero's non-Nostr strategy, or custom)** | Same as B, fewer moving parts | Similar | A **client protocol change**: old builds cannot reach it, so it would need a dual-strategy transition. Not worth it over B |
| **C. Cloudflare Realtime TURN** | Strict-NAT pairs that fail today | $0.05 per GB relayed (Cloudflare docs). Only relayed pairs cost. A 4-player run's data channel is on the order of KB/s, so real cost is cents | Short-lived credentials need a **backend call** (api-time mints `iceServers` with a TTL; the API token never reaches the client). Anycast picks the nearest PoP, so region is solved. TLS on 443 gets through strict firewalls |
| **D. coturn on Hetzner, per region** | Same as C | One small box per region. US traffic allowance is 1 TB vs 20 TB in the EU, about €1/TB over (secondary sources, check hetzner.com before ordering) | Needs **public UDP/TCP ports**, which Cloudflare Tunnel cannot carry. That conflicts with the "nothing public" firewall. Needs an NA box for NA pairs (an EU TURN adds a transatlantic detour to an NA-to-NA relayed pair), TURN REST secrets rotated through api-time, and abuse monitoring. The most upkeep of any option |

What STUN already gives: the four configured STUN servers are only asked
for an address, never relay traffic, and are fine as they are.

## §6 Recommendation and follow-ups

1. **Done here:** pin the relays (§2), a reproducible probe
   (`probe:signaling`, `probe-party-connect.mjs`), and the sanitized
   diagnostics model and method (§3).
2. **Measure before buying TURN.** Wire `connectionDiagnostics()` to
   something a real player can trigger and send us. Then run doc 10's
   matrix (NA-NA, EU-EU, NA-EU; 50 cold joins each) and count
   `route: unknown` joins that never paired, which is the TURN-shaped
   failure. **Owner decision needed:** where the hook lives. Candidates:
   `__pmdTestApi.partyDiagnostics` (a one-liner in `test-api.service.ts`,
   outside this change's file lease, reachable only behind `?debug`), or a
   "copy connection report" row on the #819 party status screen (a UI
   change, with i18n).
3. **If more than a few percent of joins fail on route:** option **C**
   (Cloudflare TURN via an api-time credentials endpoint) before D. It is
   pay-per-GB, needs no public ports and no region choice, and costs cents
   at this traffic. Pass it through `turnConfig`, which keeps Trystero's
   STUN, and never force relay-only.
4. **If public relays keep rotting:** option **B**, one strfry with an
   ephemeral-only write policy, placed behind the tunnel on the k3s cluster
   rather than on the prod cpx11. Add it to `PARTY_SIGNALING_RELAYS`
   alongside the public ones, never instead of them.
5. **For #819:** the status screen's `unavailable` state reads
   `signalingUnavailable`, which today is set only when `joinRoom` throws.
   Do not derive it from "relay sockets open", because §4 shows sockets can
   be open and useless. A useful signal is "no peer within
   `partyRejoinPeerWaitMs` while the room is expected to be occupied". Show
   `route` as Direct/Relayed once TURN exists.
6. **Trystero upgrade:** 0.25.4 is now safe for relay selection, since the
   list is ours. Its STUN defaults and `getRelays` are byte-identical to
   0.25.2.
