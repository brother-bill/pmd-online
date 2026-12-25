import { BALANCE } from '../../../config/balance.config';
import type { StatusType } from '../../../types/status';
import {
    byId,
    resolveEffectChance,
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type MoveTrap,
    type Resolved,
} from './move-rule';

/**
 * Trapping (doc 83 §3.9): the dex's `partiallytrapped` volatile (Bind, Wrap,
 * Clamp, Fire Spin, Whirlpool, Sand Tomb, Magma Storm, Infestation, Snap
 * Trap, Thunder Cage), which the dungeon lays as `immobilized` with its
 * damage tick, the status moves that immobilize outright (Block, Mean Look,
 * Spider Web, Fairy Lock: the turn system's `MOVE_INFLICTED_STATUSES`
 * immobilize rows), and Spirit Shackle and Anchor Shot, whose dex trap is an
 * `onHit` the dungeon does not run.
 *
 * Each move's hold is its `trap` (`MoveTrap`): the kind, the chance a landed
 * hit lays it, and how long it lasts. A hold is never laid over one that
 * still holds (`statusRefused`: the same state already up), and once one
 * comes off, the body refuses another until it starts a turn of its own
 * (doc 83 §5.1, the status engine's `RECOVERY_GUARDS`), so a trap re-laid
 * every turn cannot keep a body held for good.
 */

/** The dex volatile a trapping move lays. */
export const TRAPPING_VOLATILE = 'partiallytrapped';

/** Status moves that immobilize outright, keyed by dex id. */
export const INFLICTED_IMMOBILIZE_MOVE_IDS: readonly string[] = ['block', 'meanlook', 'spiderweb', 'fairylock'];

/**
 * Damaging moves whose dex trap lives in an `onHit` (a "cannot escape" with
 * no volatile the dungeon maps), so the profile names them. All are moves
 * EoS never had; the hold they lay is a Shadow Hold, because mainline's
 * version only stops the target leaving and nobody squeezes it. Jaw Lock's
 * main-series lock holds its user too; here it holds the target alone.
 */
export const DEX_ONHIT_TRAP_MOVE_IDS: readonly string[] = ['spiritshackle', 'anchorshot', 'jawlock'];

/**
 * EoS's turn ranges, read from the ROM (pret's decompilation,
 * <https://github.com/pret/pmd-sky>, `asm/overlay_10_rodata_022C464C.s`,
 * under pmdsky-debug's names in `symbols/overlay10.yml`). Each is the
 * half-open range `CalcStatusDuration` draws from, so `[3, 6)` is 3 to 5
 * turns; the `+ 1` the handlers store is EoS's counter being spent at the
 * start of the turn rather than the end, as this engine's is.
 */
/** `CONSTRICTION_TURN_RANGE`, `[3, 6)`: the Constriction Bind, Clamp, Fire Spin, Whirlpool, Sand Tomb and Magma Storm lay. */
export const EOS_CONSTRICTION_TURNS: readonly [number, number] = [3, 5];
/** `WRAP_TURN_RANGE`, `[2, 5)`: Wrap's Wrapped. */
export const EOS_WRAP_TURNS: readonly [number, number] = [2, 4];
/** `ov10_022C4898`, `[2, 5)`, the range `TryInflictShadowHoldStatus` reads: Mean Look, Block and Spider Web. */
export const EOS_SHADOW_HOLD_TURNS: readonly [number, number] = [2, 4];

/**
 * Every trapping move EoS has, with EoS's own hold. Read from the move
 * handlers in pret's decompilation:
 *
 * - `DoMoveDamageConstrict10` (Bind, Clamp, Fire Spin, Sand Tomb, Magma
 *   Storm) and `DoMoveWhirlpool` deal their damage, then roll
 *   `WHIRLPOOL_CONSTRICTION_CHANCE` (10%) through
 *   `DungeonRandOutcomeUserTargetInteraction` and, on a hit, call
 *   `TryInflictConstrictionStatus`. The dex's trap on every hit is
 *   mainline's.
 * - `DoMoveWrap` calls `TryInflictWrappedStatus` with no roll, and nothing
 *   else: a landed Wrap always wraps, deals no damage of its own, and holds
 *   its user as well as its target (`'wrap'`). `PMD_MOVE_OVERRIDES` makes it
 *   the status move it is in EoS.
 * - `DoMoveBlock` and `DoMoveShadowHold` (Mean Look, Spider Web) call
 *   `TryInflictShadowHoldStatus` with no roll.
 *
 * Accuracy is not here. None of these is a sure hit in EoS (none has a
 * `pmdAccuracy: 0` row), and EoS's accuracy bars are not imported (doc 83
 * §1), so each keeps the dex's: Bind, Clamp, Fire Spin, Whirlpool and Sand
 * Tomb 85, Wrap 90, Magma Storm 75, and the three status moves 100.
 *
 * None of the handlers lets a hold be laid again while one holds: each
 * `TryInflict…Status` writes the new state only when the body's frozen-class
 * slot does not already hold it (otherwise it logs "already …"), and
 * `TryInflictWrappedStatus` fails when either body is already wrapping or
 * wrapped. Nothing in them refuses a body that was JUST freed, so EoS lets a
 * trap be laid again the turn after one ends; this game does not (doc 83
 * §5.1, `RECOVERY_GUARDS` in the turn system's status engine).
 */
export const EOS_TRAPS: Readonly<Record<string, MoveTrap>> = {
    bind: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    clamp: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    firespin: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    whirlpool: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    sandtomb: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    magmastorm: { kind: 'bind', chance: 0.1, turns: EOS_CONSTRICTION_TURNS },
    wrap: { kind: 'wrap', chance: 1, turns: EOS_WRAP_TURNS },
    meanlook: { kind: 'hold', chance: 1, turns: EOS_SHADOW_HOLD_TURNS },
    block: { kind: 'hold', chance: 1, turns: EOS_SHADOW_HOLD_TURNS },
    spiderweb: { kind: 'hold', chance: 1, turns: EOS_SHADOW_HOLD_TURNS },
};

/** The trapping moves EoS never had, which doc 83's rule shapes (`resolveTrap`). */
export const NON_EOS_TRAP_MOVE_IDS: readonly string[] = [
    'infestation',
    'snaptrap',
    'thundercage',
    'spiritshackle',
    'anchorshot',
    'jawlock',
    'fairylock',
];

/**
 * The hold for a trapping move EoS never had, in EoS's own shapes (doc 83
 * §3.9): a dex `partiallytrapped` move binds like EoS's Constriction, and
 * Spirit Shackle, Anchor Shot, Jaw Lock and Fairy Lock lay a Shadow Hold. A damaging
 * move lays it at the dex's chance (100) held to doc 83 §4.1's
 * `BALANCE.nonEosStatusChanceCap`; Fairy Lock is a status move, so its
 * hold is its whole effect and lands whenever the move does.
 */
function ruleTrap(input: MoveRuleInput): MoveTrap | undefined {
    const capped = Math.min(1, BALANCE.nonEosStatusChanceCap);
    if (input.dex?.volatileStatus === TRAPPING_VOLATILE) {
        return { kind: 'bind', chance: capped, turns: EOS_CONSTRICTION_TURNS };
    }
    if (DEX_ONHIT_TRAP_MOVE_IDS.includes(input.id)) {
        return { kind: 'hold', chance: capped, turns: EOS_SHADOW_HOLD_TURNS };
    }
    if (INFLICTED_IMMOBILIZE_MOVE_IDS.includes(input.id)) {
        return { kind: 'hold', chance: 1, turns: EOS_SHADOW_HOLD_TURNS };
    }
    return undefined;
}

/**
 * The move's hold, in doc 83 §2's order: EoS's own (`EOS_TRAPS`), then the
 * rule for a move EoS never had, then none. The override row's
 * `pmdEffectChance.immobilized` replaces the chance alone, and the result
 * says `override`.
 */
export function resolveTrap(input: MoveRuleInput): Resolved<MoveTrap | null> {
    const eos = byId(EOS_TRAPS, input.id);
    const rule = eos ? undefined : ruleTrap(input);
    const base = resolveLayers<MoveTrap | null>({ eos, rule, dex: null });
    const pinned = input.override?.pmdEffectChance?.immobilized;
    if (base.value && pinned !== undefined) {
        return { value: Object.freeze({ ...base.value, chance: pinned / 100 }), source: 'override' };
    }
    return base;
}

/**
 * The dungeon's chance for a dex secondary that immobilizes, 0 to 1, before
 * Serene Grace: the override row's `pmdEffectChance.immobilized`, then the
 * dex. No dex move lays its trap as a secondary today (each one's is the
 * top-level volatile, which is `resolveTrap`'s), so this is a fallback.
 */
export function trapEffectChance(input: MoveRuleInput, dexPercent: number): Resolved<number> {
    return resolveEffectChance(input, 'immobilized', dexPercent, undefined, undefined);
}

/**
 * What a landed Rapid Spin takes off its own user, as this game's states:
 * Leech Seed, a squeeze or a Shadow Hold (`immobilized` is both), and
 * Ingrain. EoS's `DoMoveRapidSpin` deals its damage and then sets
 * `RAPID_SPIN_BINDING_REMOVAL`, which ends those states on the user.
 */
export const EOS_RAPID_SPIN_FREES: readonly StatusType[] = Object.freeze<StatusType[]>(['leechSeed', 'immobilized', 'ingrain']);

/** The holds a landed hit takes off its user: override, then EoS. The dex keeps it in a hook, so it has no say. */
export function resolveFreesUser(input: MoveRuleInput): Resolved<readonly StatusType[] | null> {
    return resolveLayers<readonly StatusType[] | null>({
        override: input.mechanics?.freesUser,
        eos: input.id === 'rapidspin' ? EOS_RAPID_SPIN_FREES : undefined,
        dex: null,
    });
}

export const trappingRule: MoveCategoryRule = {
    category: 'trapping',
    matches: (input, fields) =>
        fields.trap !== null ||
        fields.freesUser !== null ||
        fields.volatileStatus === TRAPPING_VOLATILE ||
        fields.effects.some(effect => effect.lays === 'immobilized') ||
        INFLICTED_IMMOBILIZE_MOVE_IDS.includes(input.id),
};
