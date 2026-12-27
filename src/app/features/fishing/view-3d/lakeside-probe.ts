import * as THREE from 'three';

import { LookSwitches, type LookTarget } from '../../../shared/lib/three/look-switches';
import type { PmdBillboard } from '../../../shared/lib/three/pmd-billboard';
import type { LakePaletteStop, LakeTwilight } from './lake-time';
import type { LakesideScene } from './lakeside-scene';
import { landHeight, type LakePlacement } from './lake-layout';
import { FISH_TIERS } from '../../../shared/config/fishing/fishing.config';
import { FISHING_3D } from '../config/fishing-3d.config';
import { FISHING_POOLS } from '../config/fishing-pools.generated';
import type { AnglerPhase } from '../lib/pier/lake-phase';
import { pierCatch, type PierAngler } from '../lib/pier/pier-anglers';
import { placeAnglers } from '../lib/pier/pier-places';
import type { OrbitPose } from '../../../shared/lib/three/pmd-orbit-camera';

/**
 * The lake probe's probe-only half (`__pmdTestApi.lakeside.look`,
 * `pinStop`, `freeze`, `toClient`, `frames`): doc 79's look switches over
 * the lake, for `scripts/probe-lake-look.cjs` (#4819). The view reaches
 * this module through a dynamic import, so it is a chunk of its own that no
 * player fetches (`lakeside-chunk.spec.ts`). The scene carries no accessor
 * for it: the members it reads are read here by name, as the camp's probe
 * reads the camp's (`camp-3d-probe.ts`).
 *
 * Everything here hangs off the scene object it was handed. A new scene (the
 * lake closed and opened again) starts unpinned and unfrozen.
 */

/** The night blend and twilight each of the four palette stops is (`lakePaletteLeg`: day 0, a twilight 0.5, night 1). */
export const LAKE_STOP_BLEND: Readonly<Record<LakePaletteStop, { readonly night: number; readonly twilight: LakeTwilight }>> = {
    day: { night: 0, twilight: 'dusk' },
    dawn: { night: 0.5, twilight: 'dawn' },
    dusk: { night: 0.5, twilight: 'dusk' },
    night: { night: 1, twilight: 'dusk' },
};

type Draw = (dtSec: number, nowMs: number) => void;
type PlaceCamera = (pose: Readonly<OrbitPose>) => void;
type SetNightTarget = (night: number, twilight?: LakeTwilight) => void;

/** What a probe keeps on one scene: its frame count, the frozen clock, the pinned stop and what the view asked for meanwhile. */
interface ProbeState {
    frames: number;
    frozenMs: number | null;
    pinned: LakePaletteStop | null;
    asked: { night: number; twilight: LakeTwilight } | null;
    /** A camera pose held in place of the view's (`poseLake`). */
    pose: OrbitPose | null;
    readonly setNightTarget: SetNightTarget;
}

const STATES = new WeakMap<LakesideScene, ProbeState>();

/** The scene's own members this module reads and swaps, by name. */
interface SceneMembers {
    draw: Draw;
    placeCamera: PlaceCamera;
    setNightTarget: SetNightTarget;
    night: number;
    nightTarget: number;
    twilight: LakeTwilight;
    applyPalette(): void;
    readonly scene: THREE.Scene;
    readonly stage: { readonly renderer: THREE.WebGLRenderer };
    readonly leader: PmdBillboard | null;
    readonly catchBillboard: PmdBillboard | null;
    readonly dressing: {
        readonly slots: ReadonlyMap<string, LakeSlotMembers>;
    };
}

/** One dressing slot, as `LakesideDressing` keeps it. */
interface LakeSlotMembers {
    readonly group: THREE.Group;
    readonly model: THREE.Object3D | null;
    readonly batches: readonly { readonly pieces: readonly LakePlacement[]; readonly shown: number }[];
}

function members(scene: LakesideScene): SceneMembers {
    return scene as unknown as SceneMembers;
}

/**
 * The scene's probe state, made the first time it is asked for: its drawn
 * frames are counted from then, and a frozen clock is handed to each draw
 * in place of the RAF time (the water, the grass, the sprites and the
 * tackle all read that one clock).
 */
function probeState(scene: LakesideScene): ProbeState {
    let state = STATES.get(scene);
    if (state) return state;
    const m = members(scene);
    const draw = m.draw;
    const placeCamera = m.placeCamera;
    const own: ProbeState = { frames: 0, frozenMs: null, pinned: null, asked: null, pose: null, setNightTarget: m.setNightTarget };
    m.draw = (dtSec, nowMs) => {
        own.frames++;
        draw.call(scene, dtSec, own.frozenMs ?? nowMs);
    };
    m.placeCamera = pose => placeCamera.call(scene, own.pose ?? pose);
    STATES.set(scene, own);
    state = own;
    return state;
}

/** Frames drawn since the probe first touched this scene. */
export function lakeFrames(scene: LakesideScene | null): number {
    return scene ? probeState(scene).frames : 0;
}

/**
 * Hold the lake's clock at `ms` on the scene's clock (null lets it run
 * again): the swell, the ripples, the grass's wind, the leader's frame and
 * the bobber all stand still, so two captures differ only by what a switch
 * or a hidden piece changed.
 */
export function freezeLake(scene: LakesideScene | null, ms: number | null): boolean {
    if (!scene) return false;
    const state = probeState(scene);
    const m = members(scene) as unknown as { startedAt: number };
    state.frozenMs = ms === null ? null : m.startedAt + ms;
    return true;
}

/**
 * Pin the sky at one of its four stops (null: back to the clock). While
 * pinned, the view's clock reads are kept, not applied; unpinning applies
 * the last one. The palette lands at once, with no fade.
 */
export function pinLakeStop(scene: LakesideScene | null, stop: LakePaletteStop | null): boolean {
    if (!scene) return false;
    const state = probeState(scene);
    const m = members(scene);
    if (stop === null) {
        if (!state.pinned) return true;
        state.pinned = null;
        m.setNightTarget = state.setNightTarget;
        const asked = state.asked;
        state.asked = null;
        if (asked) state.setNightTarget.call(scene, asked.night, asked.twilight);
        return true;
    }
    if (!state.pinned) {
        state.asked = { night: m.nightTarget, twilight: m.twilight };
        m.setNightTarget = (night, twilight = state.asked?.twilight ?? m.twilight) => {
            state.asked = { night, twilight };
        };
    }
    state.pinned = stop;
    const blend = LAKE_STOP_BLEND[stop];
    m.night = m.nightTarget = blend.night;
    m.twilight = blend.twilight;
    m.applyPalette();
    return true;
}

/**
 * Hold the lens at `pose` (azimuth and distance round the leader; the pitch
 * is the lake's own unless given), or null to give it back to the view's
 * camera. A capture of the shore needs a wider shot than the lake opens on.
 */
export function poseLake(scene: LakesideScene | null, pose: { az: number; dist: number; polar?: number } | null): boolean {
    if (!scene) return false;
    probeState(scene).pose = pose ? { az: pose.az, dist: pose.dist, polar: pose.polar ?? FISHING_3D.camera.pitch } : null;
    return true;
}

/** Where a world point lands in client px, or null behind the camera. */
export function lakeToClient(scene: LakesideScene | null, x: number, y: number, z: number): { x: number; y: number } | null {
    if (!scene) return null;
    const v = new THREE.Vector3(x, y, z).project(scene.camera);
    if (v.z > 1) return null;
    const rect = members(scene).stage.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
}

/** Doc 79's look switches over the lake: the target the switches act on, and their class. */
export interface LakeLook {
    /** The renderer, the scene, the leader (and a landed catch), and each dressing slot by its model id. */
    readonly target: LookTarget;
    readonly LookSwitches: typeof LookSwitches;
}

/**
 * The lake has no post chain and no flat ambient (its fill is a hemisphere
 * already). A "piece" is one dressing slot, by its model id (`lake_jetty`,
 * `crate`, …): every piece of that slot, model or placeholder.
 */
export function lakeLook(scene: LakesideScene | null): LakeLook | null {
    if (!scene) return null;
    const m = members(scene);
    probeState(scene);
    const target: LookTarget = {
        renderer: m.stage.renderer,
        scene: m.scene,
        post: () => null,
        ambient: null,
        sprites: () => [m.leader, m.catchBillboard].flatMap(billboard => (billboard ? [billboard.mesh] : [])),
        pieceObjects: slot => {
            const draw = m.dressing.slots.get(slot);
            return draw ? [draw.group] : [];
        },
    };
    return { target, LookSwitches };
}

/** One drawn piece of a slot, world units: its base's centre, its reach from it across, and its height. */
export interface LakeProbePiece {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly radius: number;
    readonly height: number;
    /** Drawn as the slot's model (false: its placeholder). */
    readonly model: boolean;
}

/**
 * Every shown piece of `slot`: where it stands and how big it is, read off
 * its model's box at the piece's scale (or, as a placeholder, off the
 * slot's drawn bounds). The capture script masks one of them and rings it.
 */
export function lakePieces(scene: LakesideScene | null, slot: string): LakeProbePiece[] {
    if (!scene) return [];
    const draw = members(scene).dressing.slots.get(slot);
    if (!draw) return [];
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const out: LakeProbePiece[] = [];
    for (const batch of draw.batches) {
        for (let i = 0; i < batch.shown; i++) {
            const piece = batch.pieces[i];
            if (draw.model) {
                draw.model.updateMatrixWorld(true);
                box.setFromObject(draw.model).getSize(size);
                const s = piece.modelScale;
                out.push({ x: piece.x, y: piece.y, z: piece.z, radius: (Math.max(size.x, size.z) * s) / 2, height: size.y * s, model: true });
            } else {
                box.setFromObject(draw.group).getSize(size);
                out.push({ x: piece.x, y: piece.y, z: piece.z, radius: Math.max(size.x, size.z) / 2, height: size.y, model: false });
            }
        }
    }
    return out;
}

/** What the made-up anglers do, one after the next, unless a phase is given. */
const STAGED_PHASES: readonly AnglerPhase[] = ['line-out', 'line-out', 'bite', 'line-out', 'reeling', 'landed'];

/**
 * Put `n` made-up anglers on the pier, arms and all, in the pond's own
 * species, each at the place the pier would give them (`placeAnglers`):
 * what the frame bench is read against (doc 108 §8). 0 clears it. The
 * view's own list replaces them the moment it changes.
 */
export function stageAnglers(scene: LakesideScene | null, n: number, phase?: AnglerPhase): boolean {
    if (!scene) return false;
    const pool = FISH_TIERS.flatMap(tier => FISHING_POOLS[tier]);
    const staged = Array.from({ length: n }, (_, i): PierAngler => {
        const species = pool[(i * 7) % pool.length].species;
        const doing = phase ?? STAGED_PHASES[i % STAGED_PHASES.length];
        return {
            arrival: i,
            peer: { peerId: `staged-${i}`, name: `Staged ${i}`, species, badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0 },
            party: false,
            phase: doing,
            held: doing === 'landed' ? pierCatch(pool[(i * 11 + 3) % pool.length].species, 0) : null,
            heldUntil: Infinity,
            place: null,
        };
    });
    scene.setPierArms(n > 0);
    scene.setAnglers(placeAnglers(staged, new Set()));
    return true;
}

/** The land's height at (x, z) (`landHeight`): where a ring point on the ground stands. */
export function lakeGround(x: number, z: number): number {
    return landHeight(x, z);
}
