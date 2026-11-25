import * as THREE from 'three';

import { RIM, STAND_FROM, ringOf } from '../scenes/colosseum-layout';
import { heightAt } from './colosseum-3d-arena';
import type { Colosseum3dScene } from './colosseum-3d-scene';

/**
 * The Colosseum's look probe (`__pmdTestApi.colosseum3d.look()`), doc 79's
 * method on this view: one switch at a time over the live renderer and
 * scene, mask helpers that hide one kind of card, and the screen points a
 * capture is sampled at. `scripts/probe-colosseum-3d-look.cjs` drives it.
 *
 * The view reaches this module through a dynamic import, so it is a chunk
 * of its own that no player fetches (`colosseum-3d-chunk.spec.ts`). The
 * scene carries no accessor for it; the members it reads are read here by
 * name. Every switch starts at `shipped`, and `restore()` puts back
 * everything a switch or a hide touched.
 */

/** Each switch and the states it takes; `shipped` first. */
export const COLOSSEUM_LOOK_SWITCHES = {
    /** The renderer's tone curve: none, or ACES at the view's exposure. */
    toneCurve: ['shipped', 'none', 'aces'],
    /** The scene's fog. */
    fog: ['shipped', 'off'],
    /** The contact cues: the blobs under fighters, hosts, props and the crowd. */
    contact: ['shipped', 'off'],
    /** The cards' light (`uLight` on a card's program) forced to white: the cards unlit, the arena still lit. */
    cardLight: ['shipped', 'unlit'],
    /** The sun's shadow map: off. */
    shadowMap: ['shipped', 'off'],
    /**
     * Everything as its own albedo: the stone's Lambert as an unlit copy with
     * the same map and colours, the cards unlit, no fog and no tone curve.
     * What each part of the picture is painted, so a capture's ratio to this
     * one is the light it takes.
     */
    albedo: ['shipped', 'flat'],
} as const satisfies Record<string, readonly ['shipped', ...string[]]>;

export type ColosseumLookSwitch = keyof typeof COLOSSEUM_LOOK_SWITCHES;

/** What one kind of mask hides: a role's cards (`fighter`, `host`, `prop`, `particle`), one fighter (`fighter:<id>`) or the crowd. */
export type ColosseumMaskKind = 'fighter' | 'host' | 'prop' | 'particle' | 'crowd' | `fighter:${string}`;

export interface ColosseumLookReport {
    readonly name: string;
    readonly state: string;
    readonly applied: boolean;
    readonly touched: number;
    readonly note?: string;
}

/** Client px. */
export interface ProbePoint {
    readonly x: number;
    readonly y: number;
}

/** Where a capture is sampled: each fighter's feet and the floor round them, the props' feet, the floor and the stands' seat tops. */
export interface ColosseumProbePoints {
    readonly fighters: readonly { readonly id: string; readonly feet: ProbePoint; readonly ring: readonly ProbePoint[]; readonly tilePx: number }[];
    readonly props: readonly { readonly role: string; readonly feet: ProbePoint; readonly ring: readonly ProbePoint[] }[];
    readonly floor: readonly ProbePoint[];
    readonly stands: readonly ProbePoint[];
}

function materialsOf(mesh: THREE.Object3D): THREE.Material[] {
    const material = (mesh as THREE.Mesh).material;
    return material ? (Array.isArray(material) ? material : [material]) : [];
}

function recompile(root: THREE.Object3D): void {
    root.traverse(object => {
        for (const material of materialsOf(object)) material.needsUpdate = true;
    });
}

/** An unlit copy of a Lambert material: the same map, colour, vertex colours and base state. */
function flatOf(source: THREE.MeshLambertMaterial): THREE.MeshBasicMaterial {
    const copy = new THREE.MeshBasicMaterial();
    THREE.Material.prototype.copy.call(copy, source);
    copy.color.copy(source.color);
    copy.map = source.map;
    copy.vertexColors = source.vertexColors;
    copy.fog = false;
    return copy;
}

export class ColosseumLookSwitches {
    private readonly undo = new Map<string, () => void>();
    private readonly hooks = new Map<string, () => void>();
    private original: THREE.Scene['onBeforeRender'] | null = null;

    constructor(private readonly view: Colosseum3dScene) {}

    private get renderer(): THREE.WebGLRenderer {
        return this.view['renderer'];
    }

    private get scene(): THREE.Scene {
        return this.view['scene'];
    }

    states(): Record<string, string> {
        const out: Record<string, string> = {};
        for (const name of Object.keys(COLOSSEUM_LOOK_SWITCHES)) out[name] = this.undo.has(name) ? 'flipped' : 'shipped';
        return out;
    }

    set(name: ColosseumLookSwitch, state: string): ColosseumLookReport {
        const states = COLOSSEUM_LOOK_SWITCHES[name] as readonly string[] | undefined;
        if (!states?.includes(state)) throw new Error(`no colosseum look switch ${name}=${state}`);
        this.release(name);
        if (state === 'shipped') return { name, state, applied: true, touched: 0 };
        return this.apply(name, state);
    }

    /** Hide one kind of card (every render, after the view poses it) until `show`; kinds add up. */
    hide(kind: ColosseumMaskKind): number {
        const pick = this.picker(kind);
        let n = 0;
        this.scene.traverse(object => {
            if (pick(object) && object.visible) n++;
        });
        if (!n) return 0;
        this.hook(`mask:${kind}`, () => {
            this.scene.traverse(object => {
                if (pick(object)) object.visible = false;
            });
        });
        return n;
    }

    /** Show one kind again, or every kind; the view shows a card again in its next pose. */
    show(kind?: ColosseumMaskKind): void {
        for (const name of [...this.hooks.keys()]) if (name === `mask:${kind}` || (!kind && name.startsWith('mask:'))) this.unhook(name);
        if (!kind || kind === 'crowd') for (const batch of this.view['crowd']) batch.mesh.visible = true;
    }

    restore(): void {
        for (const name of [...this.undo.keys()]) this.release(name);
        this.show();
    }

    /** The sample points, client px: the canvas's rect is the caller's. */
    points(rect: { left: number; top: number; width: number; height: number }): ColosseumProbePoints | null {
        const layout = this.view['layout'];
        if (!layout) return null;
        const camera = this.view['camera'];
        const v = new THREE.Vector3();
        const at = (x: number, y: number, z: number): ProbePoint | null => {
            v.set(x, y, z).project(camera);
            if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
            return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (0.5 - v.y * 0.5) * rect.height };
        };
        const ring = (x: number, z: number, r: number, y = 0): ProbePoint[] => {
            const out: ProbePoint[] = [];
            for (let i = 0; i < 12; i++) {
                const a = (i / 12) * Math.PI * 2;
                const p = at(x + Math.cos(a) * r, y + 0.01, z + Math.sin(a) * r * 0.8);
                if (p) out.push(p);
            }
            return out;
        };
        const fighters: ColosseumProbePoints['fighters'][number][] = [];
        for (const mesh of this.cards()) {
            if (mesh.name !== 'fighter' || !mesh.visible) continue;
            const anchor = (mesh.material as THREE.ShaderMaterial).uniforms['uAnchor']?.value as THREE.Vector3 | undefined;
            if (!anchor) continue;
            const feet = at(anchor.x, anchor.y, anchor.z);
            const east = at(anchor.x + 1, anchor.y, anchor.z);
            if (!feet || !east) continue;
            fighters.push({ id: String(mesh.userData['id']), feet, ring: ring(anchor.x, anchor.z, 0.95, anchor.y), tilePx: Math.hypot(east.x - feet.x, east.y - feet.y) });
        }
        const props: ColosseumProbePoints['props'][number][] = [];
        for (const mesh of this.cards()) {
            if (mesh.name !== 'prop' || !mesh.visible) continue;
            const anchor = (mesh.material as THREE.ShaderMaterial).uniforms['uAnchor']?.value as THREE.Vector3 | undefined;
            const feet = anchor ? at(anchor.x, anchor.y, anchor.z) : null;
            if (anchor && feet) props.push({ role: 'prop', feet, ring: ring(anchor.x, anchor.z, 0.8, anchor.y) });
        }
        const floor: ProbePoint[] = [];
        const { pit } = layout;
        for (let ty = pit.y; ty < pit.y + pit.h; ty++) {
            for (let tx = pit.x; tx < pit.x + pit.w; tx++) {
                const p = at(tx + 0.5, 0, ty + 0.5);
                if (p) floor.push(p);
            }
        }
        const stands: ProbePoint[] = [];
        for (let ty = 0; ty < layout.gridH; ty++) {
            for (let tx = 0; tx < layout.gridW; tx++) {
                const d = ringOf(layout, tx, ty);
                if (d < STAND_FROM || d >= RIM) continue;
                const h = heightAt(layout, tx, ty);
                const p = h > 0 ? at(tx + 0.5, h, ty + 0.5) : null;
                if (p) stands.push(p);
            }
        }
        return { fighters, props, floor, stands };
    }

    private cards(): THREE.Mesh[] {
        return [...(this.view['cards'] as Map<object, { mesh: THREE.Mesh }>).values()].map(card => card.mesh);
    }

    private picker(kind: ColosseumMaskKind): (object: THREE.Object3D) => boolean {
        if (kind === 'crowd') return object => object.name === 'crowd';
        if (kind.startsWith('fighter:')) {
            const id = kind.slice('fighter:'.length);
            return object => object.name === 'fighter' && String(object.userData['id']) === id;
        }
        return object => object.name === kind && (object as THREE.Mesh).isMesh === true;
    }

    private hook(name: string, run: () => void): void {
        const scene = this.scene;
        if (!this.original) {
            const original = scene.onBeforeRender;
            this.original = original;
            scene.onBeforeRender = (...args) => {
                original.apply(scene, args);
                for (const hook of this.hooks.values()) hook();
            };
        }
        this.hooks.set(name, run);
        run();
    }

    private unhook(name: string): void {
        if (!this.hooks.delete(name) || this.hooks.size > 0 || !this.original) return;
        this.scene.onBeforeRender = this.original;
        this.original = null;
    }

    private release(name: string): void {
        const undo = this.undo.get(name);
        this.undo.delete(name);
        this.unhook(name);
        undo?.();
    }

    private apply(name: ColosseumLookSwitch, state: string): ColosseumLookReport {
        const { renderer, scene } = this;
        const no = (note: string): ColosseumLookReport => ({ name, state, applied: false, touched: 0, note });
        const done = (touched: number, undo: () => void, note?: string): ColosseumLookReport => {
            this.undo.set(name, undo);
            return note ? { name, state, applied: true, touched, note } : { name, state, applied: true, touched };
        };
        switch (name) {
            case 'toneCurve': {
                const curve = state === 'aces' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
                const was = renderer.toneMapping;
                if (was === curve) return no(`already ${state}`);
                renderer.toneMapping = curve;
                recompile(scene);
                return done(1, () => {
                    renderer.toneMapping = was;
                    recompile(scene);
                }, `exposure ${renderer.toneMappingExposure.toFixed(3)}`);
            }
            case 'fog': {
                const fog = scene.fog;
                if (!fog) return no('no fog');
                scene.fog = null;
                return done(1, () => {
                    scene.fog = fog;
                });
            }
            case 'contact': {
                const meshes: THREE.Object3D[] = [];
                scene.traverse(object => {
                    if (/^contact/.test(object.name) && object.visible) meshes.push(object);
                });
                const shadows = this.view['shadows'] as { mesh: THREE.Mesh } | undefined;
                if (shadows && shadows.mesh.visible && !meshes.includes(shadows.mesh)) meshes.push(shadows.mesh);
                if (!meshes.length) return no('no contact cue drawn');
                for (const mesh of meshes) mesh.visible = false;
                return done(meshes.length, () => {
                    for (const mesh of meshes) mesh.visible = true;
                });
            }
            case 'cardLight': {
                const lit = this.litUniforms();
                if (!lit.length) return no('no lit card');
                this.hook(name, () => this.whiteCards());
                return done(lit.length, () => undefined);
            }
            case 'shadowMap': {
                if (!renderer.shadowMap.enabled) return no('no shadow map at this quality');
                renderer.shadowMap.enabled = false;
                recompile(scene);
                return done(1, () => {
                    renderer.shadowMap.enabled = true;
                    renderer.shadowMap.needsUpdate = true;
                    recompile(scene);
                });
            }
            case 'albedo': {
                const swapped: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = [];
                const copies = new Map<THREE.Material, THREE.Material>();
                scene.traverse(object => {
                    const mesh = object as THREE.Mesh;
                    if (!mesh.isMesh) return;
                    const slot = mesh.material;
                    const list = Array.isArray(slot) ? slot : [slot];
                    if (!list.some(m => (m as THREE.MeshLambertMaterial).isMeshLambertMaterial)) return;
                    const next = list.map(m => {
                        if (!(m as THREE.MeshLambertMaterial).isMeshLambertMaterial) return m;
                        let copy = copies.get(m);
                        if (!copy) copies.set(m, (copy = flatOf(m as THREE.MeshLambertMaterial)));
                        return copy;
                    });
                    swapped.push({ mesh, material: slot });
                    mesh.material = Array.isArray(slot) ? next : next[0]!;
                });
                const fog = scene.fog;
                scene.fog = null;
                const curve = renderer.toneMapping;
                renderer.toneMapping = THREE.NoToneMapping;
                recompile(scene);
                this.hook(name, () => this.whiteCards());
                return done(copies.size, () => {
                    for (const { mesh, material } of swapped) mesh.material = material;
                    for (const copy of copies.values()) copy.dispose();
                    scene.fog = fog;
                    renderer.toneMapping = curve;
                    recompile(scene);
                });
            }
        }
    }

    /** Every card program's light uniforms (`uLight`, `uSunLight`), where the cards are lit. */
    private litUniforms(): THREE.IUniform<THREE.Color | THREE.Vector3>[] {
        const out: THREE.IUniform<THREE.Color | THREE.Vector3>[] = [];
        this.scene.traverse(object => {
            for (const material of materialsOf(object)) {
                const uniforms = (material as THREE.ShaderMaterial).uniforms;
                if (uniforms?.['uLight']) out.push(uniforms['uLight'] as THREE.IUniform<THREE.Color>);
            }
        });
        return out;
    }

    private whiteCards(): void {
        this.scene.traverse(object => {
            for (const material of materialsOf(object)) {
                const uniforms = (material as THREE.ShaderMaterial).uniforms;
                (uniforms?.['uLight']?.value as THREE.Color | undefined)?.setRGB(1, 1, 1);
                (uniforms?.['uSunLight']?.value as THREE.Color | undefined)?.setRGB(0, 0, 0);
            }
        });
    }
}

export interface ColosseumLook {
    readonly switches: ColosseumLookSwitches;
    readonly frames: () => number;
}

/** The switches over a live Colosseum view; null with no scene. */
export function colosseumLook(scene: Colosseum3dScene | null): ColosseumLook | null {
    if (!scene) return null;
    return { switches: new ColosseumLookSwitches(scene), frames: () => scene['frameNo'] as number };
}
