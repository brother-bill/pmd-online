import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type MoveSelfKo,
    type Resolved,
} from './move-rule';

/**
 * Self-KO and HP cost (doc 83 §3.16): the moves the user faints for
 * (Explosion, Self-Destruct, Misty Explosion always; Memento, Final Gambit,
 * Healing Wish, Lunar Dance when they work), Mind Blown's half-HP recoil,
 * and the moves paid for in HP (Belly Drum, a Ghost's Curse, Substitute,
 * Shed Tail, Clangorous Soul, Fillet Away). Damp still stops an explosion.
 */

/** Moves paid for in the user's HP, keyed by dex id. */
export const HP_COST_MOVE_IDS: readonly string[] = [
    'bellydrum',
    'curse',
    'substitute',
    'shedtail',
    'clangoroussoul',
    'filletaway',
];

/**
 * The dex's `selfdestruct`: `'always'` is kept, and `'ifHit'` (or a bare
 * `true`, which no gen-9 move carries) is a self-KO that combat does not
 * fire unconditionally.
 */
function dexSelfKo(selfdestruct: boolean | 'ifHit' | 'always' | undefined): MoveSelfKo | null {
    if (selfdestruct === 'always') return 'always';
    return selfdestruct ? 'ifHit' : null;
}

/** The self-KO: override, then the dex. */
export function resolveSelfKo(input: MoveRuleInput): Resolved<MoveSelfKo | null> {
    return resolveLayers({ override: input.mechanics?.selfKo, dex: dexSelfKo(input.dex?.selfdestruct) });
}

export const selfKoRule: MoveCategoryRule = {
    category: 'self-ko',
    matches: (input, fields) =>
        fields.selfKo !== null || !!input.dex?.mindBlownRecoil || HP_COST_MOVE_IDS.includes(input.id),
};
