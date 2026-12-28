/**
 * `/wiki/move/<name>/` (doc 101 §4 and §8, ticket 8): a page for each move a
 * Pokémon learns here, 758 of them. The other 134 (Max Moves, Z-Moves, the
 * withheld moves and a few nobody learns) stay a row on their type's page and
 * in the list on `/wiki/moves/`, which says why.
 *
 * Which moves those are is `moveLearners` over every form in the data, not a
 * list here: teach a move to somebody and its page appears. Who a page NAMES
 * is the Pokémon the game's own wiki lists ("Where Pokémon live",
 * `liveSpawnIndex`), so it does not repeat each Mega and Gigantamax form. For
 * the few moves only another form learns (Kyurem-Black's Freeze Shock) it
 * names those forms and says so.
 *
 * A page has the move's own line, its facts in the words of its row on the
 * type page (`features/wiki/lib/move-facts.ts`), what its range covers, how
 * it differs from Mystery Dungeon (`mystery-dungeon.ts`), and every way to get
 * it: by level, by TM, from Electivire or as an egg move. A long list is
 * folded: one TM works on nearly every Pokémon. The last line has Discuss, to
 * the move's Discord post, the same one its row on the type page opens; it
 * stands there, past the start of the page the search keeps (`EXCERPT_CHARS`),
 * so a search for "discuss" does not list every move.
 */
import { calculableMoves } from '../../../../src/app/features/wiki/damage-calculator/damage-calculator.ts';
import { CALCULATOR_SECTION_ID } from '../../../../src/app/features/wiki/damage-calculator/calculator-link.ts';
import {
    moveFacts,
    moveLearners,
    NO_DESCRIPTION,
    RANGE_MEANINGS,
    RULE_POWER,
    type MoveFacts,
    type MoveLearner,
} from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { liveSpawnIndex } from '../../../../src/app/features/wiki/spawn-finder/spawn-finder-data.ts';
import { materialBundle } from '../../../../src/app/features/wiki/wiki-shops.content.ts';
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { tmTutorCost } from '../../../../src/app/features/town/lib/tm-tutor.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { getItemDef, tmItemId } from '../../../../src/app/shared/config/item-registry.ts';
import { RANK_TIERS } from '../../../../src/app/shared/config/rank.config.ts';
import { pmdGenerations } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-adapter.ts';
import { bulbapediaUrl } from '../../../audit-move-mechanics.ts';
import { discussButton, discussForm } from '../../core/discuss-button.ts';
import { html, join, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import { fitDescription, fitTitle, speciesPath } from '../dungeons/wiki-data.ts';
import { WHERE_POKEMON_LIVE_PATH } from '../dungeons/page.ts';
import { categoryPath } from '../items/page.ts';
import { movePath, PARENT_PATH, rangeLabel, typePath } from '../moves/page.ts';
import { EVOLVING_NOTE, learnLevelText } from '../pokemon/page.ts';
import { mysteryDungeonText } from './mystery-dungeon.ts';

/** The most Pokémon a list shows unfolded. */
export const SHOWN_LEARNERS = 30;

/** A move with a page: its facts and who learns it. */
export interface LearnedMovePage {
    move: MoveFacts;
    /** Who learns it, by name. */
    learners: readonly MoveLearner[];
    /** True when no Pokémon the game's wiki lists learns it, so `learners` are the other forms that do. */
    formsOnly: boolean;
}

let cached: Promise<readonly LearnedMovePage[]> | undefined;

/** Every move somebody learns, by name, read once per process. */
export function learnedMovePages(): Promise<readonly LearnedMovePage[]> {
    cached ??= (async () => {
        const listed = new Set(liveSpawnIndex(DUNGEON_SPAWN_TABLES).species.map(species => species.name));
        const everyForm = new Set([...listed, ...[...pmdGenerations.get(9).species].map(species => species.name)]);
        const learners = await moveLearners([...everyForm].sort((a, b) => a.localeCompare(b, 'en')));
        return moveFacts().flatMap((move): LearnedMovePage[] => {
            const all = learners.get(move.id);
            if (!all) return [];
            const known = all.filter(learner => listed.has(learner.species));
            return [{ move, learners: known.length > 0 ? known : all, formsOnly: known.length === 0 }];
        });
    })();
    return cached;
}

// ─── Words ───

function count(n: number): string {
    return n === 0 ? 'no Pokémon' : `${n.toLocaleString('en-US')} Pokémon`;
}

/** What a power word means, for a move with no number of its own. */
const POWER_MEANINGS: Readonly<Record<string, string>> = {
    [RULE_POWER.other]: 'the damage follows a rule of its own',
    [RULE_POWER.fixed]: 'it deals a set amount of damage',
    [RULE_POWER.ohko]: 'it knocks the target out when it hits',
};

export function moveTitle(move: MoveFacts): string {
    const name = `${move.name} in PMD Online`;
    return fitTitle([
        `${name}: ${move.category === 'Status' ? 'what it does' : 'power, range'}, who learns it`,
        `${name}: who learns it`,
        name,
    ]);
}

export function moveDescription(move: MoveFacts): string {
    const head = `${move.name}, ${/^[AEIOU]/.test(move.type) ? 'an' : 'a'} ${move.type} move in PMD Online`;
    const power = move.category === 'Status' ? 'status' : /^\d/.test(move.power) ? `${move.category.toLowerCase()}, power ${move.power}` : move.category.toLowerCase();
    const accuracy = move.accuracy.endsWith('%') ? `${move.accuracy} accuracy` : move.accuracy.toLowerCase();
    return fitDescription([
        `${head}: ${power}, ${accuracy}, ${move.pp} PP. What it does, its range, and every Pokémon that learns it by level, TM or egg.`,
        `${head}: ${power}, ${accuracy}, ${move.pp} PP. What it does, its range and who learns it.`,
    ]);
}

// ─── Who learns it ───

function names(learners: readonly MoveLearner[], site: SiteContext): Html {
    return join(learners.map(({ species }) => site.link(speciesPath(species), species)), ', ');
}

interface LevelRow {
    level: number;
    learners: MoveLearner[];
}

/** The learners by level, lowest first; one that learns the move at two levels is in both rows. */
export function levelRows(learners: readonly MoveLearner[]): LevelRow[] {
    const rows = new Map<number, MoveLearner[]>();
    for (const learner of learners) {
        for (const level of new Set(learner.levels)) rows.set(level, [...(rows.get(level) ?? []), learner]);
    }
    return [...rows].sort(([a], [b]) => a - b).map(([level, list]) => ({ level, learners: list }));
}

/** The rows a page shows, lowest level first, and the ones it folds away: all shown when they are few. */
export function splitRows(rows: readonly LevelRow[]): { shown: readonly LevelRow[]; folded: readonly LevelRow[] } {
    let names = 0;
    const fits = rows.findIndex(row => (names += row.learners.length) > SHOWN_LEARNERS);
    return fits < 0 ? { shown: rows, folded: [] } : { shown: rows.slice(0, fits), folded: rows.slice(fits) };
}

function levelTable(caption: string, rows: readonly LevelRow[], site: SiteContext): Html {
    return html`<table>
<caption>${caption}</caption>
<thead><tr><th scope="col">Level</th><th scope="col">Pokémon</th></tr></thead>
<tbody>
${rows.map(row => html`<tr><th scope="row">${learnLevelText(row.level)}</th><td>${names(row.learners, site)}</td></tr>
`)}</tbody>
</table>
`;
}

function levelLists(move: MoveFacts, learners: readonly MoveLearner[], site: SiteContext): Html | null {
    const rows = levelRows(learners);
    if (rows.length === 0) return null;
    const { shown, folded } = splitRows(rows);
    const caption = `Pokémon that learn ${move.name} by level`;
    const seen = new Set(shown.flatMap(row => row.learners));
    const more = new Set(folded.flatMap(row => row.learners).filter(learner => !seen.has(learner))).size;
    const summary = shown.length === 0 ? `The ${count(more)} that learn it by level` : `The other ${more}, at higher levels`;
    return html`${shown.length > 0 && levelTable(caption, shown, site)}${folded.length > 0 && html`<details>
<summary>${summary}</summary>
${levelTable(shown.length > 0 ? `${caption}: higher levels` : caption, folded, site)}</details>
`}${rows[0].level === 0 && html`<p>${EVOLVING_NOTE}</p>
`}`;
}

/** A list of names under its own heading line, folded when it is long. */
function nameList(summary: string, learners: readonly MoveLearner[], site: SiteContext): Html | null {
    if (learners.length === 0) return null;
    return html`<details${learners.length <= SHOWN_LEARNERS ? html` open` : ''}>
<summary>${summary}</summary>
<p>${names(learners, site)}</p>
</details>
`;
}

/** What Electivire does with the move, one clause for each of his pages that has it. */
function tutorClauses(move: MoveFacts, learners: readonly MoveLearner[]): string[] {
    const on = (page: MoveLearner['tutor'][number]) => learners.some(learner => learner.tutor.includes(page));
    const poke = (price: number) => `${price.toLocaleString('en-US')} Poké`;
    const rank = RANK_TIERS.find(tier => tier.tier === BALANCE.eggMoveRankTier)?.name;
    return [
        ...(on('relearn') ? [`gives it back to a Pokémon that has reached its level, for ${poke(BALANCE.relearnCost)}`] : []),
        ...(on('tm') ? [`teaches it with no TM to any Pokémon the TM works on, for ${materialBundle(tmTutorCost(move.name))}`] : []),
        ...(on('egg') ? [`teaches it as an egg move, for ${poke(BALANCE.eggMoveCost)} (${poke(BALANCE.eggMoveHatchedCost)} for a Pokémon you hatched from an Egg), once your team reaches ${rank} rank`] : []),
    ];
}

function howToGetIt({ move, learners, formsOnly }: LearnedMovePage, site: SiteContext): Html {
    const byLevel = learners.filter(learner => learner.levels.length > 0);
    const byTm = learners.filter(learner => learner.tm);
    const byEgg = learners.filter(learner => learner.egg);
    const disc = byTm.length > 0 ? getItemDef(tmItemId(move.name)) : undefined;
    const tutor = tutorClauses(move, learners);
    return html`<section aria-labelledby="how-to-get-it">
<h2 id="how-to-get-it">How to get it</h2>
${formsOnly && html`<p>No Pokémon listed in ${site.link(WHERE_POKEMON_LIVE_PATH, 'Where Pokémon live')} learns this move. Only the forms named here do.</p>
`}<ul>
<li><strong>By level:</strong> ${count(byLevel.length)}.</li>
<li><strong>TM:</strong> ${disc ? html`${site.link(`${categoryPath('tm')}#${disc.id}`, disc.name)} works on ${count(byTm.length)}` : 'none'}.</li>
<li><strong>Egg move:</strong> ${count(byEgg.length)}.${byEgg.length > 0 && ' Only the first Pokémon of a line can hatch, and it does not hatch with every egg move on its list.'}</li>
${tutor.length > 0 && html`<li><strong>Electivire</strong>, on the Guild Grounds:
<ul>
${tutor.map(clause => html`<li>${clause}.</li>
`)}</ul>
</li>
`}</ul>
${levelLists(move, byLevel, site)}${nameList(`The ${count(byTm.length)} the TM works on`, byTm, site)}${nameList(`The ${count(byEgg.length)} with it as an egg move`, byEgg, site)}</section>
`;
}

// ─── The page ───

let calculable: ReadonlySet<string> | undefined;

function body(page: LearnedMovePage, site: SiteContext): Html {
    const { move } = page;
    const powerMeaning = POWER_MEANINGS[move.power];
    const calculator = (calculable ??= new Set(calculableMoves())).has(move.name);
    return html`<p class="site-lede">${move.description ?? NO_DESCRIPTION}</p>
<table>
<caption>${move.name} at a glance</caption>
<tbody>
<tr><th scope="row">Type</th><td>${site.link(typePath(move.type), move.type)}</td></tr>
<tr><th scope="row">Category</th><td>${move.category}</td></tr>
<tr><th scope="row">Power</th><td>${move.power}${powerMeaning && `: ${powerMeaning}`}</td></tr>
<tr><th scope="row">Accuracy</th><td>${move.accuracy}</td></tr>
<tr><th scope="row">PP</th><td>${move.pp}</td></tr>
<tr><th scope="row">Range</th><td>${rangeLabel(move.range)}: ${RANGE_MEANINGS[move.range]}</td></tr>
</tbody>
</table>
<ul>
<li>${site.link(`${PARENT_PATH}#range`, 'How range works')}</li>
${calculator && html`<li>${site.link(`/wiki#${CALCULATOR_SECTION_ID}?m=${move.id}`, 'Try it in the damage calculator')}</li>
`}<li><a href="${bulbapediaUrl(move.name)}" rel="noopener">${move.name} on Bulbapedia</a></li>
</ul>
<section aria-labelledby="mystery-dungeon">
<h2 id="mystery-dungeon">Compared with Mystery Dungeon</h2>
<p>${mysteryDungeonText(move)}</p>
</section>
${howToGetIt(page, site)}${discussForm(html`<p>${site.link(typePath(move.type), `Every ${move.type} move`)} · ${site.link(PARENT_PATH, 'Every move')} · ${discussButton('move', move.id, move.name)}</p>`)}`;
}

export async function pages(): Promise<SitePage[]> {
    return (await learnedMovePages()).map(
        (page): SitePage => ({
            path: movePath(page.move),
            title: moveTitle(page.move),
            description: moveDescription(page.move),
            h1: page.move.name,
            parent: PARENT_PATH,
            searchByName: true,
            body: site => body(page, site),
        }),
    );
}
