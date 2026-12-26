import type { StatusType } from '../../../types/status';
import type { PMDMoveRange } from '../pmd-types';
import type { GuardPunishment, MoveBoosts, MoveGuard, StageSteps } from './mechanics-types';
import { nonEosStageSteps } from './stat-stages';
import { byId, resolveLayers, type MoveCategoryRule, type MoveRuleInput, type Resolved } from './move-rule';

/**
 * Protection (doc 83 §3.14): the states a move lays on its user or team to
 * turn hits away, and the Decoy (Substitute, Shed Tail).
 *
 * The guards are the per-move data here, read through `getMoveMechanics`
 * (`guard`): the state each lays, on whom, how its odds run, and what a
 * shield does to a contact move it turned away. The resolver dispatches on
 * that field, never on a move name. The other protecting states (Reflect,
 * Light Screen, Safeguard, Mist) are `PROTECTION_STATES`, which the turn
 * system's `DEFENSIVE_STATUS_MOVES` is built from. Counter, Mirror Coat and
 * Metal Burst sit in that table too but answer hits, so they are
 * `counter.ts`'s.
 */

/**
 * Explorers of Sky's guards. Each is the EoS status its move gives (doc 30
 * §1.1), read off its Bulbapedia page's Explorers rows ("Pokémon Mystery
 * Dungeon series", read 2026-12-05) and pmdsky-debug's overlay10 constants:
 *
 *  - **Protect and Detect** give the Protect status. Its length is the
 *    ROM's `PROTECT_TURN_RANGE`, [1, 3), so 1 or 2 turns
 *    (`BALANCE.protectTurns`). Bulbapedia's "3-6 turns" names no source
 *    and disagrees with the ROM constant, so the ROM wins.
 *  - **Endure** gives Enduring for 4-5 turns (`BALANCE.enduringTurns`;
 *    pmdsky-debug names no constant for it).
 *  - **Odds:** each row's accuracy is 75%, where a sure-hit self move (Swords
 *    Dance) reads "—", and each page says "the chance of the move failing
 *    rises if the user's most recently used move was Protect or a move that
 *    evades enemies' attacks (such as Detect or Endure)". So the three share
 *    one chain: 75% (`BALANCE.protectBaseChance`), times
 *    `BALANCE.protectConsecutiveDecay` per guard in a row before it.
 *  - **What it holds:** "doesn't take damage from enemy attacks and moves and
 *    is also protected from the effects of moves"; items, traps and
 *    explosions still reach it.
 *
 * Keyed by display name, the key the turn system's by-name tables use; the
 * dex ids are derived (`byDexId`), so nothing here reads the dex, which
 * loads after this module does.
 */
const EOS_GUARD_NAMES: Readonly<Record<string, MoveGuard>> = Object.freeze({
    Protect: Object.freeze({ state: 'protect', reach: 'self', odds: 'chain' }),
    Detect: Object.freeze({ state: 'protect', reach: 'self', odds: 'chain' }),
    Endure: Object.freeze({ state: 'enduring', reach: 'self', odds: 'chain' }),
});

/** A self shield: EoS's Protect, plus what a turned-away contact move costs. */
function shield(punish?: GuardPunishment): MoveGuard {
    return Object.freeze({
        state: 'protect',
        reach: 'self',
        odds: 'chain',
        ...(punish ? { punish: Object.freeze(punish) } : {}),
    });
}

/**
 * A shield's mainline stage drop as the steps the dungeon applies: doc 83
 * §4.9's rule for a move EoS never had (`nonEosStageSteps`), one step per
 * mainline stage, held to EoS's cap. King's Shield is −1 Attack, Obstruct
 * −2 Defense, Silk Trap one speed level down.
 */
function punishSteps(mainline: MoveBoosts): StageSteps {
    return nonEosStageSteps(mainline, false) ?? Object.freeze({});
}

/** A team guard: one kind of move turned away from the user and its team in the room. */
function teamGuard(state: StatusType, odds: MoveGuard['odds'] = 'chain'): MoveGuard {
    return Object.freeze({ state, reach: 'team', odds });
}

/**
 * Doc 83's rule for the guards Explorers never had (§3.14):
 *
 *  - **The shields** (King's Shield, Spiky Shield, Baneful Bunker, Obstruct,
 *    Silk Trap, Burning Bulwark, and Max Guard with no punishment) are EoS's
 *    Protect, at its length and on its chain, as doc 30 §1.1 already
 *    played them. Each keeps its mainline contact punishment, through a
 *    status or a stage the dungeon already has: King's Shield Attack -1
 *    (gen 8 onward), Spiky Shield an eighth of the attacker's max HP,
 *    Baneful Bunker poison, Obstruct Defense -2, Silk Trap Speed -1 and
 *    Burning Bulwark a burn.
 *  - **The team guards** are Gates to Infinity's (Wide Guard and Quick
 *    Guard's Bulbapedia rows; Crafty Shield and Mat Block are in its
 *    "Entire room, Party" range table): the user and its team in the room
 *    take a state for Protect's length, on Protect's chain, which turns one
 *    kind of move away (`guardHolds`). Gates to Infinity gives them the
 *    same length as its own Protect, so here they take EoS's.
 *  - **Mat Block** works only as the first guard of a chain: mainline's
 *    "first turn only" becomes the first guard, as doc 83 §4.2 turns a
 *    first-turn rule into a first use.
 *
 * Keyed by display name, as the EoS table is.
 */
const RULE_GUARD_NAMES: Readonly<Record<string, MoveGuard>> = Object.freeze({
    "King's Shield": shield({ boosts: punishSteps({ atk: -1 }) }),
    'Spiky Shield': shield({ maxHpShare: [1, 8] }),
    'Baneful Bunker': shield({ status: 'poison' }),
    Obstruct: shield({ boosts: punishSteps({ def: -2 }) }),
    'Silk Trap': shield({ boosts: punishSteps({ spe: -1 }) }),
    'Burning Bulwark': shield({ status: 'burn' }),
    'Max Guard': shield(),
    'Wide Guard': teamGuard('wideGuard'),
    'Quick Guard': teamGuard('quickGuard'),
    'Crafty Shield': teamGuard('craftyShield'),
    'Mat Block': teamGuard('matBlock', 'first'),
});

/** A display-name table re-keyed by dex id (`@pkmn/data`'s rule: lowercase, letters and digits only). */
function byDexId<T>(table: Readonly<Record<string, T>>): Readonly<Record<string, T>> {
    return Object.freeze(
        Object.fromEntries(Object.entries(table).map(([name, value]) => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), value])),
    );
}

const EOS_GUARDS = byDexId(EOS_GUARD_NAMES);
const RULE_GUARDS = byDexId(RULE_GUARD_NAMES);

/** The guard a move puts up: override, then EoS, then doc 83's rule. No dex layer. */
export function resolveGuard(input: MoveRuleInput): Resolved<MoveGuard | null> {
    return resolveLayers({
        override: input.mechanics?.guard,
        eos: byId(EOS_GUARDS, input.id),
        rule: byId(RULE_GUARDS, input.id),
        dex: null,
    });
}

/**
 * The screen breakers (doc 83 §3.14): a damaging move that takes its
 * target's Reflect and Light Screen off before its own hit lands, so the
 * hit itself is unscreened. The resolver dispatches on the profile field
 * (`breaksScreens`), never on a name.
 *
 *  - **Explorers of Sky:** Brick Break. Its Bulbapedia Explorers row
 *    shatters the target's Reflect or Light Screen (doc 83 §2, the
 *    unchecked-moves check of 2026-12-13).
 *  - **Doc 83's rule** for two moves no Mystery Dungeon game has: Psychic
 *    Fangs and Raging Bull take Brick Break's rule, as the main series
 *    gives them (both remove Reflect, Light Screen and Aurora Veil before
 *    the damage; the dungeon has no Aurora Veil).
 *
 * Keyed by dex id.
 */
const EOS_SCREEN_BREAKERS: readonly string[] = ['brickbreak'];
const RULE_SCREEN_BREAKERS: readonly string[] = ['psychicfangs', 'ragingbull'];

/** The screen break: override, then EoS, then doc 83's rule. The dex has no say. */
export function resolveBreaksScreens(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.breaksScreens,
        eos: EOS_SCREEN_BREAKERS.includes(input.id) ? true : undefined,
        rule: RULE_SCREEN_BREAKERS.includes(input.id) ? true : undefined,
        dex: false,
    });
}

/**
 * The moves that go straight through a guard and take it off (doc 83
 * §3.14). Explorers of Sky's Feint and Shadow Force pass a Protect, and
 * their handlers (`DoMoveFeint`, `DoMoveShadowForce`) call
 * `EndProtectStatus` once the hit has dealt its damage. Here they pass
 * every state that turns a move away (`GUARD_HOLDING_STATES`): the shields
 * EoS never had lay the same Protect, and the team guards fall to them in
 * the main series. Endure is no guard: it lets the hit land.
 */
const EOS_GUARD_BREAKERS: readonly string[] = ['feint', 'shadowforce'];

/** The guard break: override, then EoS. The dex has no say. */
export function resolveBreaksGuard(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.breaksGuard,
        eos: EOS_GUARD_BREAKERS.includes(input.id) ? true : undefined,
        dex: false,
    });
}

/** The states a screen breaker takes off its target, in the order it takes them. */
export const SCREEN_STATES: readonly StatusType[] = ['reflect', 'lightScreen'];

/**
 * The protecting states that are not guards, each the EoS status its move
 * gives its user (doc 30 §1.1, G4a). Their lengths are the status engine's.
 * Keyed by display name.
 */
const PROTECTION_STATE_NAMES: Readonly<Record<string, StatusType>> = Object.freeze({
    Reflect: 'reflect',
    'Light Screen': 'lightScreen',
    Safeguard: 'safeguard',
    Mist: 'mist',
});

/**
 * Every protecting move by display name with the state it lays: the guards
 * and the other states. The turn system's `DEFENSIVE_STATUS_MOVES` is built
 * from this, at module load, which is why no row here needs the dex.
 */
export const PROTECTION_STATES_BY_NAME: Readonly<Record<string, StatusType>> = Object.freeze({
    ...Object.fromEntries(
        Object.entries({ ...EOS_GUARD_NAMES, ...RULE_GUARD_NAMES }).map(([name, guard]) => [name, guard.state]),
    ),
    ...PROTECTION_STATE_NAMES,
});

/** The protecting states that are not guards, keyed by dex id. */
export const PROTECTION_STATES: Readonly<Record<string, StatusType>> = byDexId(PROTECTION_STATE_NAMES);

/** Every guard move, keyed by dex id, with the state it lays. */
export const GUARD_STATES_BY_MOVE: Readonly<Record<string, StatusType>> = Object.freeze(
    Object.fromEntries(
        Object.entries({ ...EOS_GUARDS, ...RULE_GUARDS }).map(([id, guard]) => [id, guard.state]),
    ),
);

/** The protecting moves, keyed by dex id: the guards, the other states, and the Decoy. */
export const PROTECTION_MOVE_IDS: readonly string[] = [
    ...Object.keys(GUARD_STATES_BY_MOVE),
    ...Object.keys(PROTECTION_STATES),
    'substitute',
    'shedtail',
];

/** What a guard is asked about one move aimed at its holder. */
export interface GuardedAttack {
    /** The move's dex category. */
    readonly category: string;
    /** The move's dungeon range. */
    readonly range: PMDMoveRange;
    /** Tiles between the user and the holder (Chebyshev). */
    readonly distance: number;
}

/**
 * The ranges that reach one body at a time: the melee tile, the dash and
 * the stopping projectiles. Every other range is "wide-ranging", which is
 * what Wide Guard turns away (Gates to Infinity).
 */
const SINGLE_BODY_RANGES: ReadonlySet<PMDMoveRange> = new Set(['front-1', 'front-2', 'front-10', 'front-endlessly', 'self']);

/**
 * Does a holder of `state` turn this move away? Protect turns every move
 * away; each team guard turns one kind (doc 83 §3.14): Wide Guard a
 * wide-ranging move, Quick Guard one used from more than a tile away
 * (Gates to Infinity's own two rules), Crafty Shield a status move and Mat
 * Block a damaging one (mainline's). Enduring is not a guard: it lets the
 * hit land and keeps the holder up. Pure, no draws.
 */
export function guardHolds(state: StatusType, attack: GuardedAttack): boolean {
    switch (state) {
        case 'protect':
            return true;
        case 'wideGuard':
            return !SINGLE_BODY_RANGES.has(attack.range);
        case 'quickGuard':
            return attack.distance > 1;
        case 'craftyShield':
            return attack.category === 'Status';
        case 'matBlock':
            return attack.category !== 'Status';
        default:
            return false;
    }
}

/** The states that turn a move away, in the order a holder's are asked. */
export const GUARD_HOLDING_STATES: readonly StatusType[] = ['protect', 'wideGuard', 'quickGuard', 'craftyShield', 'matBlock'];

export const protectionRule: MoveCategoryRule = {
    category: 'protection',
    matches: (input, fields) => fields.guard !== null || fields.breaksScreens || fields.breaksGuard || PROTECTION_MOVE_IDS.includes(input.id),
};
