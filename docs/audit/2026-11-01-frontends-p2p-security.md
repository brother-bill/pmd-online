# Audit — frontends and P2P: what a peer, a URL or a page can inject

**Date:** 2026-11-01
**Ticket:** singularity #3351, audit area 6 (tt-budget, ngx-auth, pmd-online's Trystero
session and WorldRoom, pmd-world). Filed under pmd-online; the tt-budget, ngx-auth,
ngx-utils and pmd-world parts are recorded here too.
**Heads read:** pmd-online `34931925` (fleet/job-4546), superproject `5cec793a`.
**Status:** audit only. No source, test, config or i18n file was changed. This document is
the whole diff. Line numbers are as of the heads above; trust the identifier names once
they drift (the 2026-09-11 P2P audit's numbers already have).

Predecessor: [`2026-09-11-p2p-plumbing.md`](2026-09-11-p2p-plumbing.md). Its F1–F3 (a
peer's payload reaching a save, `envelope.from` trusted, host-only paths unchecked) are
fixed and re-verified below; this audit does not repeat them.

---

## 0. Scope and method

Read in full: `core/services/party/party-session.service.ts` (every `makeAction` and its
`onMessage`), `shared/lib/multiplayer/world-room.ts`, `shared/lib/multiplayer/parse.ts`
(primitives, presence, invites, snapshot, trade, vote, spar), `shared/lib/chat/
chat-protocol.ts`, `chat-filter.ts`, `chat-log.ts` (receive path), `core/services/chat/
chat.service.ts`, `shared/lib/multiplayer/rhythm-protocol.ts`, `shared/config/
signaling.config.ts`, `core/services/world/world-config.service.ts`, `core/services/party/
share-code.ts`, `party-invite.service.ts`, `core/services/home/home-visit.store.ts`
(receive half), `core/services/auth/pmd-auth.service.ts`, `auth-flow-host.service.ts`,
`core/services/test-api/test-api.service.ts` (the gate), `features/wiki/wiki-patch-notes/*`.
Spot-read: `floor-sync.service.ts` and `table-session.service.ts` host checks,
`remote-peer-entity.ts`, `party-status.ts`, `dungeon.scene.ts#preloadPeerMoves`,
Trystero `@trystero-p2p/core@0.25.2` `dist/action-wire.mjs` (receive-side reassembly).
Other apps: `libs/ngx-auth/src/lib/auth.service.ts`, `auth.interceptor.ts`,
`auth-flow.ts`; `apps/tt-budget/src/index.html`, `app.config.ts`, `shared/utils/
url.utils.ts`, `feature/budget/billing/billing.component.ts`, `feature/landing/
landing.component.ts`; `libs/ngx-utils/src/lib/services/posthog/attribution.ts`;
`apps/pmd-world/src/server.ts`, `relay.ts`, `limits.ts`, `tickets.ts`, `env.schema.ts`;
`libs/pmd-shared/pmd-contracts/src/world.ts`.

Greps over `apps/pmd-online/{src,public,e2e,scripts}` and `apps/tt-budget/src`
(spec files excluded): `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`,
`srcdoc`, `bypassSecurityTrust`, `postMessage`, `eval(`, `new Function`,
`createElement('script')`, `addEventListener('message')`, `BroadcastChannel`, `Worker`,
`[href]`/`[src]`/`[style]` bindings, `tokenMode`, `capacitor`, `Content-Security-Policy`.

---

## 1. Findings, most serious first

Severity reflects reach and precondition. Everything inside the party room needs the
share code or an accepted Zosma invite (the consent boundary, doc 23 §7); nothing below
reaches another player's save (MP-1 holds) or another origin.

### F1 — MEDIUM. The P2P transport reassembles an inbound message with no size bound; the parsers only see it afterwards.

**Where.** `@trystero-p2p/core@0.25.2/dist/action-wire.mjs`, `handleData`: every chunk for
`(peer, action, nonce)` is pushed onto `target.chunks` until a chunk with the `isLast` bit
arrives, then `fromJson(decodeBytes(full))` runs on the whole buffer, and only THEN the
app's `onMessage` (through `admittedOnly`, `party-session.service.ts:1777-1800`) hands the
value to a `parse*`. Nothing in `party-session.service.ts` or `parse.ts` can run earlier;
`parse.ts:109-120` is explicit that it is the gate for a VALUE, not for bytes.
`world-room.ts:673-680` caps what the client SENDS to the relay (4 KB), and the relay caps
what it accepts (`relay.ts:199`), but the party room has no such line on receive.

**Exploit.** A party member on a modified client opens one data-channel transmission and
streams 16 KB chunks with `isLast` clear. Per `(action, nonce)` the receiver keeps every
chunk; with 65 536 nonces and ~40 action names there is no practical ceiling short of the
tab's heap. A single completed 200 MB JSON payload also costs a `JSON.parse` on the main
thread before `parsePresence` refuses it. Result: the teammate's tab freezes or crashes
mid-dungeon. Reach: anyone in the party, so anyone the player handed the share code to or
accepted a Zosma invite from. Not exploitable from the world room: the relay drops frames
over 4 KB with a strike.

**Fix.** Bound inbound bytes per peer in the app, since the library offers no option:
(a) in `admittedOnly`'s `recv` gate measure the assembled payload (`JSON.stringify`
length, or a length the log already computes at `MpEventLogService.recv`) and on an
oversize one mark the sender refused (`refusedPeers`) and log it; (b) file the real fix
upstream (a `maxMessageBytes` option that drops a transmission once its chunks pass the
bound) or vendor the five-line check into a patched `action-wire.mjs` via pnpm `patchedDependencies`.
(a) alone cuts a second attempt, not the first; it is the part that ships without an
upstream release.

**Status (2026-11-02).** Both parts shipped. (a) `BALANCE.partyMaxInboundBytes` (1 MiB; the
largest honest message is a full-roster spar `seal`, ~733 KB) gates `admittedOnly`: an
oversize message reaches no handler, its sender joins `refusedPeers`, an admitted one is let
go as if its link had left (`forgetPeer`), and the event log records `oversize`
(`party-inbound-bound.spec.ts`). (b) The superproject's
`patches/@trystero-p2p__core@0.25.2.patch` (`patchedDependencies` in `pnpm-workspace.yaml`)
drops a transmission past 1 MiB, or a peer holding more than 4 MiB half-received across its
transmissions, and ignores that peer until it disconnects; the same spec pins the patch's
number to the BALANCE one. No upstream issue was filed: Trystero 0.26.0 already ships the fix
(`maxReceiveBytes` on the room config, `maxPayloadBytes` per action, size declared up front,
transfer timeouts). Moving to 0.26 and setting `maxReceiveBytes` retires the patch.

```
FLEET_TICKET_BEGIN
Bound inbound party payloads at the transport
touches: apps/pmd-online/src/app/core/services/party/party-session.service.ts, apps/pmd-online/src/app/core/services/party/*.spec.ts, apps/pmd-online/src/app/shared/config/balance.config.ts, apps/pmd-online/package.json, pnpm-lock.yaml
apps: pmd-online
Feature folder apps/pmd-online/src/app/core/services/party/ (spec glob src/app/core/services/party/*.spec.ts). Add `BALANCE.partyMaxInboundBytes`; in `PartySessionService.admittedOnly` refuse a peer whose assembled payload exceeds it (add to `refusedPeers`, event-log it) and cover it with a party-session spec that feeds an oversize payload through a fake room. Separately patch `@trystero-p2p/core` `action-wire.mjs` (pnpm patchedDependencies) to drop a transmission whose accumulated chunks pass the same bound, and open the upstream issue. Acceptance: pmd-online lint, typecheck, test:dir on the party folder, full unit suite; no e2e.
FLEET_TICKET_END
```

### F2 — MEDIUM. The party room has no per-peer receive rate limit, and six channels answer every request with work or a reply.

**Where.** Chat's throttle is SEND-side only (`ChatSendThrottle`, `chat-protocol.ts:135`;
`chat.service.ts:348,389,430`). On receive, `chat.service.ts:482-505` parks or delivers every
line; the only ceilings are the log (`BALANCE.chatLogCap` 200) and `PENDING_PER_PEER` (8).
Request-shaped channels, all unmetered on the host side:

| channel | handler | cost per inbound message |
|---|---|---|
| `snapReq` | `floor-sync.service.ts:1479-1488` | serializes and sends the WHOLE floor (`FloorSimState`: up to 2048 item keys, 512 enemies) |
| `floorHistReq` | `floor-sync.service.ts:1474-1477` | a journal page |
| `missionReq` | `party-session.service.ts:1232-1254` | an RxDB read (`MissionPlanAnswerService.answer`) and a targeted reply |
| `whereReq` | `party-rejoin.service.ts:152` | a targeted reply from EVERY member |
| `cutReq` / `cutState` (retired) | `party-session.service.ts:1299-1308` | a targeted reply each |
| `tblSnapReq` | `table-session.service.ts:480-485` | the table snapshot |

The one receive-side limiter is `rttProbe` (`party-session.service.ts:1193-1202`,
`BALANCE.partyPingReplyMinGapMs`), and `plotDirty` is rate-shaped downstream
(`home-visit.store.ts:223-228`, `plotDirtyRefetchMinMs`). The relay side is metered per
connection (`apps/pmd-world/src/limits.ts:35-46`), so this is party-only.

**Exploit.** A modified client in the party sends `snapReq` in a loop: the host
`JSON.stringify`s and transmits a multi-kilobyte snapshot per message, to the attacker,
over the attacker's own link, so the attacker spends little and the host spends CPU and
upstream bandwidth every frame, stalling its own turns. Or it sends 1000 chat lines a
second: each parses, each `CHAT_BUBBLE` spawns Phaser text, the log re-sorts; the sidebar
and the scene stutter. Either is a griefing tool against the people who invited you, not a
breach; it ends when they leave the party.

**Fix.** A per-peer, per-channel token bucket on receive in `admittedOnly` (the Proxy is
the one place every channel passes), with budgets in `BALANCE` mirroring the world's
`BUDGETS` shape (`limits.ts:35`), and a strike count that moves a peer to `refusedPeers`.
Chat's receive budget should equal `chatRateLimitMs` plus a burst, as the relay's does.

```
FLEET_TICKET_BEGIN
Per-peer receive budgets on the party room
touches: apps/pmd-online/src/app/core/services/party/party-session.service.ts, apps/pmd-online/src/app/core/services/party/*.spec.ts, apps/pmd-online/src/app/shared/config/balance.config.ts, apps/pmd-online/src/app/shared/lib/multiplayer/**
apps: pmd-online
depends_on: 1
Feature folder apps/pmd-online/src/app/core/services/party/ (spec glob src/app/core/services/party/*.spec.ts). Add a pure `shared/lib/multiplayer/receive-budget.ts` (token bucket + strikes, mirroring pmd-world's limits.ts), `BALANCE.partyReceiveBudgets` per channel name, and apply it inside `PartySessionService.admittedOnly`'s recv gate; twenty strikes in a minute puts the sender in `refusedPeers`. Specs: a two-peer fake-room spec flooding `snapReq` and `chat` asserts the host answers at most the budget and refuses the flooder; the pure module gets its own spec. Acceptance: pmd-online lint, typecheck, test:dir party + multiplayer folders, full unit suite.
FLEET_TICKET_END
```

### F3 — LOW. pmd-online keeps a 7-day bearer refresh token in localStorage, and neither frontend ships a Content-Security-Policy.

**Where.** `pmd-auth.service.ts:69,563-575,580-590` (`pmd-auth-tokens`, access + refresh
in `localStorage`; header comment at `:14-23` says so by design, doc 09 §3). This is
pmd-online's OWN service; it does not use ngx-auth's bearer mode (see §3). No
`Content-Security-Policy` header or meta anywhere in `apps/pmd-online/src/index.html`,
`apps/tt-budget/src/index.html`, `Dockerfile.site.prod` or `deploy/`.

**Exploit.** None found today: the DOM-sink survey (§2.4) turned up one `[innerHTML]`,
double-sanitized, and no `bypassSecurityTrust`, `eval`, `postMessage` or dynamic script
other than the fixed GSI URL. The finding is the blast radius IF a sink ever lands:
any script running on `pmd-online.com` reads the refresh token and holds the account for
a week, where a cookie session (tt-budget's) would be `HttpOnly`. A CSP would turn such a
bug from account takeover into a console error.

**Fix or accept.** Accept the storage choice (owner's, doc 09 §3: a game session, not a
banking session); add a CSP as the backstop. pmd-online's would need `script-src 'self'
https://accounts.google.com` plus a hash for `index.html`'s inline boot notice, `connect-src`
for api-time, the relays in `PARTY_SIGNALING_RELAYS`, `wss://world.pmd-online.com`,
TURN and the CDN, `img-src`/`media-src` for `assets.tahatime.com`, `worker-src 'self'`
for the service worker, and `frame-ancestors` for the wiki embed. tt-budget's is simpler
(PostHog, Plaid, Stripe). A report-only week first.

```
FLEET_TICKET_BEGIN
Content-Security-Policy for pmd-online and tt-budget (report-only first)
touches: apps/pmd-online/src/index.html, apps/pmd-online/src/app/core/boot/boot-watch.spec.ts, apps/tt-budget/src/index.html, Dockerfile.site.prod, deploy/**
apps: pmd-online, tt-budget
Author one CSP per site, shipped as a header from the site image (not a meta tag, so the service worker and the wiki embed are covered), starting `Content-Security-Policy-Report-Only` with `report-to` into api-time's existing Sentry tunnel (`/api/pmd/issues`) for a week, then enforcing. pmd-online's allowlist is enumerated in the audit (docs/audit/2026-11-01-frontends-p2p-security.md F3); every inline script in index.html gets a hash and a spec that fails when the inline text changes without the hash. Acceptance: both apps' lint + typecheck, boot-watch spec, and the e2e smoke tier on a CI runner with the header enforced.
FLEET_TICKET_END
```

### F4 — LOW. tt-budget's billing page redirects to an API-supplied URL without the project's own allowlist.

**Where.** `apps/tt-budget/src/app/feature/budget/billing/billing.component.ts:168-171`:
`window.location.href = url` where `url` is `createSubscriptionCheckout()`'s body.
`apps/tt-budget/src/app/shared/utils/url.utils.ts:52-63` exists for exactly this
(`safeRedirect`, Stripe hosts only, HTTPS only) and is not called here.

**Exploit.** Needs api-time or its edge to return an attacker URL (a compromised
dependency, a response-splitting bug, a mis-routed proxy): the user who clicked
"Subscribe" lands on a phishing checkout. Low likelihood, but the guard was written for
this case and the one caller skipped it.

**Fix.** Call `safeRedirect(url)` and show `billing.messages.checkout_failed` when it
returns false; a spec feeding a non-Stripe URL asserts no navigation.

```
FLEET_TICKET_BEGIN
Billing checkout redirect goes through safeRedirect
touches: apps/tt-budget/src/app/feature/budget/billing/billing.component.ts, apps/tt-budget/src/app/feature/budget/billing/billing.component.spec.ts, apps/tt-budget/src/app/shared/utils/url.utils.ts
apps: tt-budget
Replace the bare `window.location.href = url` in `startSubscription` with `safeRedirect(url)` and surface the failure message when it is refused. Spec: a checkout answer with `https://evil.example/` does not navigate and shows the message; a `https://checkout.stripe.com/...` one does. Acceptance: tt-budget lint, typecheck, unit suite.
FLEET_TICKET_END
```

### F5 — LOW. A `?ph_did=` on any landing URL becomes the visitor's PostHog identity, unvalidated.

**Where.** `libs/ngx-utils/src/lib/services/posthog/attribution.ts:94-104`
(`consumeHandoffParams` → `storeTouch(url, url.searchParams.get('ph_did'))`), stored
verbatim at `:63-66` for 30 days, read back at `:37-56`, and used in
`apps/tt-budget/src/app/app.config.ts:73` as `POSTHOG_BOOTSTRAP_DISTINCT_ID` →
`posthog.service.ts:86-87` `bootstrap: { distinctID, isIdentifiedID: false }` whenever no
persisted id exists (`app.config.ts:60-72`). The `utm_*` params (`ATTRIBUTION_PARAMS`) are
likewise stored verbatim (`:28-35`) and re-attached to app links (`decorateAppUrl`, `:74-91`).

**Exploit.** An attacker mails `https://<tt-budget>/?ph_did=<victim's anonymous id>` (ids
are visible to anyone who inspects their own cookie, and to anyone who received a
`decorateAppUrl` link): every first-visit recipient's events merge into that one PostHog
person, poisoning funnels and, with `isIdentifiedID: false`, later aliasing a stranger's
anonymous history onto whoever signs in on that browser. Also a free-text store: a 100 KB
`ph_did` is written to localStorage and shipped to PostHog as the id. Analytics integrity
only; no user data is exposed.

**Fix or accept.** Validate `ph_did` to PostHog's own id shape (a UUID or the 30-ish char
`[0-9a-f-]` form) and bound each `utm_*` to, say, 128 chars before storing; drop anything
else. Could be accepted as "analytics noise", but the check is three lines.

```
FLEET_TICKET_BEGIN
Validate the ph_did and utm_* handoff parameters before storing them
touches: libs/ngx-utils/src/lib/services/posthog/attribution.ts, libs/ngx-utils/src/lib/services/posthog/attribution.spec.ts
apps: tt-budget, tt-marketing
In `storeTouch`/`paramsFromUrl`, accept `ph_did` only when it matches PostHog's anonymous-id shape and each `ATTRIBUTION_PARAMS` value only up to 128 characters; anything else is dropped (not truncated). Spec: a 100 KB `ph_did` and a non-id string are not stored; a real id round-trips through `readAttribution` and `decorateAppUrl`. Acceptance: ngx-utils lint, typecheck, unit suite; tt-budget and tt-marketing typecheck.
FLEET_TICKET_END
```

### F6 — LOW. pmd-world's `/health` publishes process memory, connection count and uptime to anyone.

**Where.** `apps/pmd-world/src/server.ts:126-140`: `/health` answers every unauthenticated
GET with `status`, `open`, `population`, `connections`, per-world `{ id, name, population,
capacity }`, `rssBytes` and `uptimeS`. The same HTTP server carries the WebSocket upgrade
and `/worlds`, so it is reachable at `world.pmd-online.com` unless the ingress in
singularity-infra restricts the path (the chart is not in this checkout; `deploy/
registry.yaml:135` only names `/health` as the probe path).

**Exploit.** Populations are public by design (`/worlds` is the directory). `rssBytes`,
`connections` and `uptimeS` are not: an attacker sizing a connection-exhaustion or
memory attack (F1's relay-side twin is already closed by `MAX_BUFFERED_BYTES` and the
connection ceiling) gets a live readout of how close they are, and a restart signal from
`uptimeS`. Information only.

**Fix or accept.** Recommend RESTRICT: keep `/health` as `{ status, open, worlds[].{id,
name, population, capacity} }` (what a probe and the directory need), and move
`connections`, `rssBytes` and `uptimeS` to the once-a-minute `stats` log line that already
carries them (`server.ts:236-249`). Accepting is defensible since the figures are
non-sensitive; the trim is a one-line change with a spec already covering the route.

```
FLEET_TICKET_BEGIN
Trim pmd-world /health to probe fields
touches: apps/pmd-world/src/server.ts, apps/pmd-world/src/server.spec.ts, apps/pmd-world/README.md
apps: pmd-world
Drop `connections`, `rssBytes` and `uptimeS` from the public `/health` body (they stay on the `stats` log line); keep `status`, `open` and the per-world population/capacity list. Update the server spec's health assertion and the README's "curl /health" line. Acceptance: pmd-world lint, typecheck, unit suite. Every pmd-world image is a proposed deploy restarting every player (apps/pmd-world/README.md), so batch with the next relay change rather than shipping alone.
FLEET_TICKET_END
```

### F7 — INFO. Presence hygiene: team names ride unfiltered, a mute can be renamed around, and one status reader accepts unknown names.

**Where.**
- `parse.ts:2496` bounds a party-mate's `name` to 128 chars and nothing else; the word
  filter (`chat-filter.ts:126`) runs on Team Talk text only (`chat-log.ts:113,150`). A team
  name is rendered raw in the sidebar (`party-dialog.component.ts:138`), the chat log
  (`chat-widget.component.ts:316`), the trade dialog, and over the ghost. Local renames are
  capped at `TEAM_NAME_MAX_LENGTH` 32 (`team-name.ts:33`); the wire allows 128.
- Mutes key on `hashTeamName(name)` (`chat-protocol.ts:126-132`; `chat.service.ts:661-673`),
  by design because Trystero's `selfId` is per page load. A party-mate renames
  (`profileChanges` re-announces, `party-session.service.ts:724-731`) and is unmuted. In
  Zosma a stranger's name is the server-minted alias: the relay overwrites
  `presence.name` with the ticket's pseudonym (`apps/pmd-world/src/relay.ts:346-348`,
  doc 50 §9), and the invite prompt reads the roster alias
  (`party-invite.service.ts:146`), so the evasion is party-only.
- `remote-peer-entity.ts:143-148` `peerPresenceStatuses` casts every comma-separated token
  of `st` to `StatusType` unchecked, where `party-status.ts:147-155` validates against
  `STATUS_META`. The mirror the HOST's enemy AI swings at can therefore carry a status this
  build has no row for. Self-asserted vitals are the design (doc 10 §2.1 bucket 2: a peer
  owns its own HP, statuses and stages, and `stat()` at `parse.ts:2432` already lets a
  cheater claim a million HP), so this is a hygiene gap, not a boundary.

**Fix or accept.** Accept the design (name = identity the party chose to see; vitals are
self-reported). Two cheap tidy-ups: run `filterChatText` over `name` where it is displayed
(or at `parsePresence`), and make `peerPresenceStatuses` use `parsePresenceStatuses`.

```
FLEET_TICKET_BEGIN
Presence hygiene: filtered team names and validated mirror statuses
touches: apps/pmd-online/src/app/shared/lib/dungeon/turn-system/remote-peer-entity.ts, apps/pmd-online/src/app/shared/lib/dungeon/turn-system/*.spec.ts, apps/pmd-online/src/app/shared/lib/multiplayer/parse.ts, apps/pmd-online/src/app/shared/lib/multiplayer/parse.spec.ts, apps/pmd-online/src/app/shared/lib/chat/**
apps: pmd-online
Feature folders apps/pmd-online/src/app/shared/lib/dungeon/turn-system/ (spec glob src/app/shared/lib/dungeon/turn-system/*.spec.ts) and apps/pmd-online/src/app/shared/lib/multiplayer/ (spec glob src/app/shared/lib/multiplayer/*.spec.ts). `peerPresenceStatuses` delegates to `party-status.ts`'s `parsePresenceStatuses` (unknown tokens dropped); `parsePresence` runs `filterChatText` over `name` and bounds it to `TEAM_NAME_MAX_LENGTH`. Specs (a new `remote-peer-entity.spec.ts`, and `parse.spec.ts`): a presence with an unknown status and a filtered word in its name. Acceptance: pmd-online lint, typecheck, test:dir on both folders, full unit suite including the combat goldens.
FLEET_TICKET_END
```

### F8 — INFO. Accepted as designed (no ticket)

- **Share codes.** `share-code.ts:6-12`: six characters from a 32-letter alphabet
  (2^30 rooms), drawn from `Math.random`. A room is joinable by anyone who knows the code
  and there is no server to rate-limit guesses (each guess is a Nostr subscribe). Random
  guessing of a specific party is impractical; scanning for ANY party costs ~2^30/N tries.
  A world invite's code must be exactly as generated (`parse.ts:2365-2370`, no
  `normalizeShareCode` leniency) and the prompt names the inviter by alias; a muted alias
  is declined silently (`party-invite.service.ts:148-151`). Accept.
- **`runStart` / `whereAt` from any member.** Any party member can start a run for the party
  (`town-run-follow.ts:45`) and a rejoiner follows a peer's `whereabouts` into a run
  (`parse.ts:2334-2341` puts it through `parseRunStart`). That is the feature; the share
  code is the consent. Accept.
- **`?debug` on a production build.** `test-api.service.ts:823-847`: `__pmdTestApi` installs
  only in dev, the e2e build (`environment.debugHooks`), or in production for a SIGNED-IN
  ADMIN under `?debug` (`debug-tools.service.ts:43`). `useTestIceServers`,
  `useTestRelay` and `useRegistryKey` additionally throw outside dev/e2e
  (`party-session.service.ts:2607-2610`, `world-config.service.ts:47-52`). Accept.
- **Zosma Team Talk from strangers.** `BALANCE.worldTeamTalk` is `true`
  (`balance.config.ts:3667`, owner 2026-10-21); free text from strangers is filtered on
  receive (`chat-log.ts:150`), 140 chars (`chatMaxChars`), 1/s per connection at the relay
  (`limits.ts:37`), muteable by alias, and off per profile (`teamTalk` setting). Accept.
- **Home snapshots.** A visitor's layout is sanitized (`sanitizeHomeSnapshot`,
  `home-snapshot.ts:275-320`, 12 KB cap) and applied only when it comes from the plot we
  are standing on (`home-visit.store.ts:287`); the owner serves it only to peers whose
  presence names the owner's id (`:177-212`), so the most a liar gets is a copy of a house
  the party could already walk into. Accept.

---

## 2. Direct answers to the ticket's questions (pmd-online)

### 2.1 Does every inbound action hit a parser before state?

Yes, on both rooms. Every `onMessage` in `PartySessionService.joinParty`
(`party-session.service.ts:1177-1551`) and `joinWorld` (`:1881-1927`) either calls a
`parse*`/`decode*`/`validRttProbe`, ignores the payload (`whereReq`, `snapReq`,
`partyFull`), or hands `unknown` to a consumer that parses first:

| channel(s) | parser | note |
|---|---|---|
| `presence` (party) | `parsePresence` `:1179` | `accessories` re-filtered `:1184` |
| `presence` (world) | `fromWorldPresence` → `parsePresence` `:1883` | key allowlist re-applied on receive `:608-616` |
| `rttProbe`/`rttReply` | `validRttProbe` `:2734` | reply gap `partyPingReplyMinGapMs` |
| `runStart`, `whereAt` | `parseRunStart`, `parseWhereabouts` | |
| `missionReq`/`missionRsp` | `parseMissionPlanRequest/Response` | response matched to an open collector `:1259-1266` |
| `intent`, `event`, `snap`, `floorHistReq`, `floorHist` | `parseIntentEnvelope`, `parseFloorEvent`, `parseFloorSnapshot`, … | host checks `floor-sync.service.ts:1440,1492` (F2/F3 of 2026-09-11, still in place) |
| `cutState`, `cutReq`, `cutSignal` | `parseSharedCutsceneState/Request` inside `cutscene-barrier.ts:116-130` | retired; reply-only |
| `vote`, `stairsVote`, `stairsRdy`, `emote` | `parsePartyVoteMessage`, `parseStairsVote`, `parseHubEmote` | |
| `sparBets`, `sparRdy`/`dojoStart`/`sparLobby`, `sparAck` | `parseSparBetMessage`, `decodeSparLobby`, `parseSparAck` | seal checks in `dojo-seal.ts` |
| `tbl*` (6) | `parseTable*` | host checks `table-session.service.ts:432,493` |
| `ck*` (8) | `parseKitchenMessage` `:1445` | |
| `rhythm` (both rooms) | `parseRhythmMessage` (`decodeRhythmFromWorld` first on the world) | authority = transport sender (`rhythm-protocol.ts:70-73`) |
| `trade` | `parseTradeMessage` | targeted only, `sendTrade` refuses an untargeted non-`give` `:2509` |
| `homeSnap` | `sanitizeHomeSnapshot` in `home-visit.store.ts:277` | raw `unknown` crosses the service boundary by design |
| `plotDirty` | `parsePlotDirty` + visitor check | |
| `chat` (both rooms) | `parseChatPayload` in `chat-log.ts:121` | kind pre-checked on the world `:1904-1905`; UNPARSED lines are parked while the sender's presence is pending (`chat.service.ts:494-503`, 8 per peer, 10 s) |
| `pInvite`, `pInviteRe` | `parsePartyInvite`, `parsePartyInviteReply` | |

The identity rule of 2026-09-11 holds: no handler reads a sender id off the payload;
`context.peerId` is passed everywhere, and a refused peer (`MAX_PEERS`) reaches no handler
through the `admittedOnly` Proxy (`:1777-1800`). `parse.ts`'s two rules
(present-but-wrong refuses the whole payload; never throws) are followed in every parser
read; bounds exist for every list, map, string and number (`:137-335`).

### 2.2 Size and rate limits on receive

- **World room:** 4 KB per frame both ways (`WORLD_MAX_FRAME_BYTES`; client `world-room.ts:677`,
  relay `relay.ts:199`), 512-char strings and bounded keys in `WorldPayloadSchema`
  (`world.ts:212,235-243`), per-connection token buckets and strikes at the relay. Good.
- **Party room:** parser-level bounds only. No byte cap before reassembly/`JSON.parse`
  (**F1**), no per-peer rate on receive (**F2**). The outbound side is shaped
  (`ChatSendThrottle`, `CHAT_HOLD_MAX`, presence at `partyPresenceIntervalMs`).

### 2.3 Word filter, mute paths, share codes

- Filter: `filterChatText` on SEND (`chat-log.ts:113` via `addLocal`) and on RECEIVE
  (`:150`), Team Talk only; Quick Chat and emotes are closed registries
  (`chat-protocol.ts:66-72`). Team names are not filtered (**F7**).
- Mute: by team-name hash in the profile (`chat.service.ts:665-673`); Team Talk and emotes
  from a muted sender are dropped, Quick Chat is glyph-only (`chat-log.ts:29-32`), and a
  mute blocks world invites (`party-invite.service.ts:148`). Rename evasion within a party
  (**F7**); strangers' aliases are server-minted.
- Share codes: §1 F8. `normalizeShareCode` (`share-code.ts:21-31`) is NFKC + alphabet
  check, no leniency on the invite path.

### 2.4 Rendered from a peer's payload into the DOM

Every peer string reaches the DOM through Angular interpolation (`{{ }}`) or Phaser canvas
text: team name, chat text, trade item names (looked up in the item registry), species
(looked up by dex number through `loadSpeciesPortraitUrl`, unknown → placeholder). The
grep found exactly one `[innerHTML]` in the app: `wiki-patch-notes.component.html:24`,
fed by `renderPatchNoteMarkdown` (allowlisted tags, escaped text, `href` restricted to
`http(s):`/`mailto:`/same-site, `patch-note-markdown.ts:259-270`) and then
`DomSanitizer.sanitize(SecurityContext.HTML)` (`wiki-patch-notes.component.ts:139-140`).
Its source is the owner's GitHub Releases via api-time, not a peer. No `bypassSecurityTrust`,
`eval`, `new Function`, `postMessage`, `addEventListener('message')`, worker or
`BroadcastChannel` in `src/`, `public/`, `e2e/` or `scripts/`. The one dynamic script is
`pmd-auth.service.ts:553-556`, a fixed `https://accounts.google.com/gsi/client`.
`[src]` bindings are registry-derived URLs; `[href]` bindings are the wiki's own
section anchors and api-time's wiki links. The sign-in redirects validate their target
(`pmd-auth.service.ts:190-191` pins `accounts.google.com`; `:167` builds
`/api/auth/<provider>` from a closed union; `readAuthFlowResult` accepts only enum values,
`auth-flow.ts:27-34`; `authCode` is redeemed against a per-tab PKCE verifier, `:269-285`).

---

## 3. ngx-auth `tokenMode: 'bearer'` and Capacitor

`libs/ngx-auth/src/lib/auth.service.ts:274-290,307,410-411,429` and
`auth.interceptor.ts:27-31,57-60` read and write `accessToken`/`refreshToken` in
`localStorage` when `AuthConfig.tokenMode === 'bearer'`. **No shipped app sets it.** The two
consumers of `AUTH_CONFIG` are `apps/tt-budget/src/app/app.config.ts:98-103` and
`apps/client-time/src/app/app.config.ts:24-27`; both omit `tokenMode`, so both run cookie
mode (`withCredentials: true`, no token in storage). pmd-online does not inject ngx-auth's
`AuthService` at all; it imports only `readAuthFlowResult` and the `AUTH_BROWSER_REDIRECT`
token (`auth-flow-host.service.ts:4`, `pmd-auth.service.ts:10`). Its bearer session is its
own `PmdAuthService` (**F3**).

**Capacitor:** there is no Capacitor build. No `@capacitor/*` dependency in
`apps/pmd-online/package.json`, no `capacitor.config.*`, no `Capacitor` reference under
`src/`, `angular.json` or the design docs. The `1406-ios-party.md` audit concerns Safari on
iOS, not a wrapped app. Nothing to assess; if one is added, the bearer-in-localStorage
pattern already in `PmdAuthService` is what it would inherit, and a native secure store
would be the place to move it.

---

## 4. tt-budget

- **innerHTML:** exactly one, `import-transactions-dialog.component.ts:141-148`
  (`import_transactions.preview_summary_html` through `translate` with `count` and the
  user's own account name), already filed. Angular's binding sanitizer applies; at most
  self-markup in one's own preview. No other `innerHTML`, `bypassSecurityTrust`,
  `postMessage`, `eval` or dynamic script under `apps/tt-budget/src`.
- **`src/index.html:147-260` boot guard:** reads nothing from the URL. Inputs are
  `sessionStorage['ttb.bootRetries']` (parsed with `Number`, `:157-163`), `navigator.onLine`
  and script `error` events filtered to `location.origin + '/'` (`:244-249`). Output is
  `textContent` and attributes only (`:176-190`); no `innerHTML`, no `document.write`,
  reload only via `location.reload()`. No injection from the URL.
- **`app.config.ts:51-76` PostHog bootstrap:** the only URL-derived value is `ph_did`
  (and `utm_*`) through `consumeHandoffParams`; the URL is then cleaned with
  `history.replaceState`. The key-derivation string at `:62-63` uses the build-time
  `POSTHOG_KEY`, not the URL. The `ph_did` path is **F5**.
- **Redirects:** `landing.component.ts:64-72` uses fixed `origin` and `returnUrl`;
  `billing.component.ts:171` is **F4**; `url.utils.ts` is sound (HTTPS + host suffix match
  against a fixed list).

---

## 5. pmd-world (confirmed, not redone)

Each item the plan named, with where it is:

| control | where | verified |
|---|---|---|
| zod on every client frame | `relay.ts:208` `parseWorldClientFrame` for `hello`; `frame()` for the rest; schema `world.ts:255-300` | yes |
| 4 KB frame cap (`WORLD_MAX_FRAME_BYTES`) | `relay.ts:199` (strike `oversize`); shared `world.ts:52` | yes |
| 64 KB ws `maxPayload` | `server.ts:42,99` | yes |
| per-connection buckets | `limits.ts:35-46,55-85`; created per session `relay.ts:243` | yes |
| strikes, 20 per minute → `bye{abuse}` | `limits.ts:45-46,88-98`; `relay.ts:197,199` | yes |
| 256 KB buffered-bytes cutoff | `relay.ts:68` `MAX_BUFFERED_BYTES`, `PeerSocket.terminate` `:80-87` | yes |
| Origin allowlist at upgrade (403), CORS only on `/worlds` | `server.ts:109-113,156-160`; `env.schema.ts:74` (`z.url()` list, fails boot if malformed) | yes |
| connection ceiling (503) | `server.ts:94-95,161-164` `connectionCeiling` | yes |
| HS256-only tickets and resume tokens | `tickets.ts:63,74-84` (`alg` pinned, `timingSafeEqual`), `verifyTicket`/`verifyResume` with `live()` | yes |
| binary frames refused | `relay.ts:197` | yes |
| one connection per account (`bye{moved}`) | `relay.ts:222-227` | yes |
| secrets ≥ 32 chars, boot fails on bad env | `env.schema.ts:22-23,52-80` | yes |

`/health` exposure: **F6**.

---

## 6. What I did not get to

- The singularity-infra ingress for `world.pmd-online.com` (whether `/health` is routed
  publicly) is not in this checkout; F6 assumes it is, since one HTTP server serves all
  paths.
- `dojo-seal.ts`'s signature checks and `RegistryService.verifyPeerAttestation` were read
  only at their call sites in `parse.ts:2761-2833`; the cryptographic review is the Guild
  Register audit's (`docs/archive/handoffs/guild-register-acquisition-audit.md`).
- `shared/lib/kitchen/kitchen-parse.ts` (the café's eight `ck*` payloads) and
  `spar-betting.ts` were confirmed to exist and to be the only path to state, not read
  line by line.
- api-time's `/pmd/world/ticket`, `/auth/*` and the attestation endpoint are area 5's.
