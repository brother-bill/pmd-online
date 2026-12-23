/**
 * Who can use an exclusive item, as one plain sentence in its description
 * (owner 2026-12-22: no portraits, "just name the pokemon species or just the
 * base pokemon like in this case torchic and its evolutions").
 *
 * Read off the item's own source row, never a second table, and held to
 * `exclusiveItemHelps`, the bag hook's test, so the sentence and the engine
 * cannot disagree. A family is its first stage alone only while that is
 * true: an evolution the item does not help (Explorers of Sky had no Sylveon)
 * is named as the exception, and a list that is no one family is named whole.
 * Whether the TEAM has one of them is the "Helps:" line's to say
 * (`exclusive-team-helps.ts`).
 *
 * Pure: no Angular, no save. It reads the dex, as `exclusive-item-helps.ts`
 * does.
 */
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import type { ExclusiveType } from '../../config/exclusive-items/exclusive-effects';
import { TYPE_LABEL_KEYS } from '../../config/type-labels.config';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
import { baseSpecies, exclusiveItemHelps, gameSpeciesName } from './exclusive-item-helps';
import { joinNames } from './exclusive-team-helps';

export type ExclusiveItemWho =
    | { readonly kind: 'type'; readonly type: ExclusiveType }
    /** One species; `egg`: only the one that hatched with the item (doc 88 §2.4). */
    | { readonly kind: 'one' | 'egg'; readonly species: string }
    /** `base` and every evolution of it but `except`. */
    | { readonly kind: 'family'; readonly base: string; readonly except: readonly string[] }
    /** Several Pokémon that are not one's evolutions. */
    | { readonly kind: 'named'; readonly species: readonly string[] };

export const EXCLUSIVE_WHO_KEYS = {
    /** "{{name}} and its evolutions can use it." */
    family: 'story.bag.exclusive.who_family',
    /** "{{name}} and its evolutions can use it, except {{except}}." */
    familyExcept: 'story.bag.exclusive.who_family_except',
    /** "Only {{name}} can use it." */
    one: 'story.bag.exclusive.who_one',
    /** "{{names}} can use it." */
    named: 'story.bag.exclusive.who_named',
    /** "Only the {{name}} that hatched with it can use it." */
    egg: 'story.bag.exclusive.who_egg',
    /** "Any {{type}}-type Pokémon can use it." */
    type: 'story.bag.exclusive.who_type',
} as const;

const dex = () => pmdGenerations.get(9).species;

/** How many evolutions a species is from its line's first stage. */
function stage(species: string): number {
    let steps = 0;
    for (let prevo = dex().get(species)?.prevo; prevo; prevo = dex().get(prevo)?.prevo) steps += 1;
    return steps;
}

/** Every evolution of a species, a forme's own included (Mr. Mime of Galar's Mr. Rime). */
function evolutions(species: string): string[] {
    return (dex().get(species)?.evos ?? []).flatMap(next => [next, ...evolutions(next)]);
}

/** Who the exclusive item under a bag id works for; null for any other item. */
export function exclusiveItemWho(itemId: string): ExclusiveItemWho | null {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(itemId);
    if (!row) return null;
    if ('type' in row.appliesTo) return { kind: 'type', type: row.appliesTo.type };
    const number = (name: string) => dex().get(name)?.num ?? 0;
    const species = [...new Set(row.appliesTo.species.map(name => baseSpecies(gameSpeciesName(name))))].sort(
        (a, b) => stage(a) - stage(b) || number(a) - number(b),
    );
    const base = species[0];
    if (row.group === 'egg') return { kind: 'egg', species: base };
    if (species.length === 1) return { kind: 'one', species: base };
    const family = evolutions(base);
    if (species.some(name => name !== base && !family.includes(name))) return { kind: 'named', species };
    const except = [...new Set(family.filter(name => !exclusiveItemHelps(row, name)))];
    return { kind: 'family', base, except };
}

/** The sentence, in the player's language, or '' for an item that is not exclusive. */
export function exclusiveWhoLine(
    itemId: string,
    t: (key: string, params?: Record<string, string>) => string,
    locale: string,
): string {
    const who = exclusiveItemWho(itemId);
    if (!who) return '';
    switch (who.kind) {
        case 'type':
            return t(EXCLUSIVE_WHO_KEYS.type, { type: t(TYPE_LABEL_KEYS[who.type]) });
        case 'named':
            return t(EXCLUSIVE_WHO_KEYS.named, { names: joinNames(who.species, locale) });
        case 'family':
            return who.except.length > 0
                ? t(EXCLUSIVE_WHO_KEYS.familyExcept, { name: who.base, except: joinNames(who.except, locale) })
                : t(EXCLUSIVE_WHO_KEYS.family, { name: who.base });
        default:
            return t(EXCLUSIVE_WHO_KEYS[who.kind], { name: who.species });
    }
}
