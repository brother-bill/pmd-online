import type { BerryGuardTurns } from '../../../../shared/lib/berry-guards/berry-guards';
import type { ParkedCharge } from '../../../../shared/lib/parked-charge/parked-charge';

/**
 * One team member's saved vitals laid over the fresh spawn of a resumed run
 * (doc 09 §1 runState, doc 05 §4). Returns the PP to restore, or null when
 * the floor's own fresh init (every move full) should stand.
 *
 * A parked run comes back as it was parked: its HP (at least 1) and its PP.
 *
 * A run ANOTHER team rescued (an answered SOS, a code rescue's all-clear)
 * comes back rested instead: full HP and full PP for everyone in it. The SOS
 * snapshot is taken as the team collapses, so read as a parked run it stood
 * the leader up at 1 HP with dry moves, next to whatever had knocked it down
 * (player reports, 2026-12-03: "an endless loop of dying and being
 * rescued"). Status conditions need nothing here: the resumed floor spawns
 * every member without one, and the scene puts a parked run's berry guards
 * (`TurnEngine.restoreBerryGuards`) and a charge in flight (`restoreCharge`)
 * back. The belly is the floor engine's
 * (`TurnEngine.fillBellyOnFloorEntry`), since only it knows the run's max.
 */
export function applyResumedVitals(
    stats: { hp: number; maxHp: number },
    saved: { hp: number; pp: number[] },
    rescued: boolean,
): number[] | null {
    if (rescued) {
        stats.hp = stats.maxHp;
        return null;
    }
    stats.hp = Math.max(1, Math.min(stats.maxHp, saved.hp));
    return saved.pp;
}

/**
 * Whether a parked run is one an ALL-CLEAR code thawed (doc 16 tier 3):
 * `RescueCodeService.redeemAokCode` turns the frozen run back to `active`
 * and leaves its `rescueCode` in place, while every quicksave writes the run
 * fresh without one. So an active run that still carries its SOS code was
 * rescued and not yet walked back into.
 *
 * Before this was read, the hub resumed such a run as a plain parked one,
 * and the team stood up from the collapse snapshot: 1 HP, dry moves, the
 * floor clock that had run out (player reports, 2026-12-06: "both rescued
 * players died on their first step").
 */
export function thawedByAllClear(state: { status: string; rescueCode?: string | null }): boolean {
    return state.status === 'active' && !!state.rescueCode;
}

/**
 * The floor clock a resumed run picks back up (doc 30 §1.3), or undefined
 * for a fresh one. A parked run keeps its turns, so Rest is no way out of
 * the wind. A rescued run starts the floor's clock again: the wind is one
 * of the ways a run collapses into an SOS, and carrying its spent clock
 * back blew the rescued team out on its first turn, whatever its HP.
 */
export function resumedFloorClock(turnsOnFloor: number | undefined, rescued: boolean): number | undefined {
    return rescued ? undefined : turnsOnFloor;
}

/** A saved member's vitals: a party member's, or the story guest's. */
interface SavedVitals {
    hp: number;
    maxHp: number;
    pp: number[];
    /** A cure berry's guard (doc 07 §6): a parked run keeps it, a rescued team fainted and has none. */
    guards?: BerryGuardTurns;
    /** The two-turn move it was charging: a parked run releases it as aimed, a rescued team fainted and has none. */
    charge?: ParkedCharge;
}

/**
 * A resumed member's vitals while they still wait to be laid over its fresh
 * body, or null when the body itself is right: nothing waits, the run was
 * rescued (it stands at full HP and PP), or the row does not name it.
 *
 * The resumed floor is saved before the vitals go on. Read off the bodies,
 * that save had the whole team at full HP and PP without its berry guards,
 * so reloading twice healed it (player report 2026-12-29).
 */
export function vitalsStillWaiting(
    resumed: { party: readonly (SavedVitals & { rosterId: string })[]; rescued: boolean } | null | undefined,
    rosterId: string,
): SavedVitals | null {
    if (!resumed || resumed.rescued) return null;
    const saved = resumed.party.find(member => member.rosterId === rosterId);
    if (!saved) return null;
    return {
        // On its feet, as `applyResumedVitals` stands it up
        hp: Math.max(1, saved.hp),
        maxHp: saved.maxHp,
        pp: [...saved.pp],
        ...(saved.guards ? { guards: saved.guards } : {}),
        ...(saved.charge ? { charge: saved.charge } : {}),
    };
}

/**
 * The team's vitals and floor clock for a run's ENTRY save (#6007), the save
 * written the moment the home bag is in the run and before the floor's
 * engine or leader exist, so neither can be read: they come from the resume.
 *
 * A resumed run is saved as it was parked: its party vitals and the turns it
 * had spent on the floor (`resumedFloorClock`). A zeroed clock would hand a
 * floor's wind back in full to any run whose build failed once. A rescued
 * run is saved as the rescue left it, everyone at full HP and PP with the
 * clock started again, because the saved row no longer says it was rescued.
 * A fresh run has no vitals to keep: every member spawns full.
 *
 * The story guest the resume stands with (bug #7010) is saved the same way:
 * the floor's guest has not spawned yet, so a live read would park a run
 * that came back with its guest as one without. A fresh run has none yet
 * (its guest joins on floor 1, after this save).
 */
export function entrySaveVitals<M extends SavedVitals, G extends SavedVitals = SavedVitals>(
    resumed: { party: readonly M[]; rescued: boolean; storyGuest?: G | null } | null,
    turnsOnFloor: number | undefined,
): { party: M[]; turnsOnFloor: number; storyGuest: G | null } {
    const rested = <T extends SavedVitals>(member: T): T => {
        if (!resumed?.rescued) return { ...member };
        const { guards: _guards, charge: _charge, ...vitals } = member;
        return { ...vitals, hp: member.maxHp, pp: [] } as unknown as T;
    };
    const party = (resumed?.party ?? []).map(rested);
    const guest = resumed?.storyGuest;
    return { party, turnsOnFloor: turnsOnFloor ?? 0, storyGuest: guest ? rested(guest) : null };
}
