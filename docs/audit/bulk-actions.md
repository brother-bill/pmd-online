# Selling, spending and clearing many things at once (2026-12-31)

A held key at the shop once sold almost a whole bag. That was fixed the same
day (a held press stays on the control it went down on). The owner then asked
for every other action of the kind: "A prompt to ask if they are sure to sell
/ do any kind of mass modification is important in our UI".

This is the list of every action that sells, destroys, spends, moves or
overwrites more than one thing in one press, or one thing that cannot be got
back. It was read from the code. "Asks" is what the game does now.

## The rule

1. **One press that sells, destroys or uses up several things asks first.** It
   is the prompt the game already has (`DialogService.confirm`), it says how
   many and for how much, and No has the focus. A key or button still held
   from before never answers it (`ConfirmGrace`).
2. **One thing for one press does not ask.** Selling one berry, feeding one
   Gummi and making one plank are everyday actions.
3. **What can be put back does not ask.** Storage, the bank and the quick slot
   refill move things both ways.
4. **An action asks once.** Where the action already has a page of its own
   that says what will happen and waits for a press, that page is the question.
5. **One press is one trade.** A held Enter or A does not go on selling,
   paying or feeding (`DialogService.ignoreHeldConfirm`). What a held press
   may move is the number: the minus and plus of `app-pmd-qty` go on while
   they are down, and a little faster (`PmdHoldStepsDirective`).
6. **A starred item is never one of several.** Kecleon buys it one at a time
   (`favorite-items.ts`).

The words for selling, buying, giving, crafting and swapping come from one
place, `manyQuestion` (`src/app/core/services/dialog/many-question.ts`,
`story.many.*`).

## Changed on 2026-12-31

| Action | Before | Now | Can it be undone | The worst it could do |
| --- | --- | --- | --- | --- |
| Shop, Sell | a held press sold every copy of the item | sells as many as How many says, which starts at 1; asks for 2 or more | the last 5 sold that day, at twice the price | a whole stack of a rare item sold |
| Shop, Sell all (new button, a red icon) | was not there | asks, under the heading "Sell all ×12": "Sell Oran Berry ×12 for 180 Poké?"; not there for a starred item | as Sell | the same, and now on purpose |
| Shop, Buy and Buy back | a held press bought copy after copy | buys as many as How many says; asks for 2 or more | sell it, at a loss | the purse spent on one item |
| Quick shop, Sell | no question | asks for 2 or more | as Sell | every loose piece of furniture in the bag sold |
| Quick shop, Buy and Buy back | no question | asks for 2 or more | no | most of the purse |
| Buy everything in this room | no question, and the list starts full | asks for 2 or more | no | most of the purse |
| Walk-in shop, Buy | a held press bought more of the same piece | one press buys one | no | the purse spent on one chair |
| Gummis and vitamins, from the bag or storage | no question for a handful; a held press fed on | asks for 2 or more; one press feeds one | no | the whole pile in the wrong Pokémon |
| Juice bar, Gummis and vitamins | the same | the same | no | the same |
| Crafting several | no question | asks for 2 or more, with how many materials go | no | a whole stock of one material |
| Croagunk's swaps | no question | asks: they always take two or five exclusive items | no | five rare items gone |
| Home or yard, Start over | no question, though putting 2 pieces away asks | asks for 2 or more pieces | Undo, until Save | everything in the home put away |
| Home, Remove this room | no question | asks when 2 or more pieces stand in it | Undo, until Save | a furnished room put away |
| Casino bets | a held press bet again after each round | one press is one bet | no | up to 50,000 Poké a round, round after round |
| Bank, yard size | the same button offers the next size, so a held press could buy that too | one press buys one | no | two sizes paid for |
| Restaurant, upgrades | a held press bought level after level | one press buys one | no | the day's till |

## Asks already, and is unchanged

| Action | How it asks | Can it be undone |
| --- | --- | --- |
| Setting Pokémon free, one or many | its own question, which names each of them, with Keep in focus | no |
| Making room, Throw away a stack | a second press on "Yes, throw it away"; starred items cannot be picked | no |
| Making room, Leave it | nothing is lost until Continue; the X takes it back | not after Continue |
| Vault, taking items or Poké out | the shared question, No in focus | no, it cannot go back in |
| Market: buy, list, take down | the shared question | taking down, yes |
| Kecleon Imports: buy, sell | the shared question, with the number and the total | no |
| Parcels: send, accept, decline, take back | the shared question, after a page that lists it | until it is accepted |
| Player trade | a page that lists both sides, and both players press Ready | no |
| Putting 2 or more pieces of furniture away | the shared question | Undo |
| Leaving the decorating with changes, or Discard | the shared question, or Save / Discard / Keep decorating | no |
| Giving up a grown garden plant | the shared question (not in the old editor, see below) | no |
| Loading a save file over a slot | the shared question, No in focus | no |
| Resetting a save | the team's name has to be typed | no |
| Cloud save against this device's save | a choice between the two | a set-aside copy, where there was room |
| All controls back to the defaults | the shared question | by hand |
| Clearing messages from friends | the shared question | no |
| Giving up an SOS | the shared question, or the SOS page with Post in focus | no |
| Dungeon Kecleon, Pay up for everything held | his own page, with the total | no |
| A full bag in a dungeon, or a fifth move | its own page, which names what goes | the item, until the floor is left |
| Friend Areas, gender item, Lycanroc's form | the shared question | no |
| Colosseum: cash out, final bet | the shared question | no |
| Mixing berry juice, up to 30 berries | two steps: the mix, then who drinks it | no |

## Does not ask, because it can be put back

- Storage: deposit one, some or all of an item, deposit the whole bag (its
  panel says how many go), withdraw, refill quick slots and starred items.
- The bank: any amount, Deposit All and Withdraw All.
- Giving a held item (the old one goes to the bag) and taking one back.
- Setting out: what does not fit goes to storage, and a notice says so.
- Putting a whole stack down in a dungeon: walk back over it.
- Wardrobe, quick slots, taking a listing's quest, Colosseum looks.
- One piece of furniture put away: Undo.

## One thing, and it does not ask

One press, one thing, and no way back. These are not many things at once, so
nothing was changed. The first four can lose something big.

| Action | What is lost | Today |
| --- | --- | --- |
| Expedition board, Abandon a parked run | the run's progress; its items and Poké are kept | no question, beside Resume (it asks only for a run waiting for rescue) |
| Rest in a dojo bout or a spar | the match | no question, though Bow out of the same match asks |
| Luminous Spring, Evolve | the item, and the old form | no question |
| Old home editor, Put away a grown plant | the plant's growth, after one Undo | no question; the new yard asks |
| Pond, Let it go | the Pokémon just caught | Keep and Let it go side by side |
| Camp ground, moving to another | 5,000 Poké | no question |
| Dojo and yard prizes, deeds, café looks, appraising a box | tickets or Poké for one thing | no question, the price is on the button or beside it |
| Abandon a job on the board | that job's progress | no question; it can be taken again |

Two questions put the focus on Yes: following the party while another run is
parked (Yes ends that run) and sleeping at home.

## What does not exist

There is no toss in the town bag or in storage, no Sell all at the dungeon
Kecleon, no donating to the guild, no bag presets or saved kits, no taking of
every held item at once, and no copying of one home layout over another.

## Open items

- none (proposed for its own ticket): Sudowoodo's quick shop can sell several
  of a starred piece of furniture at once; rule 6 is only Kecleon's counters.
- none (proposed for its own ticket): Sudowoodo's Workshop and the panel
  beside the walk-in shop buy one copy a press, with no How many.
- none (proposed for its own ticket): ask before Abandon on a parked run and
  before Rest in a dojo bout or a spar.
- none (proposed for its own ticket): ask before Evolve, and drop its second
  press while the first is still being saved.
- none (proposed for its own ticket): the old home editor's Put away over a
  grown plant asks as the new yard does.
- none (proposed for its own ticket): following the party over a parked run
  opens on No.
