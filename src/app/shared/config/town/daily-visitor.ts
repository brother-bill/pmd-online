/**
 * Who the daily visitor IS (design doc 20 §8).
 *
 * `HUB_VISITOR_POOL` in @singularity/pmd-contracts decides WHICH species
 * stands in the square today — it has to, because api-time draws from the
 * same table and the two must agree. What it deliberately does not carry is
 * anything a player reads: the contracts lib is dex-free and locale-free by
 * design (see `board-gen`'s note), and a line of dialogue is neither.
 *
 * So each pool member gets a persona here, and a persona is a `keyBase` into
 * `story.visitor.*`. Doc 20 §8 rule 2: **every visitor has one want and one
 * opinion**, which is why the subtree is exactly three lines —
 * `${keyBase}.greet`, `.want`, `.opinion` — and why none of them is a
 * generic "a wild Pokémon appears". A visitor is the cheapest place in the
 * game to put personality, and a shared line would waste all of it.
 *
 * Two guards keep this table honest, and both fail loudly rather than
 * shipping a raw key into somebody's mouth:
 * - `daily-visitor.spec.ts` asserts every `HUB_VISITOR_POOL` species has a
 *   persona here (append a species to the pool → that spec goes red).
 * - `scripts/validate-story-keys.ts` reads the `keyBase` values out of THIS
 *   file and requires all three lines in `en.json`, the same way it reads
 *   the Play Yard's personas.
 *
 * None of these lines take `{{player}}` or `{{partner}}` params. That is on
 * purpose: the visitor is talkable before the quiz has been taken, when
 * there is no cast to interpolate, and a visitor who greets an empty name is
 * worse than one who simply does not mention you.
 */

export interface DailyVisitorPersona {
    /** Species, spelled exactly as `HUB_VISITOR_POOL` spells it. */
    species: string;
    /** i18n subtree root: `${keyBase}.greet` / `.want` / `.opinion`. */
    keyBase: string;
}

/** Suffixes every persona's subtree must carry, in the order they are said. */
export const VISITOR_LINE_SUFFIXES = ['greet', 'want', 'opinion'] as const;

/**
 * One entry per pool member. Order is irrelevant (this is a lookup, not a
 * draw), so new species go at the end next to their pool entry.
 */
export const DAILY_VISITOR_PERSONAS: readonly DailyVisitorPersona[] = [
    { species: 'Pikachu', keyBase: 'story.visitor.pikachu' },
    { species: 'Eevee', keyBase: 'story.visitor.eevee' },
    { species: 'Charizard', keyBase: 'story.visitor.charizard' },
    { species: 'Blastoise', keyBase: 'story.visitor.blastoise' },
    { species: 'Venusaur', keyBase: 'story.visitor.venusaur' },
    { species: 'Snorlax', keyBase: 'story.visitor.snorlax' },
    { species: 'Lapras', keyBase: 'story.visitor.lapras' },
    { species: 'Dragonite', keyBase: 'story.visitor.dragonite' },
    { species: 'Alakazam', keyBase: 'story.visitor.alakazam' },
    { species: 'Gengar', keyBase: 'story.visitor.gengar' },
    { species: 'Scizor', keyBase: 'story.visitor.scizor' },
    { species: 'Heracross', keyBase: 'story.visitor.heracross' },
    { species: 'Espeon', keyBase: 'story.visitor.espeon' },
    { species: 'Umbreon', keyBase: 'story.visitor.umbreon' },
    { species: 'Tyranitar', keyBase: 'story.visitor.tyranitar' },
    { species: 'Blaziken', keyBase: 'story.visitor.blaziken' },
    { species: 'Gardevoir', keyBase: 'story.visitor.gardevoir' },
    { species: 'Aggron', keyBase: 'story.visitor.aggron' },
    { species: 'Absol', keyBase: 'story.visitor.absol' },
    { species: 'Milotic', keyBase: 'story.visitor.milotic' },
    { species: 'Salamence', keyBase: 'story.visitor.salamence' },
    { species: 'Metagross', keyBase: 'story.visitor.metagross' },
    { species: 'Lucario', keyBase: 'story.visitor.lucario' },
    { species: 'Garchomp', keyBase: 'story.visitor.garchomp' },
];

const BY_SPECIES = new Map(DAILY_VISITOR_PERSONAS.map(p => [p.species.toLowerCase(), p]));

/**
 * The persona for a species, or undefined.
 *
 * Undefined is only reachable if the shared pool gains a species this table
 * has not caught up with — a contract bump ahead of a client deploy. The
 * caller's answer to that is to leave the square empty for the day (doc 21
 * §6 fallback 3: content that is genuinely optional simply does not happen),
 * never to say something generic in a stranger's voice.
 */
export function visitorPersona(species: string): DailyVisitorPersona | undefined {
    return BY_SPECIES.get(species.toLowerCase());
}
