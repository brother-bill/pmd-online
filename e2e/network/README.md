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

## The coturn rows: production's relay, not a stand-in

`helpers/turn-server.ts` is ours, so a row over it says nothing about the
relay players use. Ten rows run that relay: `coturn-eu-*` on today's config
and `coturn-na-*` on the planned North American one's
(`coturn/na.values.yaml`: user 120, total 600, max-bps 20833, no TLS).

| Row | Spec | Asserts |
|---|---|---|
| `symmetric-nat` | `webrtc-matrix` | two players pair through coturn, and every relay end is its address |
| `udp-blocked` | `webrtc-matrix` | the same, both ends relayed over TCP |
| `denied-peers` | `coturn-limits` | CreatePermission and ChannelBind answer 403 for each private range and each machine in the chart's list; a player's address and the relay's own are allowed |
| `quotas` | `coturn-limits` | the allocation past `user-quota` answers 486, and so does a new user's once `total-quota` is reached |
| `max-bps` | `coturn-limits` | of a stream at four times `max-bps`, coturn's exporter counts `max-bps` relayed |

- **Nothing about the relay is copied here.** `coturn/render.ts` runs
  `helm template` on the relay's chart with its release's values and takes the
  image, `turnserver.conf`, the init script and the arguments from the result.
  The limits rows read the quotas from that config too. A chart change is
  tested as it is.
- **The image is the one the chart pins**, pulled by digest and unpacked to
  `~/.cache/pmd-coturn` (`coturn/image.ts`: 6 s once, no docker). A topology's
  namespaces belong to an unprivileged user, so coturn runs in them with
  `chroot` (`coturn/coturn.ts`), on its real addresses. It is up in under 1 s.
- **Credentials are minted by api-time's own `TurnCredentialsService`**, compiled
  from its checkout (`coturn/mint.ts`): player A as an account, B as a guest.
- **What differs from production:** coturn runs as the namespace's root and
  without the pod's CPU and memory limits, and its secret and certificate are
  made for the run. TURN over TLS is served but no row pairs over it.

To run them, on top of what the matrix needs (below):

```bash
export PMD_TURN_INFRA_DIR=<checkout of the maintainers' infrastructure repository>
export PMD_API_TIME_DIR=<checkout of api-time>   # default: ../api-time
pnpm run test:e2e:network                        # needs helm and openssl
```

The chart is not public. What happens without `PMD_TURN_INFRA_DIR` depends on
where the matrix runs (`coturn/gate.ts`):

- **On your own machine** (`CI` unset) the coturn rows skip, and say so. The
  other rows run.
- **Under CI** (`CI` set) the coturn rows FAIL, with "PMD_TURN_INFRA_DIR is not
  set". A skip there would turn the nightly green without testing the relay.

**Proof that they can fail:** `PMD_COTURN_BREAK=secret` gives coturn another
secret than api-time's, and `PMD_COTURN_BREAK=<setting>` drops that setting's
lines from the config. Tried on 2026-12-23: `secret` failed all three `eu`
limits rows (401) and `coturn-eu-symmetric-nat` (never linked), and
`denied-peer-ip`, `user-quota` and `max-bps` each failed their row on both
configs. Without `max-bps` coturn refuses to start, because the config still
sets `bps-capacity`.

**A gap:** the machines a relay must refuse are read from the chart's list, so
a machine missing from that list is not noticed here. The chart's own test
names them.

**The deploy gate keeps `turn-server.ts`** (`dojo-seal`). Time is not the
reason. The deploy runners refuse the user namespaces coturn runs in here, the
gate pairs on 127.0.0.1, which production's config denies as a peer, and a
deploy would come to depend on the chart, helm and an image pull.

Measured 2026-12-23 on the fleet box, one worker: the browser rows took 40-58 s
each, as `symmetric-nat` and `udp-blocked` do over `turn-server.ts` (40-58 s);
the six limits rows took 44 s together.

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
- **Not one page's selection either.** In rtt-150 of CI run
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
- **Once its data channel is open, Trystero 0.27 ignores every later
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
(`requireNetworkLab`) and never skips. The only rows that ever skip are the
coturn rows, and only outside CI (above). A container whose `/proc/sys` is
read-only cannot build a topology either (`sysctl: permission denied`), and
automated agent jobs cannot run Playwright at all (`config/fleet-e2e-guard.mjs`).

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
  candidates did. A connected first, and Trystero (0.27 too) drops a peer's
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
`features/multiplayer/lib/bounded-ice-gathering.ts`, passed to Trystero inside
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
| loss-10 | 0 of 10 failed | 1 of 33 failed (below, and "Why loss-10 could end on A's relay") |
| cone-nat, symmetric-nat, udp-blocked, loss-2, link-drop | | 0 of 2 failed each |
| TURN unreachable (3478 dropped, STUN answering) | | 0 of 2 failed; linked 3.0 and 4.1 s after Join |

The one loss-10 failure is not the split: both pages sent on one pair, A's
TURN/TCP relay. A's STUN request was lost, its TCP relay (TCP retransmits on
its own) was the first candidate it gathered, its checks from it passed at
once because the NAT rows' TURN server is 0 ms away, and Chromium stopped
gathering there, so A never had a srflx candidate to offer. That race is
the answering page's, and it is fixed since: "Why loss-10 could end on A's
relay" below.

The cost is the wait. From Join to linked, rtt-150 starved took 2.4-4.5 s
(the party dialog included). Where gathering never ends, as with UDP
blocked or TURN unreachable, each side waits the full 2 s: udp-blocked linked
5.1-5.5 s after Join, and with TURN unreachable 3.0-4.1 s, where
Trystero's own wait would have been 15 s for the offer and 15 s again for the
answer (`bounded-ice-gathering.spec.ts` drives the installed Trystero's
`peer.mjs` to show both).

### The cap waits for one routable candidate (2026-12-02)

The cap used to send whatever had been gathered, even nothing. Without
trickling, a candidate gathered after the description has gone never
reaches the far page, so a description with no srflx or relay candidate
cannot connect. The attempt then fails ICE at 15 s, and Trystero tries
again only after its own timers let it go, about 20 s an attempt. Deploy
run 46789465463 failed this way (`cafe-song-party`, "A never met the other
player" after 45 s). On a loaded runner each page took 4.6 s to gather its
one relay candidate (relay-only, the suite's loopback TURN), so both the
offer and the answer left at 2 s with no candidates. The second attempt
linked 58 s after Join. The same failure reproduced 3 of 3 times on two CPUs,
with four busy loops beside the browsers and 10x CPU throttling on both pages.

Now, at the cap, a description goes only if it holds a srflx or relay
candidate. Without one, it goes at the first one gathered, when gathering
ends, or at `BALANCE.partyIceGatherBackstopMs` (10 s, under Trystero's
15 s), whichever comes first. A connection with no STUN or TURN server
counts a host candidate. Nothing changes where a routable candidate comes
within 2 s, which is every row above: with TURN unreachable, STUN still
answers. Under the same load, two runs linked 10-20 s after Join, on the
first attempt.

## Why loss-10 could end on A's relay (#1358's 1 of 33)

Reproduced on 2026-11-08 with the row's own steps (`Topology`,
`localSignalling`, `openApp`, `iceReadouts`, the settle read) driven
outside the test runner on two CPUs, each page's description read back
after it linked. That box has no `sch_netem`, so the 10% loss each way on
A's link was nftables `numgen random` drops at ingress on both ends of it
(an egress netfilter drop returns EPERM to the sender, where netem's loss is
silent). On #1358's build, **4 of 60 rows failed**, each as #1358's one did:
both pages on one pair through A's relay (three TCP, one UDP), with A
answering. In those four, A's answer carried one candidate type, relay.

- **Only the answering page checks while it gathers.** An offer waits for
  its gathering to end before it goes, and its page has nothing to check
  until the answer comes. The answering page sets the offer, with every
  candidate in it, and then gathers for its answer, so its ICE agent checks
  pairs as each local candidate appears.
- **On a lossy link a relay candidate can come first.** A's first STUN
  request is lost, Chromium retries it 250 ms later, and the TURN/TCP
  allocation (TCP retransmits on its own) is ready before that. The host
  candidate waits on its mDNS name (same-lan's section). A check from the
  relay to B's srflx passes at once on a TURN server 0 ms away.
- **Then Chromium stops gathering** (`stop_gather_on_strongly_connected`).
  The bounded wait sees gathering end, and the answer goes with what was
  there. With no host or srflx candidate, A's UDP socket holds no
  connection at all, so the relay pair is the only one either page has.
- **It is not rare in the answers, only in the outcome.** On that build,
  57 of the 60 answers were cut short. Of A's 30 answers, 5 had no srflx
  and 24 no host, and the 4 with neither are the 4 rows that failed.

### The fix: the answering page checks nothing until its own wait ends

`boundIceGathering` also holds the offer's candidates back. Its
`setRemoteDescription` takes an offer without its candidate lines
(`splitCandidates`), and holds them, and any candidate a trickling peer sends
meanwhile, until the answer's wait ends (gathering over, or the 2 s cap).
Then they are added. No pair connects before the answer's candidates are
gathered, so gathering is never cut short, and every answer carries what an
offer carries.

| loss-10, two CPUs | rows failed | answers carrying host, srflx and relay |
|---|---|---|
| #1358's build | 4 of 60 | 3 of 60 |
| holding the offer's candidates | 0 of 120 (two runs of 60) | 120 of 120 |

0 of 120 against 4 of 60 is p = 0.012 (one-sided Fisher). The other rows
on the fixed build, 4 each: cone-nat, symmetric-nat, udp-blocked and
same-lan all settled on their row's pair, and 40 rows at 20% loss failed
none (nor did 40 on #1358's build, where 32 of the 40 answers were cut
short).

The cost is the answer's gathering, which the cut-short answers used to
skip. From Join to linked, loss-10's median went from 4.6 s to 5.1-5.3 s
(p75 5.4 s to 5.9-6.2 s). udp-blocked, where every wait runs to the cap
anyway, linked in 6.6-7.1 s before and 6.5-7.7 s after.

### Not the topology

#3764's follow-up asked whether the NAT rows should put STUN/TURN across
the internet, as same-lan does. That would only slow the relay down. The
race is the app's: a player whose STUN answer is lost, whose TURN is near
and whose host candidate is slow can lose it too. With TURN 30 ms away, a
TCP relay pair (a handshake, two Allocates, a permission and a check: about
five round trips) still connects before a STUN retry sent 250 ms after the
first request is answered. The NAT rows keep their server at 0 ms, which
makes the race as likely as a topology can.

### Two things the measuring taught

- **A harness that sends nothing after the data channel opens measures a
  race the app does not have.** A game-less two-browser harness with the
  app's ICE flow split 3 of 84 rows. A controlled page ranks its nominated
  pairs by the last data each one received, before their priority
  (libwebrtc's `BasicIceController::CompareConnections`), so a page that
  heard nothing after the handshake stayed on the pair the handshake
  crossed. With the party's 3 s presence beat, 0 of 100 failed.
- **That harness never lost the race at all, with or without six busy loops
  beside it.** Its host candidate came at once. The race needs the real
  row, two games starving their renderers on two CPUs, where the mDNS name
  comes late.
