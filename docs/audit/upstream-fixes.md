# Fixes to send upstream: rxdb and Trystero

pmd-online carries a pnpm patch for two public libraries
(`patchedDependencies` in `pnpm-workspace.yaml`). This document holds, for
each, what the newest version does, what has already been reported, and what
we sent.

**Two issues are open, posted by the owner on 2026-12-23:**
[pubkey/rxdb#10342](https://github.com/pubkey/rxdb/issues/10342) and
[dmotz/trystero#219](https://github.com/dmotz/trystero/issues/219). They hold
the final wording, so it is not repeated here. No pull request has been sent
to either project; the owner approves each post first.

| | rxdb | Trystero |
|---|---|---|
| Our patch | `patches/rxdb@17.7.2.patch` (first PR #2538, ported in #3202) | `patches/@trystero-p2p__nostr@0.27.0.patch` (first PR #2247, ported in #3418) |
| Newest version | 17.7.2 (`master` at `b7f42bb`) | 0.27.0 (`main` at `d0e72da`) |
| Problem still there? | **Yes**, reproduced in Chromium and Node.js | **Yes, past about a minute.** 0.27.0 allows 60 seconds of skew; a clock further off still fails |
| Already reported? | Twice, both closed without a fix: [#6008](https://github.com/pubkey/rxdb/issues/6008), [#5553](https://github.com/pubkey/rxdb/issues/5553). No pull request | Not as such. [#187](https://github.com/dmotz/trystero/issues/187) shows a user hitting it; that issue was about log noise. No pull request |
| What we sent | The issue #10342. A pull request with two tests is ready if they want it | The issue #219, proposing `relayConfig.clock`. The change is ready if they say yes |

## rxdb

### The problem

RxDB's Dexie storage runs `async` functions inside Dexie transactions and
uses `await` between Dexie calls. Dexie can follow its transaction across a
native `await` only while `Promise.prototype.then` is native code. It checks
once, when it loads. If zone.js, a tracing tool, an extension or an in-app
browser has replaced `then`, Dexie turns that support off, the next call runs
outside the transaction, and Dexie throws `PrematureCommitError`. The database
then cannot be opened at all.

### Is it still there in 17.7.2?

Yes. `bulkWrite()`, `findDocumentsById()` and `cleanup()` in
`src/plugins/storage-dexie/rx-storage-instance-dexie.ts` still await inside
the transaction. The same script (create, insert, query, count, delete,
cleanup, remove) in Chromium 148 with real IndexedDB:

| Page | 17.7.2 | 17.7.2 with our change |
|---|---|---|
| Nothing patched | works | works |
| `Promise.prototype.then` wrapped in a plain function | `PrematureCommitError` | works |
| zone.js 0.16.4 loaded first | `PrematureCommitError` | works |

A newer Dexie does not help: 17.7.2 pins Dexie 4.4.2, and 4.4.7, the newest,
has the same check.

There is a second, smaller fault in the same plugin, which our patch also
fixes: `query()` sets no `onerror` on its cursor request, so when IndexedDB
fails that request the query never settles.

### What has been reported

- [#6008](https://github.com/pubkey/rxdb/issues/6008) (May 2024) is this
  bug. The reporters traced it to zone.js, loaded by a tracing library. The
  stale bot closed it, asking for a pull request with a test case.
- [#5553](https://github.com/pubkey/rxdb/issues/5553) (January 2024) has the
  same error with zone.js in the stack. The maintainer asked for a
  reproduction test, then closed it.
- No pull request, open or closed, mentions the error. The cursor fault has
  no report that a search of their issues and pull requests finds.

### How this differs from our patch

Ours edits the built files and rewrites every transaction. The pull
request is written against their TypeScript and is smaller. The query, count
and attachment transactions make one Dexie call each, and putting each back
to `await` on its own did not fail, so they are left alone. Their rules ask
for a test behind every source change, and there would be none for those.

### Their rules, and how the pull request meets them

From their [contribution page](https://github.com/pubkey/rxdb/blob/master/docs-src/docs/contribution.md),
`AGENTS.md` and pull request template:

| Rule | Here |
|---|---|
| A unit test with every fix | Two. Both fail on 17.7.2 and pass with the change |
| Discuss non-trivial changes in an issue first | #6008 is that issue, and it asks for a pull request |
| No files from `dist` or `docs` | None |
| One JSON file per change in `orga/changelog/` | Two; their checker accepts both |
| Lint, type check, build, `test:fast:memory` | All pass. Fast suites: 2,128 tests on memory, 2,131 on Dexie |
| Say if an AI helped, with tool and model | Stated in the text |

Not run: their full `npm run test`, which adds the browser suites (Karma) and
other storages. Their CI runs those.

## Trystero

### The problem

Trystero's Nostr strategy stamps each event with the sender's clock
(`created_at`) and asks relays only for events newer than the receiver's clock
(`since`). A device whose clock is wrong cannot connect: relays refuse its
events or other players' filters drop them. The player sits in a party alone.

### Is it still there in 0.27.0?

Partly fixed. Commit
[`9a4b17d`](https://github.com/dmotz/trystero/commit/9a4b17de41824f428fab52ba07618309fa5e8842),
released in 0.27.0, starts `since` 60 seconds in the past
(`subscribeClockSkewSeconds` in `packages/nostr/src/protocol.ts`), so a
receiver now tolerates about a minute. `created_at` is still `Date.now()`, and
so is the clock behind `since`. That leaves:

| Device clock | What happens in 0.27.0 |
|---|---|
| Within about a minute | Connects. New in 0.27.0 |
| Slow by more | Some relays refuse its events as expired. The rest pass them only to filters that reach back far enough, and 60 seconds does not |
| Fast by more | Its own `since` is in the future, so it hears nobody. Some relays refuse its events too |

This table comes from reading the 0.27.0 source, a unit test that checks the
timestamps it sends, and our relay measurements of 2026-12-04
([doc 52 §8](../design/52-p2p-connectivity.md)), which used 0.26.0. It was not
repeated with two 0.27.0 clients on live relays.

### What has been reported

- [#187](https://github.com/dmotz/trystero/issues/187) (July 2026) asked to
  silence relay warnings such as `invalid: ephemeral event expired`. The
  maintainer said that happens only if the message is late or "the client
  clock was more than a minute off"; the reporter then found their clock was
  1 minute 16 seconds slow. The fix was an option to hide the warnings.
- No issue, pull request or discussion asks for a clock option.

### How the proposal differs from our patch

Our patch adds one global function, `setSignalingClock()`. The proposal is an
option per room, `relayConfig.clock`, beside their other relay options and
with no global state. Rooms on one relay share a subscription, so its `since`
uses the earliest clock among them.

Trystero has no contribution guide. The proposed change passes their build,
type check, lint, format check and Node.js tests (375 passed, 1 skipped). Not
run: their browser tests, which need live relays.

## Dropping our patches afterward

- **rxdb.** Once a 17.x release has the fix, moving to it can leave the patch
  behind. `pnpm run test:rxdb-patch` has to pass on what ships.
- **Trystero.** A release with the option replaces `setSignalingClock()` with
  `relayConfig.clock` where the game opens a room. 0.27.0 cannot talk to 0.26
  clients, so everyone moved to it at once (#3418).
