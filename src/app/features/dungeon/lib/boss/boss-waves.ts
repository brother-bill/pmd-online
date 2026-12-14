import { descentCrewOpening, descentCrewWaves, type DescentCrewMember } from '../../../story/config/story-descents.config';

/**
 * A descent crew fought in waves (doc 71 A4-5c, Pecharunt's Phase 1: "three
 * waves of the re-bound Loyal Three, one at a time"). Pure, so every client
 * of a party names the same wave by the same id from the same replicated
 * defeat, and the specs read it with no scene. The `phases` boss's scheme
 * (`boss-phases.ts`) is the model.
 *
 * Every wave stands in one spawn slot, the first wave's. The first wave is
 * `spawnBosses`' own `boss-<slot>`, and each later one is
 * `boss-<slot>-wave-<n>` (n counted from 0, so the second wave is
 * `-wave-1`). A fallen wave's id is in the shared roster's defeated list for
 * good, so the next wave can never reuse it, and the `boss-` prefix keeps
 * every wave a replicated enemy (`REPLICATED_ENEMY_ID_PREFIXES`).
 */

const WAVE_ID = /^boss-(\d+)(?:-wave-(\d+))?$/;

/** The id the body in `slot` is fought under as the `wave`-th wave (0 is the first). */
export function bossWaveId(slot: number, wave: number): string {
    return wave <= 0 ? `boss-${slot}` : `boss-${slot}-wave-${wave}`;
}

/** The slot and wave a boss id names, or null for an id that is not a boss's. */
export function bossWaveOf(id: string): { slot: number; wave: number } | null {
    const match = WAVE_ID.exec(id);
    if (!match) return null;
    return { slot: Number(match[1]), wave: match[2] === undefined ? 0 : Number(match[2]) };
}

/** Is this the id of a wave after the first (`boss-1-wave-1`)? */
export function isLaterBossWaveId(id: string): boolean {
    return (bossWaveOf(id)?.wave ?? 0) > 0;
}

/** How a crew's waves stand: the slot they share, and who each wave is. */
export interface BossWavePlan {
    /** The spawn slot every wave stands in: the first wave's place among the opening bodies. */
    slot: number;
    /** The wave members, in the order they stand. */
    members: readonly DescentCrewMember[];
    /** Each wave member's index in the whole crew (its `loyal-mercy` scale, its shiny roll). */
    crewIndex: readonly number[];
}

/** The crew's waves, or null for a crew with none (every member stands from the start). */
export function bossWavePlan(crew: readonly DescentCrewMember[] | undefined): BossWavePlan | null {
    if (!crew) return null;
    const members = descentCrewWaves(crew);
    if (members.length === 0) return null;
    return {
        slot: descentCrewOpening(crew).indexOf(members[0]),
        members,
        crewIndex: members.map(member => crew.indexOf(member)),
    };
}

/**
 * What a body leaving the board means for the waves: null when it is not
 * the wave the fight is on (Pecharunt, a body already counted, another
 * slot); otherwise the wave that fell and the one that stands next on its
 * tile (null after the last).
 */
export function waveFall(plan: BossWavePlan, id: string, current: number): { fell: number; next: number | null } | null {
    const of = bossWaveOf(id);
    if (!of || of.slot !== plan.slot || of.wave !== current) return null;
    const next = current + 1;
    return { fell: current, next: next < plan.members.length ? next : null };
}
