import { bounded } from '../base/camera-fade';
import type { Scene, Tweens } from 'phaser';
import { tileToWorld, DungeonConfig } from '../../../shared/config/dungeon.config';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { CutsceneStage, StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { MemoryRoom } from '../../../shared/lib/dungeon/tutorial/memory-room';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import type { StoryScript } from '../../../shared/lib/story/story-script';

export interface TutorialMemoryRoomDeps {
    scene: Scene;
    stage: CutsceneStage;
    say(lines: (string | StoryLine)[]): Promise<unknown>;
    script: Pick<StoryScript, 'partner' | 'hero' | 'as'>;
    child: { species: string; dexNo: number };
    onFound(): Promise<void>;
}

/** A staged child, never a combat entity. The scene owns input locking. */
export class TutorialMemoryRoom {
    private state: 'armed' | 'presenting' | 'done' | 'destroyed' = 'armed';
    private loading?: Promise<void>;
    private loadingExpired = false;
    private actor?: StageActor;
    private circuit?: Tweens.TweenChain;

    constructor(
        private readonly deps: TutorialMemoryRoomDeps,
        private readonly room: Pick<MemoryRoom, 'childAt' | 'approachAt'>,
    ) {}

    /** Call on floor entry; safe to await again when the leader approaches. */
    start(): Promise<void> {
        return this.loading ??= this.loadChild();
    }

    /** Await at the scene's approach seam so dialog/reward failures propagate. */
    async update(playerPos: GridPosition): Promise<void> {
        const approach = this.room.approachAt;
        if (this.state !== 'armed' || playerPos.x !== approach.x || playerPos.y !== approach.y) return;
        this.state = 'presenting';
        await this.start();
        if (this.isDestroyed()) return;
        this.stopCircuit();
        this.actor?.faceToward({ x: tileToWorld(approach.x), y: tileToWorld(approach.y) });

        const { script, child, say } = this.deps;
        const speak = script.as({ ...child, name: child.species });
        const lines = TUTORIAL_LINES.room;
        await say([
            speak(lines.childFound),
            script.partner(lines.partnerQuestion),
            speak(lines.childTask),
            speak(lines.childMemory),
            script.hero(lines.hero),
            speak(lines.childHome),
            script.partner(lines.partnerHome),
        ]);
        if (this.isDestroyed()) return;
        this.state = 'done';
        await this.deps.onFound();
    }

    destroy(): void {
        this.state = 'destroyed';
        this.stopCircuit();
        if (this.actor) this.deps.stage.remove(this.actor);
        this.actor = undefined;
    }

    private isDestroyed(): boolean {
        return this.state === 'destroyed';
    }

    private stopCircuit(): void {
        this.circuit?.destroy();
        this.circuit = undefined;
    }

    /** Loading is optional theater: a failed or stalled atlas leaves dialogue playable. */
    private async loadChild(): Promise<void> {
        const loaded = await bounded(this.spawnChild().then(() => true, () => false));
        if (loaded === true) return;
        this.loadingExpired = true;
        this.stopCircuit();
        if (this.actor) this.deps.stage.remove(this.actor);
        this.actor = undefined;
    }

    private async spawnChild(): Promise<void> {
        const { stage, child, scene } = this.deps;
        await stage.ensureLoaded([{ species: child.species, animations: CUTSCENE_WALK_ANIMATIONS }]);
        if (this.isDestroyed() || this.loadingExpired) return;
        const at = { x: tileToWorld(this.room.childAt.x), y: tileToWorld(this.room.childAt.y) };
        const actor = await stage.spawn(child.species, at);
        if (!actor) return; // Missing art still leaves the dialog playable.
        if (this.isDestroyed() || this.loadingExpired) {
            stage.remove(actor);
            return;
        }
        this.actor = actor;
        if (this.state !== 'armed') return;

        // Smeargle's base CDN atlas has Idle and an eight-direction Walk.
        // A one-tile square stays east of the leader's approach tile.
        const side = DungeonConfig.TILE.TILE_SIZE;
        const leg = (x: number, y: number, direction: Direction8) => ({
            x, y,
            duration: side / actor.walkSpeed * 1000,
            onStart: () => actor.driver.playWalk(direction),
        });
        this.circuit = scene.tweens.chain({
            targets: [actor.sprite, actor.shadow],
            loop: -1,
            tweens: [
                leg(at.x + side, at.y, 'right'),
                leg(at.x + side, at.y + side, 'down'),
                leg(at.x, at.y + side, 'left'),
                leg(at.x, at.y, 'up'),
            ],
        });
    }
}
