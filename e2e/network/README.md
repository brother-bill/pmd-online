# The WebRTC network matrix (`@network`)

Two real browsers form a party over each of a set of real network
topologies (`webrtc-matrix.spec.ts`). It is not part of the e2e suite and
not the deploy gate (that pairs through the loopback relay,
`helpers/turn-relay.ts`). The superproject's `e2e-network-nightly.yml` runs
it once a night.

```bash
pnpm run e2e:build            # from apps/pmd-online/; Playwright only serves the build
pnpm run test:e2e:network     # config e2e/network.config.ts
```

## What a row builds

- **A topology** from unprivileged network namespaces (`topology.ts`:
  `unshare -rUn`, veths, bridges, nftables NAT, `tc netem`), with each
  browser in its own namespace (`chromium-in-netns.sh`).
- **A real STUN/TURN server** (UDP and TCP, `helpers/turn-server.ts`) on the
  topology's "internet" (`public-services.mjs`), and an HTTP bridge back to
  the host for the app and the CDN (`http-bridge.ts`).
- **Production's ICE shape**: the app gets those servers through
  `__pmdTestApi.useIceServers` with policy `all`, so ICE picks the route
  itself.

Rows: same LAN (its STUN/TURN 100 ms away), cone NAT, symmetric NAT, UDP
blocked (TURN over TCP), 150 ms RTT, 2% and 10% loss, and a link drop
(recovery, then cleanup).

## What a row asserts

- **The pair the session uses** (`settledPairs`) is of the row's expected
  type: direct (srflx/prflx at 203.0.113.x) over a cone NAT, host on one
  LAN, a relay end over a symmetric NAT, a TURN/TCP relay with UDP blocked.
  "Uses" means both pages send on it: each page's transport
  `selectedCandidatePairId`, the two the same pair seen from both ends
  (`mirrors`), on two reads a second apart. It is read again until it holds
  or 15 s pass, because the first pair to pass its checks is selected at
  once and Chromium moves to a better one when that one's checks pass.
- **Not a nominated pair** (#1347 asserted on the controlling page's pair
  and its nominated mirror): Chromium marks several pairs nominated, so a
  nomination does not say what carries the traffic.
- **Not one page's selection either.** In rtt-150 of singularity run
  42256351626, B sent srflx -> srflx while A sent to B's relay, both pages
  connected. Pages that are not on one pair fail the row and say so.
- **On a red row, both pages' whole pair tables are logged**
  (`[webrtc-matrix]` lines): each pair's state, whether it is nominated,
  the bytes it sent and received, and which one the page sends on. That
  tells a direct pair whose checks failed (the topology or the app) from one
  that passed but was not chosen (Chromium's selection).
- **The party works**: the players see each other and a Dojo seat taken on
  one screen shows on the other, which crosses the data channel.

The summary's `state (failed)` line is the failure report's own heading
(`reportState`), not a connection state: each page's connections are listed
under it with their connection and ICE state.

## Why same-lan could end on the relay (nightly runs 42391798804, 42498467187)

Reproduced on 2026-11-08 by driving the row's own steps (`Topology`,
`localSignalling`, `openApp`, `iceReadouts`) outside the test runner, with
every candidate logged in both pages: 2 of 10 rows on a quiet box, and 1 of 10
on a loaded one, settled on `relay/udp 203.0.113.10 -> prflx`, the nightly's
failure. The cause is a race the topology made unfair:

- **The host candidate is the LAST one a page gathers.** Chromium names it
  through mDNS (`<uuid>.local`), a round trip from the renderer through the
  browser to the network service's responder, while srflx and relay need only
  the network. With two software-rendered games on the box, srflx took
  300-900 ms and the host candidate came 300-500 ms after it, often after
  both relay candidates.
- **Nothing on the topology's "internet" is any distance away.** STUN/TURN
  answers in well under a millisecond, so a pair through the relay passes its
  checks, and the data channel opens, about as fast as a pair across the LAN
  bridge could.
- **Once a pair is strongly connected, Chromium stops gathering**
  (libwebrtc's `stop_gather_on_strongly_connected`, on by default), so a host
  candidate still waiting on its mDNS name is never emitted at all.
- **Once its data channel is open, Trystero 0.26 ignores every later
  signal from that peer** (`createSignalHandler`: a live `connectedPeer`
  returns early), so a host candidate emitted just before the open is
  dropped on the far side.
- **Nothing else on the LAN pairs directly.** The router does no hairpin
  NAT, so srflx -> srflx between the two peers fails, and when neither host
  candidate crossed, the relay pair is the only one that works.

mDNS itself works on the bridge (multicast is flooded, `br_netfilter` or
not), and a host pair forms every time its candidate is there in time.

So the same-lan row puts its STUN/TURN server where a player's is, across
the internet: `servicesRttMs` (100 ms, `SERVICES_ACROSS_THE_INTERNET_MS`),
which the suite's TURN server applies to every packet that reaches it
(`TurnServerOptions.rttMs`; the HTTP proxy is not delayed). A relay pair then
needs several round trips the LAN pair does not, and the host candidates
cross first. Ten rows each, 2026-11-08: at 0 ms the relay pair won 2 of 10;
at 50 ms none, though one page's host candidate missed once; at 100 ms none,
with both pages' host candidates crossing every time. The assertion is
unchanged: host or prflx on both ends.

The rows across NATs keep the server at 0 ms: their direct pair crosses
the same internet the relay does, so a delay on the server alone would
favor it unfairly.

How it was measured: the row's own steps driven from a Node script through
`playwright-core`, outside the test runner, on a box whose `/proc/sys` is
writable only inside a fresh pid and mount namespace, with an init script
logging every local and remote candidate and each data channel's open time
in both pages.

A row the app cannot pass today carries `knownGap` (`test.fail`). No row
does today: `link-drop-cleanup` did until Trystero 0.26, whose shared peer
destroys a peer it clears on close, and is now a regression guard.

## Where it can run

It needs unprivileged user namespaces and, for the degraded rows,
`sch_netem`. Where either is missing a row fails with the reason
(`requireNetworkLab`) and never skips. A container whose `/proc/sys` is
read-only cannot build a topology either (`sysctl: permission denied`), and
fleet agent jobs cannot run Playwright at all (`config/fleet-e2e-guard.mjs`).

A red row explains itself in the run (`diagnostics.ts`): a timeline, each
connection's state history and selected pair, and the party log.
`PMD_NETLAB_DEBUG=1` adds the pages' failed requests and the HTTP bridge's
upstream errors.

## Why rtt-150 could end on two pairs (nightly runs 42391798804, 42508747090)

Reproduced on 2026-11-08 with the row's own steps driven outside the test
runner, A's link delayed 75 ms ± 10 ms (normal, reordering) each way by a
userspace stand-in for netem (that box's kernel has no `sch_netem`): 0 of 10
failed on a quiet box, 0 of 8 on two CPUs, and 6 of 8 on two CPUs with three
busy loops beside the browsers. Every failure was the nightly's `A srflx ->
relay; B srflx -> srflx`, and none converged within 45 s. Chromium's own ICE
log (`--vmodule=*/webrtc/*=1`) and a STUN log on A's link show why:

- **A learned B's addresses only from B's checks.** Under load B gathered
  its srflx and relay candidates 1.4 s after its offer, after A's answer was
  back, and its connectivity checks reached A before its trickled
  candidates did. A connected first, and Trystero 0.26 drops a peer's
  signals once it is connected (`createSignalHandler`, and the offerer's own
  `!state.connectedPeer` guard), so they never arrived at all. A knew B's
  direct and relayed addresses only as peer-reflexive candidates.
- **A prflx candidate from a TURN-relayed check outranks one from a direct
  check.** Its priority is the check's PRIORITY attribute, which Chromium
  builds from the sending candidate's local preference, and Chromium gives
  its TURN candidates a higher one (B's relay/tcp `0x1FFF` against its
  host socket's `0x1EFF`: 1845501951 against 1845501695). The signalled
  candidate would correct it (srflx 1677729535, relay 16785407), but none
  came.
- **The delay is what makes both pairs nominated.** The controlling side
  nominates every pair it checks while none is writable yet (libwebrtc's
  semi-aggressive nomination), and at 150 ms every first check goes out
  before the first answer is back. So on the controlled side both pairs
  are nominated and priority decides, and on a controlling A the relay
  wins outright.
- **The direct pair is then pruned for good.** A switched to the relay
  pair ("candidate pair state changed") and pruned the direct one, a pair of
  lower priority on the same network (`Connection pruned`). A pruned pair
  is write-timed-out and never pinged again (A sent 3 checks to B's srflx in
  the first 90 ms, all answered, then none in 50 s), so neither B's
  nomination nor B's data on it brings A back. B knows the real candidate
  types, ranks the direct pair first and prunes its relay pair: the pages
  send on different pairs until the row ends.

So the party sends no candidate on its own any more: `trickleIce: false` in
`PartySessionService`'s join config, and each offer and answer carries the
candidates gathered for it (Trystero sends it once a relay candidate is in
and 150 ms pass with no new one, or gathering ends, or 15 s pass). Every
check a page receives then comes from a candidate it already knows by type
and priority. The row's assertion is unchanged. Measured the same way,
2026-11-08, two CPUs with three busy loops beside the browsers: rtt-150
failed 6 of 8 rows with trickling and 0 of 8 without. Without trickling,
same-lan passed 10 of 10 on two CPUs and 8 of 8 starved, and cone-nat,
symmetric-nat, udp-blocked, loss-2, loss-10 and a link drop (re-formed, one
live connection each) passed 2 of 2 each. The cost is the wait for a page's
own relay candidate before its offer or answer goes: about a second more
from Join to linked in the starved rows (6.8 s to 7.8 s on average, the
party dialog included).
