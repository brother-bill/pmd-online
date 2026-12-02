import { bounded } from '../../../core/scenes/base/camera-fade';
import type { Scene, Tweens } from 'phaser';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { TUTORIAL_LINES } from '../../story/config/tutorial-lines';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { CutsceneStage, StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../shared/types/grid';
import type { MemoryRoom } from '../lib/tutorial/memory-room';
import type { GridPosition } from '../../../shared/types/grid';
import type { StoryScript } from '../../story/lib/story-script';
import { GraypatchWash } from '../../story/lib/graypatch-wash';

/**
 * The memory room's own graypatch: softer than Mt. Thunder's (the child is
 * only starting to forget), on while the leader is in the room, healed for
 * good when the child agrees to leave the circle.
 */
const MEMORY_WASH_AMOUNT = 0.55;
const MEMORY_WASH_IN_MS = 900;
const MEMORY_WASH_OUT_MS = 600;
const MEMORY_WASH_HEAL_MS = 2000;

export interface TutorialMemoryRoomDeps {
    scene: Scene;
    stage: CutsceneStage;
    say(lines: (string | StoryLine)[]): Promise<unknown>;
    script: Pick<StoryScript, 'partner' | 'hero' | 'as'>;
    child: { species: string; dexNo: number };
    onFound(): Promise<void>;
    /**
     * The graypatch reveal cue (`GRAYPATCH_REVEAL_SFX`), played as the
     * child's agreement starts giving the room its color back. Leaving the
     * room before that only steps the gray aside, and stays silent.
     */
    revealCue?(): void;
    /**
     * The leader's short scripted walk to its mark (`approachAt`, one tile
     * from the child) before the first line, so the child is spoken to up
     * close (owner 2026-12-02). Resolves to the tile the leader ends on.
     * Optional theater: a walk that throws or stalls leaves the scene to
     * play from wherever the leader stands, never unstarted.
     */
    takeMark?(at: GridPosition): Promise<GridPosition>;
}

/** A staged child, never a combat entity. The scene owns input locking. */
export class TutorialMemoryRoom {
    private state: 'armed' | 'presenting' | 'done' | 'destroyed' = 'armed';
    private loading?: Promise<void>;
    private loadingExpired = false;
    private actor?: StageActor;
    private circuit?: Tweens.TweenChain;
    private wash?: GraypatchWash;
    /** The child agreed to go home: the room's colour is back for good. */
    private healed = false;
    private leaderInside = false;

    constructor(
        private readonly deps: TutorialMemoryRoomDeps,
        private readonly room: Pick<MemoryRoom, 'childAt' | 'approachAt'>,
    ) {}

    /** Call on floor entry; safe to await again when the leader approaches. */
    start(): Promise<void> {
        return this.loading ??= this.loadChild();
    }

    /**
     * The scene starts by itself, from wherever the leader stands in the room
     * (owner 2026-12-02: players did not find the one tile that used to start
     * it, and the circling child read as walking past them). Await at the
     * scene's seam so dialog/reward failures propagate.
     */
    async update(playerPos: GridPosition): Promise<void> {
        if (this.state !== 'armed') return;
        this.state = 'presenting';
        await this.start();
        if (this.isDestroyed()) return;
        this.stopCircuit();
        const leaderAt = await this.takeMarks(playerPos);
        if (this.isDestroyed()) return;
        this.actor?.faceToward({ x: tileToWorld(leaderAt.x), y: tileToWorld(leaderAt.y) });

        const { script, child, say } = this.deps;
        const speak = script.as({ ...child, name: child.species });
        const lines = TUTORIAL_LINES.room;
        // The colour comes back the moment the child agrees to leave the
        // circle — as that line appears, not when the box closes
        const childHome: StoryLine = {
            ...speak(lines.childHome),
            onShow: () => this.healWash(),
        };
        await say([
            speak(lines.childFound),
            script.partner(lines.partnerQuestion),
            speak(lines.childTask),
            speak(lines.childMemory),
            script.hero(lines.hero),
            childHome,
            script.partner(lines.partnerHome),
        ]);
        if (this.isDestroyed()) return;
        this.state = 'done';
        await this.deps.onFound();
    }

    /**
     * The child steps back onto its own tile from wherever its circuit left
     * it, while the leader walks up to its mark. Both bounded, and neither
     * can keep the scene from starting.
     */
    private async takeMarks(from: GridPosition): Promise<GridPosition> {
        const child = this.actor ? this.actor.walkTo({ x: tileToWorld(this.room.childAt.x), y: tileToWorld(this.room.childAt.y) }) : undefined;
        const leader = this.deps.takeMark?.(this.room.approachAt);
        const [, leaderAt] = await Promise.all([
            child ? bounded(child).catch(() => undefined) : undefined,
            leader ? bounded(leader).catch(() => undefined) : undefined,
        ]);
        return leaderAt ?? from;
    }

    /**
     * Per-frame: is the leader inside the child's room? Washes the view to a
     * partial gray on the way in and gives it back on the way out, until the
     * child's agreement heals it for good. Pure presentation, local only.
     */
    trackLeader(inside: boolean): void {
        if (this.healed || this.isDestroyed() || inside === this.leaderInside) return;
        this.leaderInside = inside;
        if (inside) {
            this.wash ??= new GraypatchWash(this.deps.scene, { revealCue: () => this.deps.revealCue?.() });
            void this.wash.wash(MEMORY_WASH_AMOUNT, MEMORY_WASH_IN_MS);
        } else {
            // The gray steps aside for a leader walking out; nothing was healed
            void this.wash?.heal(MEMORY_WASH_OUT_MS, { silent: true });
        }
    }

    /** The wash, while it exists (specs and diagnostics). */
    get roomWash(): GraypatchWash | undefined {
        return this.wash;
    }

    private healWash(): void {
        if (this.healed) return;
        this.healed = true;
        const wash = this.wash;
        if (!wash) return;
        void wash.heal(MEMORY_WASH_HEAL_MS).then(() => {
            wash.destroy();
            if (this.wash === wash) this.wash = undefined;
        });
    }

    destroy(): void {
        this.state = 'destroyed';
        this.wash?.destroy();
        this.wash = undefined;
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
