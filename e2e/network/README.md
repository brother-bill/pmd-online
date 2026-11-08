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
  host socket's `0x1EFF`: 1845501951 against 1845501695). The signaled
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

### The fix: no trickling, and a wait bounded at 2 s

Both causes are outside the app: Chromium's prflx ranking, and Trystero
0.26 dropping a connected peer's signals (the offerer stops forwarding its
candidates once connected, and the answerer returns early on every signal
from a live peer). So the party sends no candidate on its own any more:
`trickleIce: false` in `PartySessionService`'s join config, and each offer
and answer carries the candidates gathered for it. Every check a page
receives then comes from a candidate it already knows by type and priority.

How long a description waits is the app's (`boundIceGathering`,
`shared/lib/multiplayer/bounded-ice-gathering.ts`, passed to Trystero inside
its `rtcPolyfill`): until gathering ENDS, and never longer than
`BALANCE.partyIceGatherCapMs` (2 s), after which it goes with what has been
gathered. Trystero on its own gets both ends wrong:

- **Too early.** It sends 150 ms after the last relay candidate, and a
  TURN/TCP relay candidate typically comes a TURN round trip after the UDP
  one. On a build that kept that rule, loss-10 failed 1 of 2: A's answer
  carried its relay/udp but not its relay/tcp, A's checks from the TCP relay
  reached B as a prflx, and a prflx outranks every signaled direct
  candidate (type preference 110 against srflx's 100), so B chose A's relay.
- **Too late.** With no relay candidate it waits for gathering to end or
  15 s. Production's TURN is `turn:turn.pmd-online.com:3478` over UDP and
  TCP, nothing on 443, so on a network that drops 3478 gathering does not
  end and every offer and answer would wait the whole 15 s.

The row's assertion is unchanged but for one case it could not read. Since
Chromium stops gathering once a pair is strongly connected, a page whose
first check connects before its STUN answer is back learns its own NAT
mapping from the check, as a local prflx, and getStats withholds a prflx
candidate's address (`''`, as same-lan's prflx ends always read). Both
pages were on one direct pair, but `expectSrflx` demanded `203.0.113.x`
of an address it cannot see. It now holds a local address to the NATs'
only where the page reports one (a withheld one passes only as prflx).

Measured the same way, 2026-11-08 (rows: two CPUs; starved: two CPUs with
three busy loops beside the browsers):

| row | trickling (before) | no trickling, wait bounded at 2 s |
|---|---|---|
| rtt-150, starved | 6 of 8 failed | 0 of 8 (and 0 of 8 on a first bounded build that sent at the relay plus 150 ms) |
| same-lan, starved | (#1357's numbers) | 0 of 6 failed |
| loss-10 | 0 of 10 failed | 1 of 33 failed (below) |
| cone-nat, symmetric-nat, udp-blocked, loss-2, link-drop | | 0 of 2 failed each |
| TURN unreachable (3478 dropped, STUN answering) | | 0 of 2 failed; linked 3.0 and 4.1 s after Join |

The one loss-10 failure is not the split: both pages sent on one pair, A's
TURN/TCP relay. A's STUN request was lost, its TCP relay (TCP retransmits on
its own) was the first candidate it gathered, its checks from it passed at
once because the NAT rows' TURN server is 0 ms away, and Chromium stopped
gathering there, so A never had a srflx candidate to offer. That is an ICE
agent race over a lossy link, and 1 of 33 against 0 of 10 does not tell
whether the description's wait changes its odds.

The cost is the wait. From Join to linked, rtt-150 starved took 2.4-4.5 s
(the party dialog included). Where gathering never ends, as with UDP
blocked or TURN unreachable, each side waits the full 2 s: udp-blocked linked
5.1-5.5 s after Join, and with TURN unreachable 3.0-4.1 s, where
Trystero's own wait would have been 15 s for the offer and 15 s again for the
answer (`bounded-ice-gathering.spec.ts` drives the installed Trystero's
`peer.mjs` to show both).

## loss-10 on A's TCP relay (#1358's 1 of 33): under investigation

Measured 2026-11-08 with a two-browser harness that runs the app's ICE
flow (no trickling, each description waiting for gathering to end or 2 s)
over the row's cone-nat topology but boots no game, with 10% loss each way
on A's link from nftables `numgen random` drops at ingress (that box has no
`sch_netem`):

- **0 of 100 failed** with the STUN/TURN server 0 ms away, once both pages
  sent the party's 3 s presence beat. Without any traffic after the data
  channel opened, 3 of 84 failed as splits. A controlled page ranks its
  nominated pairs by the last data it received on each before their
  priority (libwebrtc's `BasicIceController::CompareConnections`), so a
  page that heard nothing more never left the pair the handshake crossed.
  The app's presence beat closes that gap, so a harness that sends nothing
  measures a race the app does not have.
- **0 of 12 failed** with six busy loops beside the browsers. Busy loops do
  not starve a renderer the way two software-rendered games do, so the
  mechanism #1358 saw (A's host candidate still waiting on its mDNS name
  when its first relay pair connected) needs the real row.
