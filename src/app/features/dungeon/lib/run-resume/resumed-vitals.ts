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
