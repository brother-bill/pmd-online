# Trade Post: the keyboard e2e journey, the after shots, doc 24 (#4601)

Closes out the Trade Post redesign (#1702 to #1736). Base: `92ceae499`.

## What landed

- **`e2e/tests/trade-post.spec.ts`**: one journey test, by keyboard only.
  A COLD BOOT (`{ page }`, header says why): the last-user hint, a
  `current-user` stub, every other `/api` a 503, and the Post's routes as a
  small stateful in-memory server. Every body it answers with, and every write
  body the app sends (`CreateListingSchema`, `CreateParcelSchema`), goes
  through the `@singularity/pmd-contracts` schemas. It opens the Post with
  `__pmdTestApi.openHubStation('post')` and asserts:
  - the wallet line (`role="status"`, "Post wallet: 1840 Poké", "not
    carried, not banked"), and that it follows each write (1240, then less
    the listing fee);
  - Market: Tab onto the shelf, arrows across it (each tile's name
    asserted), Enter opens the pane on Buy, Enter again, and the
    confirmation restates good, seller, price and the wallet after it;
    Shift+Tab to Buy, Enter; the notice; the write sent was `buy 102`;
  - Your stall: E to the counter, the toolbar's arrows to List something
    new, Tab onto the shelf, two arrows to the Heal Seed stack, Enter onto
    How many (40 of 40, ArrowDown to 39), Enter onto the price (Kecleon's
    150, ArrowUp to 151), the fee and proceeds lines (from `listingFeeFor`
    and `saleTaxFor`), Enter onto List, Enter, the confirmation's sentence,
    yes, and focus back on the new listing's tile ("Heal Seed ×39, 5889
    Poké. For sale · ends …");
  - Parcels: E three times, the Inbox naming the friend (proof the friends
    list is in), the toolbar to Send a parcel, the Reviver Seeds with How
    many stepped to 2, Next, the friend's tile under the cursor, Send to
    Team Bidoof, the review sentence, Send, yes, and focus on the new Sent
    tile, whose name says "Parcel to Team Bidoof. You give Reviver Seed ×2
    …" and whose face shows the team.
  - No `@smoke`, no `waitForTimeout`, no `test.setTimeout`, one boot.
  - It attaches `after-market-*` and `after-parcels-sent-*` at 2560x1440 and
    390x844 to the Playwright report.
- **`scripts/capture-trade-post.cjs`**: an `after` walk beside the audit's
  `before` walk (`--prefix after` picks it, `--walk` overrides), over the
  same fixture: sixteen states, each confirmation shot and dismissed.
- **`docs/review/trade-post-redesign/README.md`**: the before/after table
  (image links that resolve once the operator commits the PNGs), "What
  changed against each finding" for every O, M, S, V, I and P finding plus a
  paragraph on the party trade's T findings, "What stays", and the capture
  commands for both walks.
- **Doc 24 §6.3 and §8** rewritten to describe what shipped: the shell and
  its header (wallet line, How the Post works), the step header, the shelf on
  every counter, each counter's controls, steppers and confirmations, guests,
  and a short "Not shipped, and still open" list.

## For the operator: the screenshots

Fleet jobs cannot run Playwright or any browser, so nothing here was run in
a browser. From `apps/pmd-online/`, outside a fleet job:

```bash
(cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts)
pnpm run e2e:build
pnpm run e2e:serve &
node scripts/capture-trade-post.cjs --prefix after
kill %1
```

Commit the `after-*.png` beside `docs/review/trade-post-redesign/README.md`.
The `before-*.png` were never committed either. The before walk only runs on
the audit's build, so the README's second block switches to `f9453e312`
first, writes them to `/tmp/trade-post-before`, and comes back.

The spec itself runs in the nightly or on a `ci`-labeled PR:
`cd e2e && npx playwright test tests/trade-post.spec.ts`.

## Behavior (decided)

- **Keyboard landings are asserted exactly, except two.** After the Post
  opens and after a counter switch, where focus lands first is the CDK
  dialog's and the tab strip's choice. There the spec presses Tab (or the
  toolbar's ArrowRight) until the target holds focus, checking before each
  press and failing after a bound. Every other step asserts its one
  landing with `toBeFocused` or the focused element's `aria-label`.
- **A prompt's yes is pressed until the prompt goes** (`toPass`), as
  `restaurant`'s day card is. `ConfirmGrace` drops an Enter in the first
  250ms of a prompt (`BALANCE.confirmGraceMs`), and nothing on the page
  says when that window ends, so a single press could be dropped on a fast
  runner. This waits on state, not on a timer.
- **Counter switches use E** (`DIALOG_TAB_NEXT`), the dialog's own key from
  anywhere but a text field, rather than walking back to the tab strip.
- **The stub server is stateful but not a second api-time.** A buy moves
  the goods and the Poké, a listing takes the stack and the fee, a parcel
  takes the goods. Refusal paths and api-time's own rules are not claimed.
- **The attached 390x844 is the test page's window resized**, not a touch
  context, and the shots are taken before the first press and after the last
  assertion, because a resize reflows the shelf and could drop focus
  mid-journey. The committed images are the capture script's, whose phone
  is a touch context; the README says so.
- **The capture script keeps its before walk**, renamed `walkBefore`,
  rather than deleting it, so the README's before table can be regenerated
  from one script on the audit's build.
- **The party trade's T findings** are reported from #1689's commit
  message and doc 54, not re-audited here.

## Verification

- `pnpm run typecheck`: passed, all five projects, e2e included. The fresh
  worktree first needed `pnpm run generate:contracts` and
  `pnpm exec turbo run build --filter=@singularity/pmd-capture` from the
  superproject root (the freshness check names both).
- `pnpm run lint`: passed (eslint, spelling, import cycles, rule tests), and eslint again on the spec after its last edit.
- `pnpm run lint:spelling`: run after this note was written.
- `node --check scripts/capture-trade-post.cjs`: passes.
- Not run: the spec and the capture script (both need a browser).

## Not done here

- The `after-*.png` and `before-*.png` (operator, above).
- Still open, per the README's "What stays": Pokémon in parcels are counted,
  not named (a contract and api-time change); there is no two-player trade
  e2e; the client sends gifts only; findings O-2, O-3, M-10, S-9, V-2, V-6,
  I-6 and I-7.
