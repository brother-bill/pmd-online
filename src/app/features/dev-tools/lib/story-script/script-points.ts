/**
 * Where the story browser's Script tab jumps for a scene. The screenplay
 * itself lives in `town/lib/story-script/story-script-catalog.ts`, below
 * this feature, because the Team Log's scene ledger replays from it too
 * (R86); the jump is the story browser's alone, so it stays here.
 */
import type { ScriptScene } from '../../../town/lib/story-script/story-script-catalog';
import type { StoryStep } from '../story-dev/story-timeline';

/**
 * The story line's point for a scene's jump: the point that records its
 * beat, else its dungeon's boss (or clear) point, else null.
 */
export function pointForScene(steps: readonly StoryStep[], scene: Pick<ScriptScene, 'beatId' | 'dungeonId'>): number | null {
    if (scene.beatId) {
        const step = steps.find(s => s.adds.beats.includes(scene.beatId!));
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
