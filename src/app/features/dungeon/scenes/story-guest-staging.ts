import { bounded } from '../../../core/scenes/base/camera-fade';
import { endStaging, keeperBody, newStagingState, playStagingDirection, returnFromStaging } from './floor-staging';
import type { CutsceneBody, FloorStage, StagingHost } from './floor-staging';
import { isStoryGuestLine } from './story-guests';
import type { StoryGuestBeat, StoryGuestLine } from './story-guests';

/**
 * A story guest's scenes, staged (the cutscene staging audit's rows 13, 14
 * and 17): Chime joining at Northern Range and Sky Tower, Jirachi joining
 * at Wish Cave and its first heal. The lines and the directions between
 * them come from `story-guests.ts`; the directions play through the floor
 * encounters' one executor (`floor-staging.ts`).
 *
 * The floor is live, so the walk policy is the floor encounters': nothing
 * walks (the guest is a turn-system ally, and the hero and the Partner are
 * the engine's). Every beat is bounded at `cutsceneBeatDeadlineMs`, a pan
 * is a cut under Reduce motion, and a body that is not on stage (a run
 * with no local Partner) is skipped while the lines are still said.
 */

/** What a guest scene plays on: the floor's leads, the guest's own live body, and a sparkle. */
export interface StoryGuestStage extends Pick<FloorStage, 'hero' | 'partner' | 'director' | 'camera' | 'reducedMotion' | 'reframe' | 'followCenter'> {
    /** The guest's live body, or null once it is off the board. */
    guest(): CutsceneBody | null;
    /** A ring of gold sparkles off a body (`CutsceneDirector.sparkle`). */
    sparkle(at: { readonly x: number; readonly y: number; readonly displayHeight?: number }): Promise<void>;
}

/** The executor's host over a guest scene's stage: `guest` by id, no Keeper, no cast, and no walks. */
export function storyGuestStagingHost(stage: StoryGuestStage): StagingHost {
    return {
        bodies: {
            hero: () => stage.hero(),
            partner: () => stage.partner(),
            actor: id => (id === 'guest' ? stage.guest() : null),
        },
        origin: { x: 0, y: 0 },
        director: stage.director,
        camera: () => stage.camera(),
        reducedMotion: () => stage.reducedMotion(),
        mayWalk: () => false,
        reframe: () => stage.reframe(),
        followCenter: () => stage.followCenter?.() ?? null,
    };
}

/** What plays a guest scene: the boxes, the stage (null: lines only) and whether the floor is still the one it began on. */
export interface StoryGuestPlayer {
    /** One story box over these lines, resolved when it closes. */
    say(lines: readonly StoryGuestLine[]): Promise<void>;
    readonly stage: StoryGuestStage | null;
    /** False once the floor this scene began on is gone: nothing more is said or staged. */
    live(): boolean;
    /** Hold the floor's input across a scene that stages between its boxes. */
    holdInput?(held: boolean): void;
}

/**
 * Play a guest scene as the floor encounters play a block: consecutive
 * lines share one box (it never blinks between two sentences), and a
 * direction closes the batch, plays, and the next line opens a new one. A
 * scene with no direction is one box, as it always was. A pan hands the
 * camera back to the leader at the scene's end.
 */
export async function playStoryGuestBeats(beats: readonly StoryGuestBeat[], player: StoryGuestPlayer): Promise<void> {
    if (beats.every(isStoryGuestLine)) {
        if (beats.length) await player.say(beats);
        return;
    }
    const stage = player.stage;
    const host = stage ? storyGuestStagingHost(stage) : null;
    const staging = newStagingState();
    let batch: StoryGuestLine[] = [];
    const flush = async () => {
        if (batch.length === 0) return;
        const lines = batch;
        batch = [];
        await player.say(lines);
    };
    player.holdInput?.(true);
    try {
        for (const entry of beats) {
            if (!player.live()) return;
            if (isStoryGuestLine(entry)) {
                batch.push(entry);
                continue;
            }
            await flush();
            if (!player.live() || !host || !stage) continue;
            if ('sparkle' in entry) {
                const at = keeperBody(host.bodies, entry.sparkle)?.target();
                if (at) await bounded(stage.sparkle(at));
            } else {
                await playStagingDirection(host, entry, staging);
            }
        }
        if (player.live()) await flush();
        if (host && player.live()) await returnFromStaging(host, staging, () => player.live());
    } finally {
        if (host && player.live()) endStaging(host, staging);
        player.holdInput?.(false);
    }
}
