import type { Scene } from 'phaser';
import { PMDAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import type { PokemonSpriteManager } from '../dungeon-player/pokemon-sprite-manager';
import { spriteVariantKey } from '../dungeon-player/sprite-variant';
import type { SpriteVariant } from '../dungeon-player/sprite-variant';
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
 * Who a stage actor is, as `CutsceneStage.spawn` cast it: an id unique on
 * its stage, the species as the script named it, and its coat.
 */
export interface StageActorCast {
    readonly id: string;
    readonly species: string;
    readonly variant: SpriteVariant;
}

/**
 * One stage actor as a renderer other than Phaser draws it (the camp's 3D
 * view, ticket #3303): the cast, where its feet stand in the scene's world
 * px, the way it faces, whether a walk is under way, and how opaque it is
 * (0 while its sprite is hidden). A copy, read off the sprite: nothing
 * here moves the actor.
 */
export interface StageActorFrame extends StageActorCast {
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
    readonly alpha: number;
}

/**
 * A cutscene-only pokemon (no turn-system entity, no physics body).
 * Every verb is awaitable so scripts read as beats; leave a walk
 * un-awaited to talk over it (`void actor.walkTo(...)` then `say(...)`).
 */
export class StageActor {
    direction: Direction8 = 'down';
    /** Walks under way: a walk left un-awaited may overlap the next one. */
    private walks = 0;

    constructor(
        private readonly scene: Scene,
        readonly driver: PMDAnimationDriver,
        readonly sprite: Phaser.GameObjects.Sprite,
        readonly shadow: Phaser.GameObjects.Sprite,
        /** Default walk speed in world px/sec. */
        public walkSpeed = 72,
        /** Who it is; absent, an anonymous actor no other renderer keys on. */
        readonly cast: StageActorCast = { id: '', species: '', variant: {} },
    ) {}

    /** Is a walk under way? */
    get moving(): boolean {
        return this.walks > 0;
    }

    /** This actor now, for a renderer other than Phaser (`CutsceneStage.actorFrames`). */
    frame(): StageActorFrame {
        return {
            ...this.cast,
            x: this.sprite.x,
            y: this.sprite.y,
            dir: this.direction,
            moving: this.moving,
            alpha: this.sprite.visible ? this.sprite.alpha : 0,
        };
    }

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
        this.walks += 1;
        try {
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
        } finally {
            this.walks -= 1;
        }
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

    /** Stand somewhere else at once, with no walk (a mark re-read off the camera). */
    placeAt(point: StagePoint): void {
        this.sprite.setPosition(point.x, point.y);
        this.shadow.setPosition(point.x, point.y);
    }

    setAlpha(alpha: number): this {
        this.sprite.setAlpha(alpha);
        this.shadow.setAlpha(alpha * 0.5);
        return this;
    }

    /** Fade in or out where it stands (the shadow keeps its half). */
    fadeTo(alpha: number, durationMs: number): Promise<void> {
        return new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: this.sprite,
                alpha,
                duration: durationMs,
                onComplete: () => resolve(),
            });
            this.scene.tweens.add({ targets: this.shadow, alpha: alpha * 0.5, duration: durationMs });
        });
    }

    destroy(): void {
        this.sprite.destroy();
        this.shadow.destroy();
    }
}

/**
 * What one cast member needs on screen: the species as the script spawns
 * it, and the manifest animation names the script plays on it.
 */
export interface CutsceneAnimationNeed {
    /** Species name, exactly as the script hands it to `spawn()`. */
    species: string;
    /** Manifest animation names the script plays (e.g. ['Idle','Walk','Hurt']). */
    animations: readonly string[];
}

/**
 * A scene's up-front animation declaration — what `ensureLoaded()` puts in
 * place before the first beat. Undefined/empty means "declares nothing",
 * which is every scene written before this existed: they spawn full casts
 * exactly as they always have.
 */
export type CutsceneAnimationDecl = readonly CutsceneAnimationNeed[];

/**
 * Scene-agnostic actor staging for scripted sequences (doc 13). Works in
 * the hub, dungeons, or any Phaser scene with a PokemonLoaderService —
 * pair it with CutsceneDirector (screen effects) and the story dialog
 * (`say`) to compose full scenes. Track spawned actors so `destroyAll()`
 * can strike the set even when a script bails early.
 *
 * The stage — not CutsceneDirector, which owns screen effects and has no
 * loader — is where a scene declares the animations it needs, because the
 * stage is what holds the cast and the PokemonLoaderService.
 */
export class CutsceneStage {
    private readonly actors = new Set<StageActor>();
    /** Declared animation sets by species (see `ensureLoaded`). */
    private readonly declared = new Map<string, readonly string[]>();
    /**
     * One manager per species AND coat for the life of the scene (see
     * `loadManager`), keyed `<species><spriteVariantKey>`.
     */
    private readonly managers = new Map<string, PokemonSpriteManager>();
    /** The last actor id handed out; ids are never reused on one stage. */
    private lastId = 0;

    constructor(
        private readonly scene: Scene,
        private readonly loader: PokemonLoaderService,
    ) {}

    /**
     * Load a scene's declared animations before it plays its first beat.
     *
     * Two things happen per species: the sprite load is SCOPED to the
     * declared set (a declaring scene stops paying for the ~35-animation
     * full load), and every declared name is guaranteed present on the
     * manager the scene's `spawn()` calls will reuse — including names a
     * cached, narrower manager loaded without.
     *
     * Declaring nothing keeps today's behaviour exactly: no declaration,
     * no scoping, full load at spawn.
     *
     * Failure posture matches the rest of the cutscene stack: a species
     * whose sprites will not load does not abort the scene (the loader
     * already resolves undefined and the script degrades to dialog).
     */
    async ensureLoaded(decl: CutsceneAnimationDecl = []): Promise<void> {
        for (const need of decl) {
            const merged = new Set([
                ...(this.declared.get(need.species) ?? []),
                ...need.animations,
            ]);
            this.declared.set(need.species, [...merged]);
        }

        await Promise.all(
            [...new Set(decl.map(need => need.species))].map(async species => {
                const manager = await this.loadManager(species);
                const names = this.declared.get(species) ?? [];
                await manager?.loadAnimations(names);
                // A coat already on stage (a shiny hero) shares the declaration.
                await Promise.all(
                    this.coatsOf(species).map(coat => coat.loadAnimations(names)),
                );
            }),
        );
    }

    /**
     * Run a scripted scene with its declared animations already in place.
     * `present(undefined, script)` is just `script()`.
     */
    async present<T>(decl: CutsceneAnimationDecl | undefined, script: () => Promise<T>): Promise<T> {
        await this.ensureLoaded(decl);
        return script();
    }

    /**
     * `opts.variant` is the actor's coat: `spriteVariantFor(castMember)` for
     * the player's own (a shiny hero is shiny in their story too), a peer's
     * `peerSpriteVariant` for a stand-in, absent for an NPC.
     */
    async spawn(
        species: string,
        at: StagePoint,
        opts: {
            facing?: Direction8;
            depth?: number;
            walkSpeed?: number;
            variant?: SpriteVariant;
        } = {},
    ): Promise<StageActor | null> {
        const manager = await this.loadManager(species, opts.variant);
        if (!manager) return null;

        const driver = new PMDAnimationDriver(this.scene, manager);
        const { sprite, shadow } = driver.initSprites(at.x, at.y);
        driver.ensureAnimations();
        driver.setIdle(opts.facing ?? 'down');
        if (opts.depth !== undefined) driver.pinDepth(opts.depth);

        const actor = new StageActor(this.scene, driver, sprite, shadow, opts.walkSpeed, {
            id: String(++this.lastId),
            species,
            variant: { ...opts.variant },
        });
        if (opts.facing) actor.direction = opts.facing;
        this.actors.add(actor);
        return actor;
    }

    /**
     * The cast on stage now, in spawn order, as copies (ticket #3303): what
     * the camp's 3D view draws while a story plays over it. Read-only — a
     * renderer that holds this list moves nobody.
     */
    actorFrames(): StageActorFrame[] {
        return [...this.actors].map(actor => actor.frame());
    }

    remove(actor: StageActor): void {
        actor.destroy();
        this.actors.delete(actor);
    }

    destroyAll(): void {
        for (const actor of this.actors) actor.destroy();
        this.actors.clear();
        // Declarations belong to the scene that made them; a stage reused
        // for the next scene (dungeon.scene keeps one) starts clean.
        this.declared.clear();
        this.managers.clear();
    }

    /**
     * The manager every actor of this species shares for the whole scene,
     * scoped on first load to whatever was declared for it (undefined →
     * the full load, as before).
     *
     * The scope is part of the loader's cache key, so a later, wider
     * declaration would otherwise land on a DIFFERENT manager while the
     * already-spawned actors keep the first — hence the per-scene cache
     * here, with `loadAnimations()` widening the one manager in place.
     */
    private async loadManager(
        species: string,
        variant?: SpriteVariant,
    ): Promise<PokemonSpriteManager | undefined> {
        const key = `${species}${spriteVariantKey(variant)}`;
        const cached = this.managers.get(key);
        if (cached) return cached;

        const info = getPMDSpriteInfo(species);
        const animations = this.declared.get(species);
        const opts = { ...variant, ...(animations ? { animations } : {}) };
        const manager = await this.loader.loadPokemon(
            this.scene,
            info.spriteId,
            species,
            Object.keys(opts).length > 0 ? opts : undefined,
        );
        if (manager) this.managers.set(key, manager);
        return manager;
    }

    /** The non-base-coat managers this stage holds for a species. */
    private coatsOf(species: string): PokemonSpriteManager[] {
        return [...this.managers.entries()]
            .filter(([key]) => key !== species && key.startsWith(`${species}:`))
            .map(([, manager]) => manager);
    }
}
