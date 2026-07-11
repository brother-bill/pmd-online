import type { Scene } from 'phaser';
import { PMDAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import { getPMDSpriteInfo } from '../../pokemon-data';

/**
 * A world-pixel position on the cutscene stage.
 *
 * Scripts should NOT hardcode these: each scene exposes named waypoints
 * resolved from live map data (hub stations/Tiled object layers, dungeon
 * grid tiles). When the map's structure changes, the waypoints move with
 * it and every script keeps working — that's the answer to "what happens
 * to authored walk targets when a new shop opens in the middle of the
 * hub." Cutscene walks are authored straight lines between waypoints and
 * deliberately ignore collision (classic cinematic staging); correctness
 * comes from anchoring the waypoints, not from pathfinding around them.
 */
export interface StagePoint {
    x: number;
    y: number;
}

export function stageDirection(dx: number, dy: number): Direction8 {
    const sx = Math.abs(dx) > Math.abs(dy) * 0.45 ? Math.sign(dx) : 0;
    const sy = Math.abs(dy) > Math.abs(dx) * 0.45 ? Math.sign(dy) : 0;
    if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
    if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
    return sx < 0 ? 'left' : 'right';
}

/**
 * A cutscene-only pokemon (no turn-system entity, no physics body).
 * Every verb is awaitable so scripts read as beats; leave a walk
 * un-awaited to talk over it (`void actor.walkTo(...)` then `say(...)`).
 */
export class StageActor {
    direction: Direction8 = 'down';

    constructor(
        private readonly scene: Scene,
        readonly driver: PMDAnimationDriver,
        readonly sprite: Phaser.GameObjects.Sprite,
        readonly shadow: Phaser.GameObjects.Sprite,
        /** Default walk speed in world px/sec. */
        public walkSpeed = 72,
    ) {}

    face(direction: Direction8): void {
        this.direction = direction;
        this.driver.setIdle(direction);
    }

    /** Face toward a point without moving. */
    faceToward(point: StagePoint): void {
        this.face(stageDirection(point.x - this.sprite.x, point.y - this.sprite.y));
    }

    /** Walk in a straight line to the target; resolves on arrival. */
    async walkTo(target: StagePoint, speedPxPerSec = this.walkSpeed): Promise<void> {
        const dx = target.x - this.sprite.x;
        const dy = target.y - this.sprite.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 1) return;

        this.direction = stageDirection(dx, dy);
        this.driver.playWalk(this.direction);
        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: target.x,
                y: target.y,
                duration: (distance / speedPxPerSec) * 1000,
                ease: 'Linear',
                onComplete: () => resolve(),
            });
        });
        this.driver.setIdle(this.direction);
    }

    /** Walk through several waypoints in order (facing updates per leg). */
    async walkPath(points: StagePoint[], speedPxPerSec = this.walkSpeed): Promise<void> {
        for (const point of points) {
            await this.walkTo(point, speedPxPerSec);
        }
    }

    get position(): StagePoint {
        return { x: this.sprite.x, y: this.sprite.y };
    }

    setAlpha(alpha: number): this {
        this.sprite.setAlpha(alpha);
        this.shadow.setAlpha(alpha * 0.5);
        return this;
    }

    destroy(): void {
        this.sprite.destroy();
        this.shadow.destroy();
    }
}

/**
 * Scene-agnostic actor staging for scripted sequences (doc 13). Works in
 * the hub, dungeons, or any Phaser scene with a PokemonLoaderService —
 * pair it with CutsceneDirector (screen effects) and the story dialog
 * (`say`) to compose full scenes. Track spawned actors so `destroyAll()`
 * can strike the set even when a script bails early.
 */
export class CutsceneStage {
    private readonly actors = new Set<StageActor>();

    constructor(
        private readonly scene: Scene,
        private readonly loader: PokemonLoaderService,
    ) {}

    async spawn(
        species: string,
        at: StagePoint,
        opts: { facing?: Direction8; depth?: number; walkSpeed?: number } = {},
    ): Promise<StageActor | null> {
        const info = getPMDSpriteInfo(species);
        const manager = await this.loader.loadPokemon(this.scene, info.spriteId, species);
        if (!manager) return null;

        const driver = new PMDAnimationDriver(this.scene, manager);
        const { sprite, shadow } = driver.initSprites(at.x, at.y);
        driver.ensureAnimations();
        driver.setIdle(opts.facing ?? 'down');
        if (opts.depth !== undefined) sprite.setDepth(opts.depth);

        const actor = new StageActor(this.scene, driver, sprite, shadow, opts.walkSpeed);
        if (opts.facing) actor.direction = opts.facing;
        this.actors.add(actor);
        return actor;
    }

    remove(actor: StageActor): void {
        actor.destroy();
        this.actors.delete(actor);
    }

    destroyAll(): void {
        for (const actor of this.actors) actor.destroy();
        this.actors.clear();
    }
}
