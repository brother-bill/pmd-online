# 85. Bag and move lists: types, icons and details outside battle

_Provenance: **a design written by an automated job** (fleet job 8035,
2026-12-04), from Discord feedback (the bag and move lists outside battle
are plain text lists, while the battle UI already shows type icons and
colors) and the owner's decision of the same day: "a design ticket with
mockups first. Can use pixellabs subscription for art". That decision is
the only owner decision here. **Docs only: nothing in the game changes in
this pull request.** The planning run's choices are marked **Behavior
(decided)**, and the calls left to the owner are in §9, each with a
recommended default. The mockups are SVG files in
[`85-bag-and-move-lists/`](85-bag-and-move-lists/)._

## §0 In one screen

- **Six lists show moves or items as words alone** (§1): the hub Tab menu's
  Bag and Moves, the dungeon ground menu's Items, Throw and Moves pages (and
  the Moves rows of a teammate, Link, and the restore picker), and the move
  list on the Team box's Info panel. A type, category or power appears only
  in one English info line under the list, for the row under the cursor.
  The hub's Moves page has no PP at all.
- **The parts to fix it are already built** (§2): the type badge
  (`app-type-icon`, with its PixelLab pixel strip), the type chip, the move
  card's type accent (`typeTint`), the move details panel and its preview
  card (`app-move-details`, `app-move-preview`, used by the Colosseum),
  and the item's own sprite (`app-item-icon`, already per-type for TM
  discs). Nothing here needs a new roving model or a new primitive.
- **The design is two shared rows and one detail box** (§3, §4):
  - an `app-move-row` (type accent, type badge, name, category glyph,
    power, PP);
  - an `app-bag-row` (the item's sprite, name, markers in glyph AND word,
    count);
  - a detail box that replaces the info line and follows the cursor exactly
    as the info line does.
  The hub and the dungeon draw the same rows, so they cannot drift.
- **New art is five 16×16 icons** (§6): three move category glyphs and two
  bag markers, ordered from PixelLab as the owner offered, with vector
  fallbacks that ship first so no child waits on art.
- **Five owner questions** (§9): a bag Sort command, row height against
  rows per page, the detail box's size, tinting whole rows, and the art
  order. Q2 to Q5 have side-by-side previews captured from the game
  (2026-12-20).

## §1 What the lists draw today

![Today: the bag and moves pages](85-bag-and-move-lists/00-today.svg)

| Surface | Where | A row today | Under the list |
|---|---|---|---|
| Hub Tab menu, Bag | `features/town/ui/hub-menu/hub-menu.component.ts` (`entries()`) | name, `x12` | `describeItem`, prefixed with the town-use hint when `isTownUsable` |
| Hub Tab menu, Moves | the same file | name only (`aside: ''`) | `describeMove` |
| Dungeon ground menu, Items and Throw | `features/dungeon/ui/hud/dungeon-ground-menu.component.ts` | name, `🔒 Sticky` mark, `x3` | `describeItem` |
| Dungeon ground menu, Moves (leader), a teammate's Moves, Link, restore picker | the same file (`moveRows`, `allyMoveRows`, `linkGaps`, `restoreRows`) | link bracket, name, "Hits allies" tag, `22/25` | `describeMove` |
| Team box, Info panel | `features/dungeon/ui/dialog/team-management-dialog/` (`.detail-moves`) | bold name, PP, a line of `describeMove` prose | (none) |
| Move Relearner, move replace | `features/town/ui/dialog/move-relearner-dialog/`, `features/dungeon/ui/dialog/move-replace-dialog/` | name in a button | (varies) |

What that costs a player:

- **The type is never on the row.** Comparing four moves means moving
  the cursor over each and reading a line. The battle bar shows all four
  at once (doc 69 §3 [H]).
- **The info line is English and raw.** `describeMove` builds
  `Fire · Special · 40 power · 100% accuracy · range: front-1 — …`. The
  range is the internal key (`front-1`), not the words the move card and
  `app-move-details` use ("Front"), and none of the line is translated.
  `describeItem` is English too.
- **Town usability is said only for the row under the cursor.** A player
  cannot see which items in the bag work in town without stepping through
  all of them.
- **A TM is a disc and a name.** The bag does not say the move's type, its
  power, or who can learn it, although `tmTargetFact` (town item use)
  already knows who can.

The shops and Kangaskhan Storage are not in this list: they already draw
`appPmdItemTile` (32px art, name, a line, a count badge), since the owner's
2026-11-20 "make these lists consistent" pass. This design brings the two
menus' bags up to the same look at a list's density.

## §2 What is already built and reused

| Part | File | Used for |
|---|---|---|
| Type badge, PixelLab pixel strip with vector fallback | `shared/components/type-icon/` (`ui/type-icons.png`) | every move row, TM row, matchups |
| Type chip (fill + word, 4.5:1) | `shared/components/type-chip/` | the detail box |
| Type accent (the move card's left edge, 3:1 on its body) | `typeTint()` in `shared/config/type-colours.config.ts` | the move row's edge |
| Move details panel and preview card | `shared/components/move-details/` | the Team box's moves (the Colosseum's pattern) |
| Range, target and category words | `moveRangeKey`, `moveTargetKey`, `moveCategoryKey` (`story.moveDetails.*`) | the detail box, replacing `front-1` |
| Item sprite chain | `shared/components/item-icon/` (`itemIconChain`) | every bag row and the detail box |
| TM disc per type | `TM_DISC_BY_TYPE` in `shared/config/item-registry.ts` | nothing new: the sprite already says the type |
| TM learnability | `tmTargetFact` / `TmLearnability` (`features/town/services/item-use/`) | the detail box's "who can learn it" |
| Windowed list, cursor, rail, paging | `appPmdCursorList`, `lib-game-menu` (doc 29) | unchanged: the rows go inside them |

**Behavior (decided):** no new primitive, no new list model. The two rows
are display components drawn INSIDE today's row buttons (the
`appPmdItemTile` pattern: the button stays the list's, with its focus, its
label and its handlers, and the row only owns how it looks). The lists keep
their `appPmdCursorList` / `lib-game-menu` hosts, their keys, their paging
and their pad handling exactly as they are. Not one interactive element is
added inside a row.

## §3 The move row and the move box

![The dungeon Moves page, proposed](85-bag-and-move-lists/01-dungeon-moves.svg)

**The row** (`shared/components/move-row/`, `app-move-row`, display only),
left to right:

1. the link bracket where it is today, outside the row's box (unchanged);
2. a 4px edge in the type's `typeTint().accent`, the move card's own edge;
3. the type badge (`app-type-icon`);
4. the move name, registry English, `lang="en"` (the content rules);
5. a state word when there is one: No PP, Sealed, a status lock's word,
   Hits allies (all of them exist today as keys; each is a word, never
   color alone);
6. the category glyph (§6), then the power (a dash for Status), then PP
   as `now/max`, red at zero. Three right-aligned columns, so four rows
   read as a table; the small "Cat. / Pow. / PP" heads above them are
   `aria-hidden` decoration.

**Behavior (decided):** the row's words for a screen reader are its
button's `aria-label`, in the move card's order: "Ember, Fire, Special,
power 40, 22 of 25 PP" (plus the state, plus "linked to the next move"),
from new keys beside `dungeon.hud.moves.*`. The badge and the glyphs are
`aria-hidden`.

**The move box** replaces the four-line `menu-info` slot on every move page
and keeps its fixed height (the slot is fixed so hover cannot resize the
menu, and that stays true). It shows the type chip and the category, then
Power, Range, PP and Accuracy as four labeled numbers, then the effect
text. The labels and the range word come from `story.moveDetails.*`, so
the `front-1` leak goes away; the effect stays registry English, marked
`lang="en"`. It follows the cursor, as the info line does, so a keyboard,
pad or touch player gets it with no hover. It is tied to the list with
`aria-describedby`.

**Behavior (decided):** the Link moves and Reorder moves rows stay rows at
the foot of the Moves page, drawn as today (they are actions, not moves).

**Built (BM-2, fleet job 10989):** `shared/components/move-box/`
(`app-move-box`, display only), in the info line's place on the dungeon
ground menu's Moves, a partner's Moves and the restore picker, and on the
hub Tab menu's Moves page. The Link moves and Reorder moves rows, and the
Link, partner and Reorder pages, keep the info line's own text. Q3's answer
is one constant, `MOVE_BOX_SIZE` in `list-rows.config.ts` (`'compact'`
until the owner answers; `'full'` draws `app-move-details` in its taller
slot through the same component). The choices made while building it:

- **Behavior (decided):** the box is five lines of the info line's type
  tall (`MOVE_BOX_LINES.compact`), the item box's height and one more than
  the four-line info line: the chip and category, the four values, then
  three lines the rank line (doc 87 §7, `moveRankDetail`, kept from the
  info line) and the effect share, the rank first. A page with a hint of
  its own spends one of those three on it.
- **Behavior (decided):** the Range value is the move card's short word
  (`dungeon.hud.moves.range.*`, "Line 10 tiles"), as the Q3 preview drew
  it, not the long `story.moveDetails.range.*` sentence, which cannot share
  a line with three other values. The labels are `story.moveDetails.label.*`
  and a Status move's power is `story.moveDetails.power.none`. No new keys.
- **Behavior (decided):** the hub has no PP, so its box shows the move's
  own max PP; a partner whose slots carry no PP does the same.
- **Behavior (decided):** a partner's Moves page keeps its rule ("never
  uses a move you switch off") as the box's last line, since it was the
  info line's text there.
- **Behavior (decided):** the box describes the cursor row. On the hub's
  windowed list that is the row's own `aria-describedby`; on the ground
  menu's `lib-game-menu` it is the menu's own `activeDescribedBy` input,
  on the active option only.

**The hub's Moves page** draws the same rows. It gains the PP column and the
link brackets it never had, and stays read-only in town.

**Built (BM-3, fleet job 11051):** `entries()` in `hub-menu.component.ts`
hands each move to `app-move-row`, with the bracket (`chainGlyph`) outside
the row and the rank meter in its marks.

- **Behavior (decided):** PP is the leader's saved PP over the move's own
  max, full where the save has none. A save can hold more than that max (a
  rank or an IQ skill raises it in a dungeon), and the row stops at the max.
- **Behavior (decided):** a move at 0 says "No PP" in the row and in its
  name, as the dungeon's and the Team box's rows do. Choosing it still plays
  its flourish: town spends no PP.

![The hub Tab menu, proposed](85-bag-and-move-lists/03-hub-menu.svg)

**The Team box's Info panel** turns its prose move list into four move rows,
display only, inside a `data-move-list`. Since 2026-12-23 (owner: the section
"repeat[s] information like the PP amount and rank amount when they are
already on the ability too") a move says its PP and its rank once, on the
row, and the "i" beside it (`app-move-info-tip`, on ngx-ui's `lib-info-tip`)
says what the row does not: type and category in words, accuracy, range,
targets, effect, the power or accuracy its rank raised, and the points toward
the next rank. It opens on hover, focus, the pad's walk or a tap. Before that
each row was a `libGameBtn` with `appMovePreview`, with a rank line under it.
The row's PP stops at the move's own max, as the hub menu's does. Types, Weak to and Resists become badges with their words
(each badge `aria-hidden`, the line's text unchanged for a screen reader).
The Move Relearner and the move replace dialog take the same rows in their
own child (§10, BM-6).

**Every fact is a column down the whole list** (owner, 2026-12-29: "Fire/Normal
status types are still all out of alignment horizontally with each other in
each row"). The list's element carries `[appMoveColumns]` with all of its moves,
those on other pages too, and every `app-move-row` and `compare` box in it makes
each part as wide as the widest of its kind (`widestEntry`, the `.pmd-col` cells
of `styles.scss`): the browser measures, so the font, the language and the
interface size need no number of their own.

- **Behavior (decided):** numbers end at the same place and words start there; a
  dash, a missing rank, state word or chain bracket keeps its column.
- **Behavior (decided):** where a row needs two lines, every row of the list
  breaks at the same place.
- **Behavior (decided):** Electivire's price and "already knows it" share one
  column, since a move never has both.
- **Behavior (decided):** a Moves page of the Tab menus is 740 wide, not 600, so
  a long name and a rank at "Max" stand on one line.

The Register's Traveling Pokémon rows use the same cells.
`scripts/measure-move-columns.cjs` compares the columns' edges in a browser;
pictures: `docs/reference/row-alignment/`.

**The move replace dialog compares all five moves** (owner, 2026-12-29: a new
player had to open the wiki to weigh the new move against the four known
ones). Its rows gave way to `app-move-box` in its `compare` form, one box for
the new move and one inside each Forget button.

- **Behavior (decided):** a `compare` box starts with the move's name, wraps
  every line and shows the effect whole, at the height it needs. The four
  values stand beside the name where there is room. The name, the
  type chip and the category are one text size on one baseline, so the chip is
  centered on the name (owner, 2026-12-29); the values share that baseline.
- **Behavior (decided):** the new move is above the known ones at every
  screen size, and the five are rows of one table (owner, 2026-12-29).
- **Behavior (decided):** PP is the move's full PP. The dialog is handed move
  names, not the PP a Pokémon has left.
- **Behavior (decided):** a Forget button is named "Forget Ember and learn
  Flamethrower" and described by its box, so its facts are said once.

![The Team box Info panel, proposed](85-bag-and-move-lists/04-team-info.svg)

## §4 The bag row and the item box

![The dungeon Items page, proposed](85-bag-and-move-lists/02-dungeon-bag.svg)

**The row** (`shared/components/bag-row/`, `app-bag-row`, display only):

1. the item's own sprite (`app-item-icon`) in a square box (24 design px is
   the recommendation, Q2);
2. the item name;
3. markers, each a glyph AND a word: Sticky (today's `🔒` emoji becomes
   the lock glyph, §6), Use (in town only: `isTownUsable`, today said only
   for the row under the cursor), and for a TM its move's type badge;
4. the count, `×3`.

**Behavior (decided):** a Sticky row stays dimmed and `aria-disabled`, as
today. The row's `aria-label` keeps today's `itemAriaLabel` wording and
appends "usable in town" where the marker shows.

**The item box** replaces the info line on the Items and Throw pages, the
item action submenu and the hub's Bag, at the same fixed height: the sprite
at 48 design px, the name, the category as a word (new keys, one per
`ItemCategoryId`), then `describeItem`'s text. A TM's box also shows its
move's type chip, category and power, and who in the party can learn it
(`tmTargetFact`). In town the box says "Usable in town" when it is.

**Behavior (decided):** the rows and the box read the same registry the
lists read now. Nothing about what a bag holds, its slot count (doc 57 §3)
or its order changes, unless the owner picks Sort (Q1).

**Built (BM-4, fleet job 10823):** `shared/components/bag-row/`:
`app-bag-row`, `app-item-box`, `app-bag-mark-icon` (the vector lock and
star, `BAG_MARK_ORDER` ready for BM-8's strip) and `bag-row-label.ts`
(`ITEM_CATEGORY_WORD_KEYS`, `bagTmFacts`, `bagRowAriaLabel`, and the TM
learner line the purple counter and the box now share). The dungeon ground
menu's Items and Throw pages and the hub Bag draw the row; the box takes the
info line's place there and on the item's own submenu pages (actions, quick
slot, give, use). Restore PP, the shops and storage are unchanged (§8.7).
The choices made while building it:

- **Behavior (decided):** the box is five lines of the info line's type
  tall (`ITEM_BOX_LINES`), one more than the four-line info line, so a TM in
  town has a line each for its name and category, its description, its
  move, who can learn it and the town cue. It is still one fixed height for
  every item. The name, the TM line, the learners and the cue are one line
  each with an ellipsis; the description takes whole lines of what is left.
- **Behavior (decided), a TM says what its move does** (owner, 2026-12-29;
  in-game reports 8064 and 8105): wherever a TM's description shows, so does
  its move, always through the shared move box (`app-move-box`), never a
  sentence written for the disc. In the item box it takes the "Teaches …"
  sentence's place, and the box is seven lines tall for every item
  (`ITEM_BOX_LINES`, which was five). At a large text size it is six in the
  panel, and about a quarter of the screen in the phone's sheet, where it
  scrolls, so the list keeps its rows. In the item shelf's pane (the shops,
  storage, every Trade Post counter, a trade, the Pit's restock) it stands
  under that sentence, over who can learn it. The make-room panel, the
  rescue thank-you, the Info panel's held item and the full-bag prompt show
  it as well. `tm-description.guard.spec.ts` fails a new screen that
  describes items without it, and `tm-item-box.fit.spec.ts` holds the chip,
  the category and the four values to two lines.
- **Behavior (decided):** the row words are "Stuck" (today's marker word)
  and "Usable" for the town marker; the row's accessible name adds the TM's
  type and then "usable in town". The box's town cue is today's
  `story.town_use.menu_hint` / `menu_hint_give` sentence, not a new one.
- **Behavior (decided):** the row keeps every marker the lists had
  before it: Sticky (the lock and "Stuck"), an exclusive item's "works
  from the bag" (doc 88 §6: its glyph beside the word, the word in the
  row's `aria-label`, read off the registry so both menus mark the same
  rows) and the dungeon's quick slot chip (#6105, projected after the
  markers). The exclusive item's "Helps: …" line, which led the info line,
  is the box's line right under the name.
- **"Works from bag" and "Usable" are one column** (owner, 2026-12-22: the
  words stood wherever each name ended). Every marker in it starts on one
  edge at the row's end, whatever the name's length, level with the name.
  A long name takes two lines in the town Bag, whose rows have the height;
  the dungeon's nine-a-page rows end it in an ellipsis, and the box says it
  whole. Sticky stays by the name.
- **The Bag on a phone held upright takes the screen on both sides of the
  L / START / R row** (owner, 2026-12-22: "only one list item per page which
  is odd"). In the square and the districts the title and the list stand on
  the map, from under the town clock down to that row, and the pager and the
  description are under it: nine rows at 390x844, four at 360x640. On a
  dungeon floor the game is a strip, so the bag's pages leave it for the same
  sheet in the free screen below: eight rows at 390x844, five at 360x640,
  where the description stands over the strip. The row itself stays clear and
  live. Desktop and a phone on its side are unchanged. (Since 2026-12-27 a
  phone's floor is a tall picture with the row just over the stick: there the
  bag covers the row, goes up over the picture to keep its rows, and leaves
  240 px of the picture; `docs/reference/dungeon-upright-phone/index.md`.)
- **Behavior (decided):** the learners line is the purple counter's
  (`story.shop.tm-learners.*`): who in the party can learn the disc, then
  who already knows it, or "Checking…" while the learnset is read.
- **Behavior (decided):** the box describes the bag list's cursor row
  (`aria-describedby` on that row), and the cursor row of the item's
  submenu pages (its actions, its quick slot, who gets it, who uses it)
  through `lib-game-menu`'s `activeDescribedBy`. The revive list keeps its
  info line and points at nothing.
- **The bag lists what the team is holding, always first** (owner,
  2026-12-24, from a player who could not find where a held item comes off:
  "just include held items on the pokemon you have in your team, in the bag
  menu so you can just unequip it as an option"; shown both orders, the
  owner chose held items first). Before the bag's own stacks, the town Bag
  and the dungeon's Items page list each member's held item, leader first,
  with the holder's face and "Held by Pikachu" where the count would be
  (`app-bag-holder`). Both take it through the call that was already there:
  `HeldItemService.take` in town, the `takeItem` action (a turn) on a floor.
- **Where the cursor opens** (owner, 2026-12-24): in town on the first row;
  on a floor on the first of the player's OWN items, under the held ones, so
  using a berry is as quick as before (a bag with nothing of its own opens
  on the first held item).
- **Quick slots go by the bag, never by the list** (owner, 2026-12-24): keys
  1-8, the item wheel and the touch slots show and open the bag's own stacks
  whatever the team holds. A row index is not a bag index any more, and
  `rowOfStack` in the ground menu is the one way across.
  `dungeon-quick-items-held.spec.ts` holds it with 0, 1 and 4 held items.
- **Behavior (decided):** in town a press takes it at once and the menu
  stays open, the cursor on the item in the bag, so the next press gives it
  to somebody else. On a floor a press opens the item's own page with the
  Take of the member's page, as a stack's press opens its actions, since it
  costs a turn. A full bag refuses with Chansey's line in town (after the
  make-room offer) and the log's line on a floor; a stuck item says so.
- **Behavior (decided):** held rows are not bag slots: the counter leaves
  them out, Sort leaves them first, Throw and choosing for a quick slot do
  not list them, and a bag with nothing else in it still opens on them.

| | Desktop | Phone |
|---|---|---|
| Town | ![The town Bag, desktop](previews/bag-held/town-bag-desktop.png) | ![The town Bag, phone](previews/bag-held/town-bag-phone.png) |
| Dungeon | ![The dungeon's Items page, desktop](previews/bag-held/dungeon-bag-desktop.png) | ![The dungeon's Items page, phone](previews/bag-held/dungeon-bag-phone.png) |

- The art's sizes are Q2's answer (§9): the dungeon Items and Throw rows
  draw the sprite in a fixed 16 design px box (`BAG_ROW_ART_PX` in
  `list-rows.config.ts`, `app-bag-row`'s `artPx`), and the town Bag at the
  text's size (1em, no `artPx`). Neither page's rows change height. The
  item box's sprite is a fixed 48 design px (`ITEM_BOX_ART_PX`).

## §5 Phones and the screen-space rules

![The Items page on a portrait phone, proposed](85-bag-and-move-lists/05-phone-portrait.svg)

- **Design space** (the dungeon ground menu, inside `.overlay-wrapper`):
  raw design px, font sizes times `--ui-font-scale`, no `vh`/`vw`.
- **The band sheet** (the hub Tab menu on a phone held upright,
  `PmdBandSheetDirective`): rows at least 44px and text at least 14px, the
  box docked at the foot so the list never moves under a thumb, and the
  sheet's own Use and Back, because it covers the deck's A and B
  (doc 59).
- **The dungeon menu on a phone held upright is that sheet on every page**
  (2026-12-25). Only the bag's pages were; the actions page was drawn in the
  180px picture, taller than it, and lost its title, Moves and Rest.

  | Before | After |
  |---|---|
  | ![The actions page before, 390x844](previews/dungeon-menu-phone/before-390x844.jpg) | ![The actions page after, 390x844](previews/dungeon-menu-phone/after-390x844.jpg) |

- **Behavior (decided):** the sheet stands under the picture and never over
  it, except on a tall phone since 2026-12-27, whose picture is tall: there it
  goes up over the picture as far as its rows need and leaves 240 px. A page taller than the band (the actions page at 360x640) covers the
  deck's L / START / R row, and a longer one scrolls its rows while the title,
  the way back and the description stay. The button reads Close on the
  actions page and Back on the rest. At a large text size a move's row takes
  two lines, and the description scrolls. The bag's pages keep the box of
  their own (§4). The screen's shape and pointer decide it, not the input used
  last, so a key press puts the deck away and leaves the menu where it is.
- **At the largest text no name on these sheets is cut short** (2026-12-25).
  A bag row is the height of two lines, held or not, so the item's name and
  "Held by Charmander" wrap and the windowed list still measures one height
  (44px at the default text). On Reorder moves the PP goes under the name. The
  town menu's Moves page takes the dungeon's two-line move row and its
  scrolling move box.
- **Behavior (decided):** held sideways, the dungeon menu is over the open log
  and under the touch buttons (`--pmd-z-hud-menu`), so a tap on the log beside
  it closes the menu. A computer keeps its order.

  | Before | After |
  |---|---|
  | ![The menu under the open log, 844x390](previews/dungeon-menu-phone/sideways-before-844x390.jpg) | ![The menu over the open log, 844x390](previews/dungeon-menu-phone/sideways-after-844x390.jpg) |

- **Row height is uniform by arithmetic** (doc 29 §6.1): a windowed list
  measures one row and fits a page. A row with art is taller than 26 design
  px, so every row on the page grows together (Q2), and nothing wraps.
- **One layout fact in an existing probe**, not a new e2e file: the bag row's
  height on `ui-scale-probe`'s portrait phone (CLAUDE.md, "A browser test
  has to need a browser").

## §6 Art: the PixelLab order

![The icons that exist, and the five the order adds](85-bag-and-move-lists/06-art-order.svg)

What exists needs no new art: the 18 type icons (`ui/type-icons.png`, drawn
with PixelLab for this game on 2026-11-04), every item's sprite, and the TM
discs, which already carry one color per type.

The order, for the operator, who draws with PixelLab and publishes to the
CDN (the owner offered the subscription, 2026-12-04). It is written out
row by row in
[`docs/art/orders/2026-12-04-bag-and-move-icons.md`](../art/orders/2026-12-04-bag-and-move-icons.md):

| Strip | Cells (16×16, in order) |
|---|---|
| `ui/move-category-icons.png` | Physical, Special, Status |
| `ui/bag-marks.png` | Sticky, Use in town |

**Behavior (decided):** each strip loads the way the type strip does
(`TypeIconSheetService`: one image per app, a `ready` signal, the cell by
index). Until it loads, or when it never does, the row draws a vector glyph
on the same 16-unit grid (the stand-ins in mockup 06). So every child in
§10 ships on the vector glyphs and none waits on the art. The designs are
original: a burst, rings and two arrows, not the main series' category
marks.

## §7 Accessibility and controls

- **Words always** (WCAG 1.4.1): every badge, glyph, edge and marker sits
  beside a word on screen, and the row's accessible name says all of it.
  The badge and glyph hosts are `aria-hidden`.
- **Contrast:** the type edge is `typeTint().accent`, already held to 3:1
  against its body (SC 1.4.11, `type-colours.config.spec.ts`). Row text
  stays the panel's white on the panel. Whole-row tints are Q4.
- **Focus, hover and selected stay ngx-ui's** (the global ring, the
  `.menu-item.selected` wash). The rows add no `:focus` or `:hover` of their
  own (`pmd/no-component-interaction-styles`).
- **Keyboard, pad and touch:** unchanged, because the lists are unchanged.
  The boxes follow the cursor and are never hover-only.
- **Language:** every new word is a key in en, es and ja. Move names stay
  English (owner). Item names have Spanish rows and one helper,
  `shared/lib/items/item-name.ts` (#7288); in Japanese they stay English.
  The bag row and the item box mark a name `lang="en"` only where it is
  English on a page that is not (`itemNameLang`), and every bag menu, the
  quick items and the item wheel follow a language switch while open
  (`PAGE_LANGUAGE`, `core/services/i18n/page-language.ts`). The move names
  and the effect text are registry English marked `lang="en"`.

## §8 Behavior (decided)

1. Two display components, `app-move-row` and `app-bag-row`, drawn inside
   today's row buttons. No new list, roving model or primitive.
2. The hub and the dungeon draw the same rows and the same boxes.
3. The detail box replaces the info line at the same fixed height and
   follows the cursor.
4. The move box's labels and range words come from `story.moveDetails.*`,
   which retires the raw `front-1` in the info line.
5. The Team box's moves use `appMovePreview`, the Colosseum's pattern.
6. The art loads as strips with vector fallbacks; the children ship on the
   fallbacks.
7. Shops and storage keep `appPmdItemTile`; nothing here touches them.
8. The Link moves and Reorder moves rows stay where they are.

## §9 Questions for the owner

Each has a default a child builds until the owner answers, kept in one
place, so changing the answer later is one edit.

| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | Should the bag get a **Sort** command? | Yes, EoS's: one action on the Items page that orders the bag by category (food, berries, seeds, drinks, orbs, throwables, held items, TMs, keys, boxes, materials, tools, furniture), then by registry order. A new key and pad binding in `input-bindings.config.ts`. | No sort (today's pick-up order); or category tabs, which cost a tab strip on a 16-slot bag |
| Q2 | **Row height**: art at 24 design px makes rows 36px, so the 40%-height pane shows 13 rows a page instead of 16. | 24px art, 36px rows | 16px art in today's 26px rows (16 a page, the sprite small) |
| Q3 | **Move box size** in the dungeon ground menu | The compact box (chip, category, four numbers, effect), as mocked | The full `app-move-details` panel (adds target), which needs a taller fixed slot |
| Q4 | **Tint**: color each move row faintly by its type, as the battle cards are? | No: the type edge and the badge only. Four tinted rows under a gold cursor wash read as noise in a list. | Tint every row like the cards (`TYPE_TINT_SHARE`) |
| Q5 | **Art**: order the five icons in §6 from PixelLab? | Yes, as §6 and the order file | Keep the vector glyphs for good |

### Previews of Q2 to Q5 (2026-12-20)

The owner asked to see these before deciding (2026-12-19, #7136: "I am
not sure what this is about. need to see some concept/preview UI"). Each
picture shows both options side by side, the recommended one on the left,
at three sizes: a desktop at 1920×1080 cropped to the menu, a phone held
upright (390×844) and a phone held sideways (844×390). Each picture was
captured from the game in a browser (the e2e build) on Tiny Woods floor 1.
The leader is a Charmander set to Ember, Metal Claw, Dragon Breath and
Smokescreen, with a full bag of 16 stacks.

What is real and what is a stand-in:

- **Real components:** the move rows are BM-1's `app-move-row` and its
  category glyphs (PR #3077, not merged when these were taken). The item
  pictures are each item's own sprite (`app-item-icon`), and the full
  panel is `app-move-details` with its `app-type-chip`.
- **Stand-ins for children not built:** the compact move box (BM-2), the
  bag row (BM-4: the sprite is drawn before the name in today's Items
  row), and the pixel category cells of Q5 (no PixelLab cell is drawn
  yet).
- The code that drew them was a throwaway patch over PR #3077 and is not in
  this pull request. Nothing in the game changes.

**Q2, bag rows.** Measured in the game, today's bag rows are already taller
than 36 design px at all three sizes. At 1920×1080 the text sets them
(38 CSS px), and on a phone the 24 CSS px touch floor does. So both options
show the same rows a page: 9 on the desktop, 5 sideways, 1 upright. The
"16 a page against 13" in the table above assumed 26 px rows, which the
game does not draw at these sizes. Here the choice is only the size of the
art.

![Q2: 24 px item art against 16 px, desktop and phones](85-bag-and-move-lists/q2-bag-row-height.png)

**Q3, the move box.** The compact box fits today's fixed info slot. The
full panel adds Target and the long range words ("A straight line up to 10
tiles, stopping at the first Pokémon"). It needs a taller slot: the menu
grows from 555 to 773 px on the desktop, and on an upright phone the panel
runs past the bottom of the HUD strip. It also shows the move's PP maximum
only (12), where the compact box shows the PP left (12/12).

![Q3: the compact move box against the full move details panel](85-bag-and-move-lists/q3-move-box.png)

**Q4, row tint.** BM-1's rows as built, then with its one constant,
`MOVE_ROW_TINT`, set to `true`. That paints each row in the move card's
body tint (`typeTint().body`).

![Q4: move rows with the type edge and badge only, against tinted rows](85-bag-and-move-lists/q4-row-tint.png)

**Q5, the icon art.** The left column is NOT PixelLab output. It shows
16×16 pixel stand-ins made from BM-1's own shapes in the art order's
colors, with an outline and shading, to show how a 16-pixel cell reads at a
row's size. The type badges beside them are real PixelLab art
(`ui/type-icons.png`), the style the order asks for. The bag markers
(Sticky, Use in town) are not shown, because the bag row that carries them
is BM-4. The last row of the picture enlarges the desktop rows.

![Q5: pixel stand-ins for the PixelLab cells against the vector glyphs](85-bag-and-move-lists/q5-icon-art.png)

**Seen on an upright phone, under every option:** the dungeon ground menu
sits in the HUD strip above the log, about 180 CSS px tall. The Moves page
loses its title off the top, and the Items page shows one row a page
("Page 3 / 16"). The hub Tab menu moves into the band sheet there (§5), but
the dungeon ground menu does not.

**Q2 answered (owner, 2026-12-21): 16 px item art, keeping nine items a
page in the dungeon**, not 24 px art in 36 px rows. The dungeon Items and
Throw pages draw the sprite in a fixed 16 design px box (`BAG_ROW_ART_PX`
in `list-rows.config.ts`, passed as `app-bag-row`'s `artPx`), the same box
as #3114's `DUNGEON_BAG_ART_PX`, which it replaced. It sits under the text's 0.625 line box,
so the rows keep the list pages' 38 px and nine a page at 1920x1080. The
town Bag keeps its rows and draws the sprite at the text's size (1em), as
#3114 left it: 78 px rows, four a page. The page sizes that led to the
answer:

**Q2, the real page sizes (BM-4, 2026-12-20).** The table's "13 rows a
page instead of 16" took the pane as 432 px of 26 px rows at a font scale of 1.
Design space's font scale is 3 (`UI_DESIGN_FONT_SCALE`), and the hub Bag
already states its row as `26px x --ui-font-scale`, so on a 1920x1080
screen the pane (432 design px, less the page rail's ~72) held about 4 hub
rows of 78 and about 9 dungeon rows of 38 (the dungeon's rows are the list
pages' 0.625 line box, not 26 px). The default as built, 36 px at the row's
type, is 108 design px: 3 rows a page in both menus, measured on the e2e
build at 1920x1080 (2026-12-20: 108 px rows in a 358 px list, ten stacks
over 3 pages in the hub and 4 in the dungeon). The figures for today's
rows are arithmetic from the stylesheets; the portrait phone's figure is
`bm4-probe`. The alternative (16 px art in today's rows)
keeps today's page sizes, and is what the owner chose.

**Q1 answered (owner, 2026-12-06): Sort**, the recommended option, and no
manual up / down reorder (Sort is the simpler of the two). Built as BM-7:

- **The order** is `sortBagRows` (`shared/lib/items/bag-sort.ts`): the
  categories in the order above (`BAG_SORT_CATEGORY_RANK`, a `Record` over
  `ItemCategoryId`, so a new category does not compile until it has a
  place), then the item's place in `ITEM_REGISTRY`. It is stable, so two
  stacks of one item keep their order, and it returns the same row objects,
  so counts, sticky flags, stuck counts and the slots used never change.
  An id the registry does not know goes last.
- **Where:** the dungeon ground menu's Items page (not Throw, which is a
  picker) and the town menu's Bag. Each has a Sort button in its title
  strip, beside the slot count, with the bound input drawn on it. The
  binding is `bag.sort` (S, pad Y), in its own Controls section, checked
  against the page keys it is live beside.
- **Focus:** the button is a pointer control (`tabindex` -1, a press never
  takes focus). The key and Y work from the list, so focus stays on the
  list's cursor row, and the cursor stays on the stack it was on.
  "Bag sorted." or "The bag is already in order." is announced politely.
- **Multiplayer:** nothing changes on the wire. Every item action and party
  message names an `itemKey`, never a bag index (`useItem`, `throwItem`,
  `dropItem`, `itemClaimed` and the rest in `multiplayer/lib/protocol.ts`),
  and a peer's bag is never sent. The run bag is reordered in one store
  write (`DungeonTurnStore.sortInventory`). The quick slots name items,
  never stacks (`resolveQuickSlots`, #6105), so they follow the items.
- **What persists:** in a dungeon the order is the run bag's, and the
  quicksave keeps stack order (`RunResume.inventory`), so it survives a
  floor change, a Rest and a reload from the last floor boundary. The
  saved home bag (`pmdBag`) has no order field: it is keyed by item id and
  reads back in id order, and a run's bag going home is written back the
  same way. So in town, Sort sets how the Bag page lists the bag for the
  rest of the session. Keeping it across a reload needs an order in the
  save model (`core/services/database/database.schema.ts`,
  `core/services/save/save.service.ts`'s `getBag` / `setBag`), a schema
  version bump that this child does not make.

**The storage-style grid, and the first half of BM-4 (owner, 2026-12-20).**
A Discord request (baleon6825, 2026-12-18: "It'd be nice if it was like how
u see it in the storage") asked for the bag as a grid of tiles. The owner
chose **A: keep the list, and add each item's sprite to its row** (this
design's bag row), over a grid, and asked to see it before approving.
What is built so far is the row's art:

- `app-bag-row` (`shared/components/bag-row/`), display only, inside each
  row's button on the dungeon Items and Throw pages and the town menu's Bag.
  The item's `app-item-icon` sits in a square box. The box is drawn on every
  row, art or not, so the window's one-row measure still holds. (#3114
  projected the list's own words into it; the second half of BM-4, §4
  "Built", gave the row its own name, markers and count, and kept the Sticky
  marker, the exclusive item's marker, doc 88 §6, and the quick slot chip.)
- **Q2 answered (owner, 2026-12-20): 16 px sprites, nine items a page, in
  the dungeon bag.** The previews of #3114 put the sprite at the text's
  size (1em), which took the dungeon rows from 38 to 54 px at 1920x1080,
  nine rows a page to six. The owner chose neither that nor Q2's 24 px. The
  dungeon Items and Throw pages draw the sprite in a fixed 16 design px box
  (`BAG_ROW_ART_PX` in `list-rows.config.ts` since the second half, which
  replaced `DUNGEON_BAG_ART_PX`; `app-bag-row`'s `artPx`). It sits under
  the text's 0.625 line box, so the rows keep their 38 px and nine a page.
- **The town Bag keeps the text-sized box** (1em, `app-bag-row`'s default),
  as the owner's answer left it. Its rows' floor is already 26/14 of the
  text, so the sprite leaves them at 78 px and four a page.
  `scripts/capture-bag-rows.cjs` measures both pages.
- The rest of BM-4 is built (§4 "Built"): the item box in place of the
  info line, the category words, the Use marker in town and a TM's type
  badge. The phone's row height is held by `ui-scale-probe`'s portrait
  phone (Open items).

## §10 Children

Each is one pull request; BM-1 and BM-4 come first, and the rest depend on
one of them.

| # | Child | Builds | Tests |
|---|---|---|---|
| BM-1 | `app-move-row` + the category glyphs (vector) + the move row aria label keys | `shared/components/move-row/`; adopt on the dungeon Moves, teammate Moves, restore and Link pages | unit: the label order, every state word, the edge's 3:1 (reuses `typeTint`) |
| BM-2 | The move box | replaces `menu-info` on every move page, hub and dungeon; `story.moveDetails.*` words | unit: no `front-1` in any move box; fixed height across all moves |
| BM-3 | The hub Moves page | `app-move-row` in `hub-menu.component.ts`, with PP and brackets | unit |
| BM-4 | `app-bag-row` + the item box + category word keys | `shared/components/bag-row/`; the dungeon Items and Throw pages, the hub Bag, the TM facts and learners | unit; `ui-scale-probe`'s phone gets the row height (§5) |
| BM-5 | Team box Info panel | move rows with `appMovePreview`, matchup badges | unit; the `features/dungeon` AOT run |
| BM-6 | Move Relearner and move replace | `app-move-row` in both dialogs | unit |
| BM-7 | Sort (only if Q1 is yes) | the action, the binding, the order table | unit: the order is stable and total over every `ItemCategoryId` |
| BM-8 | The art strips (after Q5 and the operator's upload) | two `*SheetService`s on the `TypeIconSheetService` pattern | unit: the cell order; the vector fallback when the strip 404s |

Out of scope: the battle move cards and wheel (already done, doc 69),
the shops and storage (`appPmdItemTile`), and translating item names
(#7288, `item-name.ts`; move names stay English, by the owner's rule).

## §11 The mockups

All seven are SVG in [`85-bag-and-move-lists/`](85-bag-and-move-lists/),
drawn at design-space pixels in the game's panel colors, with the real type
colors and the real vector type glyphs read from `type-colours.config.ts`
and `type-icon.component.ts`. **The item pictures in them are placeholders**:
the game draws each item's own CDN sprite through `app-item-icon`, which is
third-party art and is not copied into this repository. The category and
marker glyphs are the vector stand-ins of §6. Numbers and effect lines are
illustrative.

| File | Shows |
|---|---|
| `00-today.svg` | the bag and moves pages as they draw today |
| `01-dungeon-moves.svg` | the dungeon Moves page with move rows and the move box |
| `02-dungeon-bag.svg` | the dungeon Items page with bag rows and the item box (a TM selected) |
| `03-hub-menu.svg` | the hub Tab menu's Bag and Moves pages |
| `04-team-info.svg` | the Team box Info panel with move rows and the move preview card |
| `05-phone-portrait.svg` | the Items page in the band sheet on a phone held upright |
| `06-art-order.svg` | the icons that exist, and the five the order adds |

The four PNG previews beside them were captured from the game, not drawn
(§9, "Previews of Q2 to Q5"). Unlike the SVGs, they show the CDN's art as
the game draws it (item and Pokémon sprites, the Tiny Woods tiles), as the
wiki's pictures in `public/wiki-media/` do:

| File | Shows |
|---|---|
| `q2-bag-row-height.png` | Q2: 24 px item art against 16 px, in the dungeon Items page |
| `q3-move-box.png` | Q3: the compact move box against `app-move-details` |
| `q4-row-tint.png` | Q4: untinted move rows against tinted ones |
| `q5-icon-art.png` | Q5: pixel stand-ins for the PixelLab cells against the vector glyphs |

## §12 Open items

- #5578 done: BM-7, the bag's Sort (§9 "Q1 answered", §10):
  `sortBagRows` in `shared/lib/items/bag-sort.ts`, the `bag.sort` binding
  (S, pad Y), the Sort button on the dungeon Items page and the town Bag,
  and `DungeonTurnStore.sortInventory`. The parent closed with only this
  child built; the rest is below.
- none (proposed as a fleet ticket by job 10667) BM-1, `app-move-row`
  with the vector category glyphs and the move row's label keys, adopted on
  the dungeon Moves, teammate Moves, restore and Link pages (§3, §10).
- none (built by fleet job 10989, see §3 "Built") BM-2, the move box in
  place of `menu-info` on every move page, with `story.moveDetails.*`
  words (§3, §10).
- none (built by fleet job 11051, see §3) BM-3, the hub Moves
  page on `app-move-row`, with PP and brackets (§10).
- none (built by fleet job 10823, see §4 "Built") BM-4, `app-bag-row` and
  the item box with category word keys, on the dungeon Items and Throw
  pages, the hub Bag and the TM facts and learners (§4, §5, §10).
- none (built by fleet job 10988) the bag row's height on
  `ui-scale-probe`'s portrait phone, the browser half of §5: the town Bag
  opened by a tap in the band sheet, each row at least 44 CSS px and the
  sheet held to the phone floors at its 14px text floor
  (`helpers/phone-floors.ts`'s `BAND_SHEET`). Its first run found Sort
  35px wide on touch; the sheet now gives it 44px both ways.
- none (built by fleet job 10998) the same sheet driven by keys: the probe
  presses a key over a Bag of more than a page and holds the key caps a
  touch player never sees (Sort's S, the list's PgUp/PgDn cue) to the 14px
  floor. They drew at 11.9 and 11.6px; the sheet now sets `--ui-text-floor`
  to 14px (`pmd-menu-panel.scss`), and Sort's word and key cap floor
  against it as the cue already did.
- none (built by fleet job 11034, see §4 "Built") an `aria-describedby` for
  `lib-game-menu`'s active option (`activeDescribedBy` in `libs/kit`'s
  ngx-ui), so the dungeon item's submenu pages point at the item box as the
  bag list does.
- none (proposed as a fleet ticket by job 10667) BM-5, the Team box Info
  panel's move rows with `appMovePreview` and matchup badges (§10).
- none (built) BM-6, `app-move-row` in the Move Relearner and move replace
  dialogs (§10). The move replace dialog draws `app-move-box` since
  2026-12-29 (§3).
- none (waits for the owner's answer to §9 Q5 and the operator's PixelLab
  upload) BM-8, the art strips: two sheet services on the
  `TypeIconSheetService` pattern (§6, §10).
- none (not decided: it needs a save schema bump nobody has asked for) the
  town Bag's sorted order across a reload; today it lasts the session (§9,
  "What persists").
