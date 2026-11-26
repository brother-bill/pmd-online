import * as THREE from 'three';

import { BALANCE } from '../../config/balance.config';
import { lightingAtMinute } from '../lighting/lighting-clock';
import type { LightingFrame } from '../lighting/lighting.types';
import { isOutlineMesh } from './object-outline';
import { MODEL_FILE } from './pmd-model-library';

/**
 * The 3D look's diagnosis switches (doc 79, parent #4819: placed objects in
 * the room and the camp "don't feel like they're in the same area/room").
 * Each switch flips exactly ONE thing on a live view's renderer and scene,
 * so a capture with it flipped, beside one without, measures what that one
 * thing does to the picture. `scripts/probe-3d-look.cjs` drives them.
 *
 * Nothing in the game imports this module. It is loaded only by the e2e
 * probes (`__pmdTestApi.camp3d.look()` / `home3d.look()` /
 * `lakeside.look()`, debugHooks or the dev server), through
 * `camp-3d-probe.ts` / `home-3d-probe.ts` / `lakeside-probe.ts`, a dynamic
 * import, so it ships in no view's chunk (`camp-3d-chunk.spec.ts`,
 * `home-3d-chunk.spec.ts`, `lakeside-chunk.spec.ts`). Every switch starts at
 * `shipped`, which is the view as a player sees it, and `restore()` puts back
 * every object, material, light and hook a switch touched.
 */

/**
 * The town keyframe each of the camp's rows stands for, when the probe pins
 * the room's light (`home3d.setTimeOfDay`): the camp's own `timeCurve`
 * reads the town's `day` keyframe as its day row, `evening` as golden and
 * `night` as night, so a pinned room and a pinned camp are lit at one hour.
 * The room also takes `dusk`, the town's 19:00 keyframe (dusk whole, night
 * not yet), where its window's sun sets: the camp has no row for it.
 */
const PINNED_PHASE = { day: 'day', golden: 'evening', dusk: 'dusk', night: 'night' } as const;

/** The camp's three rows of light (`CampTimeOfDay`), and the room's dusk, by name: what a probe pins. */
export type PinnedTime = keyof typeof PINNED_PHASE;

/** The town's light at a pinned row's keyframe (`lightingAtMinute` at its minute): what the pinned room reads as `outdoorLight`. */
export function pinnedTownLight(time: PinnedTime): LightingFrame {
    const frame = BALANCE.lighting.keyframes.find(keyframe => keyframe.phase === PINNED_PHASE[time]);
    return lightingAtMinute(frame?.minute ?? 600, { reducedMotion: true });
}

/** What a view hands the switches: its renderer, its scene, its post chain, and the few objects a switch names. */
export interface LookTarget {
    readonly renderer: THREE.WebGLRenderer;
    readonly scene: THREE.Scene;
    /** The post chain's AO pass, where the view has one loaded (the camp and the room, wherever a setting wants AO or bloom); null otherwise. */
    post(): {
        readonly ambientOcclusion: boolean;
        setAmbientOcclusion(on: boolean): void;
    } | null;
    /** The view's flat ambient light (the room's), or null where it has none (the camp's fill is a hemisphere already). */
    readonly ambient: THREE.AmbientLight | null;
    /** The actors' billboard meshes drawn now. */
    sprites(): readonly THREE.Mesh[];
    /** What is drawn of one placed piece now, by instance id: its model where one stands, else its picture. */
    pieceObjects(instanceId: string): readonly THREE.Object3D[];
}

/** Each switch and the states it can take; `shipped` is always the first, and the default. */
export const LOOK_SWITCHES = {
    /**
     * (a) The renderer's tone curve: none, or plain ACES at the view's own exposure. Shipped is the graded
     * curve (`stage-grade.ts`: ACES and the time of day's grade), so `aces` is the grade switched off.
     */
    toneCurve: ['shipped', 'none', 'aces'],
    /**
     * (b) The glTF models' materials: as loaded (PBR, already matte under the load rule, doc 79 §8), a Lambert copy
     * (same map and colour), or the PBR material with metalness 0 (which the load rule has made a no-op).
     */
    modelMaterials: ['shipped', 'lambert', 'dielectric'],
    /** (c) The shadow map: off (no light casts, the renderer renders none). */
    shadowMap: ['shipped', 'off'],
    /** (d) The contact shadow blobs under pieces, actors and cover. */
    contactShadows: ['shipped', 'off'],
    /** (e) The post chain's AO pass (`stage-post.ts`'s GTAO, the camp's and the room's). */
    ambientOcclusion: ['shipped', 'off'],
    /** (f) A flat ambient light replaced by a sky/ground hemisphere fill of the same mean. */
    ambientFill: ['shipped', 'hemisphere'],
    /** (g) The scene's fog. */
    fog: ['shipped', 'off'],
    /** (h) The actors' sprite tint, forced to white. */
    spriteTint: ['shipped', 'white'],
    /** (i) Every unlit (MeshBasic) surface replaced by a lit (Lambert) copy. */
    unlit: ['shipped', 'lit'],
} as const satisfies Record<string, readonly ['shipped', ...string[]]>;

export type LookSwitchName = keyof typeof LOOK_SWITCHES;
export type LookSwitchState<N extends LookSwitchName = LookSwitchName> = (typeof LOOK_SWITCHES)[N][number];

/** What one `set` did: `applied` false when the view has nothing for it to flip (no fog to clear, no AO pass, already none). */
export interface LookSwitchReport {
    readonly name: LookSwitchName;
    readonly state: string;
    readonly applied: boolean;
    /** Objects, materials or lights it changed. */
    readonly touched: number;
    /** Why it was not applied, or what it skipped. */
    readonly note?: string;
}

/**
 * The share of the mean a hemisphere fill moves to its sky and away from
 * its ground (`ambientFill`): sky = ambient × (1 + split), ground =
 * ambient × (1 − split), so their mean, which is what a flat ambient gives
 * every normal, is the ambient's own colour and intensity.
 */
export const HEMISPHERE_SPLIT = 0.3;

/** A contact-shadow owner's group (`ContactShadows.group`): the pieces', the actors' and the camp's cover. */
const CONTACT_GROUP = /-(shadows|contacts)-group$/;

type MaterialSlot = THREE.Material | THREE.Material[];

function materialsOf(material: MaterialSlot | undefined): THREE.Material[] {
    return material ? (Array.isArray(material) ? material : [material]) : [];
}

/** Every material in `root`, marked for a rebuild: the shadow map's on/off and the light count are baked into programs. */
function recompile(root: THREE.Object3D): void {
    root.traverse(object => {
        for (const material of materialsOf((object as THREE.Mesh).material)) material.needsUpdate = true;
    });
}

/** Is this material's shader patched (`onBeforeCompile` set by its owner)? A copy of another type would lose the patch. */
function patched(material: THREE.Material): boolean {
    return material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
}

function underContactGroup(object: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = object; node; node = node.parent) if (CONTACT_GROUP.test(node.name)) return true;
    return false;
}

/** A Lambert copy of a lit or unlit material: its base state (`Material.copy`), its colour and its maps. */
function lambertOf(source: THREE.Material): THREE.MeshLambertMaterial {
    const copy = new THREE.MeshLambertMaterial();
    THREE.Material.prototype.copy.call(copy, source);
    const from = source as Partial<THREE.MeshStandardMaterial & THREE.MeshBasicMaterial>;
    if (from.color) copy.color.copy(from.color);
    copy.map = from.map ?? null;
    copy.alphaMap = from.alphaMap ?? null;
    copy.aoMap = from.aoMap ?? null;
    copy.lightMap = from.lightMap ?? null;
    if (from.emissive) copy.emissive.copy(from.emissive);
    copy.emissiveMap = from.emissiveMap ?? null;
    copy.emissiveIntensity = from.emissiveIntensity ?? 1;
    copy.normalMap = from.normalMap ?? null;
    if (from.normalScale) copy.normalScale.copy(from.normalScale);
    copy.flatShading = from.flatShading ?? false;
    copy.name = `${source.name}~look-lambert`;
    return copy;
}

/**
 * Swap `material` slots on the meshes `pick` chooses for copies made by
 * `copyOf` (one copy per source material, so a shared material stays
 * shared). The undo puts every original back and frees the copies.
 */
function swapMaterials(
    root: THREE.Object3D,
    pick: (mesh: THREE.Mesh, material: THREE.Material) => boolean,
    copyOf: (material: THREE.Material) => THREE.Material,
): { readonly touched: number; readonly skipped: number; readonly undo: () => void } {
    const copies = new Map<THREE.Material, THREE.Material>();
    const swapped: { mesh: THREE.Mesh; original: MaterialSlot }[] = [];
    let skipped = 0;
    root.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const slot = mesh.material as MaterialSlot;
        let changed = false;
        const next = materialsOf(slot).map(material => {
            if (!pick(mesh, material)) return material;
            if (patched(material)) {
                skipped++;
                return material;
            }
            let copy = copies.get(material);
            if (!copy) {
                copy = copyOf(material);
                copies.set(material, copy);
            }
            changed = true;
            return copy;
        });
        if (!changed) return;
        swapped.push({ mesh, original: slot });
        mesh.material = Array.isArray(slot) ? next : next[0];
    });
    return {
        touched: copies.size,
        skipped,
        undo: () => {
            for (const { mesh, original } of swapped) mesh.material = original;
            for (const copy of copies.values()) copy.dispose();
        },
    };
}

/** Is `object` inside a loaded glTF model (the library's clone, marked with its file)? */
function inModel(object: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = object; node; node = node.parent) if (node.userData[MODEL_FILE] !== undefined) return true;
    return false;
}

/**
 * The switches over one live view. `set` flips one switch to a state
 * (`shipped` undoes it); `restore` undoes every one, and the mask helpers'
 * hiding with them.
 */
export class LookSwitches {
    private readonly undo = new Map<LookSwitchName, () => void>();
    private readonly current = new Map<LookSwitchName, string>();
    /** Per-render hooks (the hemisphere's colours, the sprites' white), run from the scene's `onBeforeRender`. */
    private readonly hooks = new Map<LookSwitchName | 'hiddenSprites', () => void>();
    private sceneHook: THREE.Scene['onBeforeRender'] | null = null;
    private hidden: { object: THREE.Object3D; visible: boolean }[] = [];
    private outlines: THREE.Object3D[] = [];

    constructor(private readonly target: LookTarget) {}

    /** The state each switch is in now. */
    states(): Record<LookSwitchName, string> {
        const out = {} as Record<LookSwitchName, string>;
        for (const name of Object.keys(LOOK_SWITCHES) as LookSwitchName[]) out[name] = this.current.get(name) ?? 'shipped';
        return out;
    }

    set(name: LookSwitchName, state: string): LookSwitchReport {
        const states = LOOK_SWITCHES[name] as readonly string[] | undefined;
        if (!states) throw new Error(`no look switch '${name}'`);
        if (!states.includes(state)) throw new Error(`look switch '${name}' has no state '${state}' (${states.join(', ')})`);
        this.release(name);
        if (state === 'shipped') return { name, state, applied: true, touched: 0 };
        const report = this.apply(name, state);
        if (report.applied) this.current.set(name, state);
        return report;
    }

    /** Every switch back to `shipped`, and anything the mask helpers hid shown again. */
    restore(): void {
        for (const name of [...this.undo.keys()]) this.release(name);
        this.show();
        this.showOutlines();
    }

    /**
     * Hide the gold outline rings drawn now (`ObjectOutline`: the walk-up
     * prompt's target, the editor's highlight). They are UI, not the look,
     * and a ring goes with the piece it rings, so a mask taken with one up
     * would count the ring as the piece. `ObjectOutline.set` keeps a ring it
     * already made, so they stay hidden until `showOutlines` or `restore`.
     */
    hideOutlines(): number {
        let n = 0;
        this.target.scene.traverse(object => {
            if (!isOutlineMesh(object) || !object.visible) return;
            object.visible = false;
            this.outlines.push(object);
            n++;
        });
        return n;
    }

    showOutlines(): void {
        for (const object of this.outlines.splice(0)) object.visible = true;
    }

    /**
     * The mask helpers, not switches: hide one placed piece, or every actor,
     * so a capture with it gone beside one with it there says which pixels
     * are its own. `show` undoes it. Returns how many objects it hid.
     */
    hidePiece(instanceId: string): number {
        return this.hide(this.target.pieceObjects(instanceId));
    }

    /**
     * The view shows each actor again in its own draw (`mesh.visible =
     * actor.visible`), so the sprites are hidden again every render too,
     * after that draw, until `show`.
     */
    hideSprites(): number {
        const n = this.hide(this.target.sprites());
        if (n) this.hook('hiddenSprites', () => {
            for (const mesh of this.target.sprites()) mesh.visible = false;
        });
        return n;
    }

    show(): void {
        this.unhook('hiddenSprites');
        for (const { object, visible } of this.hidden.splice(0).reverse()) object.visible = visible;
    }

    private hide(objects: readonly THREE.Object3D[]): number {
        let n = 0;
        for (const object of objects) {
            if (!object.visible) continue;
            this.hidden.push({ object, visible: true });
            object.visible = false;
            n++;
        }
        return n;
    }

    private release(name: LookSwitchName): void {
        const undo = this.undo.get(name);
        this.undo.delete(name);
        this.current.delete(name);
        this.unhook(name);
        undo?.();
    }

    private hook(name: LookSwitchName | 'hiddenSprites', run: () => void): void {
        const scene = this.target.scene;
        if (!this.sceneHook) {
            const original = scene.onBeforeRender;
            this.sceneHook = original;
            scene.onBeforeRender = (...args) => {
                original.apply(scene, args);
                for (const hook of this.hooks.values()) hook();
            };
        }
        this.hooks.set(name, run);
        run();
    }

    private unhook(name: LookSwitchName | 'hiddenSprites'): void {
        if (!this.hooks.delete(name) || this.hooks.size > 0 || !this.sceneHook) return;
        this.target.scene.onBeforeRender = this.sceneHook;
        this.sceneHook = null;
    }

    private apply(name: LookSwitchName, state: string): LookSwitchReport {
        const { renderer, scene } = this.target;
        const no = (note: string): LookSwitchReport => ({ name, state, applied: false, touched: 0, note });
        const done = (touched: number, undo: () => void, note?: string): LookSwitchReport => {
            this.undo.set(name, undo);
            return note ? { name, state, applied: true, touched, note } : { name, state, applied: true, touched };
        };
        switch (name) {
            case 'toneCurve': {
                const curve = state === 'aces' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
                const was = renderer.toneMapping;
                if (was === curve) return no(`already ${state}`);
                renderer.toneMapping = curve;
                // Programs key on the tone curve; a rebuild makes sure every one sees it.
                recompile(scene);
                return done(1, () => {
                    renderer.toneMapping = was;
                    recompile(scene);
                }, `exposure ${renderer.toneMappingExposure.toFixed(3)}`);
            }
            case 'modelMaterials': {
                const swap = swapMaterials(
                    scene,
                    (mesh, material) => inModel(mesh) && (material as THREE.MeshStandardMaterial).isMeshStandardMaterial === true,
                    material => {
                        if (state === 'lambert') return lambertOf(material);
                        const copy = (material as THREE.MeshStandardMaterial).clone();
                        copy.metalness = 0;
                        copy.metalnessMap = null;
                        return copy;
                    },
                );
                if (!swap.touched) return no('no model material to swap');
                return done(swap.touched, swap.undo, swap.skipped ? `${swap.skipped} patched material(s) kept` : undefined);
            }
            case 'shadowMap': {
                if (!renderer.shadowMap.enabled) return no('no shadow map at this preset');
                const casting: THREE.Light[] = [];
                scene.traverse(object => {
                    const light = object as THREE.Light;
                    if (light.isLight && light.castShadow) casting.push(light);
                });
                renderer.shadowMap.enabled = false;
                for (const light of casting) light.castShadow = false;
                recompile(scene);
                return done(casting.length, () => {
                    renderer.shadowMap.enabled = true;
                    for (const light of casting) light.castShadow = true;
                    recompile(scene);
                });
            }
            case 'contactShadows': {
                const groups: THREE.Object3D[] = [];
                scene.traverse(object => {
                    if (CONTACT_GROUP.test(object.name) && object.visible) groups.push(object);
                });
                if (!groups.length) return no('no contact shadows drawn');
                for (const group of groups) group.visible = false;
                return done(groups.length, () => {
                    for (const group of groups) group.visible = true;
                });
            }
            case 'ambientOcclusion': {
                const post = this.target.post();
                if (!post || !post.ambientOcclusion) return no('no AO pass at this preset');
                post.setAmbientOcclusion(false);
                return done(1, () => post.setAmbientOcclusion(true));
            }
            case 'ambientFill': {
                const ambient = this.target.ambient;
                if (!ambient || !ambient.visible) return no('no flat ambient light');
                const hemi = new THREE.HemisphereLight();
                hemi.name = 'look-switch-hemisphere';
                hemi.position.set(0, 1, 0);
                scene.add(hemi);
                ambient.visible = false;
                // The view re-reads its ambient on its own clock (a room's mood, the hour): follow it every render.
                this.hook(name, () => {
                    hemi.color.copy(ambient.color).multiplyScalar(1 + HEMISPHERE_SPLIT);
                    hemi.groundColor.copy(ambient.color).multiplyScalar(1 - HEMISPHERE_SPLIT);
                    hemi.intensity = ambient.intensity;
                });
                return done(2, () => {
                    scene.remove(hemi);
                    hemi.dispose();
                    ambient.visible = true;
                });
            }
            case 'fog': {
                const fog = scene.fog;
                if (!fog) return no('no fog');
                scene.fog = null;
                return done(1, () => {
                    scene.fog = fog;
                });
            }
            case 'spriteTint': {
                const sprites = this.target.sprites();
                if (!sprites.length) return no('no sprites drawn');
                // The view writes each sprite's tint in its draw, before the render: white it after that, every render.
                this.hook(name, () => {
                    for (const mesh of this.target.sprites()) {
                        for (const material of materialsOf(mesh.material)) {
                            const tint = (material as THREE.ShaderMaterial).uniforms?.['uTint']?.value as THREE.Color | undefined;
                            tint?.setRGB(1, 1, 1);
                        }
                    }
                });
                return done(sprites.length, () => undefined);
            }
            case 'unlit': {
                const swap = swapMaterials(
                    scene,
                    (mesh, material) => (material as THREE.MeshBasicMaterial).isMeshBasicMaterial === true && !underContactGroup(mesh),
                    material => lambertOf(material),
                );
                if (!swap.touched) return no('no unlit surface');
                return done(swap.touched, swap.undo, swap.skipped ? `${swap.skipped} patched material(s) kept` : undefined);
            }
        }
    }
}
