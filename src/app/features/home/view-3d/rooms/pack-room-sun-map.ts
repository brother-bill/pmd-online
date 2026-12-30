import * as THREE from 'three';

import type { RoomWindow } from './pack-room-light';

/**
 * Where the sun gets in (owner 2026-12-24: "doesn't seem to be respecting
 * shapes/curtains in front of a window"). The room is drawn once as the sun
 * sees it, through the glass only: what is not behind a pane is in the dark,
 * and past a pane the first thing in the way, a bar, a curtain, a plant, a
 * sofa, stops the light there. Every surface then asks this picture whether
 * the sun reaches it. It is drawn again only when something in the room
 * moves, so a still room pays for the asking alone.
 */

/** Windows look out over a room's left and its back; two more, for sets that have them all round. */
export const MOST_SUNS = 4;
/** Pixels to a meter across the sun's way, and the most one side's picture is wide or high. */
const SHARP = 170;
const LARGEST = 1536;
/** Round the glass, meters: the light's soft edge falls in it. */
const EDGE = 0.12;
/** The most Pokémon that throw a shadow where the sun falls, and how wide and tall one is to it, meters. */
export const MOST_BODIES = 8;
const BODY = { wide: 0.34, tall: 1.05 } as const;
/** What stands outside the glass by more than this does not shade it. */
const OUTSIDE = 0.35;

/** One way the sun comes in: every window in walls that look the same way. */
export interface SunWay {
    /** Toward the sun, 1 long. */
    readonly toward: THREE.Vector3;
    /** From the set's own space to its picture: across, up, and how far in, each 0 to 1. */
    readonly to: THREE.Matrix4;
    /** The same three, meters. */
    readonly span: THREE.Vector3;
}

/** How the sun looks at the panes of each way it comes in, over the whole of `room`. */
export function sunWays(windows: readonly { readonly window: Pick<RoomWindow, 'toward'>; readonly glass: readonly THREE.BufferGeometry[] }[], room: THREE.Box3): { readonly way: SunWay; readonly glass: readonly THREE.BufferGeometry[] }[] {
    const alike = new Map<string, { toward: THREE.Vector3; glass: THREE.BufferGeometry[] }>();
    for (const { window, glass } of windows) {
        const key = window.toward.map(value => value.toFixed(3)).join();
        const known = alike.get(key) ?? { toward: new THREE.Vector3(...window.toward).normalize(), glass: [] };
        known.glass.push(...glass);
        alike.set(key, known);
    }
    return [...alike.values()].slice(0, MOST_SUNS).map(({ toward, glass }) => {
        const right = new THREE.Vector3(0, 1, 0).cross(toward).normalize();
        const up = toward.clone().cross(right);
        const turn = new THREE.Matrix4().makeBasis(right, up, toward.clone().negate()).transpose();
        const seen = new THREE.Box3();
        const at = new THREE.Vector3();
        for (const shape of glass) {
            const position = shape.getAttribute('position');
            for (let i = 0; i < position.count; i++) seen.expandByPoint(at.fromBufferAttribute(position, i).applyMatrix4(turn));
        }
        const deep = room.clone().applyMatrix4(turn).max.z;
        seen.expandByVector(new THREE.Vector3(EDGE, EDGE, 0));
        seen.min.z -= OUTSIDE + 0.15;
        seen.max.z = Math.max(deep, seen.max.z) + 0.1;
        const span = seen.getSize(new THREE.Vector3());
        const to = new THREE.Matrix4().makeScale(1 / span.x, 1 / span.y, 1 / span.z).multiply(new THREE.Matrix4().makeTranslation(-seen.min.x, -seen.min.y, -seen.min.z)).multiply(turn);
        return { way: { toward, to, span }, glass };
    });
}

const SEEN = /* glsl */ `
uniform mat4 uTo;
void main() {
    gl_Position = vec4((uTo * modelMatrix * vec4(position, 1.0)).xyz * 2.0 - 1.0, 1.0);
}`;

/** For the materials: `sunIn(at, normal)` is how much of the sun reaches a place of the world, 0 to 1. */
export const SUN_GLSL = /* glsl */ `
uniform highp sampler2DShadow uSunFirst;
uniform highp sampler2D uSunGlass;
uniform mat4 uSunTo[${MOST_SUNS}];
uniform vec3 uSunToward[${MOST_SUNS}];
uniform vec3 uSunSpan[${MOST_SUNS}];
uniform int uSunCount;
uniform float uSunTiles;
uniform float uSunSoft;
uniform vec3 uSunColor;
float sunThrough(int i, vec3 at, float soft) {
    vec3 p = (uSunTo[i] * vec4(at, 1.0)).xyz;
    if (any(lessThan(p, vec3(0.0))) || any(greaterThan(p, vec3(1.0)))) return 0.0;
    vec2 tile = vec2(1.0 / uSunTiles, 1.0);
    vec2 uv = (p.xy + vec2(float(i), 0.0)) * tile;
    vec4 glass = texture(uSunGlass, uv);
    float pane = glass.r + glass.g / 255.0;
    if (glass.b > 0.5 && p.z < pane) return 0.0;
    vec3 look = vec3(uv, p.z - 0.02 / uSunSpan[i].z);
    if (soft < 0.5) return texture(uSunFirst, look);
    // The further in from the glass, the softer its edges.
    float far = glass.b > 0.5 ? (p.z - pane) * uSunSpan[i].z : 1.5;
    vec2 wide = (0.007 + 0.009 * far) / uSunSpan[i].xy * tile;
    return 0.2 * (texture(uSunFirst, look)
        + texture(uSunFirst, look + vec3(wide * vec2(0.95, 0.35), 0.0)) + texture(uSunFirst, look + vec3(wide * vec2(-0.35, 0.95), 0.0))
        + texture(uSunFirst, look + vec3(wide * vec2(-0.95, -0.35), 0.0)) + texture(uSunFirst, look + vec3(wide * vec2(0.35, -0.95), 0.0)));
}`;

export const SUN_LIT_GLSL = /* glsl */ `
uniform vec4 uSunBodies[${MOST_BODIES}];
uniform int uSunBodyCount;
// What the bodies in the way leave of it: each a soft post, on the line to the sun.
float pastBodies(vec3 at, vec3 toward) {
    float left = 1.0;
    float level = length(toward.xz);
    vec2 way = toward.xz / level;
    for (int i = 0; i < ${MOST_BODIES}; i++) {
        if (i >= uSunBodyCount) break;
        vec2 to = uSunBodies[i].xz - at.xz;
        float ahead = dot(to, way);
        float aside = abs(to.x * way.y - to.y * way.x);
        float high = at.y + ahead * toward.y / level - uSunBodies[i].y;
        float wide = ${BODY.wide.toFixed(2)};
        left *= 1.0 - (1.0 - smoothstep(wide * 0.55, wide * 1.1, aside)) * smoothstep(-wide, 0.0, ahead) * (1.0 - smoothstep(${(BODY.tall - 0.3).toFixed(2)}, ${(BODY.tall + 0.1).toFixed(2)}, high));
    }
    return left;
}
float sunIn(vec3 at, vec3 facing) {
    float sum = 0.0;
    for (int i = 0; i < ${MOST_SUNS}; i++) {
        if (i >= uSunCount) break;
        float square = dot(facing, uSunToward[i]);
        if (square <= 0.0) continue;
        float lit = sunThrough(i, at + facing * 0.03, uSunSoft);
        if (lit > 0.0) sum += smoothstep(0.0, 0.45, square) * lit * pastBodies(at, uSunToward[i]);
    }
    return sum;
}`;

export type SunUniforms = Readonly<Record<'uSunFirst' | 'uSunGlass' | 'uSunTo' | 'uSunToward' | 'uSunSpan' | 'uSunCount' | 'uSunTiles' | 'uSunSoft' | 'uSunColor' | 'uSunBodies' | 'uSunBodyCount' | 'uSunRoom', THREE.IUniform>>;

/** What one way's picture is painted with: the panes, what is open behind them, and what stops the light. */
interface Paint {
    readonly to: THREE.IUniform<THREE.Matrix4>;
    readonly glass: THREE.ShaderMaterial;
    readonly open: THREE.ShaderMaterial;
    readonly stop: THREE.ShaderMaterial;
}

function paintOf(): Paint {
    const to = { value: new THREE.Matrix4() };
    return {
        to,
        glass: new THREE.ShaderMaterial({
            uniforms: { uTo: to }, vertexShader: SEEN, side: THREE.DoubleSide,
            fragmentShader: 'void main() { float at = gl_FragCoord.z * 255.0; gl_FragColor = vec4(floor(at) / 255.0, fract(at), 1.0, 1.0); }',
        }),
        open: new THREE.ShaderMaterial({
            uniforms: { uTo: to }, vertexShader: SEEN, side: THREE.DoubleSide, colorWrite: false, depthFunc: THREE.AlwaysDepth,
            fragmentShader: 'void main() { gl_FragDepth = 1.0; gl_FragColor = vec4(1.0); }',
        }),
        stop: new THREE.ShaderMaterial({
            uniforms: { uTo: to, uGlass: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uOutside: { value: 0 } },
            vertexShader: SEEN, side: THREE.DoubleSide, colorWrite: false,
            fragmentShader: `uniform sampler2D uGlass; uniform vec2 uSize; uniform float uOutside;
void main() {
    vec4 glass = texture2D(uGlass, gl_FragCoord.xy / uSize);
    if (glass.b < 0.5 || gl_FragCoord.z < glass.r + glass.g / 255.0 - uOutside) discard;
    gl_FragColor = vec4(1.0);
}`,
        }),
    };
}

/** What it draws and holds, once there is a renderer to draw it with. */
interface Drawn {
    readonly glass: THREE.WebGLRenderTarget;
    readonly first: THREE.WebGLRenderTarget;
}

export class SunMap {
    readonly uniforms: SunUniforms;
    /** How the sun comes in now. */
    ways: readonly SunWay[] = [];
    /** Something moved: it is drawn again before the next frame. */
    stale = true;
    private drawn: Drawn | null = null;
    private glassScenes: readonly THREE.Scene[] = [];
    private openings: readonly THREE.BufferGeometry[] = [];
    /** One set for each way, kept: a shader made anew at every turn of the sun held the frame up for a tenth of a second. */
    private readonly paints: Paint[] = [];
    private readonly offset = new THREE.Vector3();
    private readonly lens = new THREE.Camera();
    /**
     * Stands in the picture's place in a room without windows. Not null: three.js
     * then binds a color texture to a shadow sampler, which the GPU refuses to
     * draw with, and all of the room but the Pokémon was black.
     */
    private readonly unseen = compared(new THREE.DepthTexture(1, 1, THREE.UnsignedIntType));

    constructor(private readonly room: THREE.Box3) {
        const each = <T>(value: () => T): T[] => Array.from({ length: MOST_SUNS }, value);
        this.uniforms = {
            uSunFirst: { value: this.unseen }, uSunGlass: { value: null },
            uSunTo: { value: each(() => new THREE.Matrix4()) },
            uSunToward: { value: each(() => new THREE.Vector3()) },
            uSunSpan: { value: each(() => new THREE.Vector3(1, 1, 1)) },
            // Nothing is lit before the first picture is there.
            uSunCount: { value: 0 }, uSunTiles: { value: 1 }, uSunSoft: { value: 1 }, uSunColor: { value: new THREE.Color(0) },
            uSunBodies: { value: Array.from({ length: MOST_BODIES }, () => new THREE.Vector4()) }, uSunBodyCount: { value: 0 },
            uSunRoom: { value: new THREE.Vector4() },
        };
    }

    /** Which of the pictures has the light of such a window. */
    wayOf({ toward }: Pick<RoomWindow, 'toward'>): number {
        const at = new THREE.Vector3(...toward);
        return Math.max(0, this.ways.findIndex(way => way.toward.dot(at) > 0.9999));
    }

    /** The sun stands elsewhere: `windows` are the same ones, with the way it is from each. */
    aim(windows: Parameters<typeof sunWays>[0]): void {
        const found = sunWays(windows, this.room);
        this.ways = found.map(({ way }) => way);
        this.openings = found.flatMap(({ glass }) => glass);
        this.glassScenes = found.map(({ way, glass }, i) => {
            const scene = new THREE.Scene();
            const paint = this.paints[i] ??= paintOf();
            paint.to.value = way.to;
            for (const shape of glass) scene.add(still(new THREE.Mesh(shape, paint.glass)));
            return scene;
        });
        this.ways.forEach(({ toward, span }, i) => {
            (this.uniforms.uSunToward.value as THREE.Vector3[])[i].copy(toward);
            (this.uniforms.uSunSpan.value as THREE.Vector3[])[i].copy(span);
        });
        this.uniforms.uSunTiles.value = Math.max(1, this.ways.length);
        this.stand(this.offset);
        this.stale = true;
    }

    /** Who stands in the room, in the world: feet, and nothing in the fourth. */
    stands(bodies: readonly THREE.Vector4[]): void {
        const count = Math.min(MOST_BODIES, bodies.length);
        for (let i = 0; i < count; i++) (this.uniforms.uSunBodies.value as THREE.Vector4[])[i].copy(bodies[i]);
        this.uniforms.uSunBodyCount.value = count;
    }

    /** The set stands this far from the world's middle. */
    stand(offset: THREE.Vector3): void {
        this.offset.copy(offset);
        const { min, max } = this.room;
        this.uniforms.uSunRoom.value.set(min.x + offset.x, min.z + offset.z, max.x + offset.x, max.z + offset.z);
        const back = new THREE.Matrix4().makeTranslation(-offset.x, -offset.y, -offset.z);
        this.ways.forEach(({ to }, i) => (this.uniforms.uSunTo.value as THREE.Matrix4[])[i].multiplyMatrices(to, back));
    }

    /** Before each frame: draw what is stale, `things` being all that can stand in the light, in `room`'s own space. `unasked`: no surface reads the picture, so none is drawn. */
    step(renderer: THREE.WebGLRenderer, things: () => readonly THREE.Mesh[], room: THREE.Object3D, soft: boolean, unasked = false): void {
        this.uniforms.uSunSoft.value = soft ? 1 : 0;
        if (unasked) {
            this.uniforms.uSunCount.value = this.ways.length;
            return;
        }
        if (!this.stale || !this.ways.length) return;
        this.stale = false;
        const { glass, first } = this.make();
        const [wide, high] = [glass.width / this.ways.length, glass.height];
        const before = { target: renderer.getRenderTarget(), autoClear: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
        renderer.setClearColor(0x000000, 0);
        const draw = (target: THREE.WebGLRenderTarget, scenes: readonly THREE.Scene[]): void => {
            target.viewport.set(0, 0, target.width, target.height);
            renderer.setRenderTarget(target);
            renderer.clear(true, true, false);
            renderer.autoClear = false;
            scenes.forEach((scene, i) => {
                target.viewport.set(i * wide, 0, wide, high);
                target.scissor.copy(target.viewport);
                target.scissorTest = true;
                renderer.setRenderTarget(target);
                renderer.render(scene, this.lens);
            });
            target.scissorTest = false;
        };
        draw(glass, this.glassScenes);
        const back = room.matrixWorld.clone().invert();
        const scenes = this.ways.map((way, i) => {
            const scene = new THREE.Scene();
            // All is dark but behind glass: there it is open as far as there is anything.
            const { open, stop } = this.paints[i];
            stop.uniforms['uGlass'].value = glass.texture;
            stop.uniforms['uSize'].value.set(glass.width, glass.height);
            stop.uniforms['uOutside'].value = OUTSIDE / way.span.z;
            for (const mesh of this.glassScenes[i].children as THREE.Mesh[]) scene.add(still(new THREE.Mesh(mesh.geometry, open)));
            for (const thing of things()) {
                const mesh = still(new THREE.Mesh(thing.geometry, stop));
                mesh.matrixWorld.multiplyMatrices(back, thing.matrixWorld);
                mesh.renderOrder = 1;
                scene.add(mesh);
            }
            return scene;
        });
        renderer.state.buffers.depth.setClear(0);
        draw(first, scenes);
        renderer.state.buffers.depth.setClear(1);
        renderer.setRenderTarget(before.target);
        renderer.autoClear = before.autoClear;
        renderer.setClearColor(before.color, before.alpha);
        this.uniforms.uSunCount.value = this.ways.length;
    }

    dispose(): void {
        for (const { glass, open, stop } of this.paints) for (const material of [glass, open, stop]) material.dispose();
        for (const shape of this.openings) shape.dispose();
        this.unseen.dispose();
        this.forget();
    }

    private forget(): void {
        this.drawn?.glass.dispose();
        this.drawn?.first.depthTexture?.dispose();
        this.drawn?.first.dispose();
        this.drawn = null;
    }

    private make(): Drawn {
        const pixels = (axis: 'x' | 'y'): number => Math.min(LARGEST, Math.ceil(Math.max(...this.ways.map(({ span }) => span[axis])) * SHARP));
        const [wide, high] = [pixels('x') * this.ways.length, pixels('y')];
        if (this.drawn?.glass.width === wide && this.drawn.glass.height === high) return this.drawn;
        this.forget();
        const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false } as const;
        const glass = new THREE.WebGLRenderTarget(wide, high, { ...near, depthBuffer: false });
        const depth = compared(new THREE.DepthTexture(wide, high, THREE.UnsignedIntType));
        const first = new THREE.WebGLRenderTarget(wide, high, { ...near, depthTexture: depth });
        this.uniforms.uSunGlass.value = glass.texture;
        this.uniforms.uSunFirst.value = depth;
        return this.drawn = { glass, first };
    }
}

/** Asked for how far it is, and answers whether that is nearer. */
function compared(depth: THREE.DepthTexture): THREE.DepthTexture {
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.needsUpdate = true;
    return depth;
}

/** It stands where it is put, seen or not by a lens that is none. */
function still(mesh: THREE.Mesh): THREE.Mesh {
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    return mesh;
}
