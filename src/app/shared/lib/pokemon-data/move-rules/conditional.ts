import type { StatusType } from '../../../types/status';

/**
 * The Explorers of Sky moves that ask something of the user or the target, or
 * lift a state off it, beyond their damage (doc 83 §3.18). Read from the
 * ROM's own handlers (pret/pmd-sky, 2026-12-25), named beside each row. The
 * damage half of each is its `damageRule` (`pmd-move-power.ts`).
 *
 * Keyed by dex id, so the turn system asks these tables and never a move's
 * name.
 */

/** The sleep family: asleep, napping (Rest) or in a nightmare. */
const SLEEPS: readonly StatusType[] = ['sleep', 'napping', 'nightmare'];

/** Fails on a target that is awake (`DoMoveDreamEater`). */
const NEEDS_SLEEPING_TARGET: ReadonlySet<string> = new Set(['dreameater']);

/**
 * Fails unless the user and the target are of opposite genders, so on a
 * genderless one too, and on a target with Oblivious (`DoMoveCaptivate`).
 */
const NEEDS_OPPOSITE_GENDER: ReadonlySet<string> = new Set(['captivate']);

/**
 * Works only while its user sleeps, by itself, when somebody strikes it
 * (`DoMoveSnore`, and the `snore_direction` a hit on a sleeper sets).
 */
const ANSWERS_ASLEEP: ReadonlySet<string> = new Set(['snore']);

/**
 * Fails until its user has cast each of its other moves on this floor (Last
 * Resort). The main series' rule, not Explorers', by the owner's choice of
 * 2026-12-25: Explorers asks for a move at 0 PP and grows with each
 * (`DoMoveLastResort`), which on this game's PP is almost never.
 */
const NEEDS_OTHERS_USED: ReadonlySet<string> = new Set(['lastresort']);

/**
 * The main series' conditions the Explorers games have no move for (doc 83
 * §3.18): a terrain on the floor, an item in the target's hands, a type the
 * user and the target share, and a target the user can lift.
 */
const NEEDS_TERRAIN: ReadonlySet<string> = new Set(['steelroller']);
const NEEDS_TARGET_ITEM: ReadonlySet<string> = new Set(['poltergeist']);
const NEEDS_SHARED_TYPE: ReadonlySet<string> = new Set(['synchronoise']);
const LIFTS_TARGET: ReadonlySet<string> = new Set(['skydrop']);

/** From this weight on, in kg, nothing can be lifted (Sky Drop). */
const TOO_HEAVY_TO_LIFT_KG = 200;

/** Always leaves the target at 1 HP or more (the False Swipe flag of `ApplyDamage`). */
const LEAVES_ONE_HP: ReadonlySet<string> = new Set(['falseswipe']);

/** What a landed hit takes off its target (`DoMoveWakeUpSlap`, `DoMoveSmellingSalt`). */
const LIFTS_FROM_TARGET: Readonly<Record<string, readonly StatusType[]>> = {
    wakeupslap: SLEEPS,
    smellingsalts: ['paralysis'],
};

/**
 * Defense steps a two-turn move's user has while it charges, and only then
 * (Skull Bash: `CalcDamage` adds one to the defender's Defense stage while
 * its two-turn state is Skull Bash's).
 */
const CHARGE_DEFENSE_STEPS: Readonly<Record<string, number>> = { skullbash: 1 };

/** The states Facade doubles for: EoS's whole burn class, paralysis included (`DoMoveFacade`). */
export const FACADE_STATUSES: readonly StatusType[] = ['burn', 'poison', 'badPoison', 'paralysis'];

const NO_STATUSES: readonly StatusType[] = [];

/** `@pkmn/data`'s id rule, so a display name and a dex id find one row. */
function toMoveId(moveIdOrName: string): string {
    return moveIdOrName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Does the move do nothing to a target that is awake (Dream Eater)? */
export function needsSleepingTarget(moveIdOrName: string): boolean {
    return NEEDS_SLEEPING_TARGET.has(toMoveId(moveIdOrName));
}

/** Does the move work only between opposite genders (Captivate)? */
export function needsOppositeGender(moveIdOrName: string): boolean {
    return NEEDS_OPPOSITE_GENDER.has(toMoveId(moveIdOrName));
}

/** Is the move used by a sleeper, when somebody strikes it (Snore)? */
export function answersAsleep(moveIdOrName: string): boolean {
    return ANSWERS_ASLEEP.has(toMoveId(moveIdOrName));
}

/** Does the move wait until its user has used all its others (Last Resort)? */
export function needsOthersUsed(moveIdOrName: string): boolean {
    return NEEDS_OTHERS_USED.has(toMoveId(moveIdOrName));
}

/** Does the move fail on a floor with no terrain (Steel Roller)? */
export function needsTerrain(moveIdOrName: string): boolean {
    return NEEDS_TERRAIN.has(toMoveId(moveIdOrName));
}

/** Does the move lift its target into the air (Sky Drop)? Gravity stops one outright. */
export function liftsTarget(moveIdOrName: string): boolean {
    return LIFTS_TARGET.has(toMoveId(moveIdOrName));
}

/** What a move that can fail on its target asks about the two bodies. */
export interface TargetCondition {
    readonly userTypes: readonly string[];
    readonly targetTypes: readonly string[];
    readonly targetHoldsItem: boolean;
    /** Asked only of a move that lifts. */
    readonly targetWeightKg: () => number;
}

/**
 * Does the move fail on this target: Poltergeist on empty hands, Synchronoise
 * on one that shares no type with the user, Sky Drop on a Flying type or a
 * body of 200 kg and up?
 */
export function failsOnTarget(moveIdOrName: string, on: TargetCondition): boolean {
    const id = toMoveId(moveIdOrName);
    if (NEEDS_TARGET_ITEM.has(id)) return !on.targetHoldsItem;
    if (NEEDS_SHARED_TYPE.has(id)) return !on.userTypes.some(type => on.targetTypes.includes(type));
    return LIFTS_TARGET.has(id) && (on.targetTypes.includes('Flying') || on.targetWeightKg() >= TOO_HEAVY_TO_LIFT_KG);
}

/**
 * The moves whose condition the damage calculator checks too, by name and
 * without this game's floor, items and live types. The turn system has the
 * answer, so the calculator is never asked (`pmd-damage.ts`).
 */
export function conditionIsTheTurnSystems(moveId: string): boolean {
    return [NEEDS_TERRAIN, NEEDS_TARGET_ITEM, NEEDS_SHARED_TYPE, LIFTS_TARGET].some(moves => moves.has(moveId));
}

/** Can the move never knock its target out (False Swipe)? */
export function leavesOneHp(moveIdOrName: string): boolean {
    return LEAVES_ONE_HP.has(toMoveId(moveIdOrName));
}

/** The states a landed hit of the move takes off its target (Wake-Up Slap, Smelling Salts). */
export function liftedFromTarget(moveIdOrName: string): readonly StatusType[] {
    const id = toMoveId(moveIdOrName);
    return Object.hasOwn(LIFTS_FROM_TARGET, id) ? LIFTS_FROM_TARGET[id] : NO_STATUSES;
}

/** Defense steps on a body mid-charge on the move (Skull Bash), 0 for any other. */
export function chargeDefenseSteps(moveIdOrName: string | undefined): number {
    if (!moveIdOrName) return 0;
    const id = toMoveId(moveIdOrName);
    return Object.hasOwn(CHARGE_DEFENSE_STEPS, id) ? CHARGE_DEFENSE_STEPS[id] : 0;
}
