# Trade Post: ArrowRight on a counter's toolbar jumped into the grid

**Verdict: a real keyboard and pad bug, in the dialog layer, not in the
Trade Post.** On Your stall, ArrowRight on "Your listings" put focus on the
first listing tile instead of "List something new", so the second toggle
could not be reached by arrow. The Market's Show and Sort chips, Kecleon
Imports' Buy and Sell, and the Parcels toolbar had the same fault. The Vault
counter has no toolbar.

## Cause

`DialogService` listens for keydown on the document in the capture phase,
so it sees every arrow before a widget in the pane does. It stands down for
the widgets that own their arrows (`arrowOwner`: `role="grid"` and
`data-pmd-arrow-owner`). Anything else gets the dialog's focus walk, which
counts only Tab stops (`FOCUSABLE_SELECTOR` drops `tabindex="-1"`). ngx-ui's
`libRovingToolbar` keeps one Tab stop by giving every other item
`tabindex="-1"`, so the walk skipped them and went on to the next stop,
the grid's active tile. The toolbar's own handler never ran, because the
walk had already cancelled the event and stopped it. The d-pad had the same
fault through `moveFocus`.

## Change

- `core/services/dialog/dialog.service.ts`: `arrowOwner(element, key)`. For
  ArrowLeft and ArrowRight a horizontal `role="toolbar"` (any without
  `aria-orientation="vertical"`) owns the key too. That covers the
  keyboard, WASD (re-dispatched as the arrow) and the d-pad
  (`forwardToArrowOwner`). Up/Down are still the dialog's row walk, so they
  leave a toolbar for the row above or below, as they leave a radio row.
- `src/testing/trade-post-harness.ts`: `openInDialogPane`, the Post opened
  through the REAL `DialogService` in a CDK pane, with a pad `Subject`.
  `render` stubs the service, which is why no counter spec caught this.
- `trade-post-dialog/trade-post-toolbar-keys.spec.ts`: real keydowns on each
  counter's toolbar inside the pane, asserting `document.activeElement`.
  Left, Right, Home, End, D/A, the pad's left and right, and Down/Up
  leaving the toolbar. With the fix removed, all seven tests fail, and the
  stall's lands on the "Sitrus Berry ×4" tile, as the e2e run did.
- `dialog.service.spec.ts`: the rule on its own (a horizontal toolbar keeps
  Left/Right and is walked off by Up/Down; a vertical one is still walked).

## Behavior (decided)

- Fixed in the dialog layer, not in ngx-ui and not per counter.
  `libRovingToolbar` already handles its keys; it never got them. A
  `data-pmd-arrow-owner` on each toolbar would have been per-counter, and
  it would have claimed Up/Down too, which nothing would then handle.
- Keyed on the ARIA role rather than the directive: a toolbar's role is a
  claim on Left/Right under ARIA's toolbar pattern, and every `role="toolbar"` the
  app renders is ngx-ui's roving one (`lib-game-action-bar` included). The
  listbox caution in `arrowOwner`'s comment does not apply: a listbox can be
  declared with no keys of its own, and a toolbar from ngx-ui cannot.

## The e2e journey (trade-post.spec.ts, "the Trade Post by keyboard")

I read lines 343 to 430 against the components, and no step assumes
behavior the UI lacks, so the spec is unchanged:
the stall's Tab, then Right, then Enter on List something new; Tab onto the
first Vault tile, then Right twice; How many starting at the whole stack
(`maxListingQty` is 99); Enter on to the price at Kecleon's clamped price,
then to List; focus back on the new listing after the write; Parcels'
toolbar in the order Inbox, Sent, Send a parcel (the spec allows two
presses); How many at 1; Next; the friend tile, then Choose; Send.
The operator runs it after merge. A fleet job cannot run Playwright.

## Verification

- `pnpm run test:dir` on `features/town` (188 files), `core`, `shared`,
  `features/home` and `features/dungeon/ui`: green.
- `pnpm run test` (the whole suite, AOT): 1,622 files, 28,790 tests green.
- `pnpm run typecheck` and `pnpm run lint`: green. A cold spec project ran
  out of the script's 4 GiB heap on this box (exit 134), so I ran it once
  by hand at 6 GiB to warm the cache. The script then passed as written.
