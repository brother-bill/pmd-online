# 64, polish: what feels rough in the Colosseum

_Provenance: a playtest report by an automated job, 2026-12-23, for the owner's
2026-12-22 note: "I feel like we should polish this minigame first". The
findings are measured or seen on screen. The fixes were the job's suggestions,
and **the owner approved all 12** ([Decided](#decided-by-the-owner)). Details
marked "job's call" in that section are not the owner's. This report changed no
code; each fix is its own ticket._

Read with [doc 64](64-colosseum.md), the design.

**In one line:** the fights and the arena look good. What hurts is that phones
can barely play it, winning feels like nothing, the first fight is over in
about a second, and the difficulty has drifted since it was last tuned.

Sizes: **small** is one setting or one component, **medium** is one screen,
**large** is several screens.

| # | Finding | Fix size |
|---|---|---|
| 1 | Phone upright: you pay, then cannot reach Confirm | large |
| 2 | Phone sideways: the on-screen pad covers the buttons | small |
| 3 | Winning the whole run looks like winning bout 1 | medium |
| 4 | Fights end before you can watch or do anything | small |
| 5 | Difficulty zigzags: bout 1 too easy, bouts 2 and 3 hardest | small |
| 6 | Cash out ends the run on one press | small |
| 7 | Kecleon's stall opens when you can afford nothing | small |
| 8 | Picker: third Pokémon hidden, Confirm covered | small |
| 9 | Taking control: the target list is unreadable | small |
| 10 | Each new bout opens on the last bout's scoreboard | small |
| 11 | You pick without knowing who beats whom | medium |
| 12 | Scoreboard and header words that mislead | small |

## Findings, most annoying first

### 1. Phone upright: you pay, then cannot reach Confirm (large)

At 390 × 844 the whole game sits in a strip 180 px tall, with an empty band
under it. After paying 100 P you pick a starter, but **Confirm is outside the
screen**: its left edge is at x = 436 on a 390 px screen. Swiping does not move
it. Twenty pushes of the on-screen stick did not land on it either. Turning the
phone sideways is the way out, and nothing says so. Text in the strip is about
8 px tall and buttons are 19 to 23 px tall.

![The starter picker on an upright phone, with no Confirm button in sight](previews/colosseum-polish/01-portrait-picker.jpg)

**Fix:** put the Colosseum's panels in the empty band under the picture, one
column wide, as the hub menu already does (`PmdBandSheetDirective`). Start with
the picker, because it is the one that blocks a player.

*Built 2026-12-24: the picker, for the starter and the recruit. The choices come
first, then the next opponent, then your army, and Confirm stays at the foot of
the sheet.*

*Built 2026-12-24, the rest: the start, the next bout, the Spoils, the stall,
the result, the Kit and the Log, the placement, taking control and the items are
sheets too (`ui/colosseum-sheet.scss`), and the arena has the strip's whole
width. Rows are 44 px or more and text is 14 px or more. While a fighter is moved
on the grid, the sheet is short, so the stick and A under it still work, and it
has a Back of its own.*

*Built 2026-12-24, the last of it: only a move's card is drawn over the picture
now, and only when a finger asks for it. It stops above the top bar.
The top bar is a row of its own between L / START / R and the sheets, its buttons
first and its readouts (the bout, hearts, purse) after them in the scroll. While
a bout plays, the scoreboard with its speed buttons is a sheet too, with the
pause card under it, and it steps aside for the Kit, the Log, taking control and
the items. On a tall phone it stops above the stick and the face buttons; under
800 px tall it takes the band. Buttons that were 20 to 27 px tall are 44 px or
more, and text is 14 px or more.*

![The bar, the scoreboard and the pause card at 390 × 844, before and after](previews/colosseum-polish/13-upright-bar-390x844.png)

![The same at 360 × 640, before and after](previews/colosseum-polish/14-upright-bar-360x640.png)

### 2. Phone sideways: the on-screen pad covers the buttons (small)

At 844 × 390 the pad's Y sits on the middle of "Pay 100 P and enter", so a tap
there presses Y. B covers the right part of the picker's Confirm, R and Y hide
move names, and START covers the scoreboard.

![The start panel on a sideways phone, with the pad's buttons over the Pay button](previews/colosseum-polish/02-landscape-start.jpg)

**Fix:** hide the pad's face buttons, R and START while a Colosseum panel is
open. Every panel button can be tapped directly.

*Built 2026-12-24, for a phone held sideways: R, the face buttons, START and
the ! beside it (it covered the scoreboard too) are hidden from the start panel
until you leave.*

*Built 2026-12-24, the rest of it: the stick (or the D-pad) and L are hidden
with them. They covered the left end of the scoreboard, and the title and the
first fighter in "Take control", where a tap on the fighter pressed the stick.
The hidden stick takes no touch either: it used to keep every tap on the left of
the arena, so tapping a fighter and then a tile, before a bout, did nothing. The
picker has the whole width. Upright phones and tablets keep their buttons.*

![The picker, the placement and taking control at 844 × 390, before and after](previews/colosseum-polish/15-sideways-stick-844x390.png)

### 3. Winning the whole run looks like winning bout 1 (medium)

I won the Final with the double-or-nothing bet on, for 5,300 P. The game showed
the same small box as after bout 1: "Victory! Your army wins the bout." and one
line more. It does not show your team, what the bet paid or who fought best. A
lost run ends in the same box too.

Every bout also ends abruptly. No pause is planned between the last blow and the
result box: after one lost bout it came up with the last damage number still in
the air and the beaten Pokémon still standing.

![The Champion result: three short lines in a corner box](previews/colosseum-polish/03-champion.jpg)

**Fix:** hold on the winners for about 1.5 s after every last blow. After the
Final, show a Champion screen with your six Pokémon, the payout added up line by
line, and the gong and the crowd. After other bouts, add one line naming the
Pokémon that did the most damage. *Built 2026-12-24: the hold on the winners
(`winnersHoldMs`), which any press skips.*

*The Champion screen, built 2026-12-24; the owner saw these pictures the same
day and approved it as pictured:* the six Pokémon in their own coats, the payout
line by line, Continue, and the arena over it on the gong and the crowd. A lost
or drawn Final keeps the result box.

| Screen | With the bet | Without it |
|---|---|---|
| 1920 × 1080 | [picture](previews/colosseum-champion/with-bet-1920x1080.png), [in 3D](previews/colosseum-champion/with-bet-1920x1080-3d.png) | [picture](previews/colosseum-champion/without-bet-1920x1080.png) |
| Phone upright, 390 × 844 | [picture](previews/colosseum-champion/with-bet-390x844.png) | [picture](previews/colosseum-champion/without-bet-390x844.png) |
| Phone sideways, 844 × 390 | [picture](previews/colosseum-champion/with-bet-844x390.png) | [picture](previews/colosseum-champion/without-bet-844x390.png) |

![The Champion screen after a Final won with the bet](previews/colosseum-champion/with-bet-1920x1080.png)

*As shipped, an upright phone's sheet starts 52 px lower than in those pictures,
under the top bar's own row (finding 1)*:
[390 × 844](previews/colosseum-champion/shipped-with-bet-390x844.png). *On a phone
too short for the whole screen the portraits are smaller, the payout scrolls and
Continue stays at the foot*:
[360 × 640](previews/colosseum-champion/shipped-with-bet-360x640.png).

### 4. Fights end before you can watch or do anything (small)

Bouts play at 3× by default. In one timed run bout 1 lasted **1.1 s**, bout 2
lasted 4.8 s and bout 3 lasted 4.6 s. Between two bouts a winner makes six
presses or more: Continue, a card, Confirm, a prize, To the sand, Start.

There is little to do during the fight. Taking control of a fighter is possible
only after a bell, and by the numbers below that happens in about **1 bout in
4**. In my run the screen promised "Hop-in at turn 5" and the bout ended on turn
4. Keyboard focus also starts on nothing: the first arrow press only finds the
Pause button.

| Bout | 1 | 2 | 3 | 4 | 5 | Final |
|---|---|---|---|---|---|---|
| Chance that the bell rings | 0% | 35% | 35% | 35% | 35% | 100% |
| Bout already over by the bell's turn | n/a | 25% | 22% | 18% | 18% | 19% |
| You really can take control | 0% | 26% | 27% | 29% | 29% | 81% |

**Fix:** start at 1× and keep the speed the player picks. Let the player take
control from turn 1 in every bout. Doc 64 §2.2 already recommends that, but the
older numbers are still in the game (`hopInChance`, `hopInBellTurns`,
`hopInPerRun`). It does not change the computer-played odds. Put focus on Pause
when a bout starts. *Built 2026-12-23: control from turn 1. Built 2026-12-24:
the 1× start, the remembered speed, and focus on Pause.*

### 5. Difficulty zigzags (small)

The balance harness's reference player should win 60 to 75% of openers, and each
bout should be harder than the last. Both checks **now fail**:

| Bout | 1 | 2 | 3 | 4 | 5 | Final |
|---|---|---|---|---|---|---|
| Tuned on 2026-10-31 | 67% | 64% | 62% | 59% | 56% | 47% |
| Today (600 runs) | **88%** | 55% | **47%** | **80%** | 63% | 65% |

So bout 1 is a gift, bouts 2 and 3 end most runs (35% of runs are over by bout
3), and bout 4 is a rest. The opponents' levels were last tuned on 2026-10-31,
and the opponent file has been rebuilt at least six times since, as moves
changed.

Many fights are also settled before they start. With both sides at their
default places, 61% of 267 sampled bouts were at least 90% certain one way or
the other.

**Fix:** tune the six opponent levels again (`opponentLevelGap`), and run the
harness's check whenever the opponent file is rebuilt, so it cannot drift
quietly again.

**Done 2026-12-23** ([doc 64 §9.7](64-colosseum.md)): the levels are tuned
again, and the reference player now wins 70, 63, 61, 60, 57 and 47% of bouts
1 to 6. One money target of the check still failed (`restart2` loses Poké),
because of the 100 Poké fee, not the levels. The owner dropped that target the
same day, and the check passes. The levels were tuned again on 2026-12-24,
for the chosen move ranges (§9.8), for room moves that reach the whole pit
(§9.9) and for 2-tile moves passing teammates (§9.10), and on 2026-12-25 for
ten moves that took Explorers' effects (§9.11).

**Guard built 2026-12-24** (`retune-guard`): a unit test now fails when the
opponent file changes and the check has not been run on it
([doc 64 §13.2](64-colosseum.md)).

### 6. Cash out ends the run on one press (small)

"Cash out" sits right beside "To the sand", one arrow press away, and asks
nothing. Before bout 1 it reads "Cash out 0 P": I pressed it and lost the 100 P
fee and the run for nothing. Before the Final it is the same single press with
1,900 P in the purse. The bet, by contrast, asks first.

![The bout panel, with Cash out 0 P beside To the sand](previews/colosseum-polish/06-cash-out.jpg)

**Fix:** ask first, naming the amount and that the run ends. Hide the button
while the purse is 0.

### 7. Kecleon's stall opens when you can afford nothing (small)

If you win bout 1 and lose bout 2, you reach the stall with 50 P. The cheapest
thing costs 80 P. That is **42% of first visits** for the harness's reference
player. No card looks out of reach. Pressing one seems to do nothing, because
the message "The purse can't cover that piece." appears at the end of the list,
about 280 px below the screen.

![The stall with a 50 P purse and every price above it](previews/colosseum-polish/07-stall.jpg)

**Fix:** gray out what the purse cannot cover and say how much is missing on the
card. Show the message beside the button at the bottom. Skip the stall when
nothing is affordable.

### 8. Picker: third Pokémon hidden, Confirm covered (small)

Even at 1920 × 1080 only two of the three starters fit. The third is below the
edge with no scrollbar. If you click one of its moves to read about it, the move
card opens **over Confirm**, and a click on Confirm hits the card instead. By
keyboard it took 19 Tab presses to get from the first starter to Confirm,
because every move is a stop.

![The move card lying over the Confirm button](previews/colosseum-polish/08-picker.jpg)

**Fix:** put the three choices side by side so all fit. Never place the move card
over Confirm. Move focus to Confirm once a Pokémon is picked.

*Built 2026-12-24: the choices stand three to a row, the next opponent and your
army share a column beside them, and what does not fit scrolls beside a
scrollbar, with Confirm always on screen. On a tablet held sideways the picker
stands right of the stick and L, and on a narrow screen the opponent and the
army go under the choices. A pick moves focus to Confirm, and the key or button
that picked has to be let go before it can confirm. One brought from your own
roster (doc 64 §15.9) is one more card in the grid and keeps the focus on itself.
The move card stands beside the moves and slides up to end at the bottom row, so
it is never over Confirm (`placeMovePreview`, `data-move-preview-avoid`).*

### 9. Taking control: the target list is unreadable (small)

With five foes standing, the target rows are squashed into each other and their
borders run through the names. The move card covers the panel's title and most
of the key hints. This is the one moment in a bout when the player is in charge.

![The order panel, with lines through the target names](previews/colosseum-polish/09-order-panel.jpg)

**Fix:** give each row its full height and let the list scroll or use two
columns. Open the move card above the panel.

*The move card, built 2026-12-24: it opens above the panel, past the title and
the key hints, and off the top bar. On a phone held sideways there is no room
for all three, so it covers whichever loses least: the title row's left end, or
for a short card the lower edge of the top bar. The key hints, the targets and
the panel's buttons stay clear.*

### 10. Each new bout opens on the last bout's scoreboard (small)

From bout 2 on, the pit is empty while the fighters walk in, and the scoreboard
still shows the bout before. The Final opened with "Bout 5, Turn 7/40, 0 of 5
standing" and "No hop-ins left". It lasted about 0.7 s a bout in the timed run, and
longer when the machine was busy.

![The Final's empty pit under bout 5's scoreboard](previews/colosseum-polish/10-old-scoreboard.jpg)

**Fix:** clear the scoreboard when a bout starts (`startBout()` in
`colosseum-hud.store.ts` clears the log but not this).

### 11. You pick without knowing who beats whom (medium)

Cards show types, level and moves, but not whether a Pokémon is strong or suits
the next fight. The choice matters a lot. Over 60 sampled first bouts, the best
of the three starters won 94% and the worst 58%. In 15% of them one starter won
10% or less: Slakoth lost every fight to Vigoroth while Electabuzz won every one.

Before the Final, the list of both teams is 2,212 px long in an 863 px window, so
the two teams are never on screen together. The only explanation elsewhere is
the manual: 1,416 words, about seven screens, inside the wiki.

![The Final's scouting list, showing only part of one team](previews/colosseum-polish/11-scouting.jpg)

**Fix:** on each card, add a short line such as "Strong against Vigoroth" or
"Weak to Vigoroth", in words and not as odds. Before a bout, show both teams side
by side as faces and types, with moves on demand. Open the manual on a half-page
summary. *Built 2026-12-24: the manual's summary, and both teams side by side:
your army on the left, the opponent on the right, one row a Pokémon, and a press
opens its moves, one Pokémon at a time. The Final's six against six is 773 px
long at 1920 × 1080, in the same 863 px. On an upright phone the teams stack.*

![The Final's panel with both teams side by side](previews/colosseum-polish/11-both-teams.jpg)

*Also built 2026-12-24: the line on each choice. It reads types and moves only, names two foes at most (the most super effective
first), and leaves out attacks whose damage reads no type, such as Night Shade.*

![The picker at 1280 x 720: Dugtrio's card says Strong against Nosepass and Weak to Corphish](previews/colosseum-polish/11-matchup-words-1280x720.jpg)

![The same picker on a phone held sideways, 844 x 390](previews/colosseum-polish/11-matchup-words-844x390.jpg)

![The same picker on a phone held upright, 390 x 844](previews/colosseum-polish/11-matchup-words-390x844.jpg)

### 12. Scoreboard and header words that mislead (small)

- Panels say "Your army" and "Opponent", but the scoreboard says "Red" and
  "Blue". Only a small star marks yours.
- "Momentum: Red pressing" showed while Red was behind, 56% HP to 65%. It
  describes the last three turns, and nothing says so.
- The header moves on too early: bout 1's result appears under "Bout 2 of 6".
- Every name in the scouting list carries "×1".

![The scoreboard saying Red is pressing while Red has less HP](previews/colosseum-polish/12-scoreboard.jpg)

**Fix:** use "Your army" and "Opponent" everywhere, drop the momentum line, keep
the header on the bout just fought until Continue, and drop "×1". *Built 2026-12-25: the
sides are "Your army" and "Opponent" on the scoreboard, in the log, the kit, the
control panel and the spoken labels, still in red and blue; the star that marked
yours went with the color names. A sentence that names a side has its own line
("The opponent wins the bout."). An exhibition, where neither side is yours,
keeps Red and Blue. The momentum line is gone, and the header moves on at
Continue. "×1" went with both teams side by side (finding 11).*

## How this was checked

- **Played** in the e2e build on 2026-12-23, in a headless Chromium: at 1920 ×
  1080 by mouse and keyboard, and at 390 × 844 and 844 × 390 with touch. At
  1920 × 1080: won and lost bouts, one run lost on hearts, a cash out, and one
  full run to Champion with the bet on. On the phones: one run each, up to bout
  1's result. Buttons a finger could not reach there were pressed by script.
- **3D and 2D.** The start and bout 1 were seen in 3D, the rest in 2D. The test
  machine has no graphics card, so nothing here judges smoothness.
- **Times** come from one three-bout run at 960 × 540 in 2D, at about 20 frames a
  second. Other bouts and faster machines will differ.
- **Balance** is `pnpm sim:colosseum runs` with 600 runs each for the `steady`
  and `random` players. The starter and "settled before they start" numbers come
  from a one-off script on the same code (60 cards, 30 fights for each matchup).
  Neither player moves its fighters or takes control, so a careful person will
  do better than these numbers.
- **Not checked:** a physical controller, a real phone, Spanish and Japanese,
  sound, and using a seed or an orb in a bout.

## Decided by the owner

**Owner, 2026-12-22: fix all 12, findings 1 to 7 first.** The owner was told,
and approved, that this changes how the game plays:

- fights start at **1×** instead of 3×;
- the player can **take control from turn 1 in every bout**;
- the **six opponent levels are tuned again**.

Two conditions:

- **Player text:** every ticket lists each new or changed line, old and new, in
  its handoff.
- **The Champion screen** (finding 3) does not ship until the owner has seen
  preview pictures of it. *Seen and approved as pictured, 2026-12-24.*

### The tickets

Each can be merged on its own, except where "After" names another. Tickets that
share a file wait for each other.

| Ticket | Finding | After | Shares files with |
|---|---|---|---|
| `portrait-picker` | 1 | | HUD, picker |
| `portrait-panels` | 1 | `portrait-picker` | HUD, side panel, control |
| `landscape-pad` | 2 | | HUD |
| `last-blow-pause` | 3 | | scene |
| `champion-screen` | 3 | | HUD, text |
| `top-damage` | 3 | | HUD, text |
| `start-at-1x` | 4 | | HUD, scene, numbers |
| `control-turn-1` | 4 | | HUD, control, numbers, text, manual |
| `retune-levels` | 5 | | numbers |
| `retune-guard` | 5 | `retune-levels` | numbers |
| `cash-out-confirm` | 6 | | side panel, text |
| `stall-prices` | 7 | | side panel, text |
| `picker-layout` | 8 | `portrait-picker` | picker |
| `move-card-place` | 8, 9 | `picker-layout` | picker, control |
| `target-rows` | 9 | | control |
| `old-scoreboard` | 10 | | none |
| `matchup-words` | 11 | `picker-layout` | picker, text |
| `scout-both-teams` | 11 | `portrait-panels` | side panel, text |
| `manual-summary` | 11 | `control-turn-1` | manual |
| `plain-labels` | 12 | `control-turn-1`, `scout-both-teams` | HUD, side panel, control, text |

What the shared names mean:

- **HUD**: `ui/colosseum-hud.component.ts`
- **side panel**: `ui/colosseum-phase-panel.component.ts`
- **control**: `ui/colosseum-hop-panel.component.ts`
- **picker**: `ui/army-picker/`
- **scene**: `scenes/colosseum.scene.ts`
- **numbers**: `shared/config/balance.config.ts`
- **text**: the three packs in `public/i18n/` and `i18n/translation-state.json`
- **manual**: the Colosseum section of `features/wiki/wiki.content.ts`

### Job's calls

Small choices the owner's answer did not spell out:

- The player may take control in **all six bouts** (`hopInPerRun` 2 → 6). At 2
  a run, "every bout" would not be true.
- The game **remembers the speed** the player picks, on that device.
- The stall is skipped only when **every** item costs more than the purse.
- When the opponent file changes, a unit test fails until the levels are checked
  again (`retune-guard`). The full check takes minutes, so it cannot run on
  every change.

## Open items

- none (filed as tickets by the run that recorded the owner's answer, under the
  names in the table above; their numbers did not exist when this was written)
