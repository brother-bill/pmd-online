/**
 * `/wiki/pokemon/` and `/wiki/pokemon/<species>/` (#5123): one page for every
 * species a static page can name, which is every species of a dungeon spawn
 * table, every boss and every story partner. The data is
 * `pages/dungeons/wiki-data.ts`, the same set the dungeon pages are built
 * from, so a dungeon's "found here" list and a species' "where to find it"
 * are one fact read twice.
 *
 * A species page has its dex number, types and portrait, the dungeons and
 * floors it is found on, which dungeon it is the boss of, and how it joins:
 * the engine's own recruit rules (`recruitment.ts` over `PMD_RECRUIT_DATA`),
 * called the way the turn engine calls them. "Moves it learns" is its
 * level-up list (`learnedMoves` in `features/wiki/lib/move-facts.ts`: `levelUpLearnset`, the
 * list of the newest main-series game the species appears in, #6785), then
 * the moves a TM teaches it and its egg moves, each by type (`speciesMoves`,
 * the answer the move pages are built from, doc 101 §8 ticket 10). Every move
 * opens its own page (`moveLink`), and nothing is folded, so each is one
 * click away. Its "Friend Area" is where it lives once recruited and what
 * that home costs (`features/wiki/lib/friend-area-home.ts`, the finder's own
 * words, #6139). Its IQ group is the game's (`features/wiki/lib/iq-groups.ts`)
 * and links to the IQ skills table.
 */
import { itemListNode } from '../../core/head.ts';
import { html, join, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import {
    BOSS_RECRUIT,
    POKEMON_PATH,
    PORTRAIT_PX,
    WIKI_CONTENTS_PATH,
    WIKI_TITLE_SUFFIX,
    bandName,
    fitDescription,
    fitTitle,
    floorName,
    listWords,
    percent,
    portraitUrl,
    speciesPath,
    wikiData,
    type SpeciesFacts,
    type WildRecruit,
} from '../dungeons/wiki-data.ts';
import { categoryPath } from '../items/page.ts';
import { moveLink } from '../moves/page.ts';
import { englishWords } from '../wiki-sections/page.ts';
import { WHERE_POKEMON_LIVE_PATH, howCommon } from '../dungeons/page.ts';

/** The wiki's "Shiny Pokémon" section page. */
export const SHINY_PATH = '/wiki/shiny/';
/** The wiki's "Evolution & evolution items" section page. */
export const EVOLUTION_PATH = '/wiki/evolution/';
import { evolutionLine, type EvolutionLine } from '../../../../src/app/features/wiki/lib/evolution-line.ts';
import { learnedMoves, MOVE_TYPES, speciesMoves, type Learnset, type MoveFacts, type SpeciesMove } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { IQ_GROUP_TEXT, IQ_SKILLS_PAGE_HREF, wikiIqGroup, wikiSpeciesTotal } from '../../../../src/app/features/wiki/lib/iq-groups.ts';
import { friendAreaHome } from '../../../../src/app/features/wiki/lib/friend-area-home.ts';
import {
    FRIEND_AREAS_PAGE_PATH,
    STARTER_HOUSED_NOTE,
    friendAreaPriceText,
} from '../../../../src/app/features/wiki/lib/friend-area-words.ts';

/**
 * The phrases a player searches a species by (owner 2026-11-29): where to
 * recruit it, its moves and, when the game has one, its evolution. The
 * longest that fits the check's title range wins, so a long name keeps the
 * game's name in its title rather than the third phrase.
 */
export function speciesTitle(species: SpeciesFacts, line: EvolutionLine | null = evolutionLine(species.name)): string {
    const name = species.name;
    const evolution = line ? ', evolution' : '';
    return fitTitle([
        `${name} in PMD Online: where to recruit, moves${evolution}`,
        `${name} in PMD Online: recruiting, moves${evolution}`,
        `${name} in PMD Online: recruiting and moves`,
        `${name} in PMD Online`,
    ]);
}

/** `Grass/Poison`, or `Unknown` for a species the dex lacks (none today). */
function typesText(species: SpeciesFacts): string {
    return species.types.length > 0 ? species.types.join('/') : 'Unknown';
}

function dexText(species: SpeciesFacts): string {
    return species.dexNo > 0 ? `No. ${species.dexNo}` : 'Unknown';
}

/** The alt text of a species' portrait. */
export function portraitAlt(species: SpeciesFacts): string {
    return `${species.name} portrait`;
}

function speciesDescription(species: SpeciesFacts): string {
    const head = `${species.name} (${dexText(species)}, ${typesText(species)} type) in PMD Online`;
    const facts: string[] = [];
    const found = species.foundIn;
    if (found.length > 0) {
        facts.push(
            found.length === 1
                ? `found in ${found[0].dungeon.name}`
                : `found in ${found.length} dungeons from ${found[0].dungeon.name}`,
        );
    }
    const boss = species.bossOf[0];
    if (boss) facts.push(`the boss of ${boss.dungeon.name}`);
    if (species.partner) facts.push('a partner you can pick');
    const recruit = species.wild
        ? `wild recruit rate ${percent(species.wild.data.baseRate)}`
        : boss?.recruitable
          ? `recruitable on a revisit at ${percent(BOSS_RECRUIT.base)}`
          : boss
            ? `fought as a group of ${boss.dungeon.boss.count} that never asks to join`
            : null;
    const where = facts.length > 0 ? listWords(facts) : 'not found in any dungeon';
    const notFound = facts.length > 0 && found.length === 0 && !boss ? ', and not found in any dungeon' : '';
    return fitDescription([
        `${head}: ${where}${notFound}${recruit ? `, ${recruit}` : ''}.`,
        `${head}: ${where}${recruit ? `, ${recruit}` : ''}.`,
        `${head}: ${where}.`,
        `${species.name} in PMD Online: ${where}${recruit ? `, ${recruit}` : ''}.`,
    ]);
}

function portrait(species: SpeciesFacts): Html {
    return species.portrait
        ? html`<p><img src="${portraitUrl(species.portrait)}" alt="${portraitAlt(species)}" width="${PORTRAIT_PX}" height="${PORTRAIT_PX}" loading="lazy"></p>
`
        : html`<p>No portrait of ${species.name} yet: the game shows a question mark in its place.</p>
`;
}

function bossOfText(species: SpeciesFacts, site: SiteContext): Html | string {
    if (species.bossOf.length === 0) return 'None';
    return html`${species.bossOf.map((boss, i) => html`${i > 0 ? ', ' : ''}${site.link(boss.dungeon.path, boss.dungeon.name)}`)}`;
}

function whereSection(species: SpeciesFacts, site: SiteContext): Html {
    const found = species.foundIn;
    const body =
        found.length === 0
            ? html`<p>${species.name} does not live on the floors of any dungeon${species.bossOf.length > 0 ? ' and is met only as a boss' : ''}.</p>
`
            : html`<p>${species.name} lives in ${found.length === 1 ? 'one dungeon' : `${found.length} dungeons`}, on the floors below.</p>
<table>
<caption>Dungeons where ${species.name} is found, in quest order</caption>
<thead>
<tr><th scope="col">Dungeon</th><th scope="col">Floors</th><th scope="col">How common</th><th scope="col">Recommended level</th></tr>
</thead>
<tbody>
${found.map(
                  ({ dungeon, bands }) => html`<tr><td>${site.link(dungeon.path, dungeon.name)}</td><td>${bands.map(bandName).join(', ')}</td><td>${howCommon(dungeon.def.id, species.name)}</td><td>${dungeon.recommendedLevel}</td></tr>
`,
              )}</tbody>
</table>
`;
    return html`<section aria-labelledby="where">
<h2 id="where">Where to find it</h2>
${body}<p>Any wild Pokémon can turn up shiny: ${site.link(SHINY_PATH, 'Shiny Pokémon')} has the odds and every way to get one. ${site.link(WHERE_POKEMON_LIVE_PATH, 'Where Pokémon live')} searches every dungeon at once.</p>
</section>
`;
}

function baseRateSource(species: SpeciesFacts, wild: WildRecruit): string {
    if (wild.source === 'table') return 'from the Explorers of Sky recruit table';
    return `estimated from its base stat total of ${wild.bst}${wild.evolved ? ', lowered because it is an evolved form' : ''}`;
}

function wildRecruitText(species: SpeciesFacts, wild: WildRecruit): Html {
    const name = species.name;
    if (wild.data.fixed) {
        return html`<p>A wild ${name} always asks to join when your team leader defeats it.</p>
`;
    }
    if (!wild.data.boostable) {
        return html`<p>When your team leader defeats a wild ${name}, it asks to join ${percent(wild.levels[0].chance)} of the time. That rate is fixed: the leader's level, your team rank and recruit items do not change it.</p>
`;
    }
    const negative = wild.data.baseRate <= 0;
    return html`<p>When your team leader defeats a wild ${name}, it may ask to join. Its base rate is ${percent(wild.data.baseRate)}, ${baseRateSource(species, wild)}, and the leader's level adds to it.${negative ? ' A base rate this low means it joins only once those bonuses lift the total above zero.' : ''}</p>
<table>
<caption>Chance a wild ${name} asks to join, by the leader's level, with no other bonus</caption>
<thead>
<tr><th scope="col">Leader level</th><th scope="col">Chance</th></tr>
</thead>
<tbody>
${wild.levels.map(band => html`<tr><td>${band.from === band.to ? band.from : `${band.from}–${band.to}`}</td><td>${percent(band.chance)}</td></tr>
`)}</tbody>
</table>
<p>Your team rank, a Friend Bow on the leader, recruit items and the Fast Friend IQ skill add to the chance.</p>
`;
}

function recruitSection(species: SpeciesFacts, site: SiteContext): Html {
    const parts: Html[] = [];
    if (species.wild) parts.push(wildRecruitText(species, species.wild));
    for (const boss of species.bossOf) {
        const dungeon = site.link(boss.dungeon.path, boss.dungeon.name);
        parts.push(
            boss.recruitable
                ? html`<p>As the boss of ${dungeon}, ${species.name} can join too: once you have cleared the dungeon, beating it there again gives a ${percent(BOSS_RECRUIT.base)} chance that it asks, up to ${percent(BOSS_RECRUIT.cap)} with your team rank and a Friend Bow. It stops asking once it has joined you.</p>
`
                : html`<p>In ${dungeon}, ${species.name} is fought as a group of ${boss.dungeon.boss.count}, and a group of bosses never asks to join.</p>
`,
        );
    }
    if (species.partner) {
        parts.push(html`<p>${species.name} is one of the partners you can pick at the start of the story, after the personality quiz.</p>
`);
    }
    if (!species.wild && species.bossOf.length === 0) {
        parts.push(html`<p>No dungeon has a wild ${species.name}, so it cannot be recruited on an expedition.</p>
`);
    }
    if (species.wild) {
        parts.push(html`<p>A Pokémon joins only when your roster has room, and never in the pit, the dojo or the tutorial.</p>
`);
    }
    return html`<section aria-labelledby="recruit">
<h2 id="recruit">Recruiting</h2>
${parts}</section>
`;
}

/** What a learnset row says for a level: 0 is the move learned on evolving. */
export function learnLevelText(level: number): string {
    return level === 0 ? EVOLVING_LEVEL : String(level);
}

/** The level cell of a move learned on evolving. */
export const EVOLVING_LEVEL = 'On evolving';

/** What that cell means, under a table that has one. */
export const EVOLVING_NOTE = `${EVOLVING_LEVEL}: the mainline games teach the move as the Pokémon evolves. The game never teaches it on a level-up, but a Pokémon can start with it, and the move relearner offers it.`;

/** The "In the game" cell of a learnset row. */
export const LEARNED = 'Learned';
export const SKIPPED = 'Skipped: the game withholds this move';

function learnsetSource(species: SpeciesFacts): Html {
    return html`<p>${species.name} learns these moves as it levels up, from the level-up list of the newest main-series game it appears in. A move the game withholds is skipped when its level comes.</p>
`;
}

/** Moves by type, in the types' usual order: a TM list runs to 265 moves, and a row a move would bury the page. */
function movesByType(caption: string, moves: readonly MoveFacts[], site: SiteContext): Html {
    const rows = MOVE_TYPES.map(type => ({ type, ofType: moves.filter(move => move.type === type) })).filter(({ ofType }) => ofType.length > 0);
    return html`<table>
<caption>${caption}</caption>
<thead>
<tr><th scope="col">Type</th><th scope="col">Moves</th></tr>
</thead>
<tbody>
${rows.map(({ type, ofType }) => html`<tr><th scope="row">${type}</th><td>${join(ofType.map(move => moveLink(move, site)), ', ')}</td></tr>
`)}</tbody>
</table>
`;
}

function tmMovesPart(species: SpeciesFacts, moves: readonly SpeciesMove[], site: SiteContext): Html {
    const taught = byName(moves.filter(entry => entry.tm));
    return html`<h3 id="tm-moves">Moves from a TM</h3>
${taught.length === 0
        ? html`<p>No TM works on ${species.name}.</p>
`
        : html`<p>${species.name} can learn ${taught.length === 1 ? '1 move' : `${taught.length} moves`} from a TM. The ${site.link(categoryPath('tm'), 'TMs')} page lists every TM.</p>
${movesByType(`Moves a TM teaches ${species.name}, by type`, taught, site)}`}`;
}

function eggMovesPart(species: SpeciesFacts, moves: readonly SpeciesMove[], site: SiteContext): Html {
    const bred = byName(moves.filter(entry => entry.egg));
    return html`<h3 id="egg-moves">Egg moves</h3>
${bred.length === 0
        ? html`<p>${species.name} has no egg moves.</p>
`
        : html`<p>${species.name} has ${bred.length === 1 ? '1 egg move' : `${bred.length} egg moves`}. Only the first Pokémon of a line can hatch, and it does not hatch with every egg move on its list. Electivire, on the Guild Grounds, can teach them all to the whole line.</p>
${movesByType(`Egg moves of ${species.name}, by type`, bred, site)}`}`;
}

function byName(entries: readonly SpeciesMove[]): MoveFacts[] {
    return entries.map(entry => entry.move).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

function movesSection(species: SpeciesFacts, learnset: Learnset, moves: readonly SpeciesMove[], site: SiteContext): Html {
    const rows = learnset.moves;
    const evolving = rows.some(entry => entry.level === 0);
    const body =
        rows.length === 0
            ? html`<p>${species.name} learns no moves by level.</p>
`
            : html`${learnsetSource(species)}<table>
<caption>Moves ${species.name} learns by level</caption>
<thead>
<tr><th scope="col">Level</th><th scope="col">Move</th><th scope="col">Type</th><th scope="col">Category</th><th scope="col">In the game</th></tr>
</thead>
<tbody>
${rows.map(
                  ({ level, move }) => html`<tr><td>${learnLevelText(level)}</td><td>${moveLink(move, site)}</td><td>${move.type}</td><td>${move.category}</td><td>${move.implemented ? LEARNED : SKIPPED}</td></tr>
`,
              )}</tbody>
</table>
${evolving && html`<p>${EVOLVING_NOTE}</p>
`}`;
    return html`<section aria-labelledby="moves">
<h2 id="moves">Moves it learns</h2>
${body}${tmMovesPart(species, moves, site)}${eggMovesPart(species, moves, site)}</section>
`;
}

/** The family, root first, each linked to its page when it has one, and every step's condition. */
function evolutionSection(species: SpeciesFacts, line: EvolutionLine | null, site: SiteContext): Html {
    const name = (member: string): Html | string =>
        member === species.name ? html`<strong>${member}</strong>` : site.link(speciesPath(member), member);
    const body = line
        ? html`<p>The ${line.root} family has ${line.members.length} members. Pokémon evolve at the Luminous Spring in town, never inside a dungeon.</p>
<ul>
${line.steps.map(step => html`<li>${name(step.from)} evolves into ${name(step.to)} ${step.condition}.</li>
`)}</ul>
<p>${site.link(EVOLUTION_PATH, 'What each kind of evolution needs, and where to find evolution items and the Luminous Ribbon')}</p>
`
        : html`<p>${species.name} does not evolve in PMD Online, and no Pokémon evolves into it.</p>
`;
    return html`<section aria-labelledby="evolution">
<h2 id="evolution">Evolution</h2>
${body}</section>
`;
}

/** Its Friend Area, linked to the Friend Areas page, and the price; a starter's note where the page calls it one. */
export function friendAreaCell(species: SpeciesFacts, site: SiteContext): Html {
    const home = friendAreaHome(species.name);
    return html`${site.link(FRIEND_AREAS_PAGE_PATH, home.name)}, ${friendAreaPriceText(home)}.${species.partner ? ` ${STARTER_HOUSED_NOTE}` : ''}`;
}

/** Its base stats added up, once the last IQ skills are in the game. */
function speciesTotalRow(species: SpeciesFacts): Html | '' {
    const total = wikiSpeciesTotal(species.name);
    return total === null ? '' : html`<tr><th scope="row">${englishWords(IQ_GROUP_TEXT.speciesTotal)}</th><td>${total}</td></tr>
`;
}

function speciesBody(species: SpeciesFacts, learnset: Learnset, moves: readonly SpeciesMove[], line: EvolutionLine | null) {
    return (site: SiteContext): Html => html`<p class="site-lede">${species.name} in PMD Online, a free Pokémon Mystery Dungeon fan game you play in the browser.</p>
${portrait(species)}<table>
<caption>${species.name} at a glance</caption>
<tbody>
<tr><th scope="row">National Dex</th><td>${dexText(species)}</td></tr>
<tr><th scope="row">${species.types.length > 1 ? 'Types' : 'Type'}</th><td>${typesText(species)}</td></tr>
<tr><th scope="row">Found in</th><td>${species.foundIn.length === 1 ? '1 dungeon' : `${species.foundIn.length} dungeons`}</td></tr>
<tr><th scope="row">Boss of</th><td>${bossOfText(species, site)}</td></tr>
<tr><th scope="row">Story partner</th><td>${species.partner ? 'Yes' : 'No'}</td></tr>
<tr><th scope="row">Friend Area</th><td>${friendAreaCell(species, site)}</td></tr>
<tr><th scope="row">${englishWords(IQ_GROUP_TEXT.label)}</th><td>${wikiIqGroup(species.name)}. ${site.link(IQ_SKILLS_PAGE_HREF, englishWords(IQ_GROUP_TEXT.skills))}</td></tr>
${speciesTotalRow(species)}</tbody>
</table>
${whereSection(species, site)}${recruitSection(species, site)}${evolutionSection(species, line, site)}${movesSection(species, learnset, moves, site)}<p>${site.link(POKEMON_PATH, 'Every Pokémon in the wiki')}</p>
`;
}

/** The hub row's "where": the first dungeon and how many more, or what else it is. */
function hubWhere(species: SpeciesFacts, site: SiteContext): Html | string {
    const first = species.foundIn[0];
    if (first) {
        const more = species.foundIn.length - 1;
        return html`${site.link(first.dungeon.path, first.dungeon.name)} (${floorName(first.bands[0][0])})${more > 0 ? ` and ${more} more` : ''}`;
    }
    if (species.bossOf.length > 0) return 'Boss only';
    return 'Story partner only';
}

function hubBody(species: readonly SpeciesFacts[]) {
    return (site: SiteContext): Html => html`<p class="site-lede">Every Pokémon you can meet in PMD Online: the ${species.length} species found in its dungeons, met as a boss or picked as a partner, by National Dex number.</p>
<table>
<caption>Pokémon by National Dex number</caption>
<thead>
<tr><th scope="col">No.</th><th scope="col">Pokémon</th><th scope="col">Type</th><th scope="col">First found in</th><th scope="col">Boss of</th></tr>
</thead>
<tbody>
${species.map(
        entry => html`<tr><td>${entry.dexNo}</td><td>${site.link(entry.path, entry.name)}</td><td>${typesText(entry)}</td><td>${hubWhere(entry, site)}</td><td>${bossOfText(entry, site)}</td></tr>
`,
    )}</tbody>
</table>
`;
}

export async function pages(): Promise<SitePage[]> {
    const { species } = wikiData();
    const learnsets = await Promise.all(species.map(entry => learnedMoves(entry.name)));
    const moves = await Promise.all(species.map(entry => speciesMoves(entry.name)));
    const lines = species.map(entry => evolutionLine(entry.name));
    const hub: SitePage = {
        path: POKEMON_PATH,
        title: `Pokémon – where to find them${WIKI_TITLE_SUFFIX}`,
        description: `All ${species.length} Pokémon of PMD Online by National Dex number: where each is found, which dungeon it guards as boss and how it joins your team.`,
        h1: 'Pokémon',
        parent: WIKI_CONTENTS_PATH,
        hub: { label: 'Pokémon' },
        body: hubBody(species),
        jsonLd: site => [
            itemListNode(
                'PMD Online Pokémon',
                species.map(entry => ({ name: entry.name, url: site.url(entry.path) })),
            ),
        ],
    };
    return [
        hub,
        ...species.map(
            (entry, i): SitePage => ({
                path: entry.path,
                title: speciesTitle(entry, lines[i]),
                description: speciesDescription(entry),
                h1: entry.name,
                parent: POKEMON_PATH,
                body: speciesBody(entry, learnsets[i], moves[i], lines[i]),
            }),
        ),
    ];
}
