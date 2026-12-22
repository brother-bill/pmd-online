# Whom an exclusive item is for: three previews (#7097)

_Status (2026-12-22): a preview, waiting for the owner to pick. Nothing a
player can reach draws it._

The owner, 2026-12-22, on the 46 new icons: "it would be nice to have the
pokemon portrait or some sprite in the corner of these icons so players can
tell the difference between some of them, or some way to help with that".
The 910 exclusive items share 98 pictures, and only 35 of the items have a
picture of their own.

## The options

| | On the icon | Beside the name |
|---|---|---|
| **A** | the species' portrait, bottom right corner | |
| **B** | the species' idle sprite (one still frame), same corner | |
| **C** | | the species' portrait, in the list and in the details |

A type item (Silk, Dust, Gem, Globe) shows its type's icon in the same place
in all three.

| Sheet (today, A, B, C) | Screen |
|---|---|
| [`storage-desktop.png`](storage-desktop.png) | Kangaskhan's storage, 1920x1080 |
| [`storage-phone.png`](storage-phone.png) | the same, a 390x844 phone |
| [`bag-desktop.png`](bag-desktop.png) | the town Bag, 1920x1080 |
| [`bag-phone.png`](bag-phone.png) | the same, a 390x844 phone |
| [`dungeon-bag-desktop.png`](dungeon-bag-desktop.png) | the dungeon's Items page, 1920x1080 |

## What the sheets show

- **Storage:** all three read, on the phone too. A is the clearest mark on an
  icon. C's portrait is the largest.
- **The bag lists:** their icons are small, so a corner mark hides part of the
  icon (A) or is hard to make out (B). In the dungeon neither can be read. C
  can, in all of them.
- **Recommended:** A where the icon is large (storage and the other item
  tiles), C in the bag lists.

## Where the other marks go

| Mark | A and B | C |
|---|---|---|
| Count (`×1`) on a tile | moves to the bottom left, on marked tiles only | stays bottom right |
| Lock (stuck, or the locked bin) | stays top left | stays top left |
| Check (a shop: someone can learn it) | stays top right | stays top right |
| Count and "Works from bag" in a bag list | words in the row, unchanged | unchanged |

An exclusive item is never held, so it has no held mark, and no item list has
a quality mark.

## Which Pokémon

Read off the item's own row (`exclusiveItemMark`): the first stage of the line
it helps (Ivy-Claw shows Bulbasaur), or the one species it helps. With that,
775 different pictures cover the 910 items, 666 items have one of their own,
and at most three share one (Bulba-Claw, Ivy-Claw and Venus-Claw).

Showing the Pokémon the item is named for instead (Ivy-Claw shows Ivysaur)
would make all 910 different. That is a choice for after the option is picked.

The picture is never the only cue. The item's accessible name says it in
words in English, Spanish and Japanese: "Blaze Torc, for the Torchic line",
"Prism Ruff, for Eevee", "Aqua Gem, for Water types"
(`story.bag.exclusive.for_line`, `for_species`, `for_type`).

## What it loads

Lists are paged, so only the page on screen is asked for, once per species for
the whole session, after the item icons are drawn. A page never holds 50:
storage shows 6 at 1920x1080 and 10 on the phone. Until a picture lands, or
if it never does, the item looks as it does today.

One storage page with the browser's cache off, 2026-12-22, in a headless
browser on a shared box:

| | Requests per species | Phone page (9 species, 1 type) | Desktop page (5 species, 1 type) |
|---|---|---|---|
| A, C | portrait list and one PNG | 18 requests, 41 KB | 10 requests, 24 KB |
| B | sprite sheet and its frame table | 18 requests, 208 KB | 10 requests, 115 KB |

The marks were all drawn in 0.9 to 3.8 s for A and C, and 2.3 to 2.8 s for B,
over several runs; the times swing too much from run to run to rank the options
by. The page stays usable meanwhile: the longest frame was 67 to 183 ms with
marks loading, against 67 to 167 ms at rest, in software rendering. B skips the
sprite manifest on purpose: Pikachu's alone is 248 KB.

## The switch, and what is left

`ExclusiveMarkPreviewService` is `off`, and only
`__pmdTestApi.useExclusiveMarkPreview('portrait' | 'sprite' | 'beside')` turns
it on, in a dev or e2e build. The sheets are
`scripts/capture-exclusive-marks.cjs`.

Once an option is picked (#7097): make it the default, delete the other two
and the switch, and add the words to the other lists that draw an item tile or
bag row (the shops, the Swap Shop, trades and the Post), which only storage
and the two bags have now.
