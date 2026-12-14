import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type { OneShotDriver } from '../../../shared/lib/cutscene-stage/one-shot';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { stageDirection } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { playOneShot } from '../../../shared/lib/cutscene-stage/one-shot';
import { littleDance, type LittleDanceDriver } from '../../../shared/lib/cutscene-stage/little-dance';
import { BALANCE } from '../../../shared/config/balance.config';
import { cameraRumbleShape } from '../../../shared/lib/rendering/camera-rumble-curve';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { LegendRingLook } from '../../../shared/lib/cutscene-stage/legend-rings';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import type { JointBody } from '../../../shared/lib/sprites/body-joints';
import type { OffsetData } from '../../../shared/lib/sprites/accessory-pose';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { dungeonPropDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';

/**
 * The ONE player of the runner's staging directions (`KeeperStagingDirection`:
 * walk, face, emote, pan, shake, flash, anim, dance, rings), shared by the two runners
 * that play a Keeper scene: the boss floor's (`keeper-scene.ts`, `sayBeats`)
 * and a mid-run floor encounter's (`floor-encounter.ts`). Each builds a
 * `StagingHost` over its own stage; nothing here knows which floor it is on.
 *
 * Every direction is this client's own presentation, bounded at
 * `cutsceneBeatDeadlineMs`: nothing goes on the wire and nothing waits on a
 * teammate. A body that is not on stage is skipped, and the scene says its
 * lines anyway.
 */

// The contract is declared here, in the executor's own file, and
// re-exported from `keeper-scene.ts` and `boss-cutscene.ts`: this file
// imports neither, so the two runners can share it without an import cycle.

/** A cutscene-only NPC sprite (no turn-system entity behind it). */
export interface CutsceneActor {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    /**
     * Animation driver, when the actor needs to walk/face during staging.
     * The one-shot half (`OneShotDriver`) is what a Keeper scene's `{ anim }`
     * plays through; a stand-in without it only walks and stands.
     */
    driver?: OneShotDriver & Pick<LittleDanceDriver, 'holdFrame' | 'getWalkFrameCount'> & {
        playWalk(direction: Direction8): void;
        setIdle(direction: Direction8): void;
        preloadAnimations?(names: readonly string[]): Promise<void>;
        /** The way it faces now (`PMDAnimationDriver.facing`), read by talk staging. */
        readonly facing?: Direction8;
        /** Holding a pose talk staging must not stand up (`PMDAnimationDriver.posed`). */
        readonly posed?: boolean;
        /** The displayed atlas's joint dots (`PMDAnimationDriver.frameOffsets`), for a chain on its hands. */
        frameOffsets?(animName: string, textureKey: string): OffsetData | undefined;
    };
    destroy(): void;
}

/**
 * A body a Keeper scene's staging directions move (`keeper-scene.ts`,
 * `KeeperStagingDirection`): the Keeper, a cast member, the hero or the
 * Partner, each behind the same five verbs. Presentation only; a party
 * body's grid is kept in step by whoever builds it.
 */
export interface CutsceneBody {
    /** The body as an emote or a pan points at it, read live; null once it is gone. */
    target(): { readonly x: number; readonly y: number; readonly displayHeight?: number } | null;
    facing(): Direction8;
    face(direction: Direction8): void;
    /** Walk straight to a tile, or (`snap`, Reduce motion) stand there at once facing the way it would have walked. */
    walkTo(tile: GridPosition, opts: { speedPxPerSec: number; snap: boolean }): Promise<void>;
    /** One animation once (`fallback` when the manifest lacks `name`), then at rest; at most `maxMs`. */
    playOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void>;
    /** Fetch a scene's one-shots ahead of their first play: manifest names only, never a full load. */
    preloadAnimations(names: readonly string[]): Promise<void>;
    /**
     * The little dance (`little-dance.ts`) where it stands, then at rest
     * facing the way it faced; the two-step only when `reducedMotion`.
     * Absent on a body that cannot dance (a stand-in): `{ dance }` skips it.
     */
    dance?(opts: { reducedMotion: boolean }): Promise<void>;
    /**
     * The body's sprite and joint dots, for an effect bound to its hands or
     * neck (`keeper-chains.ts`), or null once it is gone. Absent on a body
     * with no sprite to read.
     */
    joints?(): JointBody | null;
}

/**
 * Who a staging direction moves or points at: `keeper`, `hero`, `partner`,
 * or a cast member by its `id` (`KeeperCastMember.id`, never `cast:<id>`);
 * on a floor that fields one, `guest` is the story guest (`story-guests.ts`).
 * A body that is not on stage (a cast member not entered yet, a Partner a
 * co-op run does not field) is skipped: the scene says its lines anyway.
 */
export type KeeperActorId = 'keeper' | 'hero' | 'partner' | (string & {});

/**
 * Where a `{ face }` turns: a direction, or toward one of the three leads,
 * or toward a floor's story guest (`guest`, `story-guests.ts`), a body only
 * a guest scene's host puts on stage.
 */
export type KeeperFaceTarget = Direction8 | 'hero' | 'partner' | 'keeper' | 'guest';

/** Is a `{ face }`'s target a body rather than a direction? */
export function isFaceLead(to: KeeperFaceTarget): to is 'hero' | 'partner' | 'keeper' | 'guest' {
    return to === 'hero' || to === 'partner' || to === 'keeper' || to === 'guest';
}

/**
 * The runner's in-dialogue directions (the dungeon side's shared contract):
 * each closes the open box batch like every direction, plays, and the next
 * line opens a new one.
 *
 * - `{ walk: id, to }` walks a body to a tile, `to` an offset in tiles from
 *   the Keeper's own tile (as `KeeperCastMember.offset` is). Under Reduce
 *   motion it stands there at once, facing the way it would have walked.
 * - `{ face: id, to }` turns a body to a direction, or toward the Keeper,
 *   the hero or the Partner.
 * - `{ emote: id, glyph }` pops a glyph over a body ('!', '?', '…', '♪').
 * - `{ pan: id }` eases the camera onto a body (a cut under Reduce motion).
 *   It is block-local like `{ black }`: the block's end hands the camera
 *   back to the scene's framing.
 * - `{ shake }` rumbles the camera, `light` (the swift mood's) or `heavy`
 *   (the loud mood's): the one soft rumble (`director.rumble`,
 *   `BALANCE.cameraRumble`), capped per scene and never stacked. The beat
 *   holds for the rumble's length either way. Dropped entirely under
 *   Reduce motion.
 * - `{ flash }` flashes the screen white once or twice (two at most, WCAG
 *   2.3.1's three flashes a second).
 * - `{ anim: id, name, fallback? }` plays one animation once (`Nod`,
 *   `Hop`, `Pose`) and stands the body back at rest. A species whose sprite
 *   manifest lacks `name` plays `fallback`, and with neither it stays at
 *   rest. Every name is declared up front (`keeperSceneAnimations` in
 *   `cutscene-assets.ts`), so no sprite is ever loaded whole for it.
 * - `{ dance: id }` does the little dance where the body stands (doc 71
 *   §15 item 9, `little-dance.ts`): two Walk frames held left and right as
 *   a wiggle, then one Hop, then at rest facing the way it faced. Any
 *   species (Walk and Hop are in every sprite); declared up front as
 *   `LITTLE_DANCE_ANIMATIONS`. Under Reduce motion the two-step only, with
 *   no hop. A body that cannot dance (a stand-in with no driver) is skipped.
 * - `{ rings: look, on? }` plays a legendary's ring effect on a body (the
 *   Keeper unless `on` names another): the title film's set pieces,
 *   `legend-rings.ts` (`sea` Kyogre's surge, `magma` Groudon's roar,
 *   `storm` Rayquaza's lightning; owner R12). Drawn behind every Pokémon;
 *   one still frame under Reduce motion. A host that cannot draw it (a
 *   floor encounter's, today) skips it.
 *
 * Every one is this client's own presentation: nothing goes on the wire,
 * nothing waits on a teammate, and each is `bounded`, so a party's readers
 * (`waitForBossReaders`) and votes see the same scene with or without them.
 * A walk moves the hero and the Partner for real (the boss floor resyncs
 * the grid when the scene ends, as it does after the walk-in). A floor
 * encounter's floor is live, so there a walk moves only a display-only actor
 * (the sleeper, the scene's body, a freed mini-boss's stand-in); both
 * runners play them through the one executor in `floor-staging.ts`.
 */
export type KeeperStagingDirection =
    | { walk: KeeperActorId; to: { x: number; y: number } }
    | { face: KeeperActorId; to: KeeperFaceTarget }
    | { emote: KeeperActorId; glyph: string }
    | { pan: KeeperActorId }
    | { shake: 'light' | 'heavy' }
    | { flash: 1 | 2 }
    | { anim: KeeperActorId; name: string; fallback?: string }
    | { dance: KeeperActorId }
    | { rings: LegendRingLook; on?: KeeperActorId };


/** The three ways a direction names a body: the two leads by role, anyone else by id. */
export interface StagingBodies {
    /** This client's leader. */
    hero(): CutsceneBody | null;
    /** The local Partner, or null when the run fields none. */
    partner(): CutsceneBody | null;
    /** The Keeper (`keeper`) or a cast member by its id, or null when it is not on stage. */
    actor(id: string): CutsceneBody | null;
}

/** What a staging direction plays on. */
export interface StagingHost {
    readonly bodies: StagingBodies;
    /** The tile a `{ walk }`'s `to` is an offset from: the Keeper's own. */
    readonly origin: GridPosition;
    readonly director: Pick<CutsceneDirector, 'wait' | 'flashWhite' | 'emote' | 'panTo' | 'rumble'>;
    camera(): Pick<Phaser.Cameras.Scene2D.Camera, 'stopFollow' | 'centerOn'>;
    /** Reduce motion (the in-game setting): walks snap, pans cut, shakes go. */
    reducedMotion(): boolean;
    /**
     * May a `{ walk }` move this body? Absent: every body on stage walks
     * (the boss floor, which resyncs the grid after the scene). A floor
     * encounter's floor is live, so only its display-only actors do.
     */
    mayWalk?(id: KeeperActorId): boolean;
    /** Hand the camera back to the scene's framing (`endStaging`, after a `{ pan }`). */
    reframe(): void;
    /**
     * Where the scene's framing will hold the view's center once `reframe`
     * runs (a live floor's follow on the leader, `followRestCenter`), or
     * null. Given, `returnFromStaging` eases there before it reframes, so
     * the follow takes over without a jump. Absent (the boss floor, whose
     * `reframe` eases on its own): the block's end only reframes.
     */
    followCenter?(): { x: number; y: number } | null;
    /**
     * Where a `{ pan }` onto a body at `at` (world px) aims: the point held on
     * the map the camera is kept on (the boss floor's `cameraTarget`), so the
     * view never travels past the floor. Absent: `at` itself.
     */
    panTarget?(at: { readonly x: number; readonly y: number }): { x: number; y: number };
    /**
     * Play a `{ rings }` look centered on `at` (a body's feet, world px),
     * resolving when it is over. Absent: the host cannot draw one, and the
     * direction is skipped.
     */
    legendRings?(look: LegendRingLook, at: { readonly x: number; readonly y: number }): Promise<void>;
}

/** What a block's staging directions leave for its end to undo. */
export interface StagingState {
    /** A `{ pan }` moved the camera off the scene's framing. */
    panned: boolean;
}

export function newStagingState(): StagingState {
    return { panned: false };
}

/** The body a staging direction names, or null when it is not on stage. */
export function keeperBody(bodies: StagingBodies, id: KeeperActorId): CutsceneBody | null {
    if (id === 'hero') return bodies.hero();
    if (id === 'partner') return bodies.partner();
    return bodies.actor(id);
}

/** Where a `{ face }` turns `body`: the direction, or toward the named lead (null when either is off stage, or they stand on one spot). */
function faceDirection(bodies: StagingBodies, body: CutsceneBody, to: KeeperFaceTarget): Direction8 | null {
    if (!isFaceLead(to)) return to;
    const from = body.target();
    const at = keeperBody(bodies, to)?.target();
    if (!from || !at) return null;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    return Math.hypot(dx, dy) < 1 ? null : stageDirection(dx, dy);
}

/**
 * Play one staging direction. Local and bounded, every one: a body that is
 * not on stage (or, under the host's `mayWalk`, may not walk) is skipped,
 * and a beat that cannot finish (a starved game loop) is given up on at
 * `cutsceneBeatDeadlineMs`.
 */
export async function playStagingDirection(host: StagingHost, entry: KeeperStagingDirection, state: StagingState): Promise<void> {
    const tuning = BALANCE.keeperDirections;
    if ('shake' in entry) {
        if (host.reducedMotion()) return;
        host.director.rumble(entry.shake, { reducedMotion: false });
        await bounded(host.director.wait(cameraRumbleShape(entry.shake).totalMs));
        return;
    }
    if ('flash' in entry) {
        await bounded(host.director.flashWhite(Math.min(entry.flash, 2), tuning.flash.ms, tuning.flash.gapMs));
        return;
    }
    if ('walk' in entry) {
        if (host.mayWalk && !host.mayWalk(entry.walk)) return;
        const tile: GridPosition = { x: host.origin.x + entry.to.x, y: host.origin.y + entry.to.y };
        const body = keeperBody(host.bodies, entry.walk);
        if (body) await bounded(body.walkTo(tile, { speedPxPerSec: tuning.walkPxPerSec, snap: host.reducedMotion() }));
        return;
    }
    if ('face' in entry) {
        const body = keeperBody(host.bodies, entry.face);
        const direction = body && faceDirection(host.bodies, body, entry.to);
        if (body && direction) body.face(direction);
        return;
    }
    if ('emote' in entry) {
        const at = keeperBody(host.bodies, entry.emote)?.target();
        if (at) await bounded(host.director.emote(at, entry.glyph, tuning.emoteHoldMs));
        return;
    }
    if ('rings' in entry) {
        const at = keeperBody(host.bodies, entry.on ?? 'keeper')?.target();
        if (at && host.legendRings) await bounded(host.legendRings(entry.rings, { x: at.x, y: at.y }));
        return;
    }
    if ('pan' in entry) {
        const body = keeperBody(host.bodies, entry.pan)?.target();
        if (!body) return;
        const at = host.panTarget?.(body) ?? { x: body.x, y: body.y };
        state.panned = true;
        if (host.reducedMotion()) {
            const camera = host.camera();
            camera.stopFollow();
            camera.centerOn(at.x, at.y);
        } else {
            await bounded(host.director.panTo(at, tuning.panMs));
        }
        return;
    }
    if ('dance' in entry) {
        const body = keeperBody(host.bodies, entry.dance);
        if (body?.dance) await bounded(body.dance({ reducedMotion: host.reducedMotion() }));
        return;
    }
    const body = keeperBody(host.bodies, entry.anim);
    if (body) await bounded(body.playOnce(entry.name, entry.fallback, tuning.animMaxMs));
}

/** A block's end: a pan is the block's, so the scene's own framing takes the camera back. */
export function endStaging(host: StagingHost, state: StagingState): void {
    if (!state.panned) return;
    state.panned = false;
    host.reframe();
}

/**
 * A block's end that played out: after a `{ pan }`, ease the camera onto
 * where the scene's framing will hold it (`StagingHost.followCenter`),
 * bounded, and only then reframe, so the re-armed follow does not move it
 * (owner playtest 2026-11-29, `follow-handback.ts`). Under Reduce motion,
 * or on a host with no follow point, it reframes at once, as `endStaging`.
 * A block that ended early still ends through `endStaging` in its
 * `finally`, which is a no-op once this has run. Stops before the reframe
 * once `live` goes false: that camera is no longer this block's.
 */
export async function returnFromStaging(host: StagingHost, state: StagingState, live: () => boolean = () => true): Promise<void> {
    if (!state.panned) return;
    const back = host.reducedMotion() ? null : host.followCenter?.() ?? null;
    if (back) await bounded(host.director.panTo(back, BALANCE.keeperDirections.panMs));
    if (live()) endStaging(host, state);
}

/** Which way an actor was last turned: a cutscene actor's driver keeps none it can be asked for. */
export interface FacingMemory {
    get(): Direction8;
    set(direction: Direction8): void;
}

/** A facing remembered on its own, starting where every cutscene actor is spawned: facing down. */
export function facingMemory(initial: Direction8 = 'down'): FacingMemory {
    let facing = initial;
    return {
        get: () => facing,
        set: direction => {
            facing = direction;
        },
    };
}

/**
 * A display-only actor (a Keeper or cast member on the boss floor's stage,
 * a floor encounter's sleeper or stand-in) as a `CutsceneBody`: tweened
 * straight to its tile, its facing kept by `facing`.
 */
export function cutsceneActorBody(
    scene: Pick<Phaser.Scene, 'tweens'>,
    wait: (ms: number) => Promise<void>,
    actor: CutsceneActor,
    facing: FacingMemory,
): CutsceneBody {
    const alive = () => actor.sprite.active;
    return {
        target: () => (alive() ? actor.sprite : null),
        facing: () => facing.get(),
        face: direction => {
            facing.set(direction);
            actor.driver?.setIdle(direction);
        },
        walkTo: async (tile, { speedPxPerSec, snap }) => {
            const x = tileToWorld(tile.x);
            const y = tileToWorld(tile.y);
            const dx = x - actor.sprite.x;
            const dy = y - actor.sprite.y;
            const distance = Math.hypot(dx, dy);
            if (distance < 1) return;
            const direction = stageDirection(dx, dy);
            facing.set(direction);
            const parts = [actor.sprite, actor.shadow];
            if (snap) {
                scene.tweens.killTweensOf(parts);
                for (const part of parts) part.setPosition(x, y);
                actor.driver?.setIdle(direction);
                return;
            }
            actor.driver?.playWalk(direction);
            await new Promise<void>(resolve => {
                scene.tweens.add({
                    targets: parts,
                    x,
                    y,
                    duration: Math.max(1, (distance / speedPxPerSec) * 1000),
                    ease: 'Linear',
                    onComplete: () => resolve(),
                });
            });
            if (alive()) actor.driver?.setIdle(direction);
        },
        playOnce: async (name, fallback, maxMs) => {
            if (!actor.driver) return;
            await playOneShot(actor.driver, { name, fallback, direction: facing.get(), maxMs }, wait, alive);
        },
        preloadAnimations: names => actor.driver?.preloadAnimations?.(names) ?? Promise.resolve(),
        dance: async ({ reducedMotion }) => {
            if (!actor.driver || !alive()) return;
            await littleDance(actor.driver, { facing: facing.get(), reducedMotion, wait, alive });
        },
        joints: () => (alive() ? actorJoints(actor) : null),
    };
}

/** A cutscene actor's sprite and joint dots, read off its driver. */
export function actorJoints(actor: CutsceneActor): JointBody {
    return {
        sprite: actor.sprite,
        offsets: (animation, texture) => actor.driver?.frameOffsets?.(animation, texture),
    };
}

/** The leader as a staged body: what `heroBody` reads off `DungeonPlayer`. */
export interface StagedLeader {
    readonly sprite?: { readonly active: boolean; readonly x: number; readonly y: number; readonly displayHeight?: number } | null;
    readonly direction: Direction8;
    readonly currentGridPosition: GridPosition;
    face(direction: Direction8): void;
    cinematicStandAt(x: number, y: number, direction?: Direction8): void;
    cinematicWalkTo(x: number, y: number, speedPxPerSec?: number): Promise<void>;
    cinematicPlayOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void>;
    preloadAnimations(names: readonly string[]): Promise<void>;
    /** The little dance where it stands (`DungeonPlayer.cinematicDance`); absent, `{ dance }` skips the leader. */
    cinematicDance?(reducedMotion: boolean): Promise<void>;
    /** The leader's sprite and joint dots (`DungeonPlayer.cinematicJoints`), or null with no sprite. */
    cinematicJoints?(): JointBody | null;
}

/**
 * The hero (this client's leader) as a `CutsceneBody`: a real walk on the
 * grid. The boss floor resyncs the grid after its scene; a floor encounter
 * never walks it (`StagingHost.mayWalk`).
 */
export function heroBody(player: StagedLeader): CutsceneBody {
    const dance = player.cinematicDance?.bind(player);
    return {
        target: () => (player.sprite?.active ? player.sprite : null),
        facing: () => player.direction,
        face: direction => player.face(direction),
        walkTo: async (tile, { speedPxPerSec, snap }) => {
            const from = player.currentGridPosition;
            if (from.x === tile.x && from.y === tile.y) return;
            if (snap) player.cinematicStandAt(tile.x, tile.y, stageDirection(tile.x - from.x, tile.y - from.y));
            else await player.cinematicWalkTo(tile.x, tile.y, speedPxPerSec);
        },
        playOnce: (name, fallback, maxMs) => player.cinematicPlayOnce(name, fallback, maxMs),
        preloadAnimations: names => player.preloadAnimations(names),
        ...(dance ? { dance: ({ reducedMotion }: { reducedMotion: boolean }) => dance(reducedMotion) } : {}),
        joints: () => player.cinematicJoints?.() ?? null,
    };
}

/** A turn-system entity as a staged body: what `liveEntityBody` reads off an `EnemyEntity`. */
export interface StagedEntity {
    readonly direction: Direction8;
    cinematicTarget(): { readonly x: number; readonly y: number; readonly displayHeight?: number } | null;
    cinematicFace(direction: Direction8): void;
    cinematicPlayOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void>;
    preloadAnimations(names: readonly string[]): Promise<void>;
    /** The little dance where it stands (`EnemyEntity.cinematicDance`); absent, `{ dance }` skips it. */
    cinematicDance?(reducedMotion: boolean): Promise<void>;
    /** Its sprite and joint dots (`EnemyEntity.cinematicJoints`), or null once it is gone. */
    cinematicJoints?(): JointBody | null;
}

/**
 * A body the turn engine owns on a live floor (a floor encounter's bound
 * mini-boss, the local Partner): it turns, emotes and poses, and it never
 * walks. Its tile is the engine's, so `walkTo` stands still; the floor's
 * `mayWalk` skips the direction before it gets here.
 */
export function liveEntityBody(entity: StagedEntity): CutsceneBody {
    const dance = entity.cinematicDance?.bind(entity);
    return {
        target: () => entity.cinematicTarget(),
        facing: () => entity.direction,
        face: direction => entity.cinematicFace(direction),
        walkTo: async () => undefined,
        playOnce: (name, fallback, maxMs) => entity.cinematicPlayOnce(name, fallback, maxMs),
        preloadAnimations: names => entity.preloadAnimations(names),
        ...(dance ? { dance: ({ reducedMotion }: { reducedMotion: boolean }) => dance(reducedMotion) } : {}),
        joints: () => entity.cinematicJoints?.() ?? null,
    };
}

// ─── A floor encounter's stage (`floor-encounter.ts`) ───

/**
 * What a mid-run floor lends a floor encounter's directions, read when a
 * block plays them. The floor is live (the turn engine runs, the party
 * stands where it stands), so its bodies are the engine's own.
 */
export interface FloorStage {
    /** The local leader. */
    hero(): CutsceneBody | null;
    /** The local ally, or null when the run fields none (a co-op run is leader-only). */
    partner(): CutsceneBody | null;
    /** A bound mini-boss's live body by its entity id, or null once it is off the board. */
    enemy(enemyId: string): CutsceneBody | null;
    readonly director: StagingHost['director'];
    camera: StagingHost['camera'];
    reducedMotion(): boolean;
    /** The floor's own framing back: the camera follows the leader again. */
    reframe(): void;
    /** Where that follow holds the view's center on the leader (`StagingHost.followCenter`), or null. */
    followCenter?(): { x: number; y: number } | null;
    /** One sound (`{ sfx }`, any `sound/battle` key). */
    sfx(key: string): void;
}

/** Who `keeper` is while a floor encounter's block plays. */
export interface FloorKeeper {
    /** The body, or null when it is not on stage (a slow sprite, a mini-boss already off the board). */
    body(): CutsceneBody | null;
    /** Its tile when the block began: a `{ walk }`'s `to` is an offset from it. */
    readonly origin: GridPosition;
    /**
     * A display-only actor (the sleeper, a `scene` body, a freed mini-boss's
     * stand-in), which a walk may move. The live mini-boss is the engine's.
     */
    readonly displayOnly: boolean;
}

/**
 * A floor encounter's walk policy: the floor is live, so a `{ walk }` moves
 * only a display-only Keeper. A walk on the live mini-boss, the hero or the
 * Partner is skipped (the turn engine owns their tiles); every other
 * direction plays on them.
 */
export function floorMayWalk(keeper: Pick<FloorKeeper, 'displayOnly'>): (id: KeeperActorId) => boolean {
    return id => id === 'keeper' && keeper.displayOnly;
}

/** The executor's host over a floor's stage: `keeper` is the encounter's body, there is no cast. */
export function floorStagingHost(stage: FloorStage, keeper: FloorKeeper): StagingHost {
    return {
        bodies: {
            hero: () => stage.hero(),
            partner: () => stage.partner(),
            actor: id => (id === 'keeper' ? keeper.body() : null),
        },
        origin: keeper.origin,
        director: stage.director,
        camera: () => stage.camera(),
        reducedMotion: () => stage.reducedMotion(),
        mayWalk: floorMayWalk(keeper),
        reframe: () => stage.reframe(),
        followCenter: () => stage.followCenter?.() ?? null,
    };
}

/** Does this staging direction point at `id`: move, turn, mark or frame it, or turn someone toward it? */
export function stagingNames(entry: KeeperStagingDirection, id: KeeperActorId): boolean {
    if ('walk' in entry) return entry.walk === id;
    if ('face' in entry) return entry.face === id || entry.to === id;
    if ('emote' in entry) return entry.emote === id;
    if ('pan' in entry) return entry.pan === id;
    if ('anim' in entry) return entry.anim === id;
    if ('dance' in entry) return entry.dance === id;
    if ('rings' in entry) return (entry.on ?? 'keeper') === id;
    return false;
}

// ─── A prop on a live floor (a Hiding floor's mask bush) ───

/** A story prop standing on a live floor's tile (`layFloorProp`). */
export interface FloorProp {
    /** Its image, while it stands. */
    readonly image: Phaser.GameObjects.Image;
    /** Take it off the floor: it pops out, or (Reduce motion) goes at once. Resolves once it is gone. */
    remove(): Promise<void>;
    /** Gone at once (the floor went away under it). */
    destroy(): void;
}

/** What `layFloorProp` lays on: the scene's display list and tweens. */
export type FloorPropScene = Pick<Phaser.Scene, 'add' | 'tweens'>;

/**
 * The art a floor prop is drawn with: its texture key, and the load that
 * puts it in the cache (true once it is there). The caller names it (a story
 * prop is `storyPropTextureKey` and `loadStoryProp`), so this file reads no
 * scene's art table.
 */
export interface FloorPropArt {
    readonly key: string;
    load(): Promise<boolean>;
}

/**
 * Lay a prop (a story prop, `STORY_PROPS`) on a live floor's `tile`: its bottom on
 * the tile's lower edge, sorted with the actors on that row as any
 * tile-sized prop is (`dungeonPropDepth`). It pops in (a short grow from
 * nothing, `inMs`), or under Reduce motion appears at once with no pop and
 * no tween. This client's own presentation: nothing goes on the wire. Null
 * when the art is not on the CDN, or `alive` went false while it loaded.
 */
export async function layFloorProp(
    scene: FloorPropScene,
    art: FloorPropArt,
    tile: GridPosition,
    opts: { reducedMotion: boolean; inMs: number; outMs: number; alive?: () => boolean },
): Promise<FloorProp | null> {
    if (!(await art.load())) return null;
    if (opts.alive && !opts.alive()) return null;
    const image = scene.add
        .image(tileToWorld(tile.x), tileToWorld(tile.y) + DungeonConfig.TILE.TILE_SIZE / 2, art.key)
        .setOrigin(0.5, 1)
        .setDepth(dungeonPropDepth(tile.y));
    let gone = false;
    const destroy = () => {
        if (gone) return;
        gone = true;
        scene.tweens.killTweensOf(image);
        image.destroy();
    };
    if (!opts.reducedMotion) {
        image.setScale(0).setAlpha(0);
        scene.tweens.add({ targets: image, scale: 1, alpha: 1, duration: opts.inMs, ease: 'Back.Out' });
    }
    return {
        image,
        destroy,
        remove: async () => {
            if (gone) return;
            if (opts.reducedMotion) {
                destroy();
                return;
            }
            scene.tweens.killTweensOf(image);
            await bounded(new Promise<void>(resolve => {
                scene.tweens.add({ targets: image, scale: 0, alpha: 0, duration: opts.outMs, ease: 'Back.In', onComplete: () => resolve() });
            }));
            destroy();
        },
    };
}
