# Player wiki

`/wiki` is a public, English handbook. The Journal (`services/journal/`)
shows the same page inside the game. The page renders typed plain content
from `wiki.content.ts` (shapes in `wiki.models.ts`), with no Markdown parser
and no trusted HTML. Add a `WikiSection` to `WIKI_SECTIONS` to get a section
and a nav link. Keep section ids stable: `/wiki#id` links, the Journal and
the Colosseum HUD open them.

## What the page says

Short plain sentences about what a player can do and how it works. No
controls (the game shows its own prompts), no per-dungeon or per-floor
numbers in the text, and no notes about how a feature used to work. The one
place per-dungeon numbers live is the finder below, which reads them from
the tables. The first section,
`features`, lists everything the game offers, one linked line each. A topic
can carry a `difference` (works, but not as in the main series or Explorers
of Sky) and a `note` (not built, or only in part); the page labels each box
where it appears. The `gaps` section is the short list of what is missing.

## Figures

A topic can carry a `figure`: a picture drawn from the game's own art,
named by `kind` (`WikiFigure` in `wiki.models.ts`; `wiki.component.html`
draws each kind). Today there is one, the planting guide's time-lapse on the
`flowers` page (`PlantingTimelapseComponent` from `features/home`). Its
`journalAction` is a button shown under it in the Journal only:
`planting-guide-button/` opens the planting guide there. The public /wiki
has no game behind it, so it shows the figure and never builds that button
or the services behind it.

## Where Pokémon live

The `where-pokemon-live` section carries a topic with `finder:
'spawn-finder'`: `spawn-finder/` searches a Pokémon by its English, Spanish
or Japanese name and lists every dungeon it spawns in, or lists one
dungeon's Pokémon, most common first, filtered by type and by recruitable.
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

The `shiny` section's table (`SHINY_TABLE`) is every roll that can make a
Pokémon shiny, each read from `BALANCE`; `wiki.content.spec.ts` holds it
there. List a way to get a shiny only after finding the code that grants it.

## Tables come from the game

Most tables are built from the registries the game runs on: the type chart,
statuses, traps, abilities, IQ skills, withheld moves, the item catalog,
the rank ladder, the town places, crafting, furniture sets and trade rules.
The few things a registry cannot say are named constants in
`wiki.content.ts` (trap effects, adapted IQ skills, the Explorers of Sky item
comparison and a few English names), and `wiki.content.spec.ts` holds each one
to its source. When a spec there fails because the game changed, fix the
page, not the test.

## Items and Explorers of Sky

An item that works as in Explorers of Sky says so in its row, and its group
links to the Bulbapedia page. Only list an item in `EXPLORERS_SAME` after
checking our effect against that page; the spec pins its current text, so a
later change fails until somebody checks again. An item that works
differently goes in `EXPLORERS_DIFFERENT` with the difference in words.

## Checks that keep it honest

`wiki.content.spec.ts` recomputes the worked damage example from the
calculator and the engine, checks every path the page or this README names,
and checks that every link points at a section, a shipped file or an https
page. `wiki.component.spec.ts` covers the rendered page.

## The rest of the folder

The foot of the page is two tabs, Comments and Patch notes
(`wiki-discussion/`, `wiki-comments/`, `wiki-patch-notes/`), with thumbs up
and down from `wiki-votes/`. Wire shapes and limits come from
`@singularity/pmd-contracts`. Their strings are under `story.wiki.*` in the
language packs. The Journal hides the discussion.
