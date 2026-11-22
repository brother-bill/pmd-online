# pmd-online: the Trade Post flow audit and capture script (before)

The baseline the Trade Post redesign PRs point at. No app code changed.

## What changed

| File | Change |
|---|---|
| **new** `docs/review/trade-post-redesign/README.md` | The "what is confusing" audit, step by step: opening the Post (the first-visit scene, the return line), Market, Sell, Vault (with the wallet row), Kecleon Imports, Parcels, and the party trade (Party → Trade → request → table → Ready → Done, Unfinished trades). Each finding has an id (O-, M-, S-, V-, I-, P-, T-) and a `file:line`. It ends with a table of what doc 24 §6.3 and §8 promised and never shipped, and the operator's capture command |
| **new** `scripts/capture-trade-post.cjs` | Boots the e2e build signed in by stub (the last-user hint, a `current-user` stub, a 503 for the rest, the way `home-friends.spec.ts` does), answers the Post's GETs from one fixture parsed through the `@singularity/pmd-contracts` schemas, opens the Post with `__pmdTestApi.openHubStation('post')` and shoots 11 states at 2560x1440 and 390x844 into the audit folder as `<prefix>-<state>-<size>.png`. `--prefix` (default `before`), `--base`, `--out` |
| `scripts/README.md` | The script's row in "Browser probes and captures" |

## Behavior (decided)

- **States, not just counters.** The script shoots the five counters, plus
  the six states the findings point at: a partial-name search, the Buy,
  List and Imports-sell confirmations, the Sell price form, and Compose with
  a Player ID typed. Each is named `<prefix>-<state>-<size>.png` (the state
  table is in the README). A confirmation is shot and then dismissed with
  "Not now", so the script never sends a write.
- **`/api/pmd/import`, not `imports`.** The brief listed
  `market|vault|imports|parcels|friends`. The wire path is singular
  (`libs/contracts/src/http/pmd-market/routes.ts:410`), so the stub answers
  `/pmd/import`. It also answers `/pmd/vault/withdrawals` (the Post's
  entry-time recovery), `/pmd/friends/requests` and `/pmd/players/me`.
- **A fixed clock and `en-US`/UTC**, so two runs date every row the same and
  the before and after shots differ only by the redesign.
- **The phone is a touch context** (`isMobile`, `hasTouch`), as
  `ui-scale-probe`'s 390x844. Both sizes run at DPR 1. A real DPR needs its
  own browser launch (CLAUDE.md), and the audit is about layout and words,
  not pixel density.
- **The party trade is not captured.** It needs two clients in one party.
  The README says so and points at `scripts/mp-two-clients.mjs`.
- **The first-visit scene and the return line are not captured.**
  `openHubStation` opens the dialog without the walk-up, as the brief asked.
  The audit covers both steps from code.

## Verification

- `node --check scripts/capture-trade-post.cjs`: passes.
- The fixture was evaluated in Node without the browser: every body parses
  through its schema. The market pages 12 + 3 and filters and sorts as the
  contract says, "Oran" under Items is an empty page, and writes and unknown
  paths answer 503.
- `pnpm run lint`: exit 0 (its warnings are the existing `ngx-ui/no-fixed-type`
  ones in files this job did not touch). `pnpm run lint:spelling`, run again
  after this note was written: exit 0.
- **Not run: the script itself.** A fleet job cannot launch Chromium
  (`config/fleet-e2e-guard.mjs`). The operator runs it on `main` before the
  shell ticket merges, from `apps/pmd-online/`:

  ```bash
  (cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts)
  pnpm run e2e:build
  pnpm run e2e:serve &
  node scripts/capture-trade-post.cjs --prefix before
  ```

  The selectors it waits on are accessible names from `en.json` (the tab
  names, "Choose", "Accept", the Buy / Withdraw / Import / Sell aria-labels)
  and the form ids `#post-price` and `#post-player`. If a wait times out, the
  likeliest cause is a renamed key or id. The fix goes in the script.
