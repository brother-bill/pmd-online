# 101. The wiki: a clearer structure, with moves easy to find

_Provenance: **a plan written by an automated job** (fleet job 11540,
2026-12-24). Nothing here was built when it was written; the Open items say
what is since. The owner asked for it the same day: "I
feel like moves should be more easily reviewed/accessible from the wiki. We
should dispatch a ticket to reorganize the wiki." The owner said yes to all
five recommendations in §1 on the same day. Every count was measured at
pmd-online `e3c8ae138` by building the site's pages and searching them._

## §1 Questions for the owner

| # | Question | Recommendation | The other choice |
|---|---|---|---|
| Q1 | Is the new start page (§4, first sketch) right: Moves first, then Pokémon, Items and Dungeons, and everything else in seven short groups? | **Yes, as drawn.** | Name the groups or the order you want. |
| Q2 | Which moves get a page of their own? | **The 759 moves a Pokémon can really have here.** The other 133 (Max Moves, Z-Moves, the 49 withheld moves and a few nobody learns) stay a row in the list that says why. | All 892. That adds 133 pages about moves no player will ever see. |
| Q3 | How do we say how a move differs from Mystery Dungeon? | **In a sentence.** Where we know of a difference, say it. Where we know of none, say that. Where Explorers of Sky never had the move, say so. | Two columns of numbers. The power numbers use different scales, so side by side they would mislead. |
| Q4 | Where does "my team can learn it" work? | **In the game's own wiki,** which can read the save. On the public pages, a player types a Pokémon's name instead. | The game also leaves the team's species in the browser for the public pages to read. It works only on the device you play on, so it can come later. |
| Q5 | Should the dungeon menu get a Wiki row? Today there is no way to open the wiki inside a dungeon. | **Yes.** In a party, the turn clock keeps running while you read. | Town only, as now. |

## §2 In one screen

- **The facts about moves already exist.** Every move has a row with its
  power, accuracy, PP, range and what it does, on one of 18 pages, one for
  each type.
- **Players cannot find them.** Searching the public wiki for a move's name
  finds nothing for **839 of 892** moves. "Flamethrower", "Tackle" and
  "Protect" all find nothing. The page called Moves does not link to the 18
  pages, and the game's own wiki never mentions them.
- **The plan:** put Moves in the header and at the top of the start page,
  make every move findable by name, turn the Moves page into one list with
  filters, and give each usable move its own page.
- **No address changes.** Pages are grouped differently, not moved, so every
  old link keeps working and no redirect is needed.
- **13 small tickets** (§8). The first two fix the search and the missing
  links without waiting for the rest.

## §3 What the wiki has today

There are two wikis, written from the same text.

- **The public wiki** is 1,185 plain pages that search engines read. Its
  start is `/wiki/contents/`.
- **The game's wiki** is one very long page with 37 sections. It opens at
  `/wiki` from the main menu, and in a window over the game from the town
  menu.

### The public wiki, from its start page

The start page has 115 links under 46 headings, in one long list.

| Pages | How many | Clicks | What a player must know |
|---|---|---|---|
| A section: Dungeons & town, Crafting, Eggs and so on | 37 | 1 | Which of 46 headings to look under |
| A Pokémon | 992 | 2 | Its name, or its number in a list of 992 |
| A dungeon | 104 | 2 | Its name |
| Items by kind (food, seeds, TMs ...) | 13 | 1 | The kind |
| **Moves by type** | 18 | 1 | **The move's type.** Then find the row: Normal has 194 |
| Moves and abilities still open | 1 | 1 | That this page exists: it is near the bottom |
| Furniture, Base camps | 2 | 1 | Nothing more |
| The story, the script and its parts | 1 + the parts | 1 or 2 | Nothing more |
| How to play, About, Patch notes | 3 | 1 | Nothing more |
| Search | 1 | the box on every page | A word in a title, a heading or the first lines of a page |

The header has About, How to play, Wiki contents, Dungeons and Pokémon. It
has no Moves and no Items.

### The game's wiki

| From | How to open it | Then |
|---|---|---|
| Main menu | Wiki, 1 press | Pick from a list of 37 links. Moves is the 10th |
| Town | Menu, then Wiki, 2 presses | The same list |
| Set Out's event panel, the Colosseum, the planting guide | 1 press | Opens at its own section |
| Inside a dungeon | **No way in**, except one tip in the tutorial | |

Its 37 sections, in today's order: What the game has to offer, Dungeons &
town, Events, Inside a floor, How floors are generated, Loot on dungeon
floors, Traps & tiles, Battle calculations, Damage calculator, Moves, Status
conditions, Abilities, Items & effects, Money & shops, Keys and deposit
boxes, Exclusive items, Your team, Evolution, Recruitment & IQ, Eggs, Where
Pokémon live, Shiny Pokémon, Team rank & jobs, Playing together, Home &
decorating, Friend Areas, Crafting, Growing flowers, Fishing, The dojo,
Marowak's Colosseum, The Play Yard, Spinda's Café, Trading & the Trade Post,
The Guild Register, Remaining gaps, and Credits. Patch notes and the Discord
link are at the foot.

### Looking up one move today

| A player wants | Public wiki | Game's wiki |
|---|---|---|
| Flamethrower's power and range | Know that it is a Fire move, open "Fire moves" and scroll. Search finds nothing | Not there. Search finds the TM table |
| Every move that hits a whole room | Read 18 pages | Not there |
| Who learns Flamethrower | Not there | Not there |
| What Charmander learns | Its page: level-up moves only, no TMs or egg moves | Not there |
| What a TM's move does | The TM page names the move, with no link | The same table |

In-game screens already show a move's type, power, accuracy, PP, range and
effect (the town and dungeon Moves pages, the Team box, Electivire's counter,
the Pit and the Colosseum). None of them links to the wiki.

### What already exists for the new Moves pages

| Asked for | Today | Missing |
|---|---|---|
| A list to filter | 18 type pages with a row for each move | One list, and the filters |
| A page for each move | An address for each row, such as `/wiki/moves/fire/#flamethrower` | The page |
| Range, power, accuracy, PP, what it does | On the row, read from the game | Nothing |
| How it differs from Mystery Dungeon | `/wiki/open-moves/` lists the moves still wrong or withheld. Today it lists no wrong move and 49 withheld ones | A sentence for each move |
| Who learns it, by level, TM or tutor | The game knows all three | Shown on no page |
| Links from Pokémon | Level-up moves link to the row | TM and egg moves |
| Links from TMs and the in-game move info | None | Both |
| Discuss links (#7321) | On each row of the type pages, `/wiki/open-moves/` and the abilities table, and on each move page (`core/discuss-link.ts`) | Nothing |

## §4 The new structure

**Behavior (decided):** the start page, the list in the game's wiki and the
public header are all drawn from one table of groups, so the two wikis
cannot drift apart. A test fails if a section is in no group or in two.

```text
Wiki start
├── Look it up
│   ├── Moves .............. NEW: one list with filters
│   │   ├── 18 type pages    kept
│   │   └── one page a move  NEW
│   ├── Pokémon ............ and a page for each
│   ├── Items .............. 13 kinds, and Exclusive items
│   ├── Dungeons ........... and a page for each
│   ├── Abilities
│   └── Status conditions
├── New here? .............. How to play, What the game has to offer,
│                            Your team, Money & shops
├── Dungeons and battles ... Dungeons & town, Inside a floor, How floors are
│                            generated, Loot, Traps & tiles, Keys and deposit
│                            boxes, Team rank & jobs, Battle calculations,
│                            Damage calculator
├── Your Pokémon ........... Recruitment & IQ, Evolution, Eggs, Where Pokémon
│                            live, Shiny Pokémon, Friend Areas
├── Town and home .......... Home (Furniture, Base camps), Crafting, Growing
│                            flowers, Fishing, Spinda's Café
├── With other players ..... Playing together, Trading, The Guild Register
├── Challenges ............. Events, The dojo, Marowak's Colosseum, Play Yard
└── The story and this game  The story, The script, Patch notes, Remaining
                             gaps, Moves still open, Credits, About
```

Old place and new place:

| Page | Old place | New place | Address |
|---|---|---|---|
| Moves | 16th link on the start page | First on the start page, and in the header | same |
| Moves by type | Under Moves on the start page only | On the start page and on the Moves page | same |
| One move | A row on a type page | A page of its own; the row stays and links to it | new: `/wiki/move/flamethrower/` |
| Items | 37th link | Top row, and in the header | same |
| Pokémon, Dungeons | In the header and mid-list | Top row, still in the header | same |
| Abilities, Status conditions | Mid-list | Top row | same |
| Exclusive items | Its own heading | Under Items | same |
| About | In the header | Last group, and every page's footer | same |
| The other sections | One flat list | One of the seven groups | same |

**Behavior (decided):** a move's page is at `/wiki/move/<name>/`, not
`/wiki/moves/<name>/`. Psychic is both a type and a move, and
`/wiki/moves/psychic/` is already the Psychic type's page.

**Behavior (decided):** the main menu's Wiki keeps opening the game's wiki,
because the damage calculator and the finders run there.

### The Moves page

![The move list, filtered](101-wiki-structure/2-moves.png)

- **It stays at `/wiki/moves/`.** The list comes first. Today's text about
  ranges, ranks, PP and withheld moves stays below it, with its links.
- **Filters:** name, type, range, category, learned by, and how (by level,
  TM or egg). A filtered list has its own address, such as
  `/wiki/moves/?type=fire`, so it can be shared.
- **Without scripts** the whole list still shows, with links to the types.
- **"Can learn" means here, in this game:** by level, as an egg move, or from
  a TM this game has. The TM check alone says yes to moves from any main
  game, including ones no TM here teaches, so the filter must not use it
  alone.
- **In the game's wiki** the same list sits in the Moves section, and
  "Learned by" also offers My team and each of its members. A move opens in
  place, at an address such as `/wiki#moves?move=flamethrower`, the way the
  damage calculator's links already work.

On a phone each move is a short block, so nothing scrolls sideways:

![The move list on a phone](101-wiki-structure/2-moves-phone.png)

As built in the game's wiki (ticket 11), with a move open, on a computer and
on a phone:

![The game's wiki, a move open in the list](101-wiki-structure/11-built-computer.png)

![The same on a phone](101-wiki-structure/11-built-phone.png)

### One move

![Flamethrower's page](101-wiki-structure/3-one-move.png)

- **What it does:** the game's own line, then type, category, power,
  accuracy, PP and range. The range is explained in words.
- **Compared with Mystery Dungeon** (Q3), one of three:
  - _Explorers of Sky has it_ (435 of the 759). Its PP is Explorers' own.
    "We know of no difference in what it does", unless somebody has written
    one down.
  - _Explorers of Sky never had it_ (324). Say so, and what we based it on:
    a later Mystery Dungeon game or the main games.
  - _It is different on purpose._ One written sentence.

  The move audit calls a move "same" when it matches Bulbapedia **or our own
  rule**. So the page says "we know of no difference", never "identical".
  The audit's own notes name code, so they are not shown to players.
- **How to get it:** by level, by TM, from Electivire, or as an egg move. A
  long list is folded: one TM move works on 967 Pokémon.
- **Links:** its type, its TM, each Pokémon, the damage calculator, its
  Bulbapedia page, and Discuss (#7321).

### The wiki's start

![The wiki's start page](101-wiki-structure/1-start.png)

As built in the game's wiki (ticket 4), its list on a computer and on a phone:

![The game's wiki, its list in groups and Moves first](101-wiki-structure/4-built-computer.png)

![The same list on a phone](101-wiki-structure/4-built-phone.png)

The sketches are also plain pages that open in a browser:
[start](101-wiki-structure/1-start.html),
[move list](101-wiki-structure/2-moves.html) and
[one move](101-wiki-structure/3-one-move.html). The move facts in them are
the game's real ones.

## §5 Old links

| An old link | What happens |
|---|---|
| Any `/wiki/<section>/`, `/wiki/pokemon/...` or `/wiki/dungeons/...` | Same page, same address |
| `/wiki/moves/fire/#flamethrower` | Still lands on the row. The move's name there now links to its page |
| `/wiki/moves/#range`, `#move-ranks`, `#withheld-moves` and the rest | Same headings, below the list. The new parts of the page must not reuse those names |
| `/wiki#moves`, and every other `/wiki#...` | Same section. Grouping changes the order, never the names |
| `/wiki/open-moves/#move-...` | Same row |

- **Redirects could not save the row links.** The part after `#` never
  reaches the server ([Cloudflare says
  so](https://developers.cloudflare.com/pages/configuration/redirects/)). That
  is why the 18 type pages stay.
- **Nothing needs a redirect.** If a page moves one day, Cloudflare takes up
  to 2,000 fixed redirects.

## §6 Search engines

- **What we gain:** today no page is about one move, so a search for
  "Flamethrower PMD Online" has nothing good to land on. Google [mostly
  ignores the part after `#`](https://developers.google.com/search/docs/crawling-indexing/url-structure),
  so 892 row addresses count as 18 pages. The plan adds 759 real ones.
- **What we risk:** many pages that look alike can be judged thin. Three
  things help. Each page has facts of its own (who learns it, how to get
  it). Moves nobody can have get no page (Q2). Each page has its own title
  and description, which the build already checks.
- **Filtered lists are not new pages.** `/wiki/moves/?type=fire` names
  `/wiki/moves/` as its real address, and the sitemap leaves it out.
- **Nothing is lost.** No address changes, so no page has to earn its place
  again.
- **How we will know:** compare the searches that lead to `/wiki/move/` pages
  in Google Search Console four weeks after they ship. This job has no
  access to today's numbers.

## §7 Size

| What | Today | With the plan | Limit |
|---|---|---|---|
| Public pages | 1,185 | 1,944 | 20,000 files on [Cloudflare's free plan](https://developers.cloudflare.com/pages/platform/limits/), the game's own files included |
| Search file, as downloaded | 87 KB | about 136 KB (tried with stand-in pages) | 160 KB, our own limit |
| "Learned by" data | none | about 52 KB, fetched only when that filter is used | none set |

The search file gets close to its limit. If the real pages pass it, shorten
the text kept for each move; do not raise the limit.

## §8 The tickets, in order

Each is one pull request. 1 and 2 need no answer from the owner.

| # | Ticket | Done when | Needs |
|---|---|---|---|
| 1 | **Search finds every move.** The public search lists each move by name and opens its row | All 892 names find their move. Today 5 do | none |
| 2 | **Link what exists.** The Moves page lists the 18 type pages; the TM page and the game's Moves section link to them | From Moves, any type is one click | none |
| 3 | **The groups.** One table of groups draws the public start page and header | It matches the first sketch. A section in no group fails a test | Q1 |
| 4 | **The game's wiki uses the same groups** in its list and its order | Every old `/wiki#...` link still lands | 3 |
| 5 | **One source for move facts.** Move the facts out of the page builder, and add who learns each move and how | Both wikis can read it. No page changes | none |
| 6 | **The list on `/wiki/moves/`,** without filters | 892 rows; today's headings still work; no sideways scroll on a phone | 5 |
| 7 | **The filters** on that list, "learned by" included | Each works by keyboard, says its count aloud, and can be shared as a link | 6 |
| 8 | **A page for each move** | 759 pages, search and rows point to them, and the search file is under its limit | Q2, 5 |
| 9 | **The Mystery Dungeon sentence,** with a hand-written list of known differences from [doc 83](83-move-balance.md) | Every move page has one, and none names code | Q3, 8 |
| 10 | **Links in.** Pokémon pages gain TM and egg moves; those, the TM page and level-up moves link to move pages | From any Pokémon or TM, its move is one click | 8 |
| 11 | **The move list in the game's wiki,** with a move opening in place | Works by keyboard, controller and touch | 5 |
| 12 | **My team** in that list | It agrees with what a TM and Electivire really accept | Q4, 11 |
| 13 | **Open the wiki from the game.** "Read more in the wiki" at Electivire's counter, on a TM in the bag and in the Team box; a Wiki row in the dungeon menu | Each opens on that move, and closing it goes back to where you were | Q5, 11 |

The Discuss links are #7321's own work, and landed after ticket 8: #7321 adds
the link to the move page too, with `discussLink`
(`scripts/site-pages/core/discuss-link.ts`). The discussion key is the one
`/wiki/open-moves/` makes, `move:flamethrower`.

**Left out (decided):** Spanish and Japanese pages. The public wiki is
English only today, and this plan does not change that.

## Open items

- none (ticket 1 of §8 is built: `searchRows` on the type pages puts every
  move's name in the search index, 97 KB of its 160 KB; ticket 8 points those
  results at the move pages)
- none (ticket 8 is built: `scripts/site-pages/pages/move/` writes a page for
  each move that `moveLearners` finds a learner for among every form in the
  data. That is 757 today, not 759; the other 135 stay a row that says why.
  11 of the 757 are learned only by a form the wiki does not list, such as
  Kyurem-Black, and their pages say so. The names in the list and on the type
  pages open the pages, and the search finds a move's page as it found its
  row. The search file is 138 KB of its 160 KB)
- none (ticket 2 of §8 is built: `MOVE_TYPE_LINKS` in `wiki.content.ts` is the
  row of 18 types both wikis draw at the top of Moves, and each TM's move on
  `/wiki/items/tm/` opens its row)
- none (ticket 5 is built: `src/app/features/wiki/lib/move-facts.ts` has every
  move's facts and, from `speciesMoves` and `moveLearners`, who learns it by
  level, TM or egg and on which page of Electivire's counter. Measured there on
  2026-12-24: of the 892 moves the game performs 843. The 992 Pokémon with a
  public page learn 718 of them, the 1,086 the game's wiki lists learn 746, and
  every form in the data learns 757. Ticket 8 counts its pages from it, not
  from the 759 above)
- none (ticket 3 is built: `src/app/features/wiki/wiki-groups.ts` is the table
  of groups. The start page, the public header and the list on the search page
  are drawn from it, and a section in no group, or in two, fails
  `wiki-groups.spec.ts`. The Items tile names all twelve kinds, and Furniture
  and Base camps sit under Home, because no other list links them)
- none (ticket 4 is built: `wikiSectionGroups` and `inWikiOrder` in
  `wiki-groups.ts` give the game's wiki its list and the order of its page.
  The list is of what is on that page, so the table's public pages, such as
  Pokémon and Dungeons, are not in it. Every `/wiki#...` name is the same.
  Moves draws first and its list arrives late, so the reader holds its place
  itself where the browser has no scroll anchoring)
- none (ticket 6 is built: `scripts/site-pages/pages/moves/move-list.ts` puts
  all 892 moves first on `/wiki/moves/`, each name opening its row on its type's
  page, with a line of links to the headings below. A withheld move says why
  under its name. Ticket 8 pointed the names at the move pages, and gave the
  other moves without a page their reason)
- none (ticket 11 is built: `src/app/features/wiki/move-list/` draws every move
  in the Moves section of the game's wiki, with the filters of ticket 7's list
  and, since ticket 12, My team. A move opens in place, also from
  `/wiki#moves?move=flamethrower`. It shows 25 moves at first and more on
  request, so the text below it stays near)
- none (ticket 12 is built: `src/app/features/wiki/lib/team-moves.ts` asks
  `speciesMoves` about each Pokémon on the team, and "Learned by" offers My team
  and each member when the device has a save. A move a member already knows is
  left out, because a TM and Electivire both refuse it. A level it has passed
  counts as Electivire giving the move back. An egg move stays in below Silver
  rank, with his counter's own line about the rank. An open move says who on the
  team can learn it, how, and who knows it. `team-moves.spec.ts` holds every
  answer to `teachMoveFromTm` and to the lists his counter sells from)
- none (ticket 7 is built: `scripts/site-pages/pages/moves/move-filters.ts`
  filters the list by name, type, category, power, range, who learns it and
  how. The address holds the filters, such as
  `/wiki/moves/?type=fire&learned-by=charmander&how=tm`; the words in it are
  fixed now, because players share them. Who learns what is a file of 52 KB,
  fetched when that filter is first used. "How it learns it" with no Pokémon
  lists the moves any Pokémon learns that way)
- none (ticket 10 is built: a Pokémon's page lists, under its level-up moves,
  the moves a TM teaches it and its egg moves, by type and with nothing folded.
  Those, the level-up moves and each TM on `/wiki/items/tm/` open the move's
  page. A withheld level-up move has no page, so it still opens its row)
- none (ticket 13 is built: Electivire's counter, a TM in the bag (in town and
  on a floor) and each move on the Team box's Info panel open the game's wiki
  on that move, and the dungeon menu has a Wiki row before Options, as the town
  menu does. The wiki opens over the screen it was opened from, which waits on
  the same row. It takes no turn, and in a party the turn clock runs on)
- none (ticket 9 is built: `scripts/site-pages/pages/move/mystery-dungeon.ts`
  has the hand-written list, and each of the 757 pages says one of four things
  under "Compared with Mystery Dungeon". 330 moves: Explorers of Sky has it and
  we know of no difference. 104: it has it, and here is the difference. 140:
  it never had it, and the range follows a later game, which is named. 183: no
  Mystery Dungeon game we know of has it. The 434 moves Explorers has were
  checked against its rows on Bulbapedia on 2026-12-25, and each difference by
  using the move in the game's own combat code)
- none (found while building ticket 9, proposed as a ticket in its pull
  request: 24 Explorers moves lack an effect their own description promises.
  Rage and Pursuit do nothing; Dream Eater deals 1 damage; Rollout and Ice Ball
  strike once; Wrap does not hold its user; Skull Bash does not raise Defense;
  Growth is no stronger in sunshine. Vital Throw, Strength, Knock Off, Thief,
  Covet, Bug Bite, Pluck, Rapid Spin, False Swipe, Facade, Feint, Shadow Force,
  Wake-Up Slap, Smelling Salts, Snore and Last Resort are plain hits. All but
  Growth's page say so today; whoever fixes one takes its sentence out)
- #7321 done: the Discuss links on every move row of the type pages, every
  ability row, every open-moves row and each move page (`body` in
  `pages/move/page.ts`)
