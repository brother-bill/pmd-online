# 116. Move and resize the dungeon HUD

_Provenance: **a plan, approved by the owner on 2027-01-01 with every recommendation of §9** (fleet job 12693, 2027-01-01),
from the owner's idea of 2026-12-31: "add the ability to resize any panel/ui hud
element or move them based on the player's preference, and an easy way to reset it
if its not in the default. but that needs more testing." It changes nothing in the
game. The code was read and the screen measured at pmd-online `60c62a642`. Every
rule here is the planning job's proposal unless it says owner. It builds on
[doc 69](69-dungeon-hud-and-gate.md), which owns the HUD's look._

## §1 The answer

**Yes, and most of the parts exist.** The log already moves and resizes, the moves
bar already resizes (#8342). Both are kept per device, and the bar's store takes
other pieces by name. What is missing is one place to arrange everything, and a rule for
when the pieces do not fit.

| | What the player gets |
|---|---|
| **Arrange the HUD** | A row in the dungeon menu. Every piece gets a frame: drag it, size it, press Done |
| **Hide what you don't want** | Hide and Show beside it, for every piece but HP and Belly, the quick items, Bag and Menu (§10) |
| **Nothing ever covers anything** | A piece dropped on another slides to the nearest free place |
| **Small window or bigger text** | What does not fit steps aside by itself, and comes back when there is room |
| **Reset** | "Reset all" in the same place, "Put back" for one piece, "Undo" for a slip, and one button in Settings |
| **Phones** | The panels stay where they are. The touch buttons can be made bigger and swap sides |

**The five questions are in §9, all answered as recommended.** Nothing goes to players before the release (§8).

## §2 What was measured

The real HUD on a real floor, everything open, a party of four
(`scripts/probe-hud-fit.cjs`, 2027-01-01).

**How much of the screen the HUD covers:**

| Window | Normal text | 1.5 times |
|---|---|---|
| 1366×768 | 45% | 64% |
| 1920×1080 | 36% | 64% |
| 2560×1440 | 29% | not measured |

**Does an arrangement survive another screen?** 2,000 random arrangements without
overlaps, made at 1920×1080 with normal text, were carried to other screens with
the game's own placement function. Random ones are harsher than what players make.
Panels were open or folded as that screen starts them.

| Carried to | Pieces that stay where they were put | Arrangements where a piece finds no free place |
|---|---|---|
| 3440×1440 | 91% | 0 |
| 2560×1440 | 86% | 0 |
| 1366×768 | 78% | 0 |
| 1024×768 | 75% | 0 |
| 1920×1080, text 1.5 times | 17% | 1% |
| 1920×1080, text 2 times | 10% | 0 |

So:

1. **Another window is fine.** Most pieces stay, the rest slide a little, and
   every piece finds room.
2. **Bigger text is not.** The pieces grow until the arrangement is scrambled.
   Bigger text therefore gets an arrangement of its own (§5).
3. **There is not room for everything everywhere**, so the no-overlap rule needs
   a last resort: the usual layout (§4, rule 6).

## §3 The pieces

Sizes are for 1920×1080 at normal text and are starting numbers to tune.

| Piece | Move | Resize | Notes |
|---|---|---|---|
| Minimap | Anywhere | 240 to 600 wide, keeps its shape | M still switches small, large and hidden. The player's size is the "small" one |
| Requests | Anywhere | 240 to 480 wide, and its height | A long list scrolls, as today |
| Party panel | Anywhere | 300 to 480 wide | On the right half its fold tab and the queued-move ring stand on its left side |
| HP and Belly | Anywhere | No | The text size setting does that |
| Floor counter | Anywhere | No | |
| Face button (the toolbar) | Anywhere | No | Rides on the bar until it is moved. Skip tutorial comes with it |
| Log | As today | As today | It is the same panel as the town's chat, so it moves there too, as today |
| Moves and items bar | Along the bottom edge: left, middle or right | Width, as today | One piece, with the quick items, Bag and Menu (§9, Q3) |
| Touch buttons | Swap sides | Four sizes | §6 |

- **Size changes the box, never the text.** Text has its own setting and its own
  smallest size, so no piece can be made unreadable.
- **HP and Belly can never be hidden**, nor the quick items, Bag and Menu. Every other piece can (§10, owner 2027-01-02).
- **Not movable:** menus, the move and item wheels, the story box, the level-up
  panel and floor warnings. They come and go, and keep placing themselves.
- **Only the dungeon.** The town, the café, the Colosseum and the pond have HUDs of
  their own.

## §4 The rules for overlaps

1. **No piece covers another.** While a piece is dragged, a shadow shows where it
   will land. Over another piece that is the nearest free place. Nothing else is
   pushed.
2. **The middle stays free.** Three by three tiles round the leader are closed to
   every piece. The arrange panel stands there, so it covers no piece either,
   except in a small window.
3. **Every piece stays wholly on the screen**, clear of a tablet's notch and home
   bar.
4. **A piece that grows gives way inside.** A teammate joins, a request is added:
   the piece grows away from the edge it stands at, up to its neighbor, and then
   scrolls. Nobody else moves. The party panel already works this way.
5. **Moving one piece moves no other.** With the map gone from the corner, the
   requests stay where they were.
6. **When the room shrinks**, pieces are placed in this order: bar, HP and Belly,
   map, party, log, requests, floor counter, Face. Each takes its own place, or a
   smaller size there, or the nearest free place. If one finds none, the whole HUD
   shows the usual layout until the room is back.
7. **The screen never changes what is saved.** Only the player does.
8. **Menus, wheels and the story box open over the HUD**, and no piece runs from
   them. The wheels already place themselves between the pieces wherever those are.
   In a scripted scene, a piece in the story box's place folds away until the
   scene ends, as the bar does today.

## §5 Small windows, bigger text and phones

| Screen | What happens |
|---|---|
| Computer, normal text | The player's arrangement |
| Computer, text over normal | A second arrangement, empty at first. The folded panels are already kept apart for the largest sizes in the same way |
| Window under 720 px wide (the slim bar) | The usual layout. Arrange the HUD says why it is off |
| Tablet, touch buttons hidden | As a computer, by finger |
| Tablet, touch buttons shown | The usual layout: the buttons need the corners |
| Phone, either way up | The usual layout. Only the touch buttons change (§6) |

Everything is kept per device, like the text size, and not in the save: a laptop
and a desktop want different arrangements.

## §6 The touch buttons

The same buttons serve the dungeon, the town and the café, so the choice holds
everywhere. It lives in Settings, Controls, beside "Stick or D-pad":

- **Size:** 85%, 100%, 115% or 130%. The A, B, X and Y buttons never get smaller
  than 44 px (owner, 2027-01-01; today's smallest is 48).
- **Swap sides:** the stick on the right, the four buttons on the left.

**As built (2027-01-01;** [pictures](../reference/touch-button-sizes/index.md)**):**

- The size is the stick's (or the D-pad's) and the four buttons'. L, R, START and
  ! keep theirs, which is 44 px tall at every size. L stays on the left and R on
  the right with the sides swapped, each over whichever cluster is under it.
- A bigger size grows only as far as there is room, so a button never covers a
  piece of the HUD that it did not cover before. On its side a phone keeps 318 px
  between the clusters for the moves bar, and R stays under the map: 844x390
  has room for all of 130%, 667x375 stops at 111%, and 640x360 or narrower
  stays at today's size. Larger HUD text leaves less room.
- Upright, the four buttons come first: they reach 130% from 360 px wide, and the
  stick has what is left of the row, never less than today. The floor's picture
  is shorter by what the buttons took.
- The sizes are `--pmd-touch-stick` and `--pmd-touch-face`
  (`phaser-game.component.scss`). `deckSides` in `touch-deck-band.ts` asks each
  cluster which edge it stands at, which settles trap 7 of §8.

Free dragging is left out on phones on purpose. An upright phone keeps the
controls in a band of their own under the picture, and on its side the slim bar,
the log and the story box already stand in the gaps between the buttons. A button
dragged into a gap would cover one of them.

## §7 Every input, and the reset

**Opening it:** dungeon menu (Tab, START), a new row above Options: "Arrange HUD".
The floor waits as it does for the menu. Pieces that are empty or folded are shown
open, so the player arranges them at the size they can reach.

| | Mouse or finger | Keyboard | Pad |
|---|---|---|---|
| Pick a piece | Press it | Q / E | LB / RB |
| Move it | Drag it | Arrows, with Shift in bigger steps | A, then the d-pad or stick, A to drop |
| Move it without dragging | Press one of nine places in the panel | The same nine | The same nine |
| Resize it | Drag its corner, or − and + | − and + | − and + in the panel |
| Cancel a move | Escape, or Undo after it | Escape | B |
| Finish | Done | Escape | B |

- The nine places are needed for more than comfort: nothing may be drag-only
  (WCAG 2.5.7), and keys alone do not answer that.
- A screen reader hears where a piece landed: "Minimap: top left."
- The order F6 and R3 step through the pieces never changes, wherever they stand.
- The handles on the log and the bar stay as they are, outside the mode too.

**The reset:**

| Where | What |
|---|---|
| Arrange HUD, "Put back" | One piece, its place and its size |
| Arrange HUD, "Reset all" | Everything, at once, with no question asked: "Undo" brings it back |
| Settings, Interface, "Reset HUD layout" | The same from anywhere, the town too. After the press the button reads "Undo reset" until Settings closes |

"Put back" and both resets are off while there is nothing to reset, and a piece
that is not in its usual place has a gold dot in the mode. So a player always sees
whether anything was changed.

**New and changed lines** (English here; es and ja are written with the build):

| Line | Today | Proposed |
|---|---|---|
| Menu row | (new) | Arrange HUD |
| The panel | (new) | Arrange the HUD · Size · Put back · Undo · Reset all · Done |
| Nowhere to arrange | (new) | There isn't enough room to arrange the HUD here. Your layout is kept. |
| Settings button | Reset chat position and size | Reset HUD layout |
| Its hint | Puts the chat panel back in its corner at its usual size. Remembered on this device. | Puts the chat and every piece of the dungeon HUD back in its usual place at its usual size. Remembered on this device. |
| After the press | The chat is back in its corner. | The HUD is back to its usual layout. |
| On the panel, added in step 5 | (new) | Arrow keys move the piece. · Press the piece, then use the d-pad. · Drag the piece to move it. |
| On the panel, added in step 3 | (new) | Width · Height · the two pieces' names · the nine places, for a screen reader · Smaller · Larger · Previous piece · Next piece |
| Said aloud, added in step 3 | (new) | Minimap: Top left. · Minimap: 107%. · Minimap is back in its usual place. · Every piece is back in its usual place. · Change undone. |
| The pieces' names, added in step 4 | (new) | Party panel · HP and Belly · Floor counter · Face button · Moves and items bar · Log |
| Said aloud, added in step 4 | (new) | There isn't enough room there: Minimap. |
| Settings button | Reset moves bar width | (gone: it is part of the one above) |

"Reset the café's order slips" stays as it is.

## §8 How it would be built

Each step is its own ticket and leaves the game as it was. Players get the mode when
the owner sets `BALANCE.hudPieces.offered`; the Dev tools hub opens it either way.

| Step | What | Size |
|---|---|---|
| 1. Store and rules | Places in the `hudPieces` store, and §4 as one pure function with specs for every window of §2 | Medium |
| 2. Pieces stand freely | The HUD draws from that function, and the code that assumes today's places is fixed (below). With nothing chosen, every picture is the same as before | Large |
| 3. The arrange mode | Map and requests first: drag, nine places, keys, pad, Put back, Undo, Reset all | Large |
| 4. The other pieces | Party, HP and Belly, floor counter, Face, the bar's three places, the log, and the second arrangement for bigger text | Medium |
| 5. Settings and release | The one reset button, es and ja, a test round with players, then the row in the menu | Small |
| 6. Touch buttons | §6. Needs none of the other steps | Medium |

**Step 1 as built** (2027-01-01).

- `hud-layout.ts` (`layoutHud`) is §4 as one function, in the HUD's design px. Its
  specs run on the real HUD's boxes in six windows at three text sizes
  (`hud-boxes.json`, measured with `probe-hud-fit.cjs`).
- A piece nobody moved stays in its usual place, even where that touches the middle:
  at double text today's log and bar do. The bar is never kept off the middle.
- With the middle closed and a 10 px gap kept, carried arrangements still always fit
  at normal and 1.5 times the text. At double text, in windows up to 1920×1080, 14% of
  random ones show the usual layout. The 0 in §2 was measured with the middle open
  and no gap. Bigger text has an arrangement of its own (§5), so this is rare.
- With the log in its corner at 1920×1080 the bar has only its usual place: to put it
  on the left or in the middle, the player moves the log first (rule 1).

**Step 2 as built** (2027-01-01; [pictures](../reference/movable-hud/index.md)).
`HudArranger` (`hud-arranger.ts`) draws the HUD from `layoutHud` once a piece has a
place or a size. Nothing in the game sets one yet.

- **With nothing chosen it touches nothing**, and the grid lays the HUD out as before.
  Compared with the build before it in 24 windows and text sizes, every piece is on
  the same pixel. So it is on 33 touch screens and text sizes, even with an arrangement
  stored, since the usual layout stays there (§5).
- With something chosen, each measure first takes the styles off, reads where the grid
  puts the pieces, asks `layoutHud`, and stands every piece there out of the grid. So no
  piece slides into a gap (trap 3).
- **Text over normal showed the usual layout** until step 4 gave it an arrangement of
  its own (`PhoneLayoutService.hudArrangeable`).
- **The log stands first, where it is**, and the pieces land clear of it. A log the
  player floats kept off the pieces by itself until step 4.
- A piece in its usual place stays up through a scripted scene, as today. Rule 8's fold
  is for a piece that stands somewhere else.
- The party panel is placed by the height its full cards ask for, and its cards get
  smaller only where that height is not free.
- A floor warning stands under what was put in its place, unless that is over the
  leader: then it covers the piece for the few seconds it is up.

**Step 3 as built** (2027-01-01; [pictures](../reference/movable-hud/index.md)).
Dev tools hub, World, "Arrange HUD", on a floor. It moves and sizes the map and the
requests; the other pieces stay as they are. The mode is `hud-arrange-mode.component.ts`,
and what it does to a piece is `hud-arrange.ts`, over `layoutHud`.

- **Arrows move the picked piece wherever focus is in the mode**, so a keyboard player
  need not go back to its frame. Pressed on against something in the way, they take the
  piece past it. Each run of one key on one piece is one change to undo.
- **A mouse press picks a piece.** Only a key or the pad takes it in the hand without a
  drag, so clicking a piece and then the panel never undoes anything.
- **The d-pad walks the frame and the panel by where things stand**, A presses, and A on
  the frame takes the piece in the hand.
- **The requests have Width and Height, the map one Size.** The corner drags both of the
  requests' at once, and nothing may be drag-only. The − and + keys are the width.
  At the height its whole list takes, no height is stored, so a longer list still grows.
- **A bigger map moves the requests under it on** to the nearest free place, as in step 2.
  A move still moves nothing else. A size that has no room is not stored.
- **Undo goes back to the start of this visit**, one change at a time. Reset all is every
  piece in the store, so a narrowed moves bar too; the log comes with step 4.
- A piece let go where it usually is counts as never moved: no gold dot.
- The panel is over the leader's tiles and inside them at normal text. A window where the
  arrangement has no room shows the usual layout with the "not enough room" line over the
  controls; where no arrangement is taken at all (§5) there is only that line and Done.

**Step 4 as built** (2027-01-01; [pictures](../reference/movable-hud/index.md)).
The mode has every piece of §3, in the order round the screen from the top left. It is
still only in the Dev tools hub. With nothing chosen, and with a log moved or a bar
narrowed by their own handles, every piece is on the same pixel as in the build before
it (nine windows and text sizes, and three of them with each of those).

- **The bar takes one arrow from place to place.** Of the nine places it offers the
  bottom three, and of those the ones with nothing in the way. With the log in its
  corner at 1920x1080 that is only its usual one (§8, step 1).
- **Face goes back on the bar** when it is let go where it rides, wherever the bar is.
- **The log's place is still the chat's own** (`ChatLayout`, one for the town too). The
  chat widget says where it wants to stand, `layoutHud` gives it its turn after the
  party panel (rule 6), and the widget draws it there (`PhoneLayoutService.logPiece`,
  `logStand`). In its dock or its corner it stands first as before, and the party panel
  stops over it. Moved to the bottom left it goes back into that corner, cut to what
  the bar leaves. With nothing else chosen it finds its own room, as it always has, so
  the mode lands it with the chat's gap.
- **Put back, Undo and Reset all count the log** and the bar's width.
- **Text over normal has its arrangement** under a key of its own
  (`pmd:hud-pieces-large`), empty at first. Two things are one for both, since players
  have them already: the bar's width and the log's place. Reset all puts back the
  arrangement on the screen and those two, and leaves the other arrangement.
- **Where the text leaves the HUD short of room** (`PhoneLayoutService.snug`), the mode
  shows the party panel, the requests and the log folded, as they start there. All
  three open left no free place for anything at 2 times text. Everywhere else they are
  shown open, as §7 says.
- **A place that would push a piece which has its turn later is not free.** Nothing is
  stored, and a screen reader hears that there is no room there.
- A folded log takes two lines and a footer of room, whatever its lines wrap to, and
  scrolls the rest.
- Settings' "Reset moves bar width" resets the width alone now, as it says.

**Step 5 as built** (2027-01-02; [pictures](../reference/movable-hud/index.md)).
Both ways in are there and off: `BALANCE.hudPieces.offered` ships `false`, and the test
round and turning it on are the owner's.

- **On, the dungeon menu has "Arrange HUD" above Options**, on everything but a phone.
  Where the screen takes no arrangement (§5) it opens the panel with the reason.
- **On, Settings has "Reset HUD layout"** in place of "Reset chat position and size" and
  "Reset moves bar width", chat shown or hidden. It puts back the chat and both
  arrangements, the one for larger text too; "Reset all" in the mode is the one on the
  screen. Once pressed it reads "Undo reset", and keeps focus, until Settings closes.
- **The panel says how the piece is moved**, one line for what the player has in hand:
  keys, a controller or a finger. A screen reader has both with each frame, as before.
- **The log over a bar as wide as the screen is sized where it is.** It stays in its dock
  (`overBar` in the chat's layout), the party panel stops over it as it does over the usual
  one, and it covers no more of the leader than it usually does. It stops at 60% of the
  width, and at the width its footer needs. Over a bar with room beside it, it is a log in
  the corner. Its own handles there do what they did.
- **An open chat box the player moved keeps to its room.** It took up to 48% of the
  window's height whatever stood over it: at 1.5 and 2 times text it covered Face, HP and
  Belly, the map or the requests in 29 of 92 random arrangements, by up to 191 px. It now
  grows only as far as its columns are clear, and is down to its footer and a line before
  it covers anything. None did in 45 arrangements after.

**The chat over a log on the bar** (2027-01-02, found in step 5;
[pictures](../reference/movable-hud/index.md)). With pieces moved and the log in its dock,
opening the chat made the pieces over it step aside, or brought the usual layout back. Of 24
random arrangements at 1366x768 and 1920x1080, at normal, 1.5 and 2 times text, pieces
moved in 18 and 4 were lost until it closed. Now none moves and none is lost.

- **The pieces keep clear of the log as it last rested**, and so does the party panel's own
  column. A log in the corner beside the bar does the same.
- **The open chat takes the room there is** (`composerRoom`): its own columns over the bar
  first, narrower beside a piece that stands low, then anywhere along the bar, then the
  nearest clear spot, all three off the leader. Only then may it stand over the leader. It
  is never less than its footer and a line.
- At 2 times text in a small window there may be no such room at all. It then covers as
  little as it can: 2 px of the map, in one of the 24.
- **Quick Chat, the on-screen keyboard, a line's actions and the friends list open over the
  pieces** (rule 8), as they do from a log the player moved. They need more height than the
  room there is.
- With nothing chosen the chat opens as it always has, and the party panel gets shorter.

**The touch buttons and large text** (measured 2027-01-01, buttons at their usual
size). This is today's layout, which step 2 leaves as it is. The moves bar and the log
were clear on all of these; the map, and on the smallest phone the party panel, were not:

| Phone on its side | Text 1 | Text 1.5 | Text 2 |
|---|---|---|---|
| 568×320 | party panel 20 px | map 33 px | map 44 px |
| 640×360 | clear | clear | map 38 px |
| 667×375 | clear | clear | map 23 px |
| 740×360 | clear | clear | map 38 px |
| 844×390 | clear | clear | map 8 px |
| 932×430, and tablets from 1024×768 | clear | clear | clear |

**What a place is.** The edge or corner a piece is nearest to, and its distance
from it in the HUD's own unit, so a place at the right edge stays there in a wider
window. The center line across counts as an edge, so a centered
piece stays centered. The log saves a share of the screen instead and keeps it. Between windows
both do about equally well (measured). The difference is a piece that changes its
height: halfway down the screen, a share would move it each time it folds.

**Traps in the code before step 2** (1 to 5 are closed by it, 6 by step 1, 7 by step 6):

1. **The camera believes HP and Belly are on top.** `publishTop` reads where they
   end as "covered from the top", and the Pit's mini boss arena zooms by it. Moved
   to the bottom, they would count as covering the top 40%, which is the cap.
2. **Boss scenes keep clear of the floor counter's whole row** across the screen
   (`measureHudTopBand`). With the counter low, the cast would have no room.
3. **The HUD is one grid** (`grid-template-areas` in the overlay). A piece taken
   out of it lets the others slide into the gap, which breaks rule 5.
4. **The party panel is taken to be on the left**: the level-up panel beside it
   (`--dhud-side-edge`), the queued-move ring, the fold tab, the log in the
   corner, and `fitParty`, which measures its room down to the bar.
5. **The map's widest size is reckoned from the party panel's edge**
   (`--dhud-map-room`), wherever the map stands.
6. **An older tab forgets places.** `parseHudPiecePrefs` keeps only `widthEm`, so a
   tab from before the update drops the rest the next time it saves a setting. _Closed in step 1: the pieces
   have a storage key of their own (`pmd:hud-pieces`), which such a tab never writes._
7. **Touch buttons have a left and a right in the code**: the bands for the story
   box and the slim bar (`touch-deck-band.ts`) take the stick to be on the left.

**How it would be checked:** the rules in unit specs over every window and text
size of §2; the HUD's own pictures before and after step 2; one browser journey in
`hud-piece-sizes.spec.ts` (move the map by keyboard, reload, reset); and a round
with players before step 5 turns it on.

## §9 Questions for the owner

| | Question | Recommended | Why | The other way |
|---|---|---|---|---|
| Q1 | Do pieces move only in an arrange mode, or always? | **Only in the mode.** The log and the bar keep their handles | No accidental drag in a fight, and no handles all over the small pieces | A small handle on every piece, always |
| Q2 | May pieces overlap if the player wants it? | **No, never** | HP or a request hidden under the map looks like a bug, and would be reported as one | Allow it, with the picked piece on top |
| Q3 | Do the quick items come off the moves bar? | **Not now.** The bar stays one piece on the bottom edge | The bar's shapes for small windows and the camera are built on it being one piece at the bottom. It can be a later step | Two pieces that move freely, as one more large step |
| Q4 | What can phones change? | **The touch buttons' size and side** | There is no free room on a phone to move a panel to (§6) | Drag each touch button too, and accept that it can cover the log or the bar |
| Q5 | One reset button in Settings, or one for each piece? | **One for the chat and the whole HUD**, in place of two of today's. Single pieces are put back in the mode | Easy to find, and it always works | Keep a button for each, which would be eight |

## §10 Hiding a piece

_Asked for by the owner on 2027-01-02: "Can we also add the option to hide things in the
HUD too in these options?" Built the same day, behind `BALANCE.hudPieces.offered` as the
rest. The rules marked owner are the owner's; the others were decided with the build.
[Pictures](../reference/movable-hud/index.md)._

**In the mode** the picked piece has **Hide**, beside Put back, by mouse, keyboard and
pad. Hidden, it is a hatched outline with its name, and the same button reads **Show**.
Undo takes back one change, Put back shows the one piece, and Reset all shows everything.
So does "Reset HUD layout" in Settings, a hidden chat too.

| Piece | May be hidden | What a player loses, and where it still is |
|---|---|---|
| HP and Belly | **No** | The leader's HP and Belly in numbers, which are nowhere else: the party panel has not had them since 2026-12-10, and the hunger lines are in the log, which can be hidden itself |
| Quick items, Bag, Menu | **No** (owner) | |
| Moves, off the bar | Yes | The cards with their PP. Their keys, the move wheel and the menu's Moves page still work |
| Party panel | Yes | The teammates' HP and conditions. Conditions are over each body too, and the panel comes back by itself (below) |
| Log | Yes | The chat as well, in town too, since it is one panel. The mode says so |
| Minimap | Yes | It is M's hidden size, so M brings it back too |
| Requests | Yes | The list. The log still has its lines for a rescue or a delivery |
| Floor counter | Yes | The floor and the turn. Floor warnings have a place of their own and still come up |
| Face button | Yes | Holding Z or Y still turns in place |

**Each piece has one choice, wherever it is asked.**

- The log's is Settings' "Chat and dungeon log". On a phone the log button still opens a hidden log (owner 2026-12-29).
- The map's is M's.
- The moves' is new, and Settings has it too: "Moves on the dungeon bar", shown by default (owner).
  While the mode is not offered, Settings has that row only as long as the moves are hidden.
- What is hidden is hidden at every text size. Places and sizes stay apart (§5).

**What a piece warns of still reaches the player.**

- A hidden party panel is back while a teammate is at a quarter of their HP or less, or
  down, while the leader is down, and while the link to the party recovers. It then goes again.
- It is not hidden in a dojo bout: the score, the sides and Forfeit are in it.
- A queued move keeps its ring, where it can be canceled.
- Face shows while it is on. Skip tutorial, in the same toolbar, always shows.

**Where the others stand.**

- Hiding moves no other piece. Two go by rules they had: with the map hidden the requests
  go up into its corner, as by M, and the bar without its moves is short, at its own edge.
- A hidden piece is in nobody's way, so another can be put in its place. Its outline then
  is on the nearest free place, and Show puts it there. Without room for it, nothing
  changes and the mode says so.
- Phones, the slim bar and a tablet with its touch buttons up keep their usual layout (§5),
  so only the map's and the log's own choices count there.

**New and changed lines**

| Line | Was | Now |
|---|---|---|
| The button | (new) | Hide · Show · Hide moves · Show moves |
| On an outline | (new) | Hidden |
| The piece's name, read aloud | (new) | Minimap, hidden |
| Said aloud | (new) | Minimap: hidden. · Minimap: shown again. |
| On the panel, for three pieces in place of how a piece is moved | (new) | HP and Belly always stay in sight. · Returns if a teammate is low or down. · Hides the chat too, in town as well. |
| Settings | (new) | Moves on the dungeon bar: Show · Hide |
| Its hint | (new) | Hide takes your moves off the bar at the bottom of the screen. Their keys, the move wheel and the menu still work, and the quick items, Bag and Menu stay. A phone or a narrow window always shows them. Remembered on this device. |
| The hint of Reset HUD layout | Puts the chat and every piece of the dungeon HUD back in its usual place at its usual size. Remembered on this device. | Shows everything you've hidden, and puts the chat and every piece of the dungeon HUD back in its usual place at its usual size. Remembered on this device. |

## Open items

- #8413 done: step 1, `hud-layout-rules` (the store and `layoutHud`, §8).
- #8414 done: step 2, `hud-pieces-stand-freely` (the HUD draws from `layoutHud`, traps 1 to 5, §8).
- none (to be filed: on a phone on its side the map runs under R at the largest text, and on 568×320 at 1.5 times too, where the party panel also touches a button at normal text; measured in §8, there before step 2).
- #8415 done: step 3, `hud-arrange-mode`: the arrange mode for the map and the requests, from the Dev tools hub (§8).
- #8416 done: step 4, `hud-arrange-all-pieces`: every piece in the mode, the bar's three places, the log, and an arrangement for text over normal (§8).
- #8417 done: step 5, `hud-arrange-release`: the menu row and the one reset button behind `BALANCE.hudPieces.offered`, the log sized on the bar, and the open chat box kept to its room (§8).
- none (built with this section: hiding, §10).
- none (the owner's: the test round with players, then `BALANCE.hudPieces.offered` to `true`).
- #8450 done (2027-01-02): with pieces moved and the log in its dock on the bar, opening the chat moves no piece, and the chat takes the room there is (§8).
- #8451: Quick Chat, the on-screen keyboard and the friends list still cover a piece that stands in their place, from a log on the bar as from a moved one.
- #8418 done: Step 6, `touch-buttons-size-and-side`: four sizes and Swap sides in Settings, Controls (§6).
