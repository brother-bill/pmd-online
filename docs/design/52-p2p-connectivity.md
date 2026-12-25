# 52 — P2P connectivity: iPhones that cannot pair, a TURN server in the EU, and a reload that loses the party

_Provenance: written 2026-09-30 by the planning run of ticket #1230, from the
owner's report of the same day, as a plan, before any code had changed. Every
cause below was read in the code at `0338252b`. Line numbers drift, so a
child re-reads its lines before building on them. The api-time source and
the deployment configuration could not be read from the planning worktree.
What this doc says about them comes from the platform's own documentation
and docs 49/50, and the children that touch them re-read the real files
first._

_**Status, 2026-10-07: phase A accepted (ticket #1626).** Tickets 1 and
5–10 have landed; the accepted PMD main is `b84b0c41593ca76f94760d7335ccf273d24b2526`.
The relay's full port range is open and acceptance checks A–C passed, with
TLS still off. §2.2–§2.4 record that acceptance. Phase B (TLS) is held for
a separate maintainer step. The deployment steps and their evidence are
kept with the deployment, not in this design._

> **Owner report (2026-09-30):** "on two iphones on safari, I wasn't able to
> connect to each other in a party for some reason. Also the reconnect logic
> can be buggy sometimes when reloading the page. it doesn't find the room
> even though the other player was still in it. not sure if its related to
> this. but its not sending me back to the dungeon i was in when
> reconnecting either, it worked once though. would a custom turn server help
> us at all here? [it could run on a server we already have in the EU.]
> We don't need to worry about supporting older clients."

This doc builds on doc 49, which measured signaling and recommended
"measure before buying TURN". The owner has now picked the TURN host (a server
the project already runs in the EU), so this is doc 49 §5 option D, placed in the EU only, with the credential
scheme doc 49 describes for option C.

## §0 In one screen

| # | Symptom | Most likely cause | Fix | Tickets |
|---|---|---|---|---|
| 1 | Two iPhones on Safari never pair | **No relay candidate exists.** `joinRoom` gets no `turnConfig` or `rtcConfig` (`party-session.service.ts:893-896`), so ICE has host (mDNS-obscured on Safari) and STUN srflx candidates only. Cellular carriers put phones behind symmetric CGNAT, where srflx pairs cannot connect. Two phones on one Wi-Fi need either mDNS host resolution or NAT hairpinning, and many home routers and guest networks do neither. iOS also suspends a backgrounded Safari tab, which kills its signaling sockets while the player is in Messages sharing the code | TURN relay candidates (UDP 3478, TCP 3478, later TLS), with short-lived credentials | 1–5 |
| 2 | Reload does not find the room | The rejoin renegotiates ICE under the same NAT limits. Its retries leave and rejoin with the SAME `selfId` after 1 s and 2.5 s, which discards pairings that needed longer than 12 s. After about 40 s the code is forgotten. A backgrounded iPhone teammate cannot answer inside that budget | TURN; one continuous 45 s window with Try again; a goodbye on `pagehide`; a relay nudge when the tab returns to the foreground; a relay re-probe | 5, 6, 10 |
| 3 | Reload does not return to the dungeon; worked once | The player's own co-op quicksave triggers the "parked expedition" flow: the board races the follow, and the dialog offers Stay behind or banks their bag. A single `whereReq` is never resent. And about half the time the new random id wins the floor-host election and resets the live floor | The follow resumes the player's own run with no dialog; `whereReq` is resent; a cold joiner is not electable until synced | 6, 7, 8 |
| 4 | The next failure is invisible | A failed pairing leaves nothing behind. `connectionDiagnostics()` reads only CONNECTED peers (`room.getPeers()`, `party-session.service.ts:2284`), so a pair that never connects has no stats at all. `mplog` prints behind `?debug` only and stores nothing | Instrument every RTCPeerConnection Trystero creates, into doc 51's event log | 9 |

## §1 iPhone ↔ iPhone: why Safari pairs fail

**What ICE has today.** `joinRoom({ appId, relayConfig })` with no
`turnConfig` makes Trystero 0.25.2 build every `RTCPeerConnection` with its
bundled STUN list only (doc 49 §5, last paragraph; doc 10 `:226-227`). Each
side can offer:

- **host** candidates. Safari, like Chrome, hides the LAN address behind an
  mDNS `.local` name unless the page has camera or microphone permission. This
  game never asks for either, so every host candidate it offers is mDNS.
- **srflx** candidates: the public address and port a STUN server saw.
- **no relay** candidates, because no TURN server is configured
  (`connection-diagnostics.ts:26`, "We configure none" at `0338252b`;
  ticket 5 adds TURN for signed-in players and rewrote that comment).

**Why that fails for two iPhones.** In likely order:

1. **Cellular (symmetric NAT / CGNAT). The most likely cause.** Mobile
   carriers mostly map each destination to a fresh external port
   (endpoint-dependent mapping). The srflx port a STUN server saw is then not
   the port the peer's packets must reach, so no srflx↔srflx pair connects.
   With both phones on cellular, NO pair is possible without a relay. With one
   phone on cellular and the other on home Wi-Fi, it is hit or miss. Only a
   **relay candidate** fixes this, which is what TURN adds. The relay path is
   UDP 3478 first. TCP 3478 and TLS are for networks that block UDP.
2. **Same Wi-Fi, no hairpin and no mDNS.** Both phones' srflx candidates carry
   the SAME public IP, so a srflx pair needs the router to loop traffic back
   in (NAT hairpinning), which many consumer routers do not do. The host pair
   needs each phone to resolve the other's `.local` name over multicast DNS.
   Guest networks, mesh systems and "client isolation" block multicast, and
   iOS resolves `.local` names from WebKit less reliably than desktop Chrome
   does. When both fail, a relay candidate is again the only route. TURN fixes
   this case too. It costs a round trip through the EU relay for two phones in
   one room, but only when the direct paths fail.
3. **iOS suspends background tabs.** Sharing the code means switching to
   Messages. Within seconds iOS suspends the Safari tab and closes its
   WebSockets, including Trystero's Nostr signaling sockets. Trystero retries
   a closed socket after a random delay under a period that starts at 3.3 s
   and doubles to a 60 s cap (doc 49 §2, "Fallback and backoff"). An
   `offline`/`online` event resets it; a tab coming back to the foreground
   does not. A host who shared the code twice can come back to relays that
   will not reconnect for up to a minute, and the joiner's announcements go
   unanswered in that window. TURN does not fix this. Ticket 6 nudges the
   relays to reconnect when the tab comes back to the foreground, and
   ticket 9 logs relay socket state on every `visibilitychange`.
4. **Not the cause:** Safari's data channel support (Safari 15+ is complete),
   `getUserMedia` (data channels need no permission), `crypto.subtle` (the
   site is HTTPS), or share-code case (`normalizeShareCode` upper-cases,
   `share-code.ts:14-21`).

**How to know which one it was.** Nothing today records a failed pair. Ticket
9 logs, per peer, the local and remote candidate TYPES gathered, the ICE and
connection state transitions, and the selected pair's type once connected.
"Both sides gathered srflx only, and ICE went `checking → failed`" is cause
1 or 2. "No remote candidates arrived at all" is signaling, meaning cause 3
or a relay outage. Types only, never addresses (doc 49 §3's sanitizing rule).

## §2 TURN in the EU

### §2.1 The shape

```
client ──GET /api/pmd/turn-credentials (bearer)──▶ api-time  (HMAC mint, no state)
   │                                                     ▲ PMD_TURN_SECRET (same value)
   └──turnConfig: [{urls, username, credential}]──▶ Trystero ──ICE──▶ coturn (EU)
                                                                     ▲ static-auth-secret
```

- **Server: coturn**, not eturnal. It is the reference TURN REST-API
  implementation (`use-auth-secret` + `static-auth-secret`). It has the abuse
  controls listed below built in, and a Prometheus exporter
  (`--prometheus`). eturnal would work too, but coturn is the one every
  WebRTC guide assumes, which matters for the owner's upkeep.
- **Where:** an EU node of the cluster that already runs pmd-world
  (doc 50 §3.3), as a workload pinned to that node. It needs the host's
  network: TURN hands out relay ports on the host's public IP, which neither
  a cluster service, the Cloudflare Tunnel nor an HTTP gateway can carry.
  Live protocols like this one go to a public address outside the proxy,
  never through the tunnel.
- **Region trade-off, accepted by the owner's choice:** an EU relay adds a
  transatlantic detour to an NA↔NA pair that NEEDS relaying (doc 49 §1). Only
  relayed pairs pay it, and today those pairs do not connect at all, so "slow
  but works" replaces "does not work". An NA TURN box is a later option if
  the event log shows many NA relayed pairs. It would be a second `urls`
  entry in `PMD_TURN_URLS` with the same secret, so ICE simply prefers
  whichever relay answers faster.

### §2.2 Ports and DNS

The relay needs public ports, which the EU node did not open when this was
planned. **Phase A's relay range is open, accepted 2026-10-07.**

- **There are 9,999 usable public relay ports**, 49152–59151 with one port
  in that interval kept for the node's own use. At the measured 40
  allocations per client, the range alone fits floor(9999 / 40) = **249
  clients**; at phase B's 60 it fits floor(9999 / 60) = **166**. These are
  port ceilings, not a certified concurrent-client capacity; quotas also
  constrain it (§2.3).
- **Smoke checks passed:** UDP, TCP and IPv6 server allocations each
  reported zero lost packets (two initial send drops per test).
  IPv6 relay requests were refused with 440, and TCP relay requests with
  442; the IPv6 listener is distinct from an IPv6 relay allocation.
- **TLS is still off.** Ready does not mean TURNS is active. Phase B's
  TLS activation and certificate/listener certification remain held;
  neither 5349 nor 443 is accepted as a live TLS path.

| Port | Proto | Purpose | Phase |
|---|---|---|---|
| 3478 | UDP | TURN over UDP: the main path | A |
| 3478 | TCP | TURN over TCP, for networks that block UDP but allow outbound TCP | A |
| 49152–59151 (less one port the node keeps) | UDP | Accepted live relay coverage in both families, one port per allocation. 9,999 usable ports. coturn min/max is 49152/59151 (§2.3) | A |
| 5349 | TCP | TURNS (TLS) on every address, including IPv6 | B |
| 443 | TCP | TURNS on 443 via `aux-server=<public IPv4>:443`, for networks that allow only 443. The aux listener is IPv4-only. **Only if nothing on the host already holds 443**, which is checked before phase B is switched on; the phase A acceptance does not certify this listener | B |

- No TCP relay range is opened: `no-tcp-relay`. Data channels relay over UDP
  allocations whatever the client→server leg is.
- **DNS:** `turn.pmd-online.com`, an A record to the relay's node (plus
  AAAA if it has IPv6 and coturn listens on it). **DNS-only, never
  proxied**: Cloudflare cannot proxy TURN, so this host is deliberately not
  tunneled.
- **TLS (phase B):** TURNS needs a publicly trusted certificate for
  `turn.pmd-online.com`, with `tls-listening-port=5349` on every address
  and an IPv4-only `aux-server=<public IPv4>:443`. UDP/TCP 3478 fixes the
  iPhone case without TLS, which is why the two phases remain
  independently deployable. **Still held after phase A acceptance,
  2026-10-07.** The live relay keeps TLS disabled. The third advertised URL
  will be `turns:turn.pmd-online.com:5349?transport=tcp` only after
  acceptance. The IPv4-only 443 listener is a manual fallback, **not a
  fourth advertised URL**. Until TURNS is on, a network that blocks UDP and
  TCP 3478 gets no relay.

### §2.3 coturn configuration (decided)

```
realm=turn.pmd-online.com
use-auth-secret
static-auth-secret=<from the k8s Secret, never in the chart>
listening-port=3478
# TURNS, phase B: TLS on every address, including IPv6. Staged off live:
# coturn runs no-tls (2026-10-07 acceptance; §2.2).
tls-listening-port=5349
# cert and pkey are mounted from a TLS Secret.
cert=/etc/pmd-turn/tls/tls.crt
pkey=/etc/pmd-turn/tls/tls.key
# 443 is a full TURN listener, not an RFC 5780 alternate TLS port. It binds
# only the public IPv4; 5349 serves both IPv4 and IPv6.
aux-server=<public IPv4>:443
external-ip=<public IPv4>
# Pin relay sockets to the public IPv4; external-ip alone can select the
# container bridge on a node whose network the pod shares.
relay-ip=<public IPv4>
min-port=49152
# Accepted live 2026-10-07; one port in the range stays with the node (§2.2).
max-port=59151
fingerprint
no-tcp-relay
no-multicast-peers
# coturn 4.18 denies loopback peers by default; no-loopback-peers is no longer
# a valid option.
no-cli
denied-peer-ip=0.0.0.0-0.255.255.255
# RFC 1918, incl. the cluster's pod and service ranges.
denied-peer-ip=10.0.0.0-10.255.255.255
# CGNAT.
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
# Link-local, incl. the cloud metadata service.
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
# IPv4-mapped IPv6, the other spelling of the IPv4 ranges above.
denied-peer-ip=::ffff:0.0.0.0-::ffff:255.255.255.255
# Plus the node's own private network — the chart takes it as a value.
# Allocations per username: 2x a client. Phase A alone would be 80 (2x the
# measured 40, below); the chart already ships phase B's 120
# (accepted 2026-10-07; §2.2).
user-quota=120
# 150 clients x 60 (phase B), still under the 9,999 usable ports. Phase A alone
# would be 6000 (150 x 40).
total-quota=9000
# BYTES/s: 2 Mbit/s per allocation; headroom for a burst (a floor snapshot on
# join) over a KB/s data channel (doc 49 §5 C).
max-bps=262144
# BYTES/s: 50 Mbit/s for the whole server; the node hosts other things.
bps-capacity=6250000
stale-nonce=600
log-file=stdout
simple-log
# :9641, scraped only once the cluster has a scraper; see §2.5.
prometheus
prometheus-port=9641
```

The phase B pod runs coturn as uid 65534 with all capabilities dropped except
`NET_BIND_SERVICE`. coturn 4.18's image gives `turnserver` that forced file
capability; removing it from the container's bounding set makes the binary
fail at exec, and the capability is also what lets the non-root process bind
443. `allowPrivilegeEscalation` remains false.

**Allocations per client are not one per teammate (measured 2026-09-30,
ticket 5).** Trystero 0.25.2 pairs by pre-generating a pool of offers, and each
offer is its own `RTCPeerConnection`: `poolSize = 20` in
`@trystero-p2p/core`'s `offer-pool.mjs`, warmed as the room opens, each
offer re-made on the same connection after `offerTtl` (57 s). Every such
connection that has a TURN server gathers one relay candidate per TURN URL,
so every client holds an allocation per URL on each of its 20 pooled offers
from the moment it joins, whether anyone else is in the room or not.

`docs/audit/probe-party-connect.mjs --allocations` measured it against a
local coturn 4.6.1, with the two phase A URLs and one TURN username per page,
read from coturn's own log every 5 s over a 90 s hold (past one offer
re-make). Evidence: `records/audit/2026-09-30-turn-allocations.json`.

| Party | Allocations per client, peak = steady | Open peer connections per client |
|---|---|---|
| 1 (idle) | 40 | 20 |
| 2 | 40, both clients | 20–21 |
| 4 | 40, all four clients | 20–23 |

- **The figure is flat: 20 × the number of TURN URLs.** A party's size does
  not move it: a teammate's link uses a pooled offer, or an answer that
  the pool's recycling absorbs. With phase B's `turns:` URL it is 60.
- It is **held**, not transient: an idle signed-in player in a party room
  keeps 40 allocations (40 relay ports) for as long as the room is open.
  They cost ports and quota, not bandwidth; nothing flows through an
  allocation no pair selected. `room.leave()` released most within 3 s
  and the rest went when the connections closed.
- **So `user-quota=24` would have broken TURN rather than capped it.**
  coturn refuses allocations past the quota, so a client would get relay
  candidates on 12 of its 20 offers, and a pair meeting on one of the
  other 8 would have no relay, which is the case TURN exists for.
- **Sizing.** `user-quota` is 2× the 4-player figure, because one player
  in two tabs shares one bucketed username (§2.4). That is 80 with phase A's
  two URLs and 120 with phase B's three. `total-quota` is sized for **150
  signed-in players in party rooms at once**: 6000 in phase A, 9000 in
  phase B.
- **The chart already ships phase B's numbers, 120 and 9000**
  (accepted 2026-10-07, §2.2),
  because the `turns:` URL comes next. With phase A's two URLs, 120 covers
  one player in up to three tabs.
- **The accepted relay range, 2026-10-07.** Live min/max is 49152/59151;
  one port in the range stays with the node, leaving 9,999 usable
  ports (§2.2). The range-only ceilings are 249 phase A clients or 166
  phase B clients. With the existing `total-quota=9000`, the allocation
  ceilings are instead 225 at 40 each or 150 at 60 each; the sizing target
  remains 150 signed-in players, not a measured load-test result. Past
  that target, review quota and range together. Phase B's relay range
  prerequisite is complete; its TLS activation is still held.
- Fewer allocations would need Trystero to pool fewer offers, and 0.25.2
  exposes no option for that. Handing out UDP only would halve it and
  strand players on networks that block UDP. Neither is worth it at this
  size.

**Re-measured 2026-12-07 under Trystero 0.26: the pool is gone.** 0.26
builds an offer when a peer turns up (`@trystero-p2p/core`'s
`OfferManager`), and it reads the room's live `turnConfig` each time. So a
client holds allocations only on connections to actual teammates: one per
TURN URL on each connection that gathered relay. Measured with the same
probe and local coturn 4.6.1 (two URLs, UDP and TCP; 60 s hold;
`probe-party-connect.mjs --allocations --coturn`):

| Party | Allocations per client, peak (0.25.2, 2026-09-30) | Allocations per client, peak (0.26, 2026-12-07) | Open peer connections per client (0.26) |
|---|---|---|---|
| 1 (idle) | 40 | 0 | 0 |
| 2 | 40, both clients | 0 and 2 | 1 |
| 4 | 40, all four clients | 6, 6, 4 and 2 | 3 |

So the worst case is 2 per teammate (3 with phase B's `turns:` URL): 6 in a
four-player party, 9 with phase B, down from 40 and 60. The 2026-11-12
relay sizing (INFRA-02: `total-quota` 750 as 12 to 18 clients) was made from
the 0.25.2 figure. Re-size it from this one (the 2026-12-07 party failure
record has the numbers). None of the three ways to cut further keeps
pairing success. Fewer pooled offers is what 0.26 already did. One TURN URL
per connection drops the TCP fallback that UDP-blocked players use. TURN
added only after a direct attempt fails delays exactly the pairs that need
the relay. The client therefore keeps 0.26's behavior.

Denying private peers is what stops a relay from being used as a proxy INTO
the cluster or the node's private network. It is the one setting whose
absence is a security bug rather than a cost one. The phase A acceptance
test passed on 2026-10-07: both `CreatePermission` and `ChannelBind`
returned 403 for each of a cluster-internal address, `169.254.169.254` and
another public address. Since 2026-12-23 the nightly network matrix asks the
same of the deployed image and config, with the quotas and `max-bps`
(`e2e/network/README.md`, "The coturn rows").

### §2.4 Credentials: the TURN REST scheme (decided)

- **api-time mints** on `GET /api/pmd/turn-credentials`, behind
  `JwtAuthGuard`, like every pmd route (doc 09 §3):
  - `username = "<expiry-unix-seconds>:<opaque user id>"`. The user id is
    api-time's user id, never the email.
  - `credential = base64(HMAC-SHA1(PMD_TURN_SECRET, username))`, which coturn
    re-derives with the same secret. The server stores nothing, which fits
    api-time's "no state in memory across replicas" rule.
  - **The expiry is bucketed**: rounded up to the next TTL/4 boundary. A user
    re-fetching within a bucket gets the SAME username, so coturn's
    `user-quota` holds per user rather than per fetch. The route also has a
    named throttle, `turn-credentials`, of 10 per minute per user.
  - **Response** (the contract, ticket 1):
    `{ urls: string[], username, credential, ttlSeconds, expiresAt }`. `urls`
    come from the comma-separated `PMD_TURN_URLS`, read once in api-time
    service construction. Phase B URL delivery and runtime activation
    remain held; no client code change is needed.
  - **Unconfigured** (no `PMD_TURN_SECRET`): `503 { code: 'turn_unconfigured' }`.
    The endpoint and the client can therefore ship before the relay is
    deployed.
  - TTL: `PMD_TURN_TTL_SECONDS`, default **3600** (the brief's ~1 h).
- **The client** (ticket 5) fetches before `joinRoom`, bounded by
  `BALANCE.turnCredentialsTimeoutMs` (1500). **A join never waits longer
  than that and never fails because of TURN.** Signed out, a 503, a timeout
  or a network error all join exactly as today: STUN only.
  _As built (`TurnCredentialsService`):_ the request itself runs on for up
  to `turnCredentialsFetchTimeoutMs` (8 s), and a set that lands after the
  join gave up is applied to the room it missed, as a refresh is (below).
  A cold phone's slow first fetch therefore costs the room TURN for a few
  seconds, not for its whole life. A fetch that times out or fails
  outright is asked again while the room is open, after 5, 15 and 30 s and
  then every minute (`turnCredentialsMissingRetryMs`), so TURN is always the
  fallback a signed-in player's room ends up holding (2026-12-07). Signed
  out or `turn_unconfigured`, it is not asked again.
  _A 403 `online_consent_required` (2026-12-25)_ is not asked again on a
  timer either: three players' open rooms had asked every minute for an
  answer only they could change. They held a room without an accepted notice
  because the gate never asks a guest, and they can sign in under an open
  party (a notice that changes while a party is open ends the same way).
  `OpenRoomConsentService` closes that. A new account session under an open
  room asks for its set at once. A refusal shows the same notice at the next
  quiet moment in town, on a plot or on a region map. Accepting it there or
  at any other gate fetches the set at once, and Stay offline leaves the
  party, as it leaves Zosma. A 403 `online_banned` is handled the same way:
  no timer asks again, the ban message the game already has is shown at the
  next quiet moment, and closing it leaves the party. If the standing no
  longer holds a ban by then, nothing is shown and the room asks for its set.
- **Passed as `turnConfig`, not `rtcConfig`.** `turnConfig` is appended to
  Trystero's default STUN servers, while `rtcConfig.iceServers` would REPLACE
  them. Never set `iceTransportPolicy: 'relay'`: ICE picks a direct route
  whenever one exists, and TURN is used only by pairs that need it (doc 49
  §6.3).
- **Refresh.** The credentials are cached and re-fetched at 75% of TTL.
  Every `joinRoom` uses the current set. For links already open, the client
  calls `pc.setConfiguration({ ...pc.getConfiguration(), iceServers })` with
  the fresh set, so an ICE restart or a network change after expiry does not
  gather with dead credentials.
  _As built:_ the timer runs only while a party room is open, and a failed
  refresh retries every `turnCredentialsRetryMs` (60 s) until the old set
  expires. `setConfiguration` keeps each connection's STUN entries and
  swaps only the TURN one, since it replaces `iceServers` whole. The same
  refresh also replaces `turnConfig` on the config object `joinRoom` was
  given, which Trystero reads again for every connection it builds, so a
  teammate arriving after the first hour still gets live credentials. Only
  the pooled offers (§2.3), which `getPeers()` does not list, keep the set
  they were built with. The side that answers one builds a fresh connection,
  and a relay candidate on one side is enough.
- **Expiry during a relayed session: accepted 2026-10-07.** Diagnostic
  check C held a pair from **23:05:01–23:14:08 UTC**, with username expiry
  **23:07:01 UTC** and **546 s transmit time**. Redacted server logs recorded
  **28 successful REFRESH, 28 successful CREATE_PERMISSION and 28
  successful CHANNEL_BIND events after expiry**, with zero refusals.
  The client reported zero lost packets and two send drops (0.184843%).
  **The existing allocation survived expiry; TTL remains 3600 seconds.**
  This settles the measured existing-allocation behavior, not permission
  to create new allocations with expired credentials; client refresh
  remains as above.
  The original 22:43:16–22:52:24 UTC attempt (expiry 22:45:16) also had
  zero lost packets and two send drops, but **failed to establish acceptance**:
  normal production logging omitted successful processing events, so it
  captured no post-expiry refresh outcomes. The approved diagnostic repeat
  supplies those outcomes, and the temporary verbose logging was removed
  afterwards.

**Guests get no TURN.** Party play does not require sign-in: nothing in
`features/multiplayer/services/` reads `PmdAuthService`, and doc 50 `:722` keeps P2P
parties for guests. A bearer-only endpoint therefore leaves signed-out
players on STUN only, exactly as today. That follows the brief ("a small
authenticated endpoint") and keeps the relay closed to anyone who has not
signed in. Opening it to guests would take a `@Public()` route with a per-IP
throttle. That is a route change later, and it is listed in §6, not built.

_Since 2026-12-06 (owner decision): guests get TURN._ The route is
`@Public()`. A token still gets the account's set. A caller with none gets a
guest set (`TurnCredentialsService.mintGuest` in api-time): it lives 900 s
(`TURN_GUEST_TTL_SECONDS`, or the configured TTL when shorter), and its
username is `<expiry>:g-<HMAC-SHA256(secret, address), 16 chars>`. That is
one name per client address per expiry bucket and never the address, so
coturn's `user-quota` caps what one address holds however often it mints.
The `turn-credentials` throttle counts a guest by address. The client asks
for a guest set only in a join's own fetch, never in `prefetch`, and logs it
`ok ttl=900 guest`. A 401 (an api-time from before guests) is `signed-out`
and is not asked again.

### §2.5 Cost, abuse and monitoring

- **Bandwidth.** A 4-player run's data channel is KB/s (doc 49 §5 C). Even
  every link relayed for 100 concurrent parties is well under 1 TB/month,
  well inside the EU node's included traffic (doc 49 §5 D). `max-bps` and
  `bps-capacity` cap it anyway, so the worst case is a slower relay, never a
  bill.
- **Abuse:** HMAC credentials tied to a signed-in user with a 1 h lifetime;
  the per-user quota; the throttle on the mint; denied private peers; no TCP
  relays; a bounded port range; `no-cli`. A leaked secret is fixed by
  rotating `PMD_TURN_SECRET` in both places.
- **Monitoring.** The cluster has basic resource metrics and no
  Prometheus. Phase A ships:
  - coturn's `--prometheus` endpoint (for when a scraper exists);
  - a liveness probe on the TCP listener;
  - a manual check: `turnutils_uclient -t -u <user> -w <cred>
    turn.pmd-online.com`, and the allocation count in the logs. `-t` tests
    TCP to the TURN server; `-T` asks for a TCP relay, which `no-tcp-relay`
    deliberately forbids.
  - **The game-side signal is ticket 9:** the relayed-route share and
    `turn-credentials` failures in the event log and the issue report.
    Nothing new is built on the cluster for it.

### §2.6 Deployment steps

The deployment itself (the server change, the secrets, DNS and the deploy)
is a maintainer's job. Its steps and their record are kept with the
deployment, not in this design. What the code needs from it: api-time and
the relay share `PMD_TURN_SECRET`, api-time advertises `PMD_TURN_URLS`
(`turn:turn.pmd-online.com:3478?transport=udp`,
`turn:turn.pmd-online.com:3478?transport=tcp`, plus the `turns:` URL once
phase B is on), and until both are set the endpoint answers
`503 turn_unconfigured` and every client falls back to STUN.

## §3 Reload: finding the room, and getting back to the floor

### §3.1 What a reload does today

- **The code survives.** `joinParty` writes the code to localStorage
  `pmd.party.rejoin` (`remembered-party.ts:18`, `party-session.service.ts:1325`),
  and the 3 s presence heartbeat refreshes its timestamp and the player's
  tile (`:1330-1345`). The TTL is 30 min (`balance.config.ts:166`). Nothing
  clears it on unload: `forgetParty` is called only by `leaveParty`, the TTL
  check and the rejoin giving up. There is no `pagehide` or `beforeunload`
  hook anywhere in the party code.
- **The boot always reaches the square.** Preloader → Title → MainMenu →
  `HubWorld` (`main-menu.scene.ts:151-161`). Nothing resumes a run straight
  into `DungeonScene`, and `attemptRejoin` has exactly one caller:
  `hub-world.scene.ts:447`.
- **The rejoin** (`party-rejoin.service.ts:294-372`) joins the code, waits
  `partyRejoinPeerWaitMs` (12 s) for a live link, then `leaveParty()`s and
  reopens after 1 s, then 2.5 s (`partyRejoinBackoffMs`). Three attempts,
  about 40 s in all. When they are exhausted the code is **forgotten**
  (`:359-363`).
- **The follow** (`:199-222`), once `rejoined`, broadcasts ONE `whereReq`
  and waits `partyWhereaboutsWaitMs` (6 s) for a dungeon answer, then hands
  the run to `HubWorldScene.followPartyRun(run, true)` (`hub-world.scene.ts:448-454`).
- **`selfId` is Trystero's, one per page load** (`party-session.service.ts:5`,
  `:652`). A reload is a brand-new peer to everyone else, and it is also a
  new floor-host candidate (doc 51 §10: the host is the lowest random id).

### §3.2 "It doesn't find the room even though the other player was still in it"

In order of likelihood:

1. **The rejoin is a new ICE negotiation, so it has the same NAT problem as
   §1.** A reload renegotiates from scratch, and a phone may come back on a
   different network (Wi-Fi dropped to cellular). A pair that first connected
   over a direct path that is no longer available fails exactly as §1
   describes, and all three attempts fail the same way. TURN (tickets 1-5)
   is the fix for this part. Ticket 9 makes it visible as "ICE `failed`, no
   relay candidate".
2. **The retries throw away the attempt that was about to work.** Each
   retry `leaveParty()`s and re-`joinRoom`s after 1 s or 2.5 s **with the
   same `selfId`**. That is precisely the Trystero hazard the owner quoted:
   the remaining peer can still hold that id's half-finished offer or
   connection, and the fresh announce under the same id meets that dangling
   state instead of a clean slate. Leaving also resets whatever Trystero's
   own announce loop had in flight. A pairing that needed 13 s (a
   backgrounded teammate, a slow relay, ICE checks through a strict NAT) is
   cut off at 12 s and restarted, three times. Then the code is forgotten,
   so a second reload does not even try.
   **Fix (ticket 6):** one continuous discovery window of
   `partyRejoinWindowMs` (45 s) in ONE room, with no leave in between.
   Trystero keeps announcing and its sockets keep retrying on their own.
   `empty` then offers **Try again**, which opens one more window, and the
   code is kept until Dismiss or the TTL.
3. **The teammate's iPhone was backgrounded.** Its Safari tab is suspended
   and its signaling sockets are closed (§1 cause 3). It does not answer
   announcements until it is foregrounded AND Trystero's socket backoff (up
   to 60 s) has elapsed. That can outlast the whole 40 s budget. **Fix
   (ticket 6):** the longer window; Try again; and on `visibilitychange` →
   visible, while in a party with no live links, nudge Trystero's relay
   reconnect instead of waiting out the backoff.
   **As built (ticket 6, 2026-09-30).** Trystero 0.25.2 has no call that
   shortens a backoff already scheduled. A relay socket's `onclose` either
   waits `random() × period` (3.3 s doubling to 60 s) or, while the
   process-wide reconnect lock is held, waits on the lock. Releasing it
   reconnects every waiting socket at once. That lock
   (`pauseRelayReconnection` / `resumeRelayReconnection`) is the one
   supported trigger, and it is what Trystero's own `online` / `offline`
   listeners call. So `PartyRejoinService` takes it when the page goes
   hidden while in a party, and releases it on visible, whether or not
   links are live, because a held lock parks every socket. It does not
   release while `navigator.onLine` is false, when the lock is Trystero's
   (`relay-reconnect.ts`, token `RELAY_RECONNECT`).
   **Gone with Trystero 0.27 (2026-12-23).** 0.27 does both halves itself:
   it reconnects every closed relay socket when the page becomes visible, and
   keeps retrying them while it is hidden. The lock and its token are deleted,
   and with them the trade-off below: a hidden tab stays findable. The call
   that replaced the lock, `setRelayConnectivity('offline')`, also closes the
   OPEN sockets, so it is not a stand-in for it.
   **The trade-off, accepted by the owner (2026-09-30), until 0.27:** a hidden DESKTOP
   tab whose relay socket drops cannot be found by a teammate's reload until
   that tab is brought back. It needs both at once, and the case this is
   for, a backgrounded iPhone, is the one the owner reported. Every take and
   release is a `relay-lock` entry in the multiplayer event log (§4), so a
   report shows when it happened.
4. **The old id is never said goodbye to.** With no `pagehide` hook, the
   remaining peer learns the old `selfId` is gone only when WebRTC notices:
   the data channel closing, or ICE consent failing, which can take tens of
   seconds on a phone that simply vanished. Until then its presence stays in
   `_peers` (`party-session.service.ts:1288-1305`), the floor sweep counts
   it as present (`floor-sync.service.ts:2701-2757`, then
   `SWEEP_STRIKES_GONE` × 3 s, `protocol.ts:718-722`), and it holds a party
   seat (`isFull`, `:1442-1448`, which matters only at the cap of 8). It does
   not block the new id from pairing. It is what makes the room look
   occupied by a ghost of you. **Fix (ticket 6):** on `pagehide`, leave the
   Trystero room (the goodbye) while keeping the remembered code.
5. **Signaling relays have rotted since 2026-09-25.** They are public
   volunteers (doc 49 §2), and the planning sandbox could not re-run
   `probe:signaling`. **Ticket 10** re-probes, prunes, and drops the legacy
   bridge now that older clients need not be supported.

**Why it "worked once".** The rejoin succeeds when pairing lands inside the
FIRST 12 s window: both tabs in the foreground, relays healthy, and a NAT
pair that allows a direct route. Miss that, and causes 2 and 3 mostly
guarantee the remaining attempts miss too.

### §3.3 "It doesn't send me back to the dungeon I was in"

1. **The player's own co-op quicksave gets in the way. This is the most
   likely cause.** `DungeonScene` quicksaves the run on every floor it
   builds, party runs included (`dungeon.scene.ts:2990-2999`,
   `quicksaveRun` `:7030-7066`). After the reload, the square's entry flow
   and the rejoin race each other:
   - `runHubEntryFlow` → `resolveFrozenRun` (`hub-world.scene.ts:1748`,
     `:2039-2065`) opens the Expedition Board (`disableClose`), listing the
     co-op run as a frozen expedition.
   - At the same time, the rejoin's dungeon answer →
     `followPartyRun(run, true)` finds that same run as a "parked
     expedition" in the dungeon (`:2351-2366`). `closeGateUi()` →
     `dialogService.closeAll()` (`:2270-2273`) closes the board as if
     **Later** was pressed, and then asks _"Follow into X? You have a parked
     expedition there… Following banks its carried items to storage
     first."_
   - **Stay behind** leaves the player in the square. **Follow** banks the
     player's OWN carried items from the run they are rejoining, clears it,
     and cold-joins with an empty bag. Pressing **Resume** on the board
     before the answer arrives runs `launchFrozenRun` (`:2236-2258`): a
     solo resume at the player's quicksaved floor (maybe no longer the
     party's), which broadcasts a fresh `runStart`. The follow then bails
     on `run.isActive()` (`:452`).
   - **Fix (ticket 7):** while a rejoin is in flight, the entry flow waits
     for its follow before opening the board. A parked run with the same
     `dungeonId` AND `runSeed` as the party's run is the player's own run
     (`PmdRunState.runSeed`). The follow resumes it (belly, bag, team; the
     same `setResume` `launchFrozenRun` uses) at the PARTY's floor, as a
     cold join, with no dialog and nothing banked. A different seed keeps
     today's dialog.
   - **Landed (ticket 7).** `PartyRejoinService.followPending` /
     `whenFollowSettled()` say whether a follow answer is still owed.
     `resolveFrozenRun` awaits it, and then the follow it started, so both
     the entry flow and the bulletin board's Expeditions tab hold the board
     until then. `hub-world/rejoin-follow.ts` classifies the parked run
     (`none` / `other` / `own`). An own run comes back at the party's floor
     with `setResume` + `setJoiningInProgress`: bag, belly, team vitals,
     turn count, run money, theft so far and the pit's copies. `DungeonScene`
     takes both together: the resume is local state and the floor number,
     and the cold join adopts the host's snapshot afterwards. Looted tiles,
     the floor clock and shop hostility come back only if the party is still
     on the saved floor. A live `runStart` (not a rejoin) with the same seed
     showed the dialog until 2026-12-10, and resumes the player's own copy
     too since then: when the whole party reloads (an update's Reload now),
     nobody is underground to rejoin and the run comes back through one
     member's Resume, whose `runStart` names the same seed. The dialog
     banked the other member's bag and sent them in as fresh level-5 Pit
     copies (Discord, two players on Pit floor 8). `own-run-follow.spec.ts`.
2. **A single `whereReq`, never repeated** (`party-rejoin.service.ts:215`).
   It is sent the instant the first link opens. If it, or the targeted
   `whereAt` answer, is lost or lands before the other end has activated the
   link (the two ends activate independently,
   `party-session.service.ts:935-937`), the 6 s window closes on "hub".
   **Fix (ticket 6):** resend every `partyWhereaboutsRetryMs` (1.5 s) inside
   the window until a dungeon answer arrives.
3. **The new id wins the floor-host election about half the time.**
   `startFloor` elects the host BEFORE deciding to ask for a snapshot, and
   asks only when `coldJoin && hostId !== selfId`
   (`floor-sync.service.ts:970-973`, `:1104-1106`). `canAdoptSnapshot`
   requires `!this.host` (`:434-438`). A rejoiner whose fresh random id sorts
   lowest therefore hosts a floor rebuilt from the seed. The teammate, who
   holds the live floor, sees a lower id on the floor and hands over to it
   (`reevaluateHost` `:2527-2556`, `mustHandOverTo` `:2571-2577`). The whole
   party is moved to a FRESH copy of the floor: enemies back, items back,
   the stairs somewhere the player has not been. That is "not the dungeon I
   was in", even though the scene says it is. Every cold-join case in
   `floor-rejoin.spec.ts` uses a host that sorts below the joiner
   (`:131-139`), so this case has no test. **Fix (ticket 8):** a cold joiner
   is not electable until it has adopted the incumbent's snapshot, on its
   own side and on everyone else's.
   **Built (2026-09-30), no wire change:** the joiner leaves itself out of
   the election, closes input and holds its intents until it has taken
   anything from the party's stream, re-asking every sweep. Every client,
   the asker included, benches from election a peer that asked for a
   snapshot while the shared state held no ordered intent of theirs. The
   bench ends at their first ordered intent (`intentSeen`, the same seq
   everywhere, and the joiner's first is its post-adoption re-announce), or
   after `floorSnapshotRequestHoldMs`. A request also abandons a handover
   the incumbent had begun towards the asker on presence alone. After
   that, normal election resumes: a lowest-id joiner then takes the floor
   at the party's seq, and the incumbent hands over a floor that is still
   the party's. See `floor-rejoin.spec.ts`.

**Why it "worked once".** Three coin flips have to land. The player must
not touch the board before the whereabouts answer. The new id must sort
above the teammate's (about 50% per reload). And pairing must land inside
the first 12 s window. A pit run had no quicksave until 2026-12-10, so it
skipped the first flip entirely; it saves at every floor now, its level-5
copies with it (`pitParty`), and rejoins like any other run.

## §4 Diagnostics: making the next failure visible

Doc 51 §5 plans the multiplayer event log (`MpEventLogService`, ticket #1226)
and §6 the issue report (#1228). Connectivity adds `sys` entries to that same
log, and adds nothing to the report except its summary line.

**What is recorded (ticket 9).** Everything is enums and numbers, per doc 49 §3.

| Entry `kind` | When | `detail` |
|---|---|---|
| `ice-gather` | a peer connection's `icegatheringstatechange` → `complete` | local candidate counts by type, e.g. `host:2 srflx:1 relay:2` (mDNS host counted as host) |
| `ice-state` | every `iceconnectionstatechange` | `new→checking→connected / failed / disconnected` |
| `pc-state` | every `connectionstatechange` | the same, at the PC level |
| `ice-remote` | on `failed`, and once after `connected` | the remote candidate counts by type seen in the checks (`getStats` `remote-candidate`) |
| `ice-route` | once after `connected` | the selected pair's route and relay protocol (`connection-diagnostics.ts`'s reducer, reused) |
| `turn-creds` | each credential fetch | `ok ttl=3600` / `unconfigured` / `signed-out` / `consent-required` / `timeout` / `error` |
| `relay-sockets` | on `joinRoom`, on every `visibilitychange`, and on each rejoin attempt | open/connecting/closed counts from `getRelaySockets()` (never the URLs) |
| `rejoin` | every `RejoinStatus` transition in `PartyRejoinService`, and the follow outcome | `rejoining`, `rejoined` (ticket 6 removed the attempts: one window, then Try again), `empty`, `follow dungeon`, `follow none`, `follow blocked:<reason>` |
| `page` | `visibilitychange`, `pagehide` | `hidden` / `visible` / `pagehide persisted=…` |
| `relay-lock` | **gone with Trystero 0.27** (§3.2 cause 3). Landed with ticket 6: `PartyRejoinService` taking Trystero's relay-reconnect lock on hide (in a party) and releasing it on visible (§3.2 cause 3) | `pause open:2 closed:0`, `resume open:0 closed:2 no live links`, `left to trystero (offline)` |

**How the PCs are reached.** Trystero creates its peer connections
internally, and `room.getPeers()` returns only connected ones. So a pairing
that FAILS is never visible there, and it is the case this ticket exists
for. The hook is Trystero's `rtcPolyfill` config option: `joinRoom` is given a
thin `RTCPeerConnection` subclass (`features/multiplayer/lib/observed-peer-connection.ts`)
that attaches the listeners above and forwards to the real class. If 0.25.2
turns out to lack `rtcPolyfill`, the ticket builds no workaround. It stops
and files a Trystero bump within 0.25.x as its own ticket. The lockfile is
the superproject's root `pnpm-lock.yaml`, so the bump is a singularity
change. The owner has waived older-client compatibility, and doc 49 §6.6
already cleared 0.25.4 for relay selection. It never monkey-patches
`window.RTCPeerConnection`.

**Peer aliases.** A Trystero peer id becomes a `P1`/`P2` alias exactly as
doc 51 §5 specifies. The ICE entries of a pairing are logged under the alias
of the peer id Trystero passes to the connection. If that id is not
reachable from the polyfill, which only sees the PC, they are logged under
a per-PC counter (`pc3`) and joined to the alias on `onPeerJoin`.

**The report summary** (#1228's anonymized summary) gains one line: route
per alias, the local candidate types gathered, whether TURN credentials were
present, and the last rejoin outcome.

**As landed (ticket 9).** `observed-peer-connection.ts` is the subclass;
`MpEventLogService.peerConnectionClass()` builds it once per base class, and
`bindPeerConnection` does the `onPeerJoin` join. Decided on the way:

- **A connection says nothing until it starts pairing.** Trystero keeps 20
  pre-built offers (`offer-pool.ts` `poolSize`), each a connection that
  gathers and usually expires unanswered, so logging every gather would open
  each join with twenty identical `ice-gather` entries. An entry is written
  once the ICE or PC state leaves `new`, and a gather that finished before
  then is written at that moment. Every connection's candidate types, pooled
  ones included, still feed the summary's "types gathered", because a pool
  with no relay candidate answers "did TURN work?" even when nobody answered
  an offer.
- **The per-PC counter is rewritten, not only joined.** On `onPeerJoin` the
  entries already logged as `pc3` are relabeled `P1` in the ring, and so is
  its route, so one link reads under one name from its first check. A
  pairing that failed is never named and stays `pc3`.
- `ice-state` / `pc-state` details are the transition, `checking→failed`.
  `ice-remote` and `ice-gather` are counts, like `host:1 srflx:0 relay:2`:
  host, srflx and relay are always written, prflx only when non-zero.
  `ice-route` is the route plus, when relayed, the protocol to the TURN
  server: `relayed tls`. A stats read that fails is `ice-remote unreadable`.
- `turn-creds`: `unconfigured` is a 503 whose body carries
  `turn_unconfigured`; `consent-required` and `banned` are a signed-in
  player's 403 `online_consent_required` and `online_banned` (an issue
  report's `attempts[].turn` says `error` for both, since the report's
  contract has neither value). Any other failure
  status is `error`, and so is a
  body the contract refuses. A set served from the cache is not a fetch and
  logs nothing. The summary's `turn` is whether the room holds credentials:
  set at every join, and set to true when a late set arrives.
- `follow blocked:<reason>` comes from the square's `followPartyRun`:
  `sos`, `stayed` (the parked-run question answered Stay behind),
  `unknown-dungeon`, `raid-week`, `raid-unreachable`, plus `run-active`
  and `left-square` from the rejoin callback itself.
- `page` and `relay-sockets` are logged on every visibility change, in a
  party or not. `relay-lock` kept its own `open:n closed:n` counts until 0.27.

## §5 Tickets

| # | Deliverable | App | Depends on | Shares a file with |
|---|---|---|---|---|
| 1 | Contract: `TurnCredentials` schema | singularity (`libs/pmd-shared/pmd-contracts`) | — | — |
| 2 | api-time `GET /api/pmd/turn-credentials` | api-time | 1 | — |
| 3 | coturn in the EU, phase A: UDP/TCP 3478, the open ports, DNS | deployment | — | 4 |
| 4 | TURNS over TLS, phase B: a certificate, 5349 (and 443) | deployment | 3 | 3 |
| 5 | Client: TURN credentials into `joinRoom`, with refresh | pmd-online | 1 | 6 (`balance.config.ts`), 9 |
| 6 | Rejoin: one continuous window, Try again, `whereReq` resend, `pagehide` goodbye, foreground relay nudge | pmd-online | — | 5 (`balance.config.ts`), 7, 9 |
| 7 | Square: a rejoin follows into the player's OWN parked co-op run, and the board waits | pmd-online | 6 | 9 |
| 8 | Floor host: a cold joiner is not electable until it has adopted the snapshot | pmd-online | — | doc 51's in-flight `floor-sync.service.ts` tickets |
| 9 | Connectivity diagnostics into the multiplayer event log and report | pmd-online | 5, 7, #1226, #1228 | 5, 6, 7 |
| 10 | Signaling: re-probe the relays, prune, drop the legacy bridge | pmd-online | — | — |

**Waves.**

1. **Now:** 1, 3, 6, 8 and 10. Their files are disjoint.
2. **Next:** 2 and 5 once 1 lands, 7 once 6 lands, and 4 once 3 lands.
   Tickets 5 and 6 both add constants to `balance.config.ts`, so the lease
   runs them one after the other, in either order.
3. **Last:** 9.

**When the iPhone case is fixed.** A maintainer applies 3 (§2.6), and 2 and 5
are deployed. 5 can ship first: it asks and falls back to STUN until the
endpoint answers.

**The reload fixes (6, 7, 8, 10) need no server change at all.**

## §6 Found here, not in the request

- **Doc 49 recommended Cloudflare TURN before coturn** (§6.3), for zero
  public ports and anycast. The owner has now chosen a server the project
  already runs, which means opening the first public ports on it (§2.2), a
  first certificate mechanism on the cluster (phase B), and an EU-only relay. The design keeps
  the swap cheap: the client and api-time see only `PMD_TURN_URLS` and a
  shared secret. Cloudflare's TURN mints differently (an API call, not an
  HMAC), so a swap would change ticket 2's minting and nothing else.
- **Guests get no TURN** (§2.4). Party play does not need sign-in, and the
  owner's two iPhones may well have been signed out. If they were, TURN will
  not fix their case until they sign in. Opening the endpoint to guests is a
  `@Public()` route with a per-IP throttle, and is left for later.
  _Built 2026-12-06 (§2.4)._
- **A co-op run's quicksave is treated as a solo parked expedition** in the
  square. The bank-to-storage dialog in §3.3 costs a rejoining player their
  carried items today. That is a data-loss bug in its own right, not only a
  reconnect one. Ticket 7 fixes it for the rejoin path. The Expedition Board
  still offers **Resume** on a co-op run while the party is live, which
  solo-resumes and broadcasts a competing `runStart`. Ticket 7 hides that
  while a rejoin is in flight. Whether Resume of a co-op run should ever
  broadcast was a separate question. **Decided (owner, 2026-12-19):** it
  broadcasts, and the run goes to the party that was in it when it was
  parked; everyone else gets the normal invite. Built that way: Resume (from
  the board, the gate or the unfinished-run offer) sends the same `runStart`
  it always did, and the receiver tells which side it is on from its own
  save. A member holding its own parked copy of the run (same dungeon and
  seed, `classifyRejoinFollow`'s `own`) follows on the spot, bag and team
  included. A member with none gets the Follow / Stay prompt every other town
  map asks (`TownRunFollow`), in the square too, saying it is a run they were
  not in and naming the floor (`squareRunStartWay`, `rejoin-follow.ts`). A
  member with a different run parked there gets the follow's own question
  (bank and follow, or stay), which is already an invite. A fresh start still
  takes the square's members on the spot.
- **The floor host coin flip (§3.3 cause 3) reaches past reloads.** Any cold
  joiner, not only a reloader, can win the election and reset a live floor.
  `floor-rejoin.spec.ts` never tests a joiner that sorts lowest.
- **Trystero's offer pool and TURN** (§2.3). Pre-generated offers are
  separate peer connections, and each takes a relay allocation per TURN URL:
  measured at a flat 40 per client (ticket 5), which is why the quotas and
  the relay range in §2.3 are an order of magnitude above the first guess.
  The first guess was 24 and 500 on 49152-50151. The
  quotas and relay range have since moved: the accepted 2026-10-07 range
  has 9,999 usable public ports (§2.2).
- **The legacy relay bridge can go.** `signaling.config.ts` keeps
  `nostr.data.haus` and a spec pins the overlap with pre-2026-09-25 builds.
  The owner has waived older-client support, so ticket 10 drops that rule
  and picks relays on merit alone.
- **The api-time source and the deployment configuration were not readable
  here.** Tickets 2, 3 and 4 follow doc 50's precedent. Their agents re-read
  the real layout first and keep to the narrowest equivalent. The status,
  quota, relay-range and TLS statements in the header, §2.2, §2.3 and §2.6
  were checked against the deployment on 2026-10-04 and 2026-10-07.

## §7 Two home networks on a TCP relay (2026-12-02, ticket #5337 follow-up)

A pair on two home networks in Germany, no VPN, ended on our relay over TCP
on one side and a server-reflexive UDP candidate on the other (ICE round
trip 44–45 ms), with 40 s answers in signaling and constant reconnects. A
pair on ONE network ended relay↔relay. What the code did, and what changed:

- **Route choice.** api-time hands out `turn:…:3478?transport=udp`, then
  `?transport=tcp` (`PMD_TURN_URLS`, §2.4); `turns:` stays off until phase B.
  `iceTransportPolicy` is `all`, and Trystero adds four Google/Cloudflare
  STUN servers in front, so IPv6 host and srflx candidates are gathered
  wherever the device has IPv6. A host candidate goes out as an mDNS name,
  which a peer on another network cannot resolve, so the direct IPv6 route a
  DS-Lite home needs is its IPv6 srflx candidate. The fixed 2 s gather cap
  could send a description before its UDP relay or IPv6 srflx existed; the
  far page then had only TCP to pair with. The cap is now adaptive
  (`boundIceGathering`): at 2 s only with a complete set (a srflx, a UDP
  relay when UDP TURN is configured, an IPv6 srflx once IPv6 was seen), from
  `partyIceGatherExtendedCapMs` (5 s) with anything routable, 10 s at most.
  `ice-gather` now says how each relay reached TURN
  (`relay:2 (udp:1 tcp:1)`), and `ice-route` names the pair
  (`relayed tcp relay↔srflx`).
- **coturn and IPv6.** §2.2's smoke checks reached coturn over IPv6, and
  relay allocations are IPv4 (`relay-ip`), which a DS-Lite client reaches
  through its carrier's NAT. Whether `turn.pmd-online.com` has an AAAA
  record, and whether the live listener binds IPv6, is a deployment question
  this repository cannot read; it is filed for the owner.
- **A better route later** (`peer-link-upkeep.ts`). Trystero (0.26 and 0.27) drops
  every offer and answer once its data channel is open, and every signal
  from a live peer, so an ICE restart cannot go through signaling. The side
  that offered the connection restarts once, `partyIceRestartAfterMs` (20 s)
  into a link that is still relayed, and sends the restart's offer and
  answer over a negotiated channel on the link itself. The old pair carries
  the party until a new one is nominated; an unanswered restart is rolled
  back after `partyIceRestartTimeoutMs`. Each step is an `ice-restart` entry.
  Until 2026-12-20 every restart left with no candidates (the wait took the
  last round's `complete` for its own), so none found a better route, and on
  Firefox it failed the link: 63 of 65 restarts, against 0 of 106 on other
  browsers. The wait is fixed, and a link with Firefox at either end is never
  restarted (`e2e/network/ice-restart-browsers.spec.ts`).
- **40 s answers.** The answerer's own work is bounded at 10 s. Trystero
  re-sends an offer on a relay twice (2 s, ~4.8 s) and then drops it there
  until the next announcement, which Nostr sends every 60 s after the first
  ~7 s, and a side holding an unanswered answering slot (23.3 s) ignores new
  offers from that peer. One lost exchange therefore costs up to a minute.
  `signaling-clock.ts` now writes a `signal` entry per exchange: the offer to
  its answer, the relay that carried it, and whether the answering tab was
  hidden. A hidden tab's relay sockets come back in the background, so a
  teammate's offer reaches it (since 0.27 on Trystero's own account, §3.2).
- **The rejoin window** no longer closes on a pairing in progress (an offer
  inside Trystero's 57 s TTL, an exchange answered within 23 s, a connection
  still checking): it is extended 15 s at a time, to 90 s at most.
- **The game ping** rides a negotiated, unordered channel of its own and is
  echoed from that channel's handler, so it no longer waits behind
  snapshots on Trystero's one ordered channel. The ping through that channel
  stays in the diagnostics as "behind queued game traffic", beside the ICE
  round trip.

## §8 A device whose clock is off cannot pair (2026-12-04)

A player on Windows whose system clock was about 47 minutes slow (stuck after
a power outage) was invited from Zosma into a party, landed in it alone, and
the host never saw them. The cause is in Trystero's Nostr strategy
(`@trystero-p2p/nostr`, 0.26.0 then, 0.27.0 today): every event it publishes is stamped with the
SENDER's clock (`created_at: now()`), and every subscription asks the relays
only for events at or after the SUBSCRIBER's clock (`since: now()`).

**Measured** on the six pinned relays with `docs/audit/probe-signaling-skew.mjs`
(one signed ephemeral event per relay and skew; a subscription from "now" and
one from two hours ago):

| Sender's clock | strfry relays (data.haus, uid.ovh, schnorr.me) | the other three |
|---|---|---|
| 90 s to 47 min slow | refused: `invalid: ephemeral event expired` | accepted, delivered only to the two-hour subscription |
| right, or up to 5 min fast | accepted, delivered | accepted, delivered |
| 47 min fast | data.haus and uid.ovh refuse `created_at too late`; schnorr.me accepts | corb.net and coracle accept; zombi refuses |

A slow device's offers and answers therefore reach nobody: half the relays
refuse them, and the rest pass them only to a subscription at least as old as
the skew, while every other player subscribed at "now". A fast device's events
get through some relays, but its OWN `since` is in the future, so it hears
nobody until the real time catches up with it.

**Widening `since`** on every client would not fix it. A strfry relay refuses
the stale event before any filter sees it, and a fast device's future `since`
is its own. Only the skewed device can correct itself.

**As built.**

- `patches/@trystero-p2p__nostr@0.27.0.patch` (pnpm `patchedDependencies` in
  `pnpm-workspace.yaml`) makes the clock behind `created_at` and `since`
  injectable: `setSignalingClock(() => epochMs)`, re-exported by `trystero`.
  `null`, or a clock that returns a non-finite number, is `Date.now` again.
  Nothing else in the package changes. **Re-read it on every Trystero
  upgrade**: pnpm refuses an install whose patch names a version no longer in
  the graph, and `nostr-clock.spec.ts` drives the installed module (the
  patched export, `created_at`, `since`, and that the event is still signed),
  so a patch that no longer applies fails there. Upstream has no such option
  in 0.27 either; we asked for one on 2026-12-23
  ([dmotz/trystero#219](https://github.com/dmotz/trystero/issues/219), text in
  [`docs/audit/upstream-fixes.md`](../audit/upstream-fixes.md)).
- **Trystero 0.27 (2026-12-23) subscribes 60 seconds back** (`since: now - 60`)
  by itself. That helps two clocks a little apart. It does nothing for this
  case: a strfry relay still refuses the event of a device 47 minutes slow
  (re-measured that day with the probe above), and a fast device's `since` is
  still in the future. The patch was ported, and corrects the instant both
  `created_at` and `since` are read from
  (`docs/implementation/trystero-0-27.md`).
- `provideNostrClock()` (`features/multiplayer/services/nostr-clock.ts`, in
  `app.config.ts`) hands it `GAME_CLOCK.now()`: api-time's instant once
  `ServerClock` has synced (advancing on `performance.now()`, so winding the
  device clock mid-session moves nothing), the device's own before that or
  offline, which is exactly what it was before.
- A subscription takes its `since` when it is made, so `joinParty` waits for
  the clock's first answer when it has none yet (`clockSettled`, at most
  `BALANCE.partyClockSyncWaitMs`, beside the TURN wait). Normally the hub
  entry has synced it long before; a reload's rejoin can get there first.
- **The notice.** `ServerClock.deviceOffsetMs` (server minus device at the
  last answer) and `deviceClockSkew` say when the device is off by at least
  `DAILY.deviceClockSkewNoticeMs` (2 min). `DeviceClockNoticeComponent` then
  says "Your device's clock is 47 min behind" (or ahead) and how to set it
  automatically (`device_clock.*`, en/es/ja). It asks the clock to sync
  when it renders (`ensureSynced`, a no-op once synced).
  - **Where (owner, 2026-12-06, #5824).** It shipped in Settings and in Play
    Together. With the party on the server clock a slow device pairs, so
    the notice told those players to fix something that no longer broke
    anything. It now shows in one place: the save conflict dialog, under
    the comparison, because the device column's Last played is this
    device's own stamp moved onto the server's clock
    (`SyncService.onServerClock`) and can disagree with the clock on the
    player's screen. The notice says so (`device_clock.conflict`).
- **e2e.** `helpers/nostr-relay.ts` now checks time as strfry does (refuses an
  ephemeral event over 60 s old or over 15 min ahead, and filters `since` /
  `until`), against the real clock. `party-clock-skew.spec.ts` skews one page
  47 minutes slow with no server and shows the relay refuse its offers and
  nobody pair, then lets the server answer and pairs it, then pairs a third
  page 47 minutes fast.

**Other places a skewed clock breaks** (audited 2026-12-04; none fixed here):

| Where | What | Slow / fast device |
|---|---|---|
| `core/services/minecraft-link/minecraft-link.store.ts` `armExpiry` | the server's 5-minute challenge `expiresAt` against `Date.now()` | slow: a dead code stays up to 47 min; **fast: every challenge is expired on arrival, linking is impossible** |
| `core/services/sync/sync.service.ts`, `sync-decision.ts` | `savedAt` stamped by the device, ordered against another device's (#5525) | slow: its pushes are refused or conflict; fast: its saves outrank newer ones |
| `features/multiplayer/lib/dojo-seal.ts`, `core/services/registry/registry.service.ts`, `dojo-session.service.ts` | the server-signed attestation's 24 h `expiresAt` against `Date.now()` | a 47-minute window a day where a seat is refused, or its own attestation lapses early |
| `features/multiplayer/lib/chat/chat-log.ts` | chat lines sorted by the sender's `ts`, then trimmed to the cap | a slow sender's lines sort old and are trimmed first in a busy room (cosmetic) |
| `shared/lib/home-snapshot/home-snapshot.ts` | a bed's `plantedAt` capped at the device clock + 5 min | a slow visitor sees recent beds further grown (cosmetic) |
| the Post Vault's expiry labels, `zone.scene.ts`'s UTC day | server times rendered against the device clock | cosmetic |
| run reports' `startedAt` | a device stamp api-time accepts for 48 h | the window shifts by the skew; whether api-time refuses a future one is unverified |

Safe, because they measure on one device or read the server clock: party
presence and pings (receive times only), invites (local timers), the Zosma
resume and tickets (elapsed time, the client never reads `exp`), TURN
credentials (relative TTL), floor sync, votes, trades, the café (`ServerClock`
against the relay's times), rescue and SOS deadlines, the daily board and raid
week, and rhythm (server time when trusted, otherwise its own offset).

## §9 Joining by code fails on one Wi-Fi or a strict network (2026-12-05)

Two players reported on Discord that joining by code fails on the same
Wi-Fi and on a restricted network. Their issue and connection reports were
requested and had not arrived when this was written, so the cause is not
confirmed. The code points two ways:

- **Same Wi-Fi.** Every host candidate goes out as an mDNS name (§1), so two
  devices on one network pair host↔host only where multicast DNS resolves,
  and srflx↔srflx only where the router hairpins. Client isolation, guest
  networks and mesh systems often allow neither. A TURN relay candidate on
  either side gets past both.
- **Guests get no TURN** (§2.4, §6). A signed-out player's room is STUN-only,
  so for a guest both cases end in `no-route`. The join notice then told them
  to try "Wi-Fi instead of mobile data", which is wrong advice for players
  already on one Wi-Fi.

**As built.** `joinNoticeKey` takes whether the player is signed in. A guest
whose teammate answered and could not be reached gets
`story.party.join.no-route-guest`, which says that signing in lets the
connection go through the game's relay, and a Sign in button
(`AuthFlowHostService.openSignIn`) beside Retry. Retry after signing in joins
with the TURN set. The signed-in `no-route` text now covers one shared Wi-Fi
too (one of the two can switch to mobile data).

_Since guests get TURN (2026-12-06, §2.4)_, the third argument is "signed
in, or the room holds TURN" (`PartySessionService.turnInRoom`). A guest
with a relay set hears the plain `no-route`, because signing in would add
nothing. `no-route-guest` and its Sign in button are left for a guest whose
room holds none: an api-time from before the change, or a fetch that failed.

**What the reports should settle.** The `turn-creds` entry and the attempt's
`transport` (`stun-only` with `signed-out`, or `turn-not-gathered`), the
local and remote candidate counts (`relay:0` on both sides means no TURN in
the pairing), and the join `stage` (`pairing` is a route failure,
`announced` is signaling). A `turn-not-gathered` while signed in points at
the relay or a network that blocks 3478 on UDP and TCP, which TLS on 443
(phase B) would answer. Guests in `stun-only` point at opening the TURN
endpoint to guests (`@Public()` with a per-IP throttle, §2.4), an api-time
change.

## §10 Open items

§5's tickets 1–3 and 5–10 have landed: the contract, api-time's endpoint
(production mints, doc 49 §7.1), phase A of the relay (accepted 2026-10-07
under #1626), the client, the rejoin and follow fixes, the floor-host bench
and the diagnostics. Guests get TURN since 2026-12-06 (§2.4).

- #1631 §5's ticket 4, TURNS over TLS (phase B): a certificate, 5349 and
  the 443 aux listener. Merged and staged off; still off on 2026-12-02 (§7).
  Doc 49 §7.5 names the ticket.
- none (a deployment question for the owner, which this repository cannot
  read or change) §7's IPv6 question: whether `turn.pmd-online.com` has an
  AAAA record and whether the live listener binds IPv6.
- none (proposed as a fleet ticket by job 10667) §8's clock-skew table, the
  two rows that break a feature: the Minecraft link's challenge expiry
  (`minecraft-link.store.ts` `armExpiry`; a fast device can never link) and
  the register attestation's 24 h expiry (`registry.service.ts`,
  `dojo-seal.ts`, `dojo-session.service.ts`) are still read against
  `Date.now()` rather than `GAME_CLOCK`.
- #5525 §8's sync row: `savedAt` is stamped by the device clock and ordered
  against another device's.
- none (cosmetic, recorded by the 2026-12-04 audit with no fix planned) §8's
  other rows: chat line order, a visitor's bed growth, expiry labels and
  run reports' `startedAt`.
- none (optional upstream change, not ours to schedule) §8: an injectable
  clock in Trystero's Nostr strategy would let
  `patches/@trystero-p2p__nostr@0.27.0.patch` go.

