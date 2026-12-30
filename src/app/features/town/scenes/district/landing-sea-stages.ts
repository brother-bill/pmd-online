import type { AmbienceId } from '../../../../core/services/ambience/ambience-registry';

/** How far the story has brought the Landing's sea back, in order. */
export type SeaStage = 'asleep' | 'awake' | 'heard';

interface SeaStageRow {
    /** Blue and moving; otherwise gray and still. */
    readonly colored: boolean;
    /** What the beach and its lake sound of (`AmbienceService`): a claim, its song with it. Null: the harbor theme. */
    readonly sound: AmbienceId | null;
}

/**
 * THE rule for the sea's look and sound (owner 2026-12-30), and the one place
 * to change it. `asleep` while the pond is shut, `awake` from `square.pond`
 * on, `heard` from `act2.sea-sound` on. To hold the song back until the waves
 * come, give `awake` no sound.
 */
export const LANDING_SEA_STAGES: Readonly<Record<SeaStage, SeaStageRow>> = {
    asleep: { colored: false, sound: null },
    awake: { colored: true, sound: 'beach-song' },
    heard: { colored: true, sound: 'beach-waves' },
};

const ORDER: readonly SeaStage[] = ['asleep', 'awake', 'heard'];

/** The sea never goes back to sleep: is `next` further on than `now`? */
export function seaIsFurther(next: SeaStage, now: SeaStage): boolean {
    return ORDER.indexOf(next) > ORDER.indexOf(now);
}
