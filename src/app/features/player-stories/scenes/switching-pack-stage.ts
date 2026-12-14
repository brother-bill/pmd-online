import type { ScenePackAct, ScenePackDirection, ScenePackImageSlot, ScenePackScene } from '@singularity/pmd-contracts';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { PackStage } from './scene-pack-player';

/**
 * A sitting's stage when its scenes stand on different kinds of stage
 * (doc 90 §1.4, PS-6): a painting, then the square, then the Guild Grounds,
 * then a painting again. Each scene's stage decides what stands it up:
 *
 * - a **painted** stage (blank, painting, picture) goes up over whatever
 *   the player stands in now, the origin or a map the story travelled to,
 *   and a run of painted scenes shares one;
 * - a **map** stage travels to its map (`deps.map`) unless the sitting is
 *   already standing on it, and a run of scenes on one map shares one.
 *
 * The stage before is struck before the next goes up, so only one ever
 * holds the scene. A map that never came up ends the sitting: its next
 * step reads this stage inactive, and the player strikes it.
 */

/** A stage stood up, and whether it is still standing. */
export interface StandingStage {
    readonly stage: PackStage;
    isActive(): boolean;
}

export interface SwitchingStageDeps {
    /** A painted stage on the scene the player stands in now; null when there is none. */
    painted(): Promise<StandingStage | null>;
    /** Travel to map stage `entryId` and stand a map stage there; null when it never came up. */
    map(entryId: string): Promise<StandingStage | null>;
    /** The scene the player stands in now, compared by identity: a painted stage belongs to one. */
    sceneNow(): unknown;
}

type Standing = { readonly kind: 'painted'; readonly scene: unknown; readonly on: StandingStage } | { readonly kind: 'map'; readonly map: string; readonly on: StandingStage };

export class SwitchingPackStage implements PackStage {
    private current: Standing | null = null;
    private ended = false;

    constructor(private readonly deps: SwitchingStageDeps) {}

    /** False once a map never came up, the stage under it went, or it was struck. */
    isActive(): boolean {
        return !this.ended && this.current?.on.isActive() !== false;
    }

    async setScene(act: ScenePackAct, scene: ScenePackScene): Promise<{ readonly missingPicture: ScenePackImageSlot | null }> {
        if (this.ended) return { missingPicture: null };
        const ref = scene.stage;
        const map = 'map' in ref ? ref.map : null;
        if (!this.standsFor(map)) {
            await this.takeDown();
            const on = map === null ? await this.deps.painted() : await this.deps.map(map);
            if (!on || this.ended) {
                if (on) await on.stage.strike();
                this.ended = true;
                return { missingPicture: null };
            }
            this.current = map === null ? { kind: 'painted', scene: this.deps.sceneNow(), on } : { kind: 'map', map, on };
        }
        return this.current!.on.stage.setScene(act, scene);
    }

    direct(block: Exclude<ScenePackDirection, { do: 'set' | 'prompt' }>): Promise<void> {
        return this.current?.on.stage.direct(block) ?? Promise.resolve();
    }

    speaking(line: StoryLine): void {
        this.current?.on.stage.speaking?.(line);
    }

    async strike(): Promise<void> {
        this.ended = true;
        await this.takeDown();
    }

    /** Is the stage up now the one `map` (null: painted) wants, still standing? */
    private standsFor(map: string | null): boolean {
        const current = this.current;
        if (!current || !current.on.isActive()) return false;
        if (map === null) return current.kind === 'painted' && current.scene === this.deps.sceneNow();
        return current.kind === 'map' && current.map === map;
    }

    private async takeDown(): Promise<void> {
        const current = this.current;
        this.current = null;
        if (current) await current.on.stage.strike();
    }
}
