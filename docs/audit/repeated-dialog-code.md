# Repeated dialog styles, templates and logic (2026-12-31)

The owner asked whether one change now improves every dialog, or whether each
dialog still carries its own copy. Measured on `main` at `a562775e9`. No game
code changed.

**The answer.** The outside of a dialog is one shared piece: all 127 dialogs
draw in `app-pmd-dialog-frame`, so its edge, X, scrolling and phone layout are
changed once. The inside is not. The title, the row of buttons, the small
print, the item icons and the translation helper are written again in each
dialog, and a change to one of them has to be made in 25 to 284 places.

**It is growing, a little slower than the game.** Since the end of October the
app went from 180 components to 418, and exact copies from 146 to 275.

**Most of it can be fixed with no change in looks.** Steps 1 to 10 below move
nothing on screen. Steps 11 to 14 can, and wait for the owner's yes.

Run the count again with `node docs/audit/repeated-dialog-code-scan.mjs`
(`--top 40` lists the groups). It takes 2 to 3 seconds.

## The ticket's numbers, checked

| | Ticket | Found here |
|---|---|---|
| Dialogs in the frame | 124 of 126 | 127 of 127. The music page and the story tool use it too, from an `.html` file |
| Components, October to now | 179 to 415 | 180 to 418 |
| Styles per dialog | flat | flat: about 1,930 characters then, 1,970 now, comments left out |
| Identical rule blocks, October to now | 74 to 133 (134 to 248 extra copies) | 79 to 142 (146 to 275 extra), with `.scss` files read too and any order of lines |
| Blocks at least 60% the same | not measured | 118 to 220 groups (331 to 703 extra) |
| `.grid-row`, `.grid`, `.cell` | 13, 12, 10 files | the same |
| `.sr-only` written again | about 25 places, 3 spellings | 42 places, 8 spellings |
| Right-aligned button rows | 7 | 7 identical; 54 framed components have one, with 9 different gaps |
| Column lists | 14 | 54 components, with 13 different gaps |
| Raw colors in dialogs | 293 | 293 in inline styles, 1,427 in the whole app |
| Components over 8,000 characters of styles | 31 | 51 with comments, 9 without |

Five stylesheets are already shared by several components (the Trade Post
counters, the café panels, the Colosseum sheets, the quick wheels, the hub and
dungeon menus). They are counted once here, not as copies.

## 1 and 2. What repeats, and the shared piece for each

Ranked by the number of components one shared piece would reach.

| | What repeats | Components (dialogs) | Shared piece | Home |
|---|---|---|---|---|
| A | `t()`, the translation helper | 284 (113) | missing: one `injectText()` | `core/services/i18n` |
| B | Small print: hints, notes, statuses, errors | 121 (72), in 112 variants | missing: a few text classes | `src/styles` |
| C | The title | 93 (90) | **exists, unused**: the frame's `title`, used by 18 | the frame |
| D | A faint white card with an edge | 63 (25) | missing: one card class | `src/styles` |
| E | The row of buttons | 54 (50) | missing: the frame's own footer row | the frame |
| F | The column list reset | 54 (34) | missing: one list class | `src/styles` |
| G | The visually hidden class | 45 (14) | **exists, unused**: ngx-ui's, already on every page | ngx-ui |
| H | A typed field's box | 37 (19) have such a field; 27 style their own | missing: a game text field; for search, `lib-game-search` **exists** | ngx-ui |
| I | What to show when an item's icon fails | 25 (18) | missing: a stand-in on `app-item-icon` | `shared/components/item-icon` |
| J | The icon grid's rows and cells | 13 (8) | missing: `appPmdIconGrid` brings no styles | `shared/components/cursor-list` |
| K | An item shelf's cursor and focus moves | 10 (5) | missing: `app-pmd-item-shelf` leaves them to its user | `shared/components/item-icon` |
| L | How many: minus, number, plus | 9 (5) | **exists, unused**: `app-pmd-qty`, used by 3 | `shared/components/qty` |
| M | A name field with the on-screen keyboard | 6 (4) | missing: one name field | `shared/components` |

What each one is:

- **A.** `t()` is written 37 ways, all of them "look this key up". They differ
  in what comes back for a key that names a group and not a text: the 87 that
  use `String()` would print `[object Object]`. `UI_TEXT` is not the answer, by its own comment: it is for
  the few pieces that must work before the texts load. `injectText()` has to
  call `TranslationService.instant`, because 423 spec files stand in for that
  service. Used as `readonly t = injectText()`, it has to be the first field of
  its class: a field that calls `this.t()` above it would find nothing.
- **B.** 159 rules for the same thing, a small paragraph, in 112 variants. This
  is the largest gain in evenness and the one most able to move a look.

  Since 2027-01-01 small print is one class, `pmd-small-print`, in
  `src/styles/_dialog-parts.scss`: 11px, a 1.35 line, never under the screen's
  text floor. A line that only explains adds `pmd-small-print--soft`, 0.85
  strong, where it was 0.6 to 0.9. 11px is the size most of them had. Colors and
  the space around stay each dialog's. 13px paragraphs are body text and stay,
  and so does the small text inside a list's rows, whose height is measured.
  `pmd-rows` (a column list), `pmd-card` (D) and `pmd-text-field` (H) are beside
  it, at the colors the tokens had.
- **C.** Read in a browser, 26 dialogs have five title looks:

  | Title | Dialogs |
  |---|---|
  | 18px, bold | 15 |
  | 16px, bold | 6 |
  | 18px, not bold: the frame's own | 3 |
  | 15px, bold (Set Out) | 1 |
  | 14px, bold (Rock-Paper-Scissors) | 1 |

  Another 26 titles, by their source, set no size, so the browser's own
  applies: 24px, bold. A bare title put in an open dialog measured exactly
  that. Nickname, Team name, the Mailbox, the Guild Roll and the Guild Book are
  among them. No title sets a weight, so the bold is the browser's and not a
  choice. 79 of the 93 are plain text and could use the frame's `title` as is.

  Since 2027-01-01 (owner) every window title is 18px, bold, from one rule in
  `src/styles.scss`: the frame's own title, a heading in the frame's header
  row, and a heading that opens the body. No dialog states a size or weight of
  its own, and `ui-scale.config.spec.ts` fails one that does. Colors and
  margins stay each dialog's. Settings' section headings (16px) are not window
  titles. Neither are the HUD panels (the pond's bar, the Colosseum's, the
  rhythm game's) or the café's own name on its title screen.
- **E.** 62 framed components have an `.actions` row. 45 align it right, 3
  center it, and the others leave it at the left.

  Since 2027-01-01 the frame gives every `.actions` row in its footer one look,
  from the same file: at the right, 8px apart. A dialog writes the class and no
  rule. `ui-scale.config.spec.ts` names the ten that end another way, with the
  reason: the saves' answers stand under the columns of their table, the credits
  and the quiz are centered scenes.
- **G.** The whole rule is already on every page through `theme.theme()`, with
  `!important`, so it beats each copy today. In the running game the hidden
  text has the library's `clip-path`, which most of the copies do not have.
  The comment over `.sr-only` in `styles.scss`, that ngx-ui ships it only under
  `html.look-retro`, is out of date.
- **H.** Two player screens build a search box by hand: the Guild Register and
  the Trade Post's market. (The wiki's three and the dev tools' are their own
  pages.) The box itself is a 50% white edge on a dark fill in
  the four naming dialogs, written four times.
- **I.** 25 components each keep a list of icons that failed, or pass that news
  on. `app-item-icon` knows it failed; what it lacks is what to draw instead.
- **J.** The copies include the comments that explain them. The directive
  already sets the list's `overflow` from its host, so a host class fits it.
- **K.** `point`, `openPanel`, `focusPane`, `returnToShelf` and
  `panelHoldsFocus` are the same few lines in up to six files each.
- **L.** Since 2027-01-01 `app-pmd-qty` is the one How many: in storage, the
  Pit's restock, crafting, trading, the wares' two lists and the Trade Post's
  four counters, besides the three that had it. So a held minus or plus goes on
  in all of them. Money is not a number of things: a listing's price, the Poké
  taken from the vault and the bank's amount keep their own field.
- **M.** Nickname, Team name, Display name and Reset save have 120 lines in
  common, of 196 to 254 each. The café's sign and the guild's form have the
  keyboard half. `ChatKeyboardComponent` lives in the multiplayer feature, and
  shared code may not import a feature, so it moves to shared first.

**Templates repeat less than styles.** Of 26,919 template lines, 842 are in a
run of six or more that another component has too, and nearly all of those are
J, L, M or the Trade Post's five counters.

**Not worth sharing.** `display: flex` with a direction and a gap is alike in
46 files for columns and 45 for rows. That is layout, not a design decision. A
class for it would only move the words.

## 3. Raw colors, sizes and spacing

- **White at some strength.** Edges come in 21 strengths and fills in 13. The
  most used are 0.5 (46 uses, in 41 files), 0.2 (33) and 0.25 (27). Four
  names would cover them: a control's edge, a card's edge, a card's fill and a
  divider.
- **The cursor's blue.** `rgba(128, 216, 255, …)` is written out 27 times in 18
  components. It is `--pmd-info` at part strength.
- **Error red has no token.** Nine components use a red of their own.
- **Wrong spare values.** `var(--pmd-gold, #f8d030)` is written 58 times in 22
  files, but gold is `#ffd76a`. Five wrong golds are given as the spare in all. The
  token is always set, so nobody sees one; they mislead whoever reads the code.
- **A token that does not exist.** Three components read `--pmd-hairline`,
  which nothing sets. They always get the spare value.
- **Text size.** The 11px small print is 203 declarations of
  `max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)))` or its
  short form. 13px has three spellings. There is no named scale of text sizes.
- **Spacing.** In dialogs, 934 declarations use raw pixels and 326 use
  `--ui-space-*`. 8, 6 and 4px are most of them and have a token. 10px (109
  uses) has none. The tokens also scale with the dialog's chrome, so a swap can
  move a look by a pixel or two: change them only in a file already being
  changed, never in one sweep.

## 4. The two rules-only components

**Neither is needed.** `PmdDialogBandsComponent` and `ChatNarrowComponent` were
made to get under the 12 kB limit. Angular applies that limit to each
stylesheet, not to each component. A component whose `styles` list has two
entries is measured twice. Tried on the installed builder: one sheet of
12.98 kB fails, and the same rules as two sheets of 6.38 kB pass.

They also cost something. Rules in a second component are global, so they need
`.foot-shared.foot-shared.foot-shared` and `.chat-panel.chat-panel` to win, and
the name of the component does not say what the rules do.

**The right shape: one component, with its styles split by what they do.**

| Frame's rules | Size, minified |
|---|---|
| Filling a phone's screen | 6.1 kB |
| The panel itself | 4.4 kB |
| Place and docked panel | 1.1 kB |
| The old green look, which no dialog uses | 0.3 kB |

- **The frame** should stay one component. Its phone rules and the bands become
  the second entry of its own `styles`. Kept in the same `.ts` file, the nine
  specs that read that file still find every rule.
- **The chat widget** gets the same move first. It is also too large as code:
  4,442 lines and 221 members. The part that stands apart is where the panel
  sits (dragging, docking, folding), about 600 lines of code and 3.6 of its
  11 kB of rules. That is worth its own class, beside `FloatingPanelPlacement`,
  which it already uses. The log, the channels and the typing row share too much
  state to be separated safely now.

Next nearest the limit are `DungeonHudOverlayComponent` (11.6 kB),
`TeamManagementDialogComponent` (10.8) and `PartySidebarComponent` (10.7). The
answer for them is the same second entry, never a third rules-only component.

## 5. A guard against new copies

A script in `pnpm run lint`, grown from the scan beside this report, in the way
`check-import-cycles.mjs` already holds its ceiling of 82 files.

| It counts | How it holds |
|---|---|
| The hidden class declared again | zero, once step 1 is in |
| Own `t()`, own `iconFailed`, raw colors | a number per file that only falls, as in `lib-allowlist.mjs` |
| Exact copies of a rule | one ceiling for the app: over it fails, under it prints a reminder |
| Near copies | printed, never a failure: 60% alike is a hint, not a fault |

- **Cost:** 2.1 to 2.8 seconds in lint, nothing in the test run. As a spec it
  would take the same time from the full suite.
- **Not an ESLint rule.** Lint results are cached for each file by its own text,
  and a copy is a fact about two files.
- **Why the ceiling does not fail when the count falls.** Deleting a copy in one
  file changes another file's count, so two branches would each break the other.
- The monorepo's `lint-sr-only.mjs` already bans the hidden class elsewhere. It
  skips this repository, and it would misread three selectors of the frame.

## 6. The order of work

Each step is safe alone. Steps 1 to 10 are meant to change nothing on screen;
"proof" there means one picture before and after to show it.

| Step | Change | Look can move | Pictures |
|---|---|---|---|
| 1 | Delete the 42 copies of the hidden class and the one in `styles.scss` (G) | no | none |
| 2 | Add the guard, with today's counts | no | none |
| 3 | Fold the two rules-only components back in as second `styles` entries | no | proof: a phone dialog's footer, the narrow chat |
| 4 | `injectText()`, then one feature folder at a time (A) | no | none |
| 5 | A stand-in on `app-item-icon` and the item tile (I) | no | none |
| 6 | The icon grid's styles come with `appPmdIconGrid` (J) | no | proof: Storage, home residents |
| 7 | The shelf keeps its own cursor and focus moves (K) | no | none |
| 8 | One name field for the four naming dialogs, then the sign and the guild form (M) | no | proof: one naming dialog |
| 9 | Correct the wrong spare golds; set `--pmd-hairline` | no | none |
| 10 | Names for the whites, the cursor's blue and the error red, at today's values | no | none |
| 11 | One title look (C): done | **yes** | four before and after pairs |
| 12 | One footer button row in the frame (E): done | **yes**, by a few pixels; more where a row is not at the right | the left-aligned and centered ones |
| 13 | Text classes for small print, then cards, lists and text fields (B, D, F, H): done | **yes** | each dialog touched |
| 14 | `app-pmd-qty` in the places that build their own (L): done | **yes** | Trade Post, crafting, the quick shop |

Step 11: the owner chose 18px, bold. 15 of the 26 dialogs measured had it
already. The frame's own title turned bold in the 18 dialogs that use it, and
the 24px titles shrank.

## How it was measured

- Styles, templates and code were read from source with the TypeScript parser.
  October is `6a4b2aa26`, November `dd90830ad`.
- "Exact" is the same declarations in a rule of four or more, in two or more
  files. "Near" is 60% of them. A group of near copies can include rules that
  are alike by chance, so its count is a ceiling on what could be shared.
- Titles and the hidden class were read in Chromium on the e2e build at the
  test's desktop size, in English. The other dialogs' titles were read from
  source only.
- Stylesheet sizes are Sass's minified output, within a few bytes of Angular's.

## Open items

- none (proposed for its own ticket): step 1, delete the copies of the visually
  hidden class.
- none (proposed for its own ticket): step 2, the guard in `pnpm run lint`.
- none (proposed for its own ticket): step 3, the two rules-only components
  become second `styles` entries.
- none (done on 2027-01-01): step 4, one translation helper. Every component and
  service uses `injectText()`, and the guard counts both. `StoryScript` keeps its
  own, because it is handed its translator.
- none (done on 2027-01-01): steps 5 to 10. The item icon's stand-in, the icon
  grid's styles, the shelf's focus moves, one name field, the golds' wrong spare
  values, `--pmd-hairline`, and names for the repeated colors.
- none (needs the owner's yes first): the colors left without a name, because
  one name would move them: white edges at 0.25, 0.28 and 0.35, white fills at
  0.04 to 0.06, and the other error reds. `--pmd-divider` (0.2) and
  `--pmd-hairline` (0.18) could also be one.
- none (proposed for its own ticket): the wrong spare values of `--pmd-info`,
  `--pmd-ok` and `--pmd-warn`.
- none (done on 2027-01-01): step 11, one title look.
- none (done on 2027-01-01): steps 12 to 14, the footer row, the small print,
  cards, lists and text fields, and the quantity control.
- none (proposed for its own ticket): the buttons themselves. Only their row is
  shared; many dialogs still give theirs a text size and padding of its own.
- none (proposed for its own ticket): the rules for rows in the Trade Post's
  shared sheet, which its counters no longer draw.
- none (proposed for its own ticket): the chat panel's placement code as a
  class of its own.
