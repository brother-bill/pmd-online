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

Rows: same LAN, cone NAT, symmetric NAT, UDP blocked (TURN over TCP),
150 ms RTT, 2% and 10% loss, and a link drop (recovery, then cleanup).

## What a row asserts

- **The pair ICE nominated, as both pages hold it** (`settledPairs`), is of
  the row's expected type: direct (srflx/prflx at 203.0.113.x) over a cone
  NAT, a relay end over a symmetric NAT, a TURN/TCP relay with UDP blocked.
  That pair is the controlling page's selected pair, which it must have
  nominated, and the same pair (ends swapped) among the controlled page's
  nominated pairs whose checks succeeded (`iceReadouts`).
- **Not each page's own selection.** The controlled page may go on sending
  on another pair that passed its checks after the controlling page
  nominated a better one. rtt-150 went red that way in singularity run
  42256351626: B on srflx -> srflx while A still sent to B's relay, both
  pages connected. When a page is sending on something other than the
  agreed pair, the row's `[webrtc-matrix]` line says so
  (`sending on: ...`).
- **The party works**: the players see each other and a Dojo seat taken on
  one screen shows on the other, which crosses the data channel.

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
