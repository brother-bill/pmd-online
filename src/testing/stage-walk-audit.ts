import { vi } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../app/shared/config/balance.config';
import { CutsceneStage } from '../app/features/dungeon/lib/cutscene/cutscene-stage';
import type { StageActor, StageFooting, StagePoint } from '../app/features/dungeon/lib/cutscene/cutscene-stage';
import type { CutsceneDirector } from '../app/features/dungeon/lib/cutscene/cutscene-director';
import type { StageGround } from '../app/features/dungeon/lib/cutscene/stage-ground';
import { PokemonSpriteManager } from '../app/features/dungeon/lib/dungeon-player/pokemon-sprite-manager';
import type { PokemonLoaderService } from '../app/features/dungeon/lib/dungeon-player/pokemon-loader.service';
import { DEFAULT_BODY } from './station-reach';
import type { ReachGrid } from './station-reach';
import { fakePhaserScene, makeSpriteManifest } from './phaser-scene.fake';

/**
 * Play a story scene on a real `CutsceneStage` over a map's ground and
 * judge where its cast stood and walked (owner report 2026-11-06: Team
 * Alakazam through the square's walls).
 *
 * `stageRun` plays the scene for real, every tween finishing at once, and
 * records each actor's spawn and every leg of every walk off the actor
 * itself. `faults` then judges the record by `station-reach.ts`'s flood
 * (the oracle every map's reach spec uses), not by `StageGround` marking
 * its own homework:
 *
 * - a walker (`footing: 'ground'`) spawns somewhere the player could walk to;
 * - every leg a walker or a keeper walks is clear of every collider, its
 *   body sampled every pixel of the way;
 * - the one leg allowed through scenery is a keeper's step off or back onto
 *   its own post (`footing: 'post'`), and only from as far as the walk-up
 *   prompt reaches: the distance a player talks to that keeper across;
 * - fliers (`'air'`) walk straight over everything, which is what they are for.
 *
 * The square's scenes (`hub-cutscene-ground.spec.ts`) and the plots'
 * (`plot-cutscene-ground.spec.ts`) both run through here.
 */

/** One actor as the run saw it. */
export interface StagedCast {
    species: string;
    footing: StageFooting;
    post?: StagePoint;
    spawn: StagePoint;
    /** Each walk: where it started and the legs it took. */
    walks: { from: StagePoint; asked: StagePoint; legs: StagePoint[] }[];
}

/** What a scene is played with: the run's stage, a director that does nothing, a scene that swallows every call. */
export interface StageRunParts {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
}

/** A Phaser value nobody reads: any property, any call, chains forever; never a thenable. */
function inert(): unknown {
    const fn = function () {
        return proxy;
    };
    const proxy: unknown = new Proxy(fn, {
        get: (_target, key) => {
            if (key === 'then') return undefined;
            if (key === Symbol.toPrimitive) return () => 0;
            return proxy;
        },
        apply: () => proxy,
    });
    return proxy;
}

/** Fires a fade's completion at once, so `fadeCameraOut` resolves. */
function fakeCamera(): unknown {
    const listeners: (() => void)[] = [];
    const camera = {
        width: 960,
        height: 540,
        once: (_event: string, fn: () => void) => void listeners.push(fn),
        off: () => camera,
        fadeOut: () => {
            for (const fn of listeners.splice(0)) fn();
        },
    };
    return new Proxy(camera, { get: (target, key) => (key in target ? target[key as keyof typeof target] : inert()) });
}

/** Answers what the fake has, and swallows the rest. */
function lenient<T extends object>(target: T): T {
    return new Proxy(target, { get: (object, key) => (key in object ? object[key as keyof T] : inert()) });
}

/** Play a scene on a real stage over `ground`; every actor it cast, as recorded. */
export async function stageRun(ground: StageGround, play: (parts: StageRunParts) => Promise<unknown>): Promise<StagedCast[]> {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk', 'Sleep'], { id: '0025' }));
    const loader = {
        loadPokemon: async (s: Phaser.Scene, id: string, _name: string, opts?: { animations?: readonly string[] }) => {
            const manager = new PokemonSpriteManager(s, id, { animations: opts?.animations });
            manager.preloadManifest();
            s.load.start();
            await manager.initialize();
            return manager;
        },
    } as unknown as PokemonLoaderService;
    const stage = new CutsceneStage(fake.scene, loader, ground);
    const cast: StagedCast[] = [];
    const spawn = stage.spawn.bind(stage);
    stage.spawn = async (...args) => {
        const actor = await spawn(...args);
        if (actor) cast.push(record(actor, args[0]));
        return actor;
    };
    const camera = fakeCamera();
    const tweens = lenient(fake.scene.tweens);
    const add = lenient(fake.scene.add);
    const scene = new Proxy(fake.scene, {
        get: (target, key) => {
            if (key === 'cameras') return { main: camera };
            if (key === 'add') return add;
            if (key === 'tweens') return tweens;
            if (key === 'time') return { delayedCall: (_ms: number, fn: () => void) => (fn(), inert()), addEvent: () => inert() };
            return key in target ? target[key as keyof typeof target] : inert();
        },
    });
    const director = new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : vi.fn(async () => undefined)) });
    await play({ scene, stage, director: director as CutsceneDirector });
    return cast;
}

function record(actor: StageActor, species: string): StagedCast {
    const entry: StagedCast = { species, footing: actor.footing, post: actor.post, spawn: actor.position, walks: [] };
    const legsTo = actor.legsTo.bind(actor);
    actor.legsTo = target => {
        const from = actor.position;
        const legs = legsTo(target);
        entry.walks.push({ from, asked: { ...target }, legs });
        return legs;
    };
    return entry;
}

/** Is the walker's body, at this sprite position, inside a collider or off the map? (the flood's own test) */
function blockedAt(grid: ReachGrid, point: StagePoint): boolean {
    return grid.blocked(point.x + DEFAULT_BODY.dx, point.y + DEFAULT_BODY.dy);
}

/** Can the player walk to this sprite position from the flood's spawn? */
export function onGround(grid: ReachGrid, point: StagePoint): boolean {
    if (blockedAt(grid, point)) return false;
    // The flood's cells are 2px; a spot between cells stands on one beside it.
    return [0, -1, 1, -2, 2].some(dy => [0, -1, 1, -2, 2].some(dx => {
        const cell = grid.cellAt({ x: point.x + dx, y: point.y + dy });
        return cell >= 0 && grid.open[cell] === 1;
    }));
}

/** The first pixel of a straight leg where the body meets a collider, or null. */
export function firstBlock(grid: ReachGrid, a: StagePoint, b: StagePoint): StagePoint | null {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let i = 0; i <= steps; i++) {
        const point = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
        if (blockedAt(grid, point)) return { x: Math.round(point.x), y: Math.round(point.y) };
    }
    return null;
}

export const near = (a: StagePoint | undefined, b: StagePoint): boolean => !!a && Math.hypot(a.x - b.x, a.y - b.y) < 1;
export const fmt = (p: StagePoint): string => `(${Math.round(p.x)},${Math.round(p.y)})`;

/** Everything wrong with one run's cast, as readable lines. */
export function faults(grid: ReachGrid, cast: StagedCast[]): string[] {
    const out: string[] = [];
    for (const actor of cast) {
        if (actor.footing === 'air') continue;
        if (actor.footing === 'ground' && !onGround(grid, actor.spawn)) {
            out.push(`${actor.species} spawns off the ground at ${fmt(actor.spawn)}`);
        }
        for (const walk of actor.walks) {
            let at = walk.from;
            for (const leg of walk.legs) {
                const hit = firstBlock(grid, at, leg);
                const postStep = near(actor.post, at) || near(actor.post, leg);
                if (hit && postStep) {
                    const length = Math.hypot(leg.x - at.x, leg.y - at.y);
                    const ground = near(actor.post, at) ? leg : at;
                    if (length > BALANCE.walkUpPromptRadiusPx || !onGround(grid, ground)) {
                        out.push(`${actor.species} steps ${Math.round(length)}px off its post ${fmt(actor.post!)} to ${fmt(ground)}`);
                    }
                } else if (hit) {
                    out.push(`${actor.species} walks ${fmt(at)} → ${fmt(leg)} through a collider at ${fmt(hit)}`);
                }
                at = leg;
            }
            const end = walk.legs.at(-1) ?? walk.from;
            if (!near(actor.post, end) && !onGround(grid, end)) {
                out.push(`${actor.species} ends a walk off the ground at ${fmt(end)} (asked ${fmt(walk.asked)})`);
            }
        }
    }
    return out;
}
