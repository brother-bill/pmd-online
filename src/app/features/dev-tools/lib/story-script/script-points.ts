/**
 * Where the story browser's Script tab jumps for a scene. The screenplay
 * itself lives in `town/lib/story-script/story-script-catalog.ts`, below
 * this feature, because the Team Log's scene ledger replays from it too
 * (R86); the jump is the story browser's alone, so it stays here.
 */
import type { ScriptScene } from '../../../town/lib/story-script/story-script-catalog';
import type { StoryStep } from '../../../town/lib/story-stage/story-timeline';

/**
 * The story line's point for a scene's jump: the point that PLAYS its beat
 * (the beat's own point, or the sitting it plays in: the camp welcome is the
 * tutorial's), else its dungeon's boss (or clear) point, else null. A point
 * that only records the beat beside its own scene is not one: the tutorial's
 * tent records `square.plot`, and its Play never shows Persian's grant.
 */
export function pointForScene(steps: readonly StoryStep[], scene: Pick<ScriptScene, 'beatId' | 'dungeonId'>): number | null {
    const beatId = scene.beatId;
    if (beatId) {
        const step = steps.find(s => s.kind === 'beat' && (s.beat.id === beatId || s.alsoPlays?.includes(beatId)));
        if (step) return step.index;
    }
    if (scene.dungeonId) {
        const step =
            steps.find(s => s.kind !== 'beat' && s.dungeonId === scene.dungeonId) ??
            steps.find(s => s.kind === 'beat' && s.dungeonId === scene.dungeonId);
        if (step) return step.index;
    }
    return null;
}
