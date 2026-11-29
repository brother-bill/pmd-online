/**
 * A species' evolution line for its static page: every Pokémon in its family
 * the game lets it become or come from, and what each step needs.
 *
 * It walks the game's own edges, never a second table: forward through
 * `evolutionTargets` (what the Luminous Spring can offer, the same list the
 * Guild Register accepts), back through @pkmn's `prevo` only where that
 * prevo's own targets name the species, so a forme the game never evolves
 * into (Wormadam-Sandy) has no line rather than a step the game cannot take.
 * A step's condition is the Explorers of Sky requirement
 * (`PMD_EVOLUTIONS`) when the table has one, and otherwise the rule
 * `evolution.ts` falls back to: the level @pkmn gives, or a Luminous Ribbon.
 */
import { evolutionTargets } from '../../../../src/app/features/dungeon/lib/progression/evolution.ts';
import { PMD_EVOLUTIONS, type EvoReq } from '../../../../src/app/features/dungeon/lib/progression/pmd-evolution.generated.ts';
import { getItemDef } from '../../../../src/app/shared/config/item-registry.ts';
import { pmdGenerations } from '../../../../src/app/shared/lib/pokemon-data/index.ts';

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

/** The species `name` evolves from in the game, or null. */
function gameParent(name: string): string | null {
    const prevo = dex().species.get(name)?.prevo;
    if (!prevo) return null;
    return evolutionTargets(prevo).some(target => target.toSpecies === name) ? prevo : null;
}

/** An item's English name, as the bag shows it. */
function itemName(id: string): string {
    return getItemDef(id)?.name ?? id;
}

/** `a Thunder Stone`, `an Oval Stone`. */
function withArticle(name: string): string {
    return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

/** The words for one Explorers of Sky requirement. */
export function requirementText(req: EvoReq): string {
    const gender = req.gender === 'F' ? ' (female only)' : req.gender === 'M' ? ' (male only)' : '';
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

/** The condition of the step `from` → `to`, the way `evolution.ts` decides it. */
function stepCondition(from: string, to: string): string {
    const id = dex().species.get(from)?.id;
    const req = id ? PMD_EVOLUTIONS[id]?.find(entry => entry.to === to) : undefined;
    if (req) return requirementText(req);
    const level = dex().species.get(to)?.evoLevel;
    return level ? `at level ${level}` : 'with a Luminous Ribbon';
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
        for (const { toSpecies } of evolutionTargets(members[i])) {
            if (members.includes(toSpecies)) continue;
            members.push(toSpecies);
            steps.push({ from: members[i], to: toSpecies, condition: stepCondition(members[i], toSpecies) });
        }
    }
    return steps.length > 0 ? { root, members, steps } : null;
}
