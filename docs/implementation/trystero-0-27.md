# Trystero 0.27

The party's P2P library went from 0.26.0 to 0.27.0 on 2026-12-23 (owner's
decision the same day: it ships in the next big update). `trystero`,
`@trystero-p2p/nostr` and `@trystero-p2p/core` are all pinned to exactly
0.27.0. Upstream's own list is `MIGRATION.md` at its tag 0.27.0.

**The one thing to know: a page on 0.26 and a page on 0.27 cannot play
together, and neither can tell.** See "Old pages and new pages".

## What changed

Everything Trystero-shaped now goes through one file,
`features/multiplayer/lib/room-transport.ts`. It keeps the room shape the game
already had (one receiver per channel, `onPeerJoin` handed a peer id) and
turns 0.27's into it. `PartySessionService`, its receive gate and the Zosma
room stay as they were.

| Breaking change in 0.27 | What we did |
|---|---|
| Listeners are `on*()` methods with a context object, not assigned properties | Adapted in `room-transport.ts`. A channel still has one receiver, which the party's size, rate and admission gate depends on |
| `selfId` is gone; a page's id is async (`room.getSelf()`) | `PartySelfService` asks for it once before the app starts (one key pair, no network, about 25 ms in Node) and `session.selfId` stays synchronous. 0.27 gives a page one id for every room, which a spec pins |
| `joinRoom` takes two arguments; `onJoinError` became `room.onError` with codes | Adapted. `peer-connect-failed` and `decrypt-failed` mean what they did. `handshake-failed` is reported as a join error. `identity-failed` closes the room and says multiplayer is unavailable |
| Joining a room twice throws instead of returning the first one | No change needed: `joinParty` already waits for the old room to be left |
| Custom `peerId` in the config is gone | Never used |
| `makeAction` takes no callbacks | Never passed any |
| A targeted `send` to a peer who left now rejects | No change needed: `settledPartySend` already settles each send, and reads this one as "gone" |
| `getPeers()` lists `PeerInfo`, not connections | Adapted: the game still gets connections |
| `onRequest` / `onReceive` take one handler; `ActionError` has a `kind` | We use neither handler. `classifySendFailure` reads the same `kind` and message as before |
| Large buffers are sent without a copy | No change needed: the party sends JSON, never buffers |
| Media calls changed (`addStream`, tracks, `onPeerStream`) | Never used. The Zosma room's stubs for them are deleted |
| `onPeerHandshake` and `handshakeTimeoutMs` are gone | Never used |
| `pauseRelayReconnection` / `resumeRelayReconnection` became `setRelayConnectivity` | Our relay lock is deleted. See "Reconnect" |
| `trystero/<strategy>` paths, the prebuilt bundles and IPFS are gone; TypeScript 5 is required | Never used; we are on 5.9 |
| `ws-relay` changes | Not used |

Found on the way, not in the migration guide:

- **iOS 16 to 17.3 and older Firefox would have lost parties.** 0.27 calls
  `Promise.withResolvers`, which they do not have, when it opens a relay and
  when it leaves a room. `room-transport.ts` fills it in.
- **0.27 publishes under another Nostr event kind.** The two signaling probes
  in `docs/audit/` worked it out for themselves and would have reported every
  relay as dead. They now ask Trystero.
- **0.27 closes its relay sockets when the last room is left** and opens them
  again for the next one; 0.26 kept them for the life of the page.

### The clock patch

`patches/@trystero-p2p__nostr@0.27.0.patch` does what the 0.26 one did:
`setSignalingClock` corrects both `created_at` and `since`. 0.27 sets `since`
60 seconds back by itself, which stays on top. It is not enough alone. On
2026-12-23 the three strfry relays we pin still refused an event stamped 47
minutes ago (`invalid: ephemeral event expired`).

### Reconnect

The ICE restart, the 5 s close and its hold work as before: the parts of
Trystero they lean on did not change. One thing is better. A hidden tab used
to stop its closed relay sockets from coming back while a teammate was linked,
so that all of them returned at once when the player did. 0.27 does that by
itself, and also keeps retrying while the tab is hidden, so a hidden host can
still be found. The replacement call, `setRelayConnectivity('offline')`, also
closes the sockets that are open. Do not use it for this.

### New features

| Feature | On? |
|---|---|
| Verified identity | The check itself cannot be turned off: each link now proves its peer id before it opens. The part that is optional, an id that survives a reload, is off (`identity: 'none'`), so nothing is stored and a page's id is new on every load, as before |
| Clearer errors | On, because `onJoinError` is gone. Only the four codes above are used |
| Room size limit (`maxUsers`) | Off. It is not one to one with ours: every member applies it by its own count, newcomers included, so two people arriving together could shut each other out, and a refused player would stay in the room |
| Roles, bans, shared state, `scale()` | Off |

The party's own limit (8), mid-run join and host handover are untouched.

## Old pages and new pages

The two versions name a room's topic differently, so they never hear each
other, not even in signaling. A deployed 0.26 page cannot be changed.

- **The player on the old page** gets the update prompt they already have, "A
  new version of PMD Online is ready", with Reload now. Their page checks for
  a deploy at its start, every 15 minutes, and each time they come back to
  the tab, which is what a player does after copying a code from a chat. The
  party code is remembered, so the reload rejoins. Until then a join says, as
  before, that nobody answered and to check the code.
- **The player on the new page** is told. The party also listens on 0.26's
  topic (it only listens) and shows one notice when an old page tries it.
- **From this build on, an old page finds out by itself.** A join that nobody
  answers for 30 seconds asks whether the server has a newer build, and if so
  saves and reloads into the party. On a dungeon floor the prompt goes up
  instead. This is for the next release like this one.

![The notice on the new page](trystero-0-27.png)

There is one new line, `story.party.join.older-page`, shown on the new page.
No existing line was changed.

| | Old | New |
|---|---|---|
| English | (none) | Someone on an older version of the game is trying to reach party {{code}}. Ask them to reload the page: the two versions can't play together. |
| Spanish | (none) | Alguien con una versión anterior del juego intenta entrar en el equipo {{code}}. Pídele que recargue la página: las dos versiones no pueden jugar juntas. |
| Japanese | (none) | ふるい バージョンの ゲームで パーティ {{code}} に はいろうとしている ひとが います。ページを さいよみこみするように つたえてください。バージョンが ちがうと いっしょに あそべません。 |

## Test results

All on 2026-12-23, with 0.27.0 installed.

| Check | Result |
|---|---|
| Types, all five projects | clean |
| ESLint on the changed files | clean |
| Unit: the multiplayer folders and their neighbors (203 files) | 4,013 pass |
| `party-clock-skew` (47 minutes slow, then 47 minutes fast) | pass |
| `party-lifecycle`, new: join by code; the old-page notice; the floor host reloads mid-run, the other takes the floor over, the reloaded page rejoins on that floor; the host leaves for good | pass |
| `boss-scene-party` (three tests), `cafe-song-party`, `dojo-seal`, `home-visit-glide` | pass |
| `zosma-party` (13 tests, the world room behind the same seam) | pass |
| Link cut for 7 s in a throwaway spec | held by the ICE restart, nobody left |
| Link cut for 25 s, the same way | dropped, and paired again 3.4 s after it came back |
| Two pages over the real relays (`probe-party-connect.mjs`) | paired in 0.7 to 0.9 s, rejoined after a reload in about 0.5 s (6 runs) |
| The relays themselves (`probe:signaling`, two trials) | five of six delivered. `bucket.coracle.social` did not answer, though it had taken events minutes before. One relay is enough to pair |
| Network matrix (`test:e2e:network`: NAT types, blocked UDP, loss) | **not run**: the container has no `ip` command. The nightly job runs it |
| Firefox | **not run**, see below |
| The whole suite | not run, as asked |

## Bundle size

From the production build's `stats.json`, minified:

| | 0.26 | 0.27 | Change |
|---|---|---|---|
| Trystero and its signing library | 74 KB | 151 KB | +77 KB |
| Our seam, the page id and the old-page listener | (none) | 4 KB | +4 KB |
| Everything the title screen loads | 10,125 KB | 10,206 KB | +81 KB |
| The same, compressed | 2,801 KB | 2,831 KB | +30 KB |

**The title screen's hard cap is 10,240 KB, so 34 KB is left.** Another
change in the same update that adds more than that will fail the build. About
31 KB of the growth is 0.27's shared state and media code, which we do not use
and the bundler cannot drop.

## Remaining risks

- **`main`'s production build fails today, with or without this change.**
  `chat-widget.component.ts` is 474 bytes over its 12 KB style limit. It has to
  be fixed before the update can ship. The sizes above were measured with that
  limit lifted locally.
- **An old page with no service worker is not prompted.** A private window,
  or a browser where the worker failed, sees only "nobody answered". The
  notice on the other side is what covers it: the friend asks them to reload.
- **An old page left in front, never switched away from,** can take up to 15
  minutes to be prompted.
- **A party split by the deploy.** The first to reload cannot rejoin the ones
  who have not. They come back together once everyone has reloaded.
- **Nobody has run it on a real iPhone**, or on iOS 16, where the filled-in
  `Promise.withResolvers` matters. A unit spec covers the function alone.
- **Firefox was not tested.** The ordinary suite has no Firefox project,
  and this container has no Firefox. The network suite's
  `ice-restart-browsers.spec.ts` is the one that uses it.
- **The listener for old pages should go** once no 0.26 page can still be open:
  `older-page-watch.ts`, its half of `older-page-notice.service.ts` and the
  line above.

## How to go back

Revert the pull request and deploy. No save, server or protocol of ours
changed, so nothing needs migrating back. The same split then happens the
other way round: pages still on 0.27 cannot meet the reverted ones until they
reload, and they do that by themselves after 30 seconds of an unanswered join.
A partial way back does not exist: the patch, the lockfile and
`room-transport.ts` belong together.
