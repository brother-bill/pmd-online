/**
 * A species' evolution line, for the wiki's finder and the static species pages:
 * every Pokémon in its family the game lets it become or come from, and what
 * each step needs.
 *
 * It walks the game's own edges, never a second table: forward through
 * `evolutionTargets` (what the Luminous Spring can offer, the same list the
 * Guild Register accepts), back through @pkmn's `prevo` only where that
 * prevo's own targets name the species, so a forme the game never evolves
 * into (Wormadam-Sandy) has no line rather than a step the game cannot take.
 * A step's condition is the Explorers of Sky requirement
 * (`PMD_EVOLUTIONS`) when the table has one, and otherwise the rule
 * `evolution.ts` falls back to: the level @pkmn gives, or a Luminous Ribbon.
 *
 * A step the game clock's hour decides (Rockruff into each Lycanroc,
 * `evolutionHourOf`) names its window on the town clock:
 * `at level 25 at night on the town clock (9 PM to 5 AM, New York time)`.
 *
 * A step only one gender can take says so (`evolutionGenderOf`):
 * `at level 33 (female only)`.
 *
 * A regional form (Raichu-Alola) is a step too, taken only at its region's
 * Spring (`regionalEvolutionTargets`), so its condition names that Spring:
 * `with a Thunder Stone at the Luminous Spring in The Sealed Coast`.
 */
import { evolutionGenderOf, evolutionHourOf, evolutionTargets, regionalEvolutionTargets } from '../../dungeon/lib/progression/evolution';
import { evolutionHourWindow, type EvolutionHour } from '../../dungeon/lib/progression/evolution-hours';
import { REGION_NAMES } from './region-names';
import { PMD_EVOLUTIONS, type EvoReq } from '../../dungeon/lib/progression/pmd-evolution.generated';
import { getItemDef } from '../../../shared/config/item-registry';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';

/** One step of a line: `from` becomes `to` when `condition` is met. */
export interface EvolutionStep {
    from: string;
    to: string;
    /** `at level 16`, `with a Thunder Stone`, as a sentence's end. */
    condition: string;
}

export interface EvolutionLine {
    /** The first Pokémon of the family. */
    root: string;
    /** Every species in the family, root first, then in the order the steps reach them. */
    members: string[];
    /** Every step, in the same order. */
    steps: EvolutionStep[];
}

const dex = () => pmdGenerations.get(9);

/** Every step out of `name`: the usual ones, then the regional ones, each with its region or none. */
function targetsOf(name: string): { toSpecies: string; regionId?: string }[] {
    return [...evolutionTargets(name), ...regionalEvolutionTargets(name)];
}

/**
 * The species `name` evolves from in the game, or null. @pkmn files a few
 * forms under a forme of their prevo the game does not keep apart
 * (Lycanroc-Dusk under Rockruff-Dusk, an Own Tempo Rockruff), so that
 * forme's base species is asked too.
 */
function gameParent(name: string): string | null {
    const prevo = dex().species.get(name)?.prevo;
    if (!prevo) return null;
    const base = dex().species.get(prevo)?.baseSpecies ?? prevo;
    return [prevo, base].find(from => targetsOf(from).some(target => target.toSpecies === name)) ?? null;
}

/** Each window's words, as the town clock's phase names it. */
const HOUR_WORDS: Readonly<Record<EvolutionHour, string>> = { day: 'by day', dusk: 'at dusk', night: 'at night' };

/** `9 PM`, `5:30 AM`: a minute of the day on a twelve-hour clock. */
export function clockWords(minute: number): string {
    const day = ((minute % 1440) + 1440) % 1440;
    const hour = Math.floor(day / 60);
    const rest = day % 60;
    const twelve = hour % 12 === 0 ? 12 : hour % 12;
    return `${twelve}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** `at night on the town clock (9 PM to 5 AM, New York time)`. */
export function hourWindowWords(hour: EvolutionHour): string {
    const window = evolutionHourWindow(hour);
    return `${HOUR_WORDS[hour]} on the town clock (${clockWords(window.start)} to ${clockWords(window.end)}, New York time)`;
}

/** An item's English name, as the bag shows it. */
function itemName(id: string): string {
    return getItemDef(id)?.name ?? id;
}

/** `a Thunder Stone`, `an Oval Stone`. */
function withArticle(name: string): string {
    return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

/** ` (female only)`, ` (male only)`, or nothing for a step open to both. */
function genderText(gender: 'M' | 'F' | undefined): string {
    return gender === 'F' ? ' (female only)' : gender === 'M' ? ' (male only)' : '';
}

/** The words for one Explorers of Sky requirement. */
export function requirementText(req: EvoReq): string {
    const gender = genderText(req.gender);
    switch (req.method) {
        case 'level':
            return `at level ${req.level}`;
        case 'gender':
            return `at level ${req.level}${gender}`;
        case 'move':
            return `at level ${req.level} or above while it knows ${req.move}`;
        case 'iq':
            return req.needsRibbon ? `at IQ ${req.iqReq} with a Luminous Ribbon` : `at IQ ${req.iqReq}`;
        case 'item':
            return `with ${withArticle(itemName(req.item ?? ''))}${gender}`;
    }
}

/**
 * The condition of the step `from` → `to`, the way `evolution.ts` decides
 * it. A regional form takes its usual form's Explorers of Sky requirement
 * (`Raichu` for `Raichu-Alola`), at its region's Spring.
 */
function stepCondition(from: string, to: string, regionId?: string): string {
    const id = dex().species.get(from)?.id;
    const usual = regionId ? (dex().species.get(to)?.baseSpecies ?? to) : to;
    const req = id ? PMD_EVOLUTIONS[id]?.find(entry => entry.to === usual) : undefined;
    const level = dex().species.get(to)?.evoLevel;
    const base = req
        ? requirementText(req)
        : `${level ? `at level ${level}` : 'with a Luminous Ribbon'}${genderText(evolutionGenderOf(from, to))}`;
    const hour = evolutionHourOf(from, to);
    const condition = hour ? `${base} ${hourWindowWords(hour)}` : base;
    return regionId ? `${condition} at the Luminous Spring in ${REGION_NAMES[regionId] ?? regionId}` : condition;
}

/** The family of `name`, or null when the game has it evolve neither from nor into anything. */
export function evolutionLine(name: string): EvolutionLine | null {
    let root = name;
    const seen = new Set([root]);
    for (let parent = gameParent(root); parent && !seen.has(parent); parent = gameParent(root)) {
        seen.add(parent);
        root = parent;
    }
    const members = [root];
    const steps: EvolutionStep[] = [];
    for (let i = 0; i < members.length; i++) {
        for (const { toSpecies, regionId } of targetsOf(members[i])) {
            if (members.includes(toSpecies)) continue;
            members.push(toSpecies);
            steps.push({ from: members[i], to: toSpecies, condition: stepCondition(members[i], toSpecies, regionId) });
        }
    }
    return steps.length > 0 ? { root, members, steps } : null;
}
