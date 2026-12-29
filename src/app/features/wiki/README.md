# Player wiki

`/wiki` is a public, English handbook. The Journal (`services/journal/`)
shows the same page inside the game. The page renders typed plain content
from `wiki.content.ts` (shapes in `wiki.models.ts`), with no Markdown parser
and no trusted HTML. Add a `WikiSection` to `WIKI_SECTIONS` to get a section
and a nav link, and give it a place in `wiki-groups.ts`, the table of groups
(doc 101 §4). The list and the order of this page are drawn from it, and so
are the public wiki's start page and header, so the order of `WIKI_SECTIONS`
itself does not matter here. A section in no group fails `wiki-groups.spec.ts`. Keep section ids stable: `/wiki#id` links, the Journal and
the Colosseum HUD open them.

## What the page says

Short plain sentences about what a player can do and how it works. No
controls (the game shows its own prompts), no per-dungeon or per-floor
numbers in the text, and no notes about how a feature used to work. The
places facts by dungeon live are the finder, the floor generation table
below and the crafting page's recipe scrolls table, which read them from the
game's own tables. The `features`
section lists everything the game offers, one linked line each. A topic
can carry a `difference` (works, but not as in the main series or Explorers
of Sky) and a `note` (not built, or only in part); the page labels each box
where it appears. The `gaps` section is the short list of what is missing.

A topic's `keyedBullets` are bullets in the player's language, drawn after its
English ones: keys of `story.wiki.*` with their params (`WikiText`), which the
static page draws in English. The bulletin board's depth rule is one
(`lib/board-depth.ts`), with every number read from pmd-contracts.

## Figures

A topic can carry a `figure`: a picture drawn from the game's own art,
named by `kind` (`WikiFigure` in `wiki.models.ts`; `wiki.component.html`
draws each kind). Today there is one, the planting guide's time-lapse on the
`flowers` page (`PlantingTimelapseComponent` from `features/home`). Its
`journalAction` is a button shown under it in the Journal only:
`planting-guide-button/` opens the planting guide there. The public /wiki
has no game behind it, so it shows the figure and never builds that button
or the services behind it.

A `gallery` figure is a list of tiles, each the game's own art (`WikiArt`:
an item's icon or a Pokémon's portrait) with its name and a line of words:
the Eevee chart and the Key and deposit boxes. A table can carry pictures
too: `rowArt` puts an icon in each row's heading cell, before the name.
`wiki-art/` draws one picture in the reader (`ItemIconComponent`, or
`loadSpeciesPortraitUrl`); the static pages draw the same art from the CDN
and the portrait snapshot. Every picture stands beside its name in words,
so it is decoration to a screen reader (`aria-hidden`, empty alt), and no
fact is told by a picture alone.

## Evolution, treasure and the Post

`wiki-treasure.content.ts` writes the `evolution` and `treasure` sections
and the trade section's two topics on a party trade against the Post Vault
(player report 2026-12-03, "how do I evolve my Eevee into a Fairy type?").
Every odds cell reads `TREASURE_RATES` (`shared/lib/items/treasure-rates.ts`,
held to the real draws by its own spec), every source list `itemSources`
plus the daily notice treasure and a party trade, Eevee's chart the
Luminous Spring's own edges, and the Post's columns the server's
`isVaultEligible`, never the client's `ItemDef.vaultEligible`.
`wiki-treasure.content.spec.ts` holds the claims a table cannot carry, such
as Sylveon taking a Luminous Ribbon and no move. The trade and friendship
table walks every Spring edge whose target the main series reaches by a
trade or friendship (@pkmn's `evoType`), beside what the Spring takes
instead: a Link Cable, the held item, an IQ or a Luminous Ribbon. A new evolution-item source
belongs in `itemSources` first, so the Spring and this page learn it together.

## Exclusive items

`wiki-exclusive.content.ts` writes the `exclusive-items` section (doc 88 §8):
what these items do, where each kind comes from, and two tables built from
`EXCLUSIVE_ITEMS_TABLE`. `TYPE_ITEM_TABLE` has a row for each type, and
`SPECIES_LINE_TABLE`, folded because it is long, a row for each line of
Pokémon. Both list an item only when it is built (`exclusiveItemStatuses`)
and the code of one of its sources hands it out (`builtChamberPlacements`,
`TREASURE_BOX_PRIZES`, `offeredSwaps`), so they grow with the game and need
no edit. A line with items nobody can get yet says so in the topic's note.
A legendary Pokémon's item is in no table: the page only says that some
chambers hold one. The per-category item tables and /wiki/items/ leave
exclusive items out, because this section is their page.
`wiki-exclusive.content.spec.ts` holds every number to its `BALANCE` key and
every listed item to a source.

## Friend Areas

`wiki-friend-areas.content.ts` writes the `friend-areas` section (player
report 2026-12-08, "some things are vague, e.g. how to buy friend areas").
Its tables read the code: the price of each area is `friendAreaPrice` over
`FRIEND_AREA_PRICE_TIER` (`shared/lib/camp-housing/camps.config.ts`), its
name and group are the zone registry's, and how many of the original 386
live there is `RT_FRIEND_AREA_BY_SPECIES`. Where a later Pokémon lives is
`friendAreaFor` and `TYPE_FALLBACK_ZONE`. A Friend Area is never the base
camp (`CAMPS`), and the Home section's "Your base" topic says so too.
`wiki-friend-areas.content.spec.ts` holds the rest to the code: the joining
gate (`mayJoinParty`), the free starter areas, who asks first
(`unaskedHomeless`), the Wares row and the plot's visit list.

## Money & shops

`wiki-shops.content.ts` writes the `shops` section (player report
2026-12-09, the wiki needs "more information on basics"): one table of
every place that sells or buys, and which purse pays, the Poké you carry,
Persian's bank, the Post wallet, or a prize wall's tickets. A row goes in
only after finding the code that takes the money: `spendMoney` and
`buyCamp` debit carried Poké, `buyHomeDeed` and `buyYardPlot` banked Poké,
the Import stall and the Trade Post the server's Vault wallet, and the
prize walls their own tickets. Every price is read from the table the game
charges from. `wiki-shops.content.spec.ts` holds each row to that code. Its
"Controls and settings" topic only points at the guide's `#controls` and
`#settings`, whose tables come from the bindings, because this page lists
no controls.

## Where Pokémon live

The `where-pokemon-live` section carries a topic with `finder:
'spawn-finder'`: `spawn-finder/` searches a Pokémon by its English, Spanish
or Japanese name and lists every dungeon it spawns in, lists one
dungeon's Pokémon, most common first, or browses the Pokédex a generation
at a time (`DEX_GENERATIONS` in `lib/spawn-words.ts`, held to the dex's own
generations), each row with every place that Pokémon lives. Each view
filters by type and by recruitable.
Its data is `lib/spawn-index.ts`, built from the live spawn tables through
the Set Out gate's own tiering
(`features/dungeon/lib/wildlife/wildlife-tiers.ts`), the recruit rules,
each dungeon's gate and the evolution edges. The finder loads it with one
`import()` (`spawn-finder/spawn-index.service.ts`) once it nears the screen
or is touched, so the 181 KB of tables stay out of the wiki's chunk; the
light words and search it needs at once are `lib/spawn-words.ts`. The
Spanish and Japanese names are `lib/species-names.generated.ts`
(`pnpm run generate:species-names`, from PokéAPI at a pinned commit). The
static section page draws the same index as tables, and the static dungeon
and Pokémon pages read their "How common" column from it.

Every Pokédex row and card also says how that Pokémon evolves
(`evolutionShort` in `lib/spawn-words.ts`, over its `evolutionLine`), and
the static species pages link their Evolution section to the evolution
section's own page, /wiki/evolution/.

Regional forms (Linoone-Galar) are `lib/regional-forms.ts`: every dex forme
named for Alola, Galar, Hisui or Paldea, never a Totem or a battle state.
Each has its own row under its number, is found by the dex's name, the
way players say it ("Galarian Linoone") and the Spanish and Japanese
forms of both, and carries the one way in (`travel`: from the Minecraft
server). `lib/spawn-index.spec.ts` holds that every one travels as itself
(`catalogueToCobblemon` is exact), that nothing else names one, and that
the Luminous Spring never evolves a Pokémon into one, so the module needs
neither the Cobblemon table nor the spawn tables. A row says which of its
main-series evolutions into a regional form the Spring lacks
(`evolvesElsewhere`).

The `shiny` section's table (`SHINY_TABLE`) is every roll that can make a
Pokémon shiny, each read from `BALANCE`; `wiki.content.spec.ts` holds it
there. List a way to get a shiny only after finding the code that grants it.

## How floors are generated

The `floor-generation` section carries a topic with `finder:
'floor-generation'`: the page draws the floor generator's settings
(`floorGenerationView`) through its own table block as one table, a column per band of dungeon levels, then its notes
and where the generator comes from (dungeon-mystery, as the `credits`
section and `shared/lib/floor-generator/README.md` credit it). Its rows are
`lib/floor-generation.ts`, read from `floorGenerationProfile`
(`features/dungeon/lib/dungeon-generator/floor-generation-profile.ts`),
the object `DungeonGenerator.generateDungeonSync` runs on, so the page and
the game read the same settings. The bands are found by asking the profile
for every level, never written down.

A row states a count as players meet it ("2–4"), each mirroring the
generator's own draw, and `lib/floor-generation.spec.ts` builds sixty floors
per band and holds every stated range to them, both ends reached. The same
spec fails when the generator reads a field the profile lacks. A Monster
House shows the chance a floor really gets (`monsterHouseChance`), not the
setting alone. A dungeon Explorers of Sky has too brings its own chance on
each floor (`EOS_MONSTER_HOUSE_CHANCES`), which no level's profile shows, so a
band adds a line with the range its dungeons' own chances cover.

Unlike the rest of the page its words are keys, `story.wiki.floorGeneration.*`
in all three packs, shown in the player's language on a `lang` of their
own. The static section page and each static dungeon page
(`scripts/site-pages`) draw the same rows in English; a dungeon's page shows
its own band, and its own Monster House chances floor by floor
(`dungeonFloorCell`).

## Loot on dungeon floors

`wiki-floor-loot.content.ts` writes the `floor-loot` section (owner
2026-12-19, the Lootpool thread: "could be nice to have a link to this in
the wiki to show users the lootpools"). Its numbers are `lib/floor-loot.ts`,
which follows the floor builder's own draw (`rollFloorItem`): a Poké pile,
then the treasure sub-pool, then a lookalike on a floor that has them, then
the dungeon's theme × band pool (`floorLootPool`), plus what a wall holds
(`BURIED_LOOT_TABLE`). Every chance is per floor item, a pile counted as one.
The page has the rules, the theme and band tables, every dungeon's pool,
signature items (Explorers of Sky's or our own, `SIGNATURE_LOOT`) and
lookalikes, one table per band with a column per theme,
and the buried table. `wiki-floor-loot.content.spec.ts` holds every figure to
`floorItemTileOdds` (`shared/lib/items/treasure-rates.ts`), the treasure
page's reading of the same draw. Each static dungeon page (the site
generator's `dungeons` page module) prints its own dungeon's table, a
column per run of floors where its signature items or lookalikes change, and
links to the section's page.

## Tables come from the game

Most tables are built from the registries the game runs on: the type chart,
statuses, traps, abilities, IQ skills, withheld moves, the item catalog,
the rank ladder, the town places, crafting, furniture sets and trade rules.
The abilities section has two tables: the abilities this game describes
(`PMD_ABILITY_EFFECTS`), and every other ability a Pokémon or a Mega has,
first or second (a Pokémon has both at once, as in Explorers of Sky, and
they are the first two the main series lists today, never a hidden one:
`eosAbilities`), titled "not implemented yet" and naming the Explorers of
Sky ones apart (#5647). The second prints the
main-series summary, which is what the game shows for those, and is built
from the dex, so a new row in `PMD_ABILITY_EFFECTS` moves an ability from
one table to the other.

The crafting page's "Recipe scrolls from dungeons" table (`RECIPE_SCROLL_TABLE`,
Discord, 2026-12: "which recipes can drop in which dungeon specifically")
lists, for every named dungeon, each recipe a clear can teach there. Its rows
are `scrollRecipesFor` (`shared/lib/material-haul/material-haul.ts`), the
same candidate list `haulFor` picks a scroll from, so the table cannot list
a recipe the roll never offers. It names what can drop, never odds per
recipe: the pick is one at random among the recipes the player does not know
yet. Most dungeons can teach well over a hundred recipes, so the table sits
folded under the topic's "More about".

The few things a registry cannot say are named constants in
`wiki.content.ts` (trap effects, adapted IQ skills, the Explorers of Sky item
comparison and a few English names), and `wiki.content.spec.ts` holds each one
to its source. When a spec there fails because the game changed, fix the
page, not the test.

## Rank points, rescues and the register

The `rank` section's "Where rank points come from" asks the code that pays
each source: a board job's range is `rollBoardReward` itself over every
target floor and jitter step, a side quest's its reward row, a rescue
`RP_AWARDS.playerRescue`, a first clear `firstClearRp`. The rescuer's item
ladder is `features/dungeon/lib/rescue-reward/rescue-reward.ts`, which the
board and code rescues pay from and this page reads, so the static pages
need no Angular service to name it. The SOS's claim timings and post limits
live only on the server, so the page says them in words and gives no number;
the SOS's expiry is the board's own mirror, `BALANCE.rescueJobLifetimeMs`.
The register has no request a player makes: "How to register, step by step"
is how a Pokémon comes to be filed, and `wiki.content.spec.ts` holds the
Minecraft rule to `minecraftSendBlock`.

## The café and the pond

The `cafe` section's dish table walks `RECIPES`
(`shared/config/cafe/recipes.config.ts`) through the kitchen's own
`dishStations`, `dishVessels` and `dishSteps`
(`features/restaurant/lib/kitchen/kitchen-recipes.ts`), with the doneness
times from `BALANCE.restaurant.doneness`, and the lobby settings table is
`BALANCE.restaurant.assist`, labeled as the lobby labels it. The `fishing`
section's rod table prints the catch band the reel really plays
(`reelZoneSize` over `reelParamsFor`, `features/fishing/lib/reel-sim.ts`),
its bite odds are the roll's tier weights, and the junk and prize tables are
`FISHING_JUNK` and `FISHING_PRIZES`. Dish, rod and junk names are named
constants held to en.json, and each rod's unlock line is held to
`rodUnlocked`. The pond is Whiscash Pond everywhere on the page, the game's
own name for it.

## Claims that only a real strike can check

The Abilities page's "When boosts stack" says two things the calculator's
inputs cannot show: Aggressor and Defender change the body's stats, which
damage reads (since 2026-12-07; before, it never did), and a Pokémon with two abilities that change damage on
the same side of a hit would get only the first there (`calcAbilityOf` holds
one for the attacker and one for the Pokémon hit). None is left: Huge Power,
Thick Fat, Download and Heatproof are applied by hand beside the one the
calculator holds, so Azumarill, Porygon-Z and Bronzong keep both of theirs
(#6486), and the page drops the list while it is empty. `damage-calculator/damage-calculator.engine.spec.ts` strikes for real to hold
both, and `wiki.content.spec.ts` recomputes `DAMAGE_ABILITY_UNREAD` (a
named list, so the page never loads the damage code) from `calcAbilityOf`.

## Items and Explorers of Sky

An item that works as in Explorers of Sky says so in its row, and its group
links to the Bulbapedia page. Only list an item in `EXPLORERS_SAME` after
checking our effect against that page; the spec pins its current text, so a
later change fails until somebody checks again. An item that works
differently goes in `EXPLORERS_DIFFERENT` with the difference in words.

## Differences from the original games

`wiki-differences.content.ts` writes the `differences` section (owner
2026-12-29), the short player's half of
[doc 110](../../../../docs/design/110-differences-from-the-originals.md), which
lists every rule with its source and who decided it. A line goes in only when
the original's rule was read in the decompiled game and ours in the code. The
original's numbers are the one table `EXPLORERS_OF_SKY`, ours are read from
where the game uses them, and the lines are `story.wiki.differences.*` in all
three packs. `wiki-differences.content.spec.ts` holds the lines to the code and
doc 110 to real `BALANCE` rows.

## The damage calculator

The `damage-calculator` section carries a form instead of a picture
(`damage-calculator/`): pick two Pokémon and a move and it shows the damage,
the hits to defeat and each step of the formula. It calls the game's code
rather than copying it: `explainPMDDamage` is `calculatePMDDamage` with the
numbers it used recorded, `landedDamage` (`features/dungeon/lib/turn-system/`) is the
combat resolver's burn, enemy tuning and screen layers, and the bodies are
`createEntityStats`. `damage-calculator/damage-calculator.engine.spec.ts` holds every result
equal to a real `CombatResolver` strike for a table of matchups, so a change
to the damage code that the calculator does not follow turns it red.

The reader loads it with `@defer`, so its chunk (and the damage code behind
it) is never part of the reader's chunk or the game's boot. Only
`damage-calculator/calculator-link.ts`, which imports nothing, is read eagerly. A matchup
travels in the fragment, `/wiki#damage-calculator?a=pikachu&al=5&…`;
`scrollTo` reads the part before the `?` as the section. The static
/wiki/damage-calculator/ page links to the reader, where the form runs.

## The move list

The `moves` section's `tool: 'move-list'` draws every move above its topics
(`move-list/`, doc 101 §8 ticket 11): the facts of `lib/move-facts.ts`, the
filters of `lib/move-filter.ts`, and a move that opens in place on what it
does, its range in words and who learns it. The reader loads it with
`@defer`, as it does the calculator. The public /wiki/moves/ page draws its
own list from the same facts (the site generator's `moves` page module) and
does not read `tool`.

A move's address is `/wiki#moves?move=flamethrower` (`move-list/move-link.ts`,
which imports nothing). `scrollTo` lands on the section and hands the move to
the list, which shows it opened; the Journal opens on one the same way
(`openJournal('moves?move=flamethrower')`). A screen that names a move opens
it with `HANDBOOK.openMove('Flamethrower')`, mostly through
`app-wiki-move-button` ("Read more in the Wiki"): Electivire's counter, a TM
in the bag and the Team box's Info panel. The wiki lies over that screen, and
closing it leaves the screen as it was.

Who learns each move is `moveLearners` over the finder's Pokémon, read in
batches the first time a move is opened or a filter asks
(`move-list/move-learners.service.ts`). The list's words are
`story.wiki.moveList.*` and the move details panel's `story.moveDetails.*`.

"Learned by" also offers the player's team and each member of it (ticket 12),
when this device's save has a team. `lib/team-moves.ts` asks `speciesMoves`
about each Pokémon and answers as a TM and Electivire's counter would: not a
move it knows, his relearn page for a level it has passed, and his egg page
for an egg move, marked while the team's rank keeps that page shut.
`move-list/team-moves.service.ts` reads the save and never writes it, so a
visitor to /wiki with no save sees the list without the team.

## Checks that keep it honest

`wiki.content.spec.ts` recomputes the worked damage example from the
calculator and the engine, checks every path the page or this README names,
and checks that every link points at a section, a shipped file or an https
page. `wiki.component.spec.ts` covers the rendered page.

## The rest of the folder

The search field above the section nav is `lib/wiki-search.ts`, a pure search over `WIKI_SECTIONS` (every term required, case and accents folded, titles first), so it needs no index file or network and works the same in the Journal.

The foot of the page (`wiki-discussion/`) is two sections. **Discuss on
Discord** links the #feedback forum on Bill's server
(`DISCORD_FEEDBACK_FORUM_URL` in `shared/config/community-links.config.ts`)
and the server's invite. **Patch notes** (`wiki-patch-notes/`) lists every
release, with thumbs up and down from `wiki-votes/`. The page had its own
comment section until 2026-12-09, when the owner retired it for the forum:
every open comment was answered first, and all of them are kept in the
[comment archive](../../../../docs/wiki-comments/README.md). The comment routes are still api-time's, and this app
no longer calls them. Wire shapes and limits come from
`@singularity/pmd-contracts`. The strings are under `story.wiki.*` in the
language packs. The Journal hides the discussion.
