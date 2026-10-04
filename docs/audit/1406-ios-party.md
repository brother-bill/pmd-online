# #1406: iOS party failures. Two-browser reproduction and repair scope

Investigated 2026-10-04, from 06:39 to 08:05 UTC, by a fleet job. This
document records evidence; it does not change production transport.

- **Builds.** pmd-online `2d516b8d`: the harness commit. The production code
  is identical to `f715b9fa`, ticket 1 (#588); only a test-API read hook was
  added. The app was built with `ng build --configuration e2e`.
- **Libraries.** Trystero 0.25.2 (`@trystero-p2p/core` 0.25.2), Playwright
  1.60.0, Node v22.23.2.
- **Browsers.** Chromium 148.0.7778.96 (headless shell) and WebKit 26.4
  (Playwright's WPE build, user agent `Version/26.4 Safari/605.1.15`).
- **Machine.** Linux 5.15 (WSL2), one Docker container behind one NAT, 4 CPUs
  by cgroup quota, and a 512-task pids cgroup.

Machine-readable results, sanitized (enums, counts and millisecond offsets
only):

- [`1406-ios-party-probe.json`](1406-ios-party-probe.json): Node probe, 8
  series.
- [`1406-ios-party-app.json`](1406-ios-party-app.json): the app itself, 3
  engine pairs × 6 steps.

Neither file contains SDP, candidate strings, addresses, relay URLs, room
ids, peer ids, share codes or TURN credentials. A grep for IPv4 patterns
matches only the kernel version string.

## 1. Verdict

| | Status | Evidence |
|---|---|---|
| **Reproduced mechanism** | On this machine, every pair that includes WebKit fails at ICE: WebKit/WebKit 2/2 probe runs and 1/1 app run; Chromium/WebKit 2/2 and 1/1. Signalling works (6/6 relay sockets open). SDP crosses, and the remote candidates arrive (mDNS host ×2, srflx ×4), but no candidate pair ever connects. ICE fails about 16–19 s after the join, and Trystero reports `could not connect to peer … after exchanging SDP`, which the app records as attempt failure `pairing`. | §3.1, §4 |
| **Isolated cause, on this machine** | WPE WebKit on Linux publishes `.local` mDNS host candidates that nothing here can resolve. Chromium resolves Chromium's, even across separate browser processes, so Chromium/Chromium pairs host→host. srflx pairs would need NAT hairpinning, and this path has none. Trystero's own test-only `_test_only_mdnsHostFallbackToLoopback` makes WebKit/WebKit pair in 2/2 runs and Chromium/WebKit in 2/2. | §3.1 |
| **What rescues it** | A TURN-only server (local coturn with `--no-stun`). WebKit/WebKit then pairs in 2/2 runs under the production DEFAULT ICE policy, with a relay pair selected (`relay->prflx`, `host->relay`). | §3.3 |
| **Likely explanation for iPhones (not proven)** | The same class of failure, "no usable direct candidate pair", is what doc 52 §1 lists for iPhones: cellular CGNAT or symmetric NAT, routers without hairpinning, and iOS mDNS. In that class only a relay connects. Five facts bear on whether an iPhone got one:<br>1. **Guests never get TURN.** Both e2e players read `turn: signed-out`.<br>2. **api-time prod's TURN config is unknown.** The route exists (401 when unauthenticated; a bogus path gives 404), but whether it answers 200 or `503 turn_unconfigured` cannot be seen without credentials.<br>3. **TURNS/443 is staged off.** A network that blocks UDP and TCP 3478 gets no relay.<br>4. **The live relay range is 1,000 ports.** That caps relay-capable signed-in party clients at about 25 at once (§6).<br>5. **Credentials that arrive late never reach Trystero's pooled offers** (§3.4). | §3.3–3.4, §5, §6 |
| **Untested real-iOS behaviour** | iOS Safari's Bonjour mDNS (iOS registers and resolves `.local` through mDNSResponder; WPE does not), carrier NAT behaviour, iOS suspending a backgrounded page, iOS WebRTC timing, any particular router. Two contexts or processes on one machine validate none of these. | §7 |
| **Production evidence** | **Sentry:** the requested window, 2026-10-04T23:00Z–2026-10-05T00:00Z, **had not occurred** when this investigation ran (it ended 2026-10-04T08:05Z). This environment also has no Sentry token. No other date was substituted. **Server:** the deployed route exists; the production TURN listener answered one STUN binding on UDP 3478; the infra repo's state was read at `ec669c4`. Zosma logs cannot show an ICE exchange and were not used. | §5 |

**What this does NOT show:** that iPhones fail for the mDNS reason seen here.
The one-machine WebKit failure is a WPE/Linux and container artefact of the
same class. It is a controlled reproduction of "no direct pair, and no relay
means no party", which is the class the iOS reports fit. It is not a
reproduction of an iPhone.

## 2. What was built

- **`docs/audit/probe-party-connect.mjs`, extended.** It existed before for
  Chromium only, and every run disabled mDNS.
  - `--browsers chromium|webkit|chromium,webkit` selects the engines.
  - `--mdns default` is the default: each engine's normal host candidates.
  - `--mdns disabled` is the old behaviour, kept only as a comparison and
    labelled `disabled (legacy Chromium comparison)` in every row.
  - `--processes separate` gives each side its own browser process, the
    nearer stand-in for two devices.
  - `--coturn <turnserver>` starts a local coturn on a free port with a
    random secret that exists only for that run; its log, pid file and
    database are deleted on exit. `--coturn-no-stun` stops it answering STUN.
  - Every page builds its connections through ticket 1's
    `observePeerConnections`, and every row gets a per-side diagnosis:
    `paired`, `no-signalling`, `no-pairing`, `ice-failed` or
    `pairing-incomplete`.
  - New scenarios: `mismatch`, `signalling-blocked`, `ice-blocked`,
    `mdns-loopback`, `turn-default`, `turn-forced-relay` and `turn-late`.
- **`e2e/probes/party-connectivity.spec.ts`, with its own
  `e2e/party-connectivity.config.ts`**, which selects only that spec.
  - It uses `helpers/boot.ts` (`openApp` / `playFromMenu`) and
    `helpers/world-relay.ts` (a local `apps/pmd-world` and its ticket stub).
  - Two browser processes run with distinct world identities. Each pair
    joins Zosma first; world visibility is asserted separately.
  - The party is then made through Play Together: Create, then the code
    typed into Join.
  - A link counts only when both sides hold a party peer, both received that
    peer's presence over P2P, and both timed an app ping round trip.
  - Steps: `world`, `mismatch`, `cold-join`, `reload`, `lifecycle` (synthetic
    visibility) and `blocked`.
  - Projects: Chromium/Chromium (`required`), then WebKit/WebKit and
    Chromium/WebKit (`record`). They are chained by `dependencies`, so one
    pair runs at a time (see §7).
- **`__pmdTestApi.partyConnectivity()`**, behind the debug-hooks gate. It
  returns ticket 1's attempt snapshots and connectivity line, and strips the
  room id, peer ids and relay URLs that `connectionDiagnostics()` carries.
- **`zosma-party.spec.ts` is untouched.** It still cuts P2P signalling on
  purpose.

## 3. Node probe results (`1406-ios-party-probe.json`)

### 3.1 Baseline, the engine matrix, and isolating mDNS

| Series | Scenario | Runs | Outcome | Selected pair | Remote candidates applied / seen by checks |
|---|---|---|---|---|---|
| cc-shared (Chromium, one process) | pinned | 2 | paired 2/2, joinMs 334–381 | host→prflx, host→host | mDNS host 1 / host 1 or prflx 1 |
| cc-separate (Chromium, two processes) | pinned | 3 | paired 3/3, joinMs 248–334 | host→host ×2, host→prflx | mDNS host 1 / host 1 or prflx 1 |
| cc-legacy (`--mdns disabled`, legacy comparison) | pinned | 2 | paired 2/2 | host→host | raw host 1 |
| ww-separate (WebKit, two processes) | pinned | 2 | **ice-failed 2/2**; first failure at +16.3–16.4 s | none | **mDNS host 2, srflx 4 / 0** |
| cw-separate (Chromium + WebKit) | pinned | 2 | **ice-failed 2/2**; first failure at +16.0 s | none | **mDNS host 2, srflx 4 / 0** |
| ww-separate | mdns-loopback (Trystero test-only rewrite) | 2 | paired 2/2, joinMs 1889–2418 | prflx→host | host 1 / host 1 |
| cw-separate | mdns-loopback | 2 | paired 2/2 | prflx→host | host 1 / host 1 |

Reading the WebKit rows:

- Candidates did reach the far side, in both directions. The offerer's are
  inside the pooled offer's SDP, so its side counts 0 applied; the
  answerer's trickle in.
- Not one became a usable pair.
- Rewriting `.local` to 127.0.0.1 fixes it, so on this machine the blocker
  is mDNS resolution plus the absence of a hairpinned srflx route.

One more detail: in WebKit, `getStats()` lists no `remote-candidate` entries
for those unusable candidates. Ticket 1's observer, which counts remote
types from stats, therefore reads `remote host:0 srflx:0 relay:0` for a peer
whose candidates did arrive (Ticket 2 below fixes this).

### 3.2 Controlled failures the diagnostics distinguish

| Scenario (cc-shared and ww-separate) | Runs | A / B diagnosis | Distinguishing facts |
|---|---|---|---|
| mismatch (same relays, different room ids) | 2 + 2 | no-pairing / no-pairing | sockets 6/6 open, 0 pairing connections, no join error. **Silent:** in the app the player just sees "Waiting for teammates…" |
| all-dead (relays that accept a socket but cannot carry an event) | 2 | no-pairing / no-pairing | the same facts as mismatch. **The diagnostics cannot tell these two apart.** |
| signalling-blocked (every WebSocket on B closed) | 2 + 2 | no-pairing / **no-signalling** | B: 0 sockets ever open |
| ice-blocked (B: `iceTransportPolicy: 'relay'`, no TURN; test-only) | 2 + 2 | **ice-failed / ice-failed** | SDP crossed; join error `pairing` at about +23.5–24.9 s; remote candidates applied but no pair |
| WebKit pinned (§3.1) | 2 | ice-failed / ice-failed | the same signature as the controlled ICE failure |

### 3.3 TURN, kept apart: credentials present, then gathered, then selected

| Series | Scenario | Gathered relay (pool / pairing) | Selected | Note |
|---|---|---|---|---|
| turn-cc-stun (local coturn answering STUN) | turn-default | 40 / 2 | **srflx→srflx**, not relay | Credentials present and relay gathered, but not selected. On one machine the local server's STUN answer is a LAN address, so every engine gets a working srflx pair. This is a fixture artefact. |
| turn-cc-stun | turn-forced-relay (test-only) | 40 / 2 | relay→relay, udp | The relay path works end to end. |
| **turn-ww-nostun** (TURN-only fixture, WebKit) | **turn-default** (the production policy) | 2 / 2 | **relay→prflx, host→relay**, paired 2/2, joinMs 1390–1426 | The same WebKit pair that fails without TURN pairs over a SELECTED relay with default ICE. |
| turn-ww-nostun | turn-forced-relay | 2 / 2 | relay→relay, paired 2/2 | WebKit reports no `relayProtocol`; Chromium reports `udp`. |

Pool counts cover only connections whose gathering completed inside the
run.

### 3.4 The late-credential path (`applyTurnCredentials()` and pooled offers)

Scenario `turn-late`, Chromium. A joins with no `turnConfig`, as it does
when `TurnCredentialsService.current()` answers `null` at its 1.5 s bound.
Two seconds later A replaces `config.turnConfig`, exactly as
`applyTurnCredentials()` does. B joins after that. Both sides are
forced-relay; this is a test-only diagnostic that makes TURN presence
observable.

| `aOffered` (A's selfId lower, so A's POOLED offer is used) | Runs | Result |
|---|---|---|
| true | 4 | **ice-failed 4/4.** A applied B's 4 relay candidates but had none of its own. Its pool was built at `joinRoom`, before the late set. |
| false (A answers with a fresh connection) | 2 | paired 2/2, relay→relay |

An exploratory run earlier the same morning gave 3/3 and 3/3. That run is
not in the JSON, because the diagnosis order was fixed between the two runs.

**Mechanism:** Trystero builds the 20-offer pool at warmup with that
moment's config (`strategy.mjs:95-96`; `offer-pool.mjs` `warmup()`).
`applyTurnCredentials()` reaches only `config.turnConfig`, which feeds
answerers and new offers, plus `getPeers()`, which lists connected peers
only. That is exactly what its own comment says
(`party-session.service.ts:464-468`).

**Impact under the default policy is unproven.** It matters only when the
late side's pooled offer is used AND the far side has no usable relay
either, for example because it is a guest. Measure it before fixing it
(§8, E3).

### 3.5 Reload, same-id retry, lifecycle (Chromium)

- **`reload`, probe:** rejoined 2/2, rejoinMs 186 and 3605, goodbyeMs 3–10.
- **App `reload` step:** B reloads; `PartyRejoinService` reports `rejoined`.
  B is back in the square about 4.7 s after the reload, and the link is up
  about 5 s after that: 9,682 ms from reload to link, ping 17 / 109 ms.
- **App `lifecycle` step, synthetic `visibilitychange`:**

  ```
  page hidden
  relay-lock pause open:6
  … 5 s …
  page visible
  relay-lock resume open:6 links live
  ```

  The link stayed up. A synthetic event does not suspend the page, its
  timers or its sockets the way iOS does, so this shows only that the
  handlers run as designed.

## 4. App-level results (`1406-ios-party-app.json`)

Run with `npx playwright test --config=party-connectivity.config.ts
--workers=2`: 14 passed, 4 skipped, 4.6 min. The skips are `reload` and
`lifecycle` for the two WebKit pairs, which never linked and so had no party
to rejoin.

| Step | Chromium/Chromium | WebKit/WebKit | Chromium/WebKit |
|---|---|---|---|
| world (Zosma, local relay) | both see each other | both see each other | both see each other |
| mismatch | no-pairing / no-pairing | no-pairing / no-pairing | no-pairing / no-pairing |
| cold-join (Play Together) | **paired**: presence both ways, ping 182 / 187 ms, host→host, 1.4 s | **ice-failed / ice-failed**: failure `pairing`, sockets 6/6, first failure about +18.8 s | **ice-failed / ice-failed**: first failure about +19.0 s on the WebKit side |
| reload | rejoined; 9.7 s from reload to link | skipped | skipped |
| lifecycle (synthetic) | stays linked; relay lock pause/resume logged | skipped | skipped |
| blocked (B's relay sockets closed) | B: **no-signalling** (sockets 0/6) | B: no-signalling | B: no-signalling |

In the `blocked` step, A's row reflects A's old connections to B's
previous, reloaded page; B's row is the one the step asserts.

Every player was a guest, so `attempt.turn = signed-out` on every attempt.

A WebKit quirk worth knowing for reports: after ICE `failed`, WebKit's
`connectionState` can stay `connecting`. Ticket 1 still records `pairing`
from Trystero's `onJoinError`.

## 5. Hypotheses from the brief

| Hypothesis | Finding |
|---|---|
| `TurnCredentialsService` timeout and late refresh | The code matches its doc: it answers within 1.5 s and the fetch continues to 8 s. A late set reaches every `watch` listener, so `applyTurnCredentials()` runs. A guest never fetches (`signed-out`). Not a defect on its own; its consequence is the pooled-offer gap below. |
| `applyTurnCredentials()` and pooled offers | **Reproduced** (§3.4) under a forced-relay diagnostic: 4/4 failures whenever the late side's pooled offer is the one used. Real-world impact unproven. |
| `JOIN_ROOM` callbacks | `onJoinError` fires only after an SDP exchange (`signal-handler.mjs:59-69`). A mismatched code or dead relays produce **no callback and no error at all**, so the attempt stays `failure: null` and the player waits forever. Ticket 1's observer marks `pairing` only once ICE leaves `new`, so a connection with no candidates on one side is invisible to it even though Trystero reported a post-SDP failure (the turn-late rows). |
| Pinned Nostr relays | Signalling worked in every run that was not deliberately blocked, in both engines. Between 3 and 6 of the 6 pinned relays were open, and one is enough. WebKit's first relay socket opened later than Chromium's: about 1.1–1.8 s against 0.1–0.2 s (`relayMs`). That is this WPE build's TLS stack, and it delayed nothing that mattered. **Not the cause here.** |
| `normalizeShareCode()` | Pure, and it cannot map two inputs to different valid rooms silently, because ambiguous characters are rejected. But the Join field's `maxlength="6"` (`party-dialog.component.ts:109`) truncates BEFORE normalization: a pasted `" QK7PW3 "` or `"QK7-PW3"` becomes `" QK7PW"` / `"QK7-PW"`, and the player sees "Codes are 6 letters/numbers", even though `normalizeShareCode` alone accepts both. Full-width input (`ＱＫ７ＰＷ３`, from a Japanese IME) is rejected outright. These are explicit errors, never a wrong room. Whether iOS users hit them is untested. |
| `PartyRejoinService` lifecycle | Reload and rejoin work (Chromium: 9.7 s from reload to link). The synthetic hidden/visible handling is as designed. iOS suspension is untested and cannot be tested here. |

### Production evidence

- **Sentry, `pmd-online` project.** The window, 2026-10-04T23:00:00Z to
  2026-10-05T00:00:00Z, was still in the future at 2026-10-04T08:05Z, when
  this ended. There is also no `SENTRY_API_TOKEN` or `~/.config/sentry`
  here. Nothing was substituted.
- **What Sentry can show once the window has passed.**
  - The `party/connectivity` warning (`Party connection failed: pairing |
    password | join-error | unavailable`) is sent at most once per session.
  - Its breadcrumbs carry only `{event, attempt}`
    (`crash-report.service.ts:201-205`). Sentry's own browser and OS fields
    say which engine failed.
  - **Nothing in the event says whether TURN credentials were present or a
    relay candidate gathered** (`mp-event-log.service.ts:166` passes no
    tags). Ticket 1 below closes that.
- **Server, read-only, 2026-10-04 about 07:50 UTC.**
  - `GET https://pmd-online.com/api/pmd/turn-credentials` without a bearer
    returns **401**; a nonexistent `/api/pmd/…` path returns **404**. So the
    deployed api-time has the route.
  - `turn.pmd-online.com` resolves, and its UDP 3478 answered one STUN
    binding request. No allocation was attempted, and no credential was
    used or minted against production.
- **Infra state**, singularity-infra `main` at `ec669c4` (2026-10-03), read
  from a fresh shallow clone:
  - The `pmd-turn` HelmRelease is unsuspended.
  - The runbook records "Running on hub-eu-1" on 2026-09-30, and its checks
    A–D have **empty** result rows.
  - `tls.enabled: false`.
  - `relayPorts.max: 50151`, with the comment "held at the firewall's live
    49152-50151 until the Terraform apply".
  - Quotas are 120 / 9000.
  - api-time's `PMD_TURN_SECRET` and `PMD_TURN_URLS` are set by hand in
    Configure → Environment, so the repo cannot say whether prod has them.

## 6. Relay assessment (the deployed coturn; no new relay is proposed)

Doc 52 proposed the relay; it does not prove the deployment. What the code
and the measurements support:

- **Host.** hub-eu-1: Hetzner cx33, Falkenstein, 4 vCPU / 8 GB, €8.49/month.
  It is shared with the k3s control plane, Flux, CNPG and the CI runner
  (`guidelines/platform/orchestration-plan-2026-09.md:132`).
- **Deployment and configuration status.**
  - coturn (chart image `coturn/coturn:4.18.0`) is deployed by Flux. The
    runbook records it running on 2026-09-30.
  - Smoke, denied-peer, expiry and TLS checks are unrecorded.
  - TURNS (5349, and 443 via `aux-server`) is staged off.
  - The firewall and relay range are at 49152–50151; the wider range is
    defined in Terraform but not applied.
  - api-time's prod environment is unknown.
- **Capacity.**
  - Allocations per signed-in client in a party room: **40**, measured
    2026-09-30 against local coturn 4.6.1. That is the 20 pooled offers × 2
    URLs, flat across party sizes of 1, 2 and 4
    (`2026-09-30-turn-allocations.json`).
  - Each allocation takes a relay port, so the live 1,000 ports cap the
    relay at **about 25 concurrent signed-in clients in party rooms**,
    whatever `total-quota: 9000` says. The chart's own comment assumes
    10,000 ports and 150 clients.
  - `user-quota: 120` covers one player in up to three tabs with two URLs.
- **Bandwidth and allocations.** `max-bps` is 262,144 B/s per allocation
  (2 Mbit/s); `bps-capacity` is 6,250,000 B/s for the server (50 Mbit/s).
  Both are provisional, because relayed traffic has never been measured.
- **Incremental monetary cost: €0**, assuming hub-eu-1's 20 TB/month EU
  allowance and about €1/TB overage. Those figures are provisional inputs
  (`guidelines/platform/rds-egress-placement.md:305-307`).
  - The server cap bounds the worst case: 6.25 MB/s × 2,592,000 s ≈ 16.2 TB
    a month if saturated non-stop. That stays under 20 TB only if hub-eu-1's
    other traffic fits in the remaining ~3.8 TB.
  - Nothing is purchased, and nothing should be until relayed traffic is
    measured.
- **ICE policy stays default** (`turnConfig` is appended to Trystero's
  STUN). No Zosma gameplay fallback.

## 7. Execution limitations (exact)

- **WebKit host libraries.** Playwright's WebKit refused to start for lack
  of 39 host libraries, and there is no root on this box. They were
  extracted from Debian 12 packages into `/ms-playwright/wkdeps`, outside
  the repo, and launched through a local wrapper (`PMD_WEBKIT_EXECUTABLE`;
  the harness supports it). The wrapper has to:
  - restrict GIO modules to `libgiognutls`, because the GNOME proxy module
    crashed the network process for lack of GSettings schemas;
  - point the GStreamer registry at a writable cache.

  The first WebKit probe run read `no-signalling` (0/6 sockets) because TLS
  was broken in that local install. **That run is excluded**; it was not
  WebKit behaviour.
- **Thread limit.** The container's pids cgroup is 512 tasks, and one client
  standing in the square uses about 100. Two pairs at once hit `failed to
  create thread`, so the app-level projects run one pair at a time through
  project `dependencies` (`--workers=2` remains the ceiling). Standalone
  probes ran sequentially, two clients at a time.
- **One machine, one NAT.** Separate processes still share one network. WPE
  WebKit's mDNS behaviour is not iOS's.
- **Not run:** the ordinary e2e suite (left to CI, as the brief says), real
  iOS devices, Sentry queries.

## 8. Missing evidence and next bounded experiments

- **E1 (Sentry, after 2026-10-05T00:00Z).** Read-only, `pmd-online` project:
  count `where:party/connectivity` events in 2026-10-04T23:00–2026-10-05T00:00Z
  by `browser.name`, `os.name` and message category. Also count crash
  events in the same window. If Ticket 1 is deployed by then, also break
  down by `turn` and `relay_gathered`. Record "no access" or "retention
  expired" as such.
- **E2 (two real phones; needs Ticket 1 deployed).** Both players signed in.
  The matrix:
  - iPhone + iPhone and iPhone + desktop;
  - same Wi-Fi, cellular + cellular, and cellular + Wi-Fi;
  - 3 attempts each.

  Copy the party status screen's connection details, which carry ticket 1's
  attempts. Per attempt, record the `turn` outcome, the local types gathered
  (is `relay` > 0?), the selected route, and the failure category. That
  answers "no TURN", "TURN gathered but failed" or "direct path worked",
  which this machine cannot.
- **E3 (late-TURN impact).** Only if E1 or E2 show a `timeout` TURN outcome:
  the turn-late probe with the far side a guest and default policy, on two
  hosts behind different NATs.
- **Owner-only, not tickets:**
  - confirm api-time prod has `PMD_TURN_SECRET` and `PMD_TURN_URLS`
    (credentials, production config);
  - apply the relay-range Terraform and run runbook checks A–C (production
    infrastructure).
- **Design decision already on record:** guests get no TURN. Doc 52
  :330-336 keeps the endpoint bearer-only, per its brief, and lists a
  `@Public()` route with a per-IP throttle as later work. If E1 or E2 show
  the failing iPhones were guests, TURN as deployed cannot help them, and
  that decision is the one to revisit. It is a product and cost choice for
  the owner, not a code defect.

## 9. Repair handoff

The proposals ride with the job's final message as `FLEET_TICKET` blocks.
In summary:

1. Tag the `party/connectivity` Sentry warning with the attempt's TURN state
   and the candidate types it gathered. This is what lets E1 and E2
   distinguish the failure classes.
2. Count applied remote candidates by type (mDNS hosts apart) in the party
   observer, and treat a connection with an applied remote description as
   pairing. Depends on 1.
3. Let the Play Together code field accept every input `normalizeShareCode`
   can repair: drop the `maxlength` truncation and add NFKC.
4. Bring doc 52's status, quotas, firewall and relay-range statements in
   line with singularity-infra `ec669c4`.

None of these changes the transport, the ICE policy or a shared contract.
None needs a migration or an OpenAPI regeneration. The deliberately absent
ticket is "add TURN": TURN exists, and the evidence gap is whether it
reached the failing clients.
