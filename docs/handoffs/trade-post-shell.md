# Trade Post shell: the Kecleon shop's chrome

`src/app/features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component.ts`
gets new outer chrome: the full frame, a wallet header, "How the Post works",
counter subtitles, the step header slot, and one guest state. Each counter's
inside is the same as before, with two exceptions listed below. The golden
diff shows it.

## What changed

| File | Change |
|---|---|
| `trade-post-dialog.component.ts` | `size="full"`. The scroll mode comes from `store.scroll()` (`'body'` while the guest state is up). The fixed 520px width and the `70dvh` panel are gone. The header has the title, the How button and the Post wallet (`role="status"`), plus Pelipper's frozen line when the account is frozen. The tabs follow the journey (`POST_TABS`). Under them sit the counter subtitle (the tab panel's `aria-describedby`) and `app-pmd-trade-summary` from `store.summary()`. Guests get the sign-in state. The footer is the one live region, as before. |
| `trade-post-store.ts` | `summary` is a `TradePostSummary \| null`, holding the trade-summary inputs. `postWallet` is the header's balance. `loadWallet()` applies only a server answer, and only the latest one. `afterWrite()` runs the counter's quiet refresh and `loadWallet()` together. |
| the five counters | Every refresh after a write is now `store.afterWrite()` instead of `store.reload(true)`. |
| `imports-counter.component.ts` | Guests no longer get Buy or the sell-back section (that section reads the player's own vault). |
| `src/testing/trade-post-harness.ts` | The `DialogService` stub gains `open` and `claimInput`. `TranslateModule` is loaded with the real en pack, for the summary's pipe. |
| `src/testing/goldens/trade-post-tabs.golden.json` | Regenerated, with a new `vault (guest, offline)` face. Each counter's panel DOM matches the old golden, apart from the subtitle line and the old guest and frozen notes. The one other difference: the Imports list's `aria-label` follows the renamed tab ("Kecleon Imports"). |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | New `story.market.wallet.*`, `how.*`, `subtitle.*`, `guest.heading/body/action`. `tabs.stall` is now "Your stall" and `tabs.imports` is "Kecleon Imports". `guest.signin` was orphaned and removed. Ran `pnpm run i18n:state`, then `--mark es/ja` on the two renamed tabs, since their translations were rewritten too. |

## Behavior (decided)

- **Which tabs a guest can browse:** Market and Kecleon Imports. Their reads
  are public (`GET /pmd/market`, `GET /pmd/import`). Your stall, Vault and
  Parcels read the player's own goods, so a guest gets one sign-in state
  there instead of the counter: a heading, two lines and a **Sign in**
  button. The button opens the game's `SignInDialogComponent` over the Post,
  as Settings and the Zosma row do. On the browsable tabs the header's
  wallet line says "Post wallet: none until you sign in", with no note above
  the counter.
- **Wallet reads:** once on open, again whenever a session turns up while the
  Post is open (an `effect` on `signedIn`), and after every write. There is
  no polling (the brief asked for open and writes only). The header shows
  "not known yet" until the server has answered. An offline read is never
  shown as "0 Poké", because MarketService answers an unreachable vault
  with an empty one.
- **Wallet wording:** "Post wallet: N Poké · not carried, not banked". It is
  kept short so a 390px phone holds the header to two lines: title and How
  on the first, the wallet on the second.
- **The popover sits in the body, in flow, above the tab panel.** The
  header is a capped `overflow: clip` region and would cut a tall card off
  on a phone. `focusOnOpen` moves focus to Got it. Escape (the popover's
  own handler), the pad's B (a `DialogService.claimInput` while focus is
  inside the card, the player card's pattern), Got it, or the button again
  all close it, and focus goes back to the button. The button carries
  `aria-expanded` and `aria-controls`.
- **Step header:** drawn at the top of the tab panel, under the subtitle.
  A tab switch resets `store.summary` to `null`, so a summary never carries
  over to another counter. No counter sets one yet.
- **Frozen:** shown once, in the header, on every counter. `loadWallet`
  also reads `frozen`, so the Market knows the account is frozen without a
  vault read of its own.

## Verification

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`:
  8 files, 72 tests passed.
- `pnpm run lint`: passes. `pnpm run typecheck`: passes.
- `pnpm run validate:story-keys`: passes (warnings only, none of them new).
  `pnpm run i18n:state -- --check`: passes.
- `NODE_OPTIONS=--max-old-space-size=6144 pnpm exec ng test --watch=false
  --include='src/app/features/town/**/*.spec.ts'`: 168 files, 2807 tests
  passed (the AOT template check).
- `pnpm run test`: 1580 files, 26916 tests passed (17 skipped).
- Not checked in a browser: the 390x844 header and the popover's look,
  because a fleet job cannot run Playwright. `scripts/capture-trade-post.cjs
  --prefix after` (the audit's capture script) shoots the same states for
  a comparison with the `before` set.
