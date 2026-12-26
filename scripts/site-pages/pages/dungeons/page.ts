/**
 * `/wiki/dungeons/` and `/wiki/dungeons/<id>/` (#5123): the main quest's
 * dungeons, one page each, written from `DUNGEON_REGISTRY` and the generated
 * spawn tables (`wiki-data.ts`, which `pages/pokemon/` reads too).
 *
 * A dungeon page has its facts (floors, recommended level, rank band,
 * weather), its boss and the Pokémon found on its floors, each linked to its
 * page under `/wiki/pokemon/` with how common it is there (the wiki
 * finder's index, `liveSpawnIndex`: the dungeon gate's tier and share), and
 * how its floors are generated (the band of `floorGenerationProfile` its
 * dungeon level falls in, `features/wiki/lib/floor-generation.ts`), what
 * its floors lay (its loot pool, signature items and lookalikes with the
 * chance of each per floor item, `features/wiki/lib/floor-loot.ts`, linked
 * to the wiki's "Loot on dungeon floors" page), and the dungeons before and
 * after it.
 */
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { liveSpawnIndex } from '../../../../src/app/features/wiki/spawn-finder/spawn-finder-data.ts';
import { TIER_WORDS, percentText } from '../../../../src/app/features/wiki/lib/spawn-words.ts';
import {
    DUNGEON_FLOOR_ROWS,
    FLOOR_GENERATION_SECTION_ID,
    FLOOR_GENERATION_TEXT,
    dungeonNameText,
    dungeonFloorCell,
    floorGenerationBandFor,
    hasOwnMonsterHouseChances,
} from '../../../../src/app/features/wiki/lib/floor-generation.ts';
import {
    dungeonFloorLoot,
    floorTileOdds,
    hasOwnSignatures,
    type DungeonFloorLoot,
    type FloorTileSource,
} from '../../../../src/app/features/wiki/lib/floor-loot.ts';
import {
    FLOOR_LOOT_SECTION_ID,
    LOOT_BAND_NAMES,
    LOOT_THEME_NAMES,
    floorRangeName,
    lootChance,
    lootItemName,
} from '../../../../src/app/features/wiki/wiki-floor-loot.content.ts';
import { dungeonLevel } from '../../../../src/app/shared/config/dungeon-registry.ts';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID, isLookalike } from '../../../../src/app/shared/config/item-registry.ts';
import { PAGE_CATEGORIES, categoryPath, type PageCategory } from '../items/page.ts';
import { englishWords, renderArt, renderLines, sectionPath } from '../wiki-sections/page.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import {
    BOSS_RECRUIT,
    DUNGEONS_PATH,
    WIKI_CONTENTS_PATH,
    WIKI_TITLE_SUFFIX,
    bandName,
    bossLabel,
    fitDescription,
    fitTitle,
    floorName,
    listWords,
    percent,
    speciesPath,
    wikiData,
    type DungeonFacts,
} from './wiki-data.ts';

/** What a player looks a dungeon up for (owner 2026-11-29): its floors, its Pokémon and its boss. */
export function dungeonTitle(dungeon: DungeonFacts): string {
    const name = dungeon.name;
    return fitTitle([
        `${name}: floors, Pokémon, boss${WIKI_TITLE_SUFFIX}`,
        `${name}: floors, Pokémon, boss | PMD Online`,
        `${name} in PMD Online: floors and boss`,
        `${name} in PMD Online`,
    ]);
}

/** `3 + boss floor`, as the set-out dialog says it. */
function floorsText(dungeon: DungeonFacts): string {
    return `${dungeon.floors} + boss floor (${floorName(dungeon.bossFloor)})`;
}

function weatherText(dungeon: DungeonFacts): string {
    return dungeon.weather.length > 0 ? listWords(dungeon.weather) : 'Clear skies only';
}

function dungeonDescription(dungeon: DungeonFacts, total: number): string {
    const head = `${dungeon.name} is dungeon ${dungeon.def.index} of ${total} in PMD Online`;
    const floors = `${dungeon.floors} floors and a boss floor`;
    const level = `recommended level ${dungeon.recommendedLevel}`;
    const wild = `${dungeon.spawns.length} wild Pokémon`;
    const boss = `${bossLabel(dungeon.boss)} as the boss`;
    return fitDescription([
        `${head}: ${floors}, ${level}, ${dungeon.rank} rank, ${wild} and ${boss}.`,
        `${head}: ${floors}, ${level}, ${wild} and ${boss}.`,
        `${head}: ${floors}, ${level} and ${boss}.`,
    ]);
}

function bossSection(dungeon: DungeonFacts, site: SiteContext): Html {
    const boss = dungeon.boss;
    const count = boss.count ?? 1;
    const name = site.link(speciesPath(boss.species), boss.species);
    const fight =
        count > 1
            ? html`<p>${count} ${name} wait on ${floorName(dungeon.bossFloor)}, the boss floor, and the team fights them all at once.</p>`
            : html`<p>${name} waits on ${floorName(dungeon.bossFloor)}, the boss floor.</p>`;
    const recruit =
        count > 1
            ? html`<p>A group of bosses never asks to join.</p>`
            : html`<p>Once you have cleared ${dungeon.name}, beating ${boss.species} there again gives a ${percent(BOSS_RECRUIT.base)} chance that it asks to join your team, up to ${percent(BOSS_RECRUIT.cap)} with your team rank and a Friend Bow on the leader. It stops asking once it has joined you.</p>`;
    return html`<section aria-labelledby="boss">
<h2 id="boss">Boss</h2>
${fight}
${recruit}
</section>
`;
}

/** The wiki's "Where Pokémon live" section page. */
export const WHERE_POKEMON_LIVE_PATH = '/wiki/where-pokemon-live/';

/** `Common, 7.7%`: the finder's words for one species in one dungeon. */
export function howCommon(dungeonId: string, species: string): string {
    const row = liveSpawnIndex(DUNGEON_SPAWN_TABLES).dungeonById.get(dungeonId)?.rows.find(r => r.species === species);
    return row ? `${TIER_WORDS[row.tier]}, ${percentText(row.share)}` : 'Does not appear';
}

function spawnSection(dungeon: DungeonFacts, site: SiteContext): Html {
    return html`<section aria-labelledby="wild">
<h2 id="wild">Pokémon found here</h2>
<p>${dungeon.spawns.length} species live on the floors of ${dungeon.name}. Some appear on every floor, others only on a band of floors. Defeat one with your team leader and it may ask to join; each Pokémon's page has its recruit rate.</p>
<table>
<caption>Wild Pokémon in ${dungeon.name}, by the floor they first appear on</caption>
<thead>
<tr><th scope="col">Pokémon</th><th scope="col">Floors</th><th scope="col">How common</th></tr>
</thead>
<tbody>
${dungeon.spawns.map(
        spawn => html`<tr><td>${site.link(speciesPath(spawn.species), spawn.species)}</td><td>${spawn.bands.map(bandName).join(', ')}</td><td>${howCommon(dungeon.def.id, spawn.species)}</td></tr>
`,
    )}</tbody>
</table>
<p>How common is the Pokémon's share of the spawns on a floor, averaged over the dungeon's floors, in the dungeon gate's words. ${site.link(WHERE_POKEMON_LIVE_PATH, 'Where Pokémon live')} lists every dungeon this way.</p>
</section>
`;
}

/**
 * How the dungeon's floors are built: the settings of the band its dungeon
 * level falls in, the rows the wiki's "How floors are generated" table has,
 * which the section links to, with the dungeon's own Monster House chances
 * floor by floor (`dungeonFloorCell`).
 */
export function floorGenerationSection(dungeon: DungeonFacts, site: SiteContext): Html {
    const dl = dungeonLevel(dungeon.def.index);
    const band = floorGenerationBandFor(dl);
    const name = dungeonNameText(dungeon.def);
    const copy = FLOOR_GENERATION_TEXT;
    return html`<section aria-labelledby="floor-generation">
<h2 id="floor-generation">${englishWords(copy.dungeonHeading)}</h2>
<p>${englishWords(copy.dungeonIntro(name, dl, band))}${hasOwnMonsterHouseChances(dungeon.def) ? ` ${englishWords(copy.dungeonHouses)}` : ''}</p>
<table>
<caption>${englishWords(copy.dungeonCaption(name, dl))}</caption>
<tbody>
${DUNGEON_FLOOR_ROWS.map(row => html`<tr><th scope="row">${englishWords(row.label)}</th><td>${renderLines(dungeonFloorCell(row, dungeon.def, band))}</td></tr>
`)}</tbody>
</table>
<p>${site.link(sectionPath(FLOOR_GENERATION_SECTION_ID), englishWords(copy.pageLink))}</p>
</section>
`;
}

/** One row of a dungeon's loot table: an item and its chance on each run of floors. */
export interface FloorLootRow {
    itemId: string;
    /** What it is, in words: a Poké pile, treasure, a lookalike, a signature item or a pool item. */
    kind: string;
    /** Per run of floors (`DungeonFloorLoot.ranges`), in order; 0 where that run lays none. */
    odds: number[];
}

const SOURCE_KIND: Readonly<Record<FloorTileSource, string>> = {
    money: 'Poké',
    treasure: 'Treasure',
    lookalike: 'Lookalike',
    pool: 'Pool',
};

/** The words for a signature item's kind. */
export const SIGNATURE_KIND = 'Signature item';

/**
 * Every thing a floor of the dungeon can lay, most common first (by its
 * best run of floors, then name), with its chance per floor item on each
 * run (`floorTileOdds`, the floor builder's own draw).
 */
export function floorLootRows(loot: DungeonFloorLoot): FloorLootRow[] {
    const rows = new Map<string, FloorLootRow>();
    loot.ranges.forEach((range, i) => {
        for (const tile of floorTileOdds(range.key)) {
            const row = rows.get(tile.itemId) ?? { itemId: tile.itemId, kind: SOURCE_KIND[tile.source], odds: loot.ranges.map(() => 0) };
            row.odds[i] = tile.odds;
            if (tile.source === 'pool' && range.signatures.includes(tile.itemId)) row.kind = SIGNATURE_KIND;
            rows.set(tile.itemId, row);
        }
    });
    const best = (row: FloorLootRow): number => Math.max(...row.odds);
    return [...rows.values()].sort(
        (a, b) => best(b) - best(a) || lootItemName(a.itemId).localeCompare(lootItemName(b.itemId), 'en'),
    );
}

/** An item's row on its category's page (`/wiki/items/<category>/#<id>`), or null for none (Poké, a lookalike). */
export function itemPagePath(itemId: string): string | null {
    const def = ITEM_REGISTRY[itemId];
    if (!def || itemId === POKE_MONEY_ITEM_ID || isLookalike(def) || !PAGE_CATEGORIES.includes(def.category as PageCategory)) return null;
    return `${categoryPath(def.category as PageCategory)}#${itemId}`;
}

/** The wiki's "Loot on dungeon floors" page. */
export const FLOOR_LOOT_PATH = sectionPath(FLOOR_LOOT_SECTION_ID);

/**
 * What the dungeon's floors lay: its theme × band pool, the floors its
 * signature items and lookalikes change it on, and the chance of each thing
 * per floor item, one column per run of floors.
 */
export function floorLootSection(dungeon: DungeonFacts, site: SiteContext): Html {
    const loot = dungeonFloorLoot(dungeon.def);
    const rows = floorLootRows(loot);
    const firstTag = dungeon.def.themeTags[0];
    const signatures = [...new Set(loot.ranges.flatMap(range => range.signatures))];
    const lookalikes = [...new Set(loot.ranges.flatMap(range => range.lookalikes.map(row => row.itemId)))];
    const split = loot.ranges.length > 1;
    const pool = `${LOOT_THEME_NAMES[loot.theme]} pool of the ${LOOT_BAND_NAMES[loot.band]} band`;
    const why = firstTag
        ? `its first landscape is ${firstTag} and its dungeon level is ${loot.dungeonLevel}`
        : `it has no landscape and its dungeon level is ${loot.dungeonLevel}`;
    return html`<section aria-labelledby="floor-items">
<h2 id="floor-items">Items on the floors</h2>
<p>${dungeon.name} draws its floor items from the ${pool}: ${why}.${
        signatures.length > 0 && (hasOwnSignatures(dungeon.def.id)
            ? ` Its signature items, ${listWords(signatures.map(lootItemName))}, are more common here.`
            : ` It is named after an Explorers of Sky dungeon, so its signature items, ${listWords(signatures.map(lootItemName))}, are more common here.`)
    }${lookalikes.length > 0 && ` Lookalike items lie on its floors too: ${listWords(lookalikes.map(lootItemName))}.`}${
        split && ' The chances change partway down, so each run of floors has its own column.'
    }</p>
<table>
<caption>What one item on a floor of ${dungeon.name} turns out to be, per floor item</caption>
<thead>
<tr><th scope="col">Item</th><th scope="col">Kind</th>${
        split
            ? loot.ranges.map(range => html`<th scope="col">${floorRangeName(range.from, range.to)}</th>`)
            : html`<th scope="col">Chance per floor item</th>`
    }</tr>
</thead>
<tbody>
${rows.map(row => {
        const path = itemPagePath(row.itemId);
        const name = lootItemName(row.itemId);
        return html`<tr><th scope="row">${renderArt({ kind: 'item', itemId: row.itemId })} ${path ? site.link(path, name) : name}</th><td>${row.kind}</td>${row.odds.map(odds => html`<td>${lootChance(odds)}</td>`)}</tr>
`;
    })}</tbody>
</table>
<p>A pile of Poké and the treasure are as likely in every dungeon, and so is what lies buried in the walls. ${site.link(FLOOR_LOOT_PATH, 'Loot on dungeon floors')} explains how a dungeon's pool is chosen, and lists every pool and what a buried item can be.</p>
</section>
`;
}

function orderNav(dungeon: DungeonFacts, site: SiteContext): Html {
    const { previous, next } = dungeon;
    return html`<nav aria-label="Dungeon order">
<ul>
${previous && html`<li>Previous dungeon: ${site.link(previous.path, previous.name)}</li>
`}${next && html`<li>Next dungeon: ${site.link(next.path, next.name)}</li>
`}<li>${site.link(DUNGEONS_PATH, 'Every dungeon in order')}</li>
</ul>
</nav>
`;
}

function dungeonBody(dungeon: DungeonFacts, total: number) {
    return (site: SiteContext): Html => html`<p class="site-lede">${dungeon.name} is dungeon ${dungeon.def.index} of the ${total} on the main quest of PMD Online, a free Pokémon Mystery Dungeon fan game you play in the browser.</p>
<table>
<caption>${dungeon.name} at a glance</caption>
<tbody>
<tr><th scope="row">Quest order</th><td>${dungeon.def.index} of ${total}</td></tr>
<tr><th scope="row">Floors</th><td>${floorsText(dungeon)}</td></tr>
<tr><th scope="row">Recommended level</th><td>${dungeon.recommendedLevel}</td></tr>
<tr><th scope="row">Rank</th><td>${dungeon.rank}</td></tr>
<tr><th scope="row">Weather</th><td>${weatherText(dungeon)}</td></tr>
<tr><th scope="row">Boss</th><td>${site.link(speciesPath(dungeon.boss.species), bossLabel(dungeon.boss))}</td></tr>
</tbody>
</table>
${bossSection(dungeon, site)}${spawnSection(dungeon, site)}${floorGenerationSection(dungeon, site)}${floorLootSection(dungeon, site)}${orderNav(dungeon, site)}`;
}

function hubBody(dungeons: readonly DungeonFacts[]) {
    return (site: SiteContext): Html => html`<p class="site-lede">The ${dungeons.length} dungeons of the PMD Online main quest, in the order they open. Each one ends on a boss floor, and clearing it opens the next.</p>
<table>
<caption>Main-quest dungeons in order</caption>
<thead>
<tr><th scope="col">No.</th><th scope="col">Dungeon</th><th scope="col">Floors</th><th scope="col">Recommended level</th><th scope="col">Rank</th><th scope="col">Boss</th></tr>
</thead>
<tbody>
${dungeons.map(
        dungeon => html`<tr><td>${dungeon.def.index}</td><td>${site.link(dungeon.path, dungeon.name)}</td><td>${dungeon.floors} + boss</td><td>${dungeon.recommendedLevel}</td><td>${dungeon.rank}</td><td>${site.link(speciesPath(dungeon.boss.species), bossLabel(dungeon.boss))}</td></tr>
`,
    )}</tbody>
</table>
`;
}

export function pages(): SitePage[] {
    const { dungeons } = wikiData();
    const total = dungeons.length;
    const hub: SitePage = {
        path: DUNGEONS_PATH,
        title: `Dungeons – main quest${WIKI_TITLE_SUFFIX}`,
        description: `All ${total} main-quest dungeons of PMD Online in order, with their floors, recommended level, rank and boss, from ${dungeons[0].name} onward.`,
        h1: 'Dungeons',
        parent: WIKI_CONTENTS_PATH,
        hub: { label: 'Dungeons' },
        body: hubBody(dungeons),
        jsonLd: site => [
            itemListNode(
                'PMD Online main-quest dungeons',
                dungeons.map(dungeon => ({ name: dungeon.name, url: site.url(dungeon.path) })),
            ),
        ],
    };
    return [
        hub,
        ...dungeons.map(
            (dungeon): SitePage => ({
                path: dungeon.path,
                title: dungeonTitle(dungeon),
                description: dungeonDescription(dungeon, total),
                h1: dungeon.name,
                parent: DUNGEONS_PATH,
                body: dungeonBody(dungeon, total),
            }),
        ),
    ];
}
