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
 * every member without one. The belly is the floor engine's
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
 */
export function entrySaveVitals<M extends { hp: number; maxHp: number; pp: number[] }>(
    resumed: { party: readonly M[]; rescued: boolean } | null,
    turnsOnFloor: number | undefined,
): { party: M[]; turnsOnFloor: number } {
    const party = (resumed?.party ?? []).map(member =>
        resumed?.rescued ? { ...member, hp: member.maxHp, pp: [] } : { ...member },
    );
    return { party, turnsOnFloor: turnsOnFloor ?? 0 };
}
