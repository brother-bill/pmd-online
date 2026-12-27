import type { Scene } from 'phaser';
import { PMDAnimationDriver } from '../pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../types/grid';
import type { PokemonLoaderService } from '../pokemon-sprite/pokemon-loader.service';
import type { PokemonSpriteManager } from '../pokemon-sprite/pokemon-sprite-manager';
import { spriteVariantKey } from '../sprites/sprite-variant';
import type { SpriteVariant } from '../sprites/sprite-variant';
import { getPMDSpriteInfo } from '../pokemon-data';
import { selectAccessories } from '../../config/accessories.config';
import { wornAccessoryFit } from '../pokemon-sprite/pokemon-accessory-rig';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import type { StageGround } from './stage-ground';
import { STAGE_CURTAIN_DEPTH, clampToFrame, curtainRects } from './stage-frame';
import type { DrawnSize, StageFrame, StageRect } from './stage-frame';
import { offViewPoint } from './off-view';
import { stageDirection } from './stage-direction';
import type { StagePoint } from './stage-direction';
import type { OffViewMark } from './off-view';
import { CutsceneCancelledError, cutsceneRunFor, type CutsceneRun } from './cutscene-run';

export { stageDirection } from './stage-direction';
export type { StagePoint } from './stage-direction';

/**
 * How an actor meets a stage's ground (`StageGround`). Nothing changes on a
 * stage without one (a dungeon's, the beach's), where every walk is the
 * straight line it always was.
 *
 * - `ground` (the default): a walker. Spawned on the nearest spot it can
 *   stand on, and every walk goes round what is solid to the nearest spot
 *   it can stand on at the far end.
 * - `post`: stands exactly where it is put, which is somewhere the ground
 *   may not reach: a keeper's post behind a counter, a seat at a table, a
 *   Whiscash in his pond. A walk from there steps straight off the post onto
 *   the nearest ground and routes on; a walk back to the post routes to the
 *   ground beside it and steps on.
 *
 *   A walker can be given a post too (`spawn`'s `opts.post`): a seat off the
 *   ground it starts beside and steps onto later, the same way a keeper
 *   steps home (the hero sitting down on the Old Well's rim).
 * - `air`: not on the map at all: a flier or a floater (Jirachi, a Shuppet
 *   off a roof), or a cast set out on art drawn over the map (the guild's
 *   interior, a painted backdrop). Spawned where asked, and its walks are
 *   straight lines over everything.
 *
 * Depth follows from the same answer on a stage that sorts (`StageSort`,
 * every outdoor map's): whoever stands ON the map (`ground`, `post`) sorts
 * by feet with everything else standing there, so a walker passing behind a
 * house is drawn behind it, and the `depth` a script asks for is ignored.
 * Only an `air` actor keeps that depth. Pinned flat at 40 the cast drew over
 * every roof it passed behind (owner report 2026-11-06), the same bug W8 took
 * off the keepers ("behind from every side").
 */
export type StageFooting = 'ground' | 'post' | 'air';

/**
 * Puts a standing body and its shadow on their row by their feet: the map's
 * own y-sort (`sortMonByFeet` on an outdoor map). A stage that has one runs
 * it every frame for each actor standing on the map (`StageFooting`).
 */
export type StageSort = (sprite: Phaser.GameObjects.Sprite, shadow: Phaser.GameObjects.Sprite) => void;

/**
 * Who a stage actor is, as `CutsceneStage.spawn` cast it: an id unique on
 * its stage, the species as the script named it, its coat, and what it
 * wears (the catalog ids the driver accepted; empty for a bare actor) and
 * the player's nudges on them (`fit`, only when a worn slot is nudged).
 */
export interface StageActorCast {
    readonly id: string;
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly accessories: readonly string[];
    /** The worn slots' nudges (pmd-contracts `accessory-fit.ts`); absent is none. */
    readonly fit?: AccessoryFit;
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
 * A verb belongs to its scene's run (`cutscene-run.ts`): once the scene
 * shuts down it rejects with `CutsceneCancelledError`, a walk or fade under
 * way included.
 */
export class StageActor {
    direction: Direction8 = 'down';
    /** Walks under way: a walk left un-awaited may overlap the next one. */
    private walks = 0;
    /** Turns a script made (`face`); see `scriptTurns`. */
    private faced = 0;
    /** Stops the per-frame sort (`followFeet`), when one runs. */
    private releaseSort?: () => void;

    constructor(
        private readonly scene: Scene,
        readonly driver: PMDAnimationDriver,
        readonly sprite: Phaser.GameObjects.Sprite,
        readonly shadow: Phaser.GameObjects.Sprite,
        /** Default walk speed in world px/sec. */
        public walkSpeed = 72,
        /** Who it is; absent, an anonymous actor no other renderer keys on. */
        readonly cast: StageActorCast = { id: '', species: '', variant: {}, accessories: [] },
        /** The stage's ground, when it has one (`StageFooting`). */
        private readonly ground?: StageGround,
        readonly footing: StageFooting = 'ground',
        /**
         * The one spot off the ground it walks onto: where a `post` actor was
         * put, or a walker's seat (`spawn`'s `opts.post`).
         */
        readonly post?: StagePoint,
        /**
         * The art it plays on (`CutsceneStage.art`): every spot it is put
         * at or sent to is held to it and its wings (`clampToFrame`).
         */
        private readonly art?: StageRect,
    ) {}

    /** The scene run its verbs belong to (`cutsceneRunFor`). */
    private get run(): CutsceneRun {
        return cutsceneRunFor(this.scene);
    }

    /** How big it is drawn now, world px (what its wing is measured by). */
    get drawnSize(): DrawnSize {
        return { width: this.sprite.displayWidth, height: this.sprite.displayHeight };
    }

    /** `point` held to the stage's art and this actor's wings; `point` itself on a stage without art. */
    private held(point: StagePoint): StagePoint {
        return this.art ? clampToFrame(point, this.art, this.drawnSize) : { x: point.x, y: point.y };
    }

    /** Is a walk under way? */
    get moving(): boolean {
        return this.walks > 0;
    }

    /** This actor now, for a renderer other than Phaser (`CutsceneStage.actorFrames`). */
    frame(): StageActorFrame {
        return {
            ...this.cast,
            accessories: [...this.cast.accessories],
            ...(this.cast.fit ? { fit: { ...this.cast.fit } } : {}),
            x: this.sprite.x,
            y: this.sprite.y,
            dir: this.direction,
            moving: this.moving,
            alpha: this.sprite.visible ? this.sprite.alpha : 0,
        };
    }

    face(direction: Direction8): void {
        this.faced += 1;
        this.setFacing(direction);
    }

    /**
     * How many times a script has turned this actor (`face`, `faceToward`):
     * talk staging leaves a turn the script made alone (`talk-staging.ts`).
     */
    get scriptTurns(): number {
        return this.faced;
    }

    /** Talk staging's own turn, which is not counted as the script's. */
    turnForTalk(direction: Direction8): void {
        this.setFacing(direction);
    }

    private setFacing(direction: Direction8): void {
        this.direction = direction;
        this.driver.setIdle(direction);
    }

    /** Face toward a point without moving. */
    faceToward(point: StagePoint): void {
        this.face(stageDirection(point.x - this.sprite.x, point.y - this.sprite.y));
    }

    /**
     * Walk to the target; resolves on arrival. A straight line, unless the
     * stage has ground: then round whatever is solid, to the nearest spot
     * the actor can stand on (`StageFooting`).
     */
    walkTo(target: StagePoint, speedPxPerSec = this.walkSpeed): Promise<void> {
        return this.run.step(async () => {
            const legs = this.legsTo(target);
            if (legs.length === 0) return;
            this.walks += 1;
            try {
                for (const leg of legs) await this.walkLeg(leg, speedPxPerSec);
            } finally {
                this.walks -= 1;
            }
            this.driver.setIdle(this.direction);
        });
    }

    /** The straight legs a walk to `target` takes (`walkTo`). Empty: already there. */
    legsTo(to: StagePoint): StagePoint[] {
        const from = this.position;
        const target = this.held(to);
        const ground = this.footing === 'air' ? undefined : this.ground;
        let legs: StagePoint[];
        if (!ground) {
            legs = [{ x: target.x, y: target.y }];
        } else if (this.post && Math.hypot(target.x - this.post.x, target.y - this.post.y) < 1) {
            // Home to the post: to the ground beside it, then the step on.
            legs = [...ground.route(from, this.post), { x: this.post.x, y: this.post.y }];
        } else {
            legs = ground.route(from, target);
        }
        const out: StagePoint[] = [];
        let at = from;
        for (const leg of legs) {
            if (Math.hypot(leg.x - at.x, leg.y - at.y) < 1) continue;
            out.push(leg);
            at = leg;
        }
        return out;
    }

    /** One straight leg, facing along it. */
    private async walkLeg(target: StagePoint, speedPxPerSec: number): Promise<void> {
        const dx = target.x - this.sprite.x;
        const dy = target.y - this.sprite.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 1) return;
        this.direction = stageDirection(dx, dy);
        this.driver.playWalk(this.direction);
        await this.run.wait(new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: target.x,
                y: target.y,
                duration: (distance / speedPxPerSec) * 1000,
                ease: 'Linear',
                onComplete: () => resolve(),
            });
        }));
    }

    /** Walk through several waypoints in order (facing updates per leg). */
    walkPath(points: StagePoint[], speedPxPerSec = this.walkSpeed): Promise<void> {
        return this.run.step(async () => {
            for (const point of points) {
                await this.walkTo(point, speedPxPerSec);
            }
        });
    }

    get position(): StagePoint {
        return { x: this.sprite.x, y: this.sprite.y };
    }

    /**
     * Stand somewhere else at once, with no walk (a mark re-read off the
     * camera), held to the stage's art and this actor's wings.
     */
    placeAt(point: StagePoint): void {
        const at = this.held(point);
        this.sprite.setPosition(at.x, at.y);
        this.shadow.setPosition(at.x, at.y);
    }

    setAlpha(alpha: number): this {
        this.sprite.setAlpha(alpha);
        this.shadow.setAlpha(alpha * 0.5);
        return this;
    }

    /** Fade in or out where it stands (the shadow keeps its half). */
    fadeTo(alpha: number, durationMs: number): Promise<void> {
        return this.run.step(() => new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: this.sprite,
                alpha,
                duration: durationMs,
                onComplete: () => resolve(),
            });
            this.scene.tweens.add({ targets: this.shadow, alpha: alpha * 0.5, duration: durationMs });
        }));
    }

    /**
     * Sort this actor by its feet every frame (`StageSort`), walks included:
     * a body crossing a row changes places with what stands on it mid-step.
     * Released when the actor is struck.
     */
    followFeet(sort: StageSort): void {
        this.releaseSort?.();
        const events = this.scene.events;
        const tick = () => {
            if (this.sprite.scene) sort(this.sprite, this.shadow);
        };
        events.on('postupdate', tick);
        this.releaseSort = () => {
            events.off('postupdate', tick);
            this.releaseSort = undefined;
        };
        tick();
    }

    destroy(): void {
        this.releaseSort?.();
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
    /** The curtains past the art, while a cast is up (`StageFrame.curtain`). */
    private curtains: Phaser.GameObjects.Rectangle[] = [];
    /**
     * The art the cast plays on, world px (`stage-frame.ts`): the frame's
     * when one was given, else the ground's map. Every spot an actor is put
     * at or sent to is held to it and its wings. Absent: anywhere goes.
     */
    readonly art: StageRect | undefined;
    /** What is painted past the art over the cast, when anything is. */
    private readonly curtain: number | undefined;

    constructor(
        private readonly scene: Scene,
        private readonly loader: PokemonLoaderService,
        /**
         * The map's ground, for an outdoor map's story stage
         * (`DistrictScene.stageGround`): spots and walks keep to it
         * (`StageFooting`). Absent: every walk is a straight line.
         */
        readonly ground?: StageGround,
        /**
         * The map's y-sort, for the same stage (`StageSort`): everyone
         * standing on the map sorts with it. Absent: `depth` as asked.
         */
        private readonly sortByFeet?: StageSort,
        /**
         * The art the stage is painted on, for a stage whose art does not
         * reach the camera's edges on every screen (the beach): the cast is
         * held to it, and with `curtain` clipped to it (`stage-frame.ts`).
         * Absent, the ground's map is the art and nothing is curtained.
         */
        frame?: StageFrame,
    ) {
        this.art = frame?.art ?? ground?.bounds;
        this.curtain = frame?.curtain;
    }

    /**
     * Where `mark` is right now, out of sight for every one of `actors`
     * (their drawn widths; none given, the floor's): past the camera's
     * edge, or past the art's when that comes first (`offViewPoint`). Read
     * at the moment of use, so a window resized mid-scene is read as it is.
     */
    offView(mark: OffViewMark, actors: readonly (StageActor | null | undefined)[] = []): StagePoint {
        const run = cutsceneRunFor(this.scene);
        run.check();
        const camera = this.scene.cameras?.main;
        if (!camera) {
            run.cancel();
            throw new CutsceneCancelledError();
        }
        return offViewPoint(camera.worldView, mark, actors.map(actor => actor?.sprite.displayWidth ?? 0), {
            art: this.art,
        });
    }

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
     *
     * `opts.accessories` is what it wears: the cast member's saved look
     * (`AppearanceService.get(rosterId)`) for the player's own hero and
     * Partner, a peer's presence `accessories` for a stand-in, absent for an
     * NPC. Unknown ids are dropped and one piece per slot is kept
     * (`selectAccessories`), as everywhere else a look is drawn. Worn pieces
     * belong to the actor, not to its species' shared manager, so a bare NPC
     * of the same species beside it stays bare. `opts.fit` is that look's
     * player nudges (`parseAccessoryLook(...).fit`), kept on the cast member
     * for the worn slots and drawn by the driver; absent is no nudge.
     *
     * `opts.footing` is how it meets the ground (`StageFooting`): a walker by
     * default, so `at` moves to the nearest spot it can stand on when the
     * stage has ground and `at` is in a wall. It also decides `opts.depth`:
     * on a stage that sorts, only an `air` actor keeps it.
     *
     * `opts.post` gives a walker a seat off the ground: a walk to it routes to
     * the ground beside it and steps on, as a keeper walks home. A `post`
     * actor's post is always where it was put, and an `air` actor has none.
     */
    async spawn(
        species: string,
        at: StagePoint,
        opts: {
            facing?: Direction8;
            depth?: number;
            walkSpeed?: number;
            variant?: SpriteVariant;
            accessories?: readonly string[];
            fit?: AccessoryFit;
            footing?: StageFooting;
            post?: StagePoint;
        } = {},
    ): Promise<StageActor | null> {
        const manager = await this.loadManager(species, opts.variant);
        // The scene went while the sprite loaded: nothing is built on it.
        cutsceneRunFor(this.scene).check();
        if (!manager) return null;

        this.raiseCurtains();
        const footing = opts.footing ?? 'ground';
        const spot = this.spotFor(at, footing);
        const driver = new PMDAnimationDriver(this.scene, manager);
        const worn = selectAccessories(opts.accessories ?? []);
        const accessories = worn.map(def => def.id);
        const fit = wornAccessoryFit(worn, opts.fit);
        const hasFit = Object.keys(fit).length > 0;
        const { sprite, shadow } = driver.initSprites(spot.x, spot.y);
        driver.ensureAnimations();
        driver.setIdle(opts.facing ?? 'down');
        const sort = footing === 'air' ? undefined : this.sortByFeet;
        if (opts.depth !== undefined && !sort) driver.pinDepth(opts.depth);

        const actor = new StageActor(
            this.scene,
            driver,
            sprite,
            shadow,
            opts.walkSpeed,
            { id: String(++this.lastId), species, variant: { ...opts.variant }, accessories, ...(hasFit ? { fit } : {}) },
            this.ground,
            footing,
            footing === 'post' ? { ...spot } : footing === 'ground' && opts.post ? { ...opts.post } : undefined,
            this.art,
        );
        if (opts.facing) actor.direction = opts.facing;
        if (sort) actor.followFeet(sort);
        // After the feet sort: the rig follows the body's depth on
        // `postupdate`, so it has to listen after the sort that sets it, or a
        // hat sorts a frame behind its wearer on every row a walk crosses.
        driver.setAccessories(accessories, hasFit ? fit : undefined);
        this.actors.add(actor);
        return actor;
    }

    /**
     * Where an actor of this footing stands when a script puts it at `at`:
     * held to the art and the wings of an actor `size` big (the floor's when
     * not drawn yet, `clampToFrame`), then the nearest ground for a walker
     * on a stage with ground. Also for a script that moves an actor between
     * beats.
     */
    spotFor(at: StagePoint, footing: StageFooting = 'ground', size?: DrawnSize): StagePoint {
        const held = this.art ? clampToFrame(at, this.art, size) : { x: at.x, y: at.y };
        return footing === 'ground' && this.ground ? this.ground.nearest(held) : held;
    }

    /**
     * Move an actor between beats, without a walk: onto `spotFor(at)` for
     * its footing, so a walker set down in a wall lands beside it.
     */
    place(actor: StageActor, at: StagePoint): void {
        const spot = this.spotFor(at, actor.footing, actor.drawnSize);
        actor.sprite.setPosition(spot.x, spot.y);
        actor.shadow.setPosition(spot.x, spot.y);
    }

    /**
     * The cast on stage now, in spawn order, as copies (ticket #3303): what
     * the camp's 3D view draws while a story plays over it. Read-only — a
     * renderer that holds this list moves nobody.
     */
    actorFrames(): StageActorFrame[] {
        return [...this.actors].map(actor => actor.frame());
    }

    /** The actors on stage now, in spawn order (talk staging's bodies, `stageTalkBodies`). */
    liveActors(): readonly StageActor[] {
        return [...this.actors];
    }

    remove(actor: StageActor): void {
        actor.destroy();
        this.actors.delete(actor);
    }

    destroyAll(): void {
        for (const actor of this.actors) actor.destroy();
        this.actors.clear();
        for (const curtain of this.curtains) curtain.destroy();
        this.curtains = [];
        // Declarations belong to the scene that made them; a stage reused
        // for the next scene (dungeon.scene keeps one) starts clean.
        this.declared.clear();
        this.managers.clear();
    }

    /**
     * Paint the background past the art over the cast (`StageFrame.curtain`),
     * once, before the first actor of a cast is made: what stands in the
     * wings, or walks out of them, is clipped at the art's edge.
     */
    private raiseCurtains(): void {
        const color = this.curtain;
        if (color === undefined || !this.art || this.curtains.length > 0) return;
        this.curtains = curtainRects(this.art).map(rect =>
            this.scene.add.rectangle(rect.x, rect.y, rect.width, rect.height, color).setOrigin(0).setDepth(STAGE_CURTAIN_DEPTH),
        );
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

    /** Every manager this stage hands its actors from, for a sweep that must leave them (`PokemonLoaderService.sweepStretch`). */
    heldManagers(): PokemonSpriteManager[] {
        return [...this.managers.values()];
    }

    /** The non-base-coat managers this stage holds for a species. */
    private coatsOf(species: string): PokemonSpriteManager[] {
        return [...this.managers.entries()]
            .filter(([key]) => key !== species && key.startsWith(`${species}:`))
            .map(([, manager]) => manager);
    }
}
