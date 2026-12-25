import * as THREE from 'three';

import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { RoomWindow, SunSlant } from './pack-room-light';
import { SUN_GLSL, type SunUniforms } from './pack-room-sun-map';

/**
 * The hour in a home (owner 2026-12-25: "the window lighting doesn't do
 * anything at all now. I liked the rays … Sprites look the same in every
 * lighting. Look at how our old house lighting worked"). As the first home
 * had it, everything goes by the light at the window: low and pale in the
 * morning, high at noon, orange toward the evening, the moon at night. It
 * falls on what is behind the glass (`SunMap`), hangs in the air as a beam
 * (`SunShafts`), and the room itself is as bright and of the color that such
 * a window leaves it, its Pokémon too.
 */
export interface SunNow {
    /** The light through the glass, and how strongly it falls on what it meets. */
    readonly color: THREE.Color;
    readonly patch: number;
    /** What of the sky's own light comes round it, and how thick the beam hangs. */
    readonly sky: number;
    readonly shaft: number;
    /** The room's light from all round, from the window's side and from the open front: shares of the room's own rows. */
    readonly fill: number;
    readonly fillColor: THREE.Color;
    readonly key: number;
    readonly keyColor: THREE.Color;
    /** The brightest a surface out of the sun is: what is left over it is the sun's. */
    readonly shade: number;
    /** What light a Pokémon's own colors are seen in, out of the sun and far from a lamp. */
    readonly body: THREE.Color;
    /** What the sun adds to that. */
    readonly bodySun: THREE.Color;
    readonly slant: SunSlant;
}

interface SunRow extends Omit<SunNow, 'color' | 'fillColor' | 'keyColor' | 'body' | 'bodySun'> {
    readonly color: number;
    readonly fillColor: number;
    readonly keyColor: number;
    readonly body: readonly [number, number, number];
    readonly bodySun: readonly [number, number, number];
}

const ROWS: Readonly<Record<'morning' | 'day' | 'dusk' | 'night', SunRow>> = {
    morning: {
        color: 0xffdf9f, patch: 1.05, sky: 0.22, shaft: 1.05,
        fill: 0.45, fillColor: 0xdbe9ff, key: 0.34, keyColor: 0xffedd0, shade: 0.55,
        body: [0.47, 0.53, 0.62], bodySun: [0.36, 0.29, 0.16], slant: { down: 0.46, along: -0.3 },
    },
    day: {
        color: 0xffe9b4, patch: 1.15, sky: 0.25, shaft: 0.95,
        fill: 0.53, fillColor: 0xffffff, key: 0.42, keyColor: 0xfff6e4, shade: 0.59,
        body: [0.6, 0.6, 0.6], bodySun: [0.32, 0.27, 0.16], slant: { down: 0.62, along: 0.06 },
    },
    dusk: {
        color: 0xff8f42, patch: 1.1, sky: 0.24, shaft: 1.0,
        fill: 0.4, fillColor: 0xffdccd, key: 0.34, keyColor: 0xffb27c, shade: 0.5,
        body: [0.5, 0.37, 0.34], bodySun: [0.38, 0.17, 0.03], slant: { down: 0.4, along: 0.36 },
    },
    night: {
        color: 0x92abff, patch: 0.42, sky: 0.12, shaft: 0.6,
        fill: 0.27, fillColor: 0xaebcf0, key: 0.55, keyColor: 0xb4c4fa, shade: 0.42,
        body: [0.17, 0.2, 0.33], bodySun: [0.08, 0.12, 0.22], slant: { down: 0.56, along: 0.2 },
    },
};
/** How blue the town's morning is, of 255: its light has no other word for the hour. */
const MORNING_BLUE = 43;

export type RoomHour = Pick<LightingFrame, 'nightStrength' | 'duskMix'> & Partial<Pick<LightingFrame, 'tint'>>;

export function sunAt({ nightStrength, duskMix, tint = 0xffffff }: RoomHour): SunNow {
    const blue = THREE.MathUtils.clamp(((tint & 255) - ((tint >> 16) & 255)) / MORNING_BLUE, 0, 1);
    const { morning, day, dusk, night } = ROWS;
    const blend = <T>(read: (row: SunRow) => T, lerp: (a: T, b: T, share: number) => T): T =>
        lerp(lerp(lerp(read(day), read(morning), blue), read(dusk), duskMix), read(night), nightStrength);
    const number = (read: (row: SunRow) => number): number => blend(read, THREE.MathUtils.lerp);
    const color = (read: (row: SunRow) => THREE.Color): THREE.Color => blend(read, (a, b, share) => a.clone().lerp(b, share));
    return {
        color: color(row => new THREE.Color(row.color)), patch: number(row => row.patch), sky: number(row => row.sky), shaft: number(row => row.shaft),
        fill: number(row => row.fill), fillColor: color(row => new THREE.Color(row.fillColor)),
        key: number(row => row.key), keyColor: color(row => new THREE.Color(row.keyColor)),
        shade: number(row => row.shade),
        body: color(row => new THREE.Color().setRGB(...row.body)), bodySun: color(row => new THREE.Color().setRGB(...row.bodySun)),
        slant: { down: number(row => row.slant.down), along: number(row => row.slant.along) },
    };
}

/** How many slices a beam is seen in, front to back. */
const SLICES = 18;
/** How it thins on its way in, by the meter. */
const THINS = 0.24;

/** A window as its beam is drawn: which of the sun's pictures it is in, and how much of it is not behind a curtain. */
export interface ShaftWindow {
    readonly window: RoomWindow;
    readonly way: number;
    readonly open: number;
}

/**
 * Every window's beam as one mesh: slices that face the lens, each hidden by
 * what stands before it and lit only where the sun gets that far (`SunMap`),
 * so a beam has its window's shape, its bars and the shadow of the curtain,
 * and ends on what it meets. Where a preset draws no shadows it is one slice
 * a window, as thick as the beam is there, with no picture asked.
 */
export class SunShafts {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    private readonly color = new THREE.Color(0);
    private readonly drift = { value: 0 };
    private readonly fine = { value: 1 };
    private count = 0;

    constructor(uniforms: SunUniforms) {
        this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
            uniforms: { ...uniforms, uShaft: { value: this.color }, uDrift: this.drift, uFine: this.fine },
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
            vertexShader: SHAFT_VERTEX, fragmentShader: SHAFT_FRAGMENT,
        }));
        this.mesh.name = 'pack-room-sun';
        // Its shape is laid out by the shader, round the lens.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
    }

    /** The beams as they come in now. */
    aim(windows: readonly ShaftWindow[]): void {
        this.count = windows.length;
        const at: number[] = [];
        const middle: number[] = [];
        const half: number[] = [];
        const toward: number[] = [];
        // The slices of all windows by turns, so that the first of each is a drawing of its own.
        for (let slice = 0; slice < SLICES; slice++) {
            for (const { window: { x, y, z, axis, wide, high, toward: way }, way: picture, open } of windows) {
                for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
                    at.push(u, v, (slice + 0.5) / SLICES);
                    middle.push(x, y, z, picture);
                    half.push(axis === 'x' ? 0 : wide, high, axis === 'x' ? wide : 0, open);
                    toward.push(...way);
                }
            }
        }
        const { geometry } = this.mesh;
        for (const [name, values, size] of [['position', at, 3], ['middle', middle, 4], ['halfSize', half, 4], ['toward', toward, 3]] as const) {
            geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
        }
    }

    show({ color, shaft }: SunNow): void {
        // Deeper than what it falls on: laid over a pale wall it is told by its hue.
        this.color.copy(color).multiply(color).lerp(color, 0.3).multiplyScalar(shaft);
    }

    /** The dust in it goes on its way. */
    step(dt: number): void {
        this.drift.value = (this.drift.value + dt) % 1000;
    }

    /** Before each draw. */
    ready(fine: boolean): void {
        this.mesh.visible = this.count > 0;
        this.fine.value = fine ? 1 : 0;
        this.mesh.geometry.setDrawRange(0, this.count * 6 * (fine ? SLICES : 1));
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}

const SHAFT_VERTEX = /* glsl */ `
attribute vec4 middle;
attribute vec4 halfSize;
attribute vec3 toward;
uniform float uFine;
varying vec3 vAt;
varying float vThick;
flat varying vec4 vMiddle;
flat varying vec4 vHalf;
flat varying vec3 vToward;
void main() {
    // Round the pane and where its light lands, as the lens sees them.
    float reach = (middle.y + halfSize.y) / toward.y;
    vec3 low = vec3(1e6);
    vec3 top = vec3(-1e6);
    for (int i = 0; i < 8; i++) {
        vec3 side = vec3((i & 1) == 0 ? -1.0 : 1.0, (i & 2) == 0 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0);
        vec3 corner = middle.xyz + halfSize.xyz * side - ((i & 4) == 0 ? vec3(0.0) : toward * reach);
        vec3 seen = (modelViewMatrix * vec4(corner, 1.0)).xyz;
        low = min(low, seen);
        top = max(top, seen);
    }
    top.z = min(top.z, -0.1);
    vec3 seen = vec3(mix(low.xy, top.xy, position.xy), mix(low.z, top.z, uFine > 0.5 ? position.z : 0.6));
    vThick = (top.z - low.z) / ${SLICES.toFixed(1)};
    vAt = (inverse(viewMatrix) * vec4(seen, 1.0)).xyz;
    vMiddle = vec4((modelMatrix * vec4(middle.xyz, 1.0)).xyz, middle.w);
    vHalf = halfSize;
    vToward = toward;
    gl_Position = projectionMatrix * vec4(seen, 1.0);
}`;

const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uShaft;
uniform float uDrift;
uniform float uFine;
varying vec3 vAt;
varying float vThick;
flat varying vec4 vMiddle;
flat varying vec4 vHalf;
flat varying vec3 vToward;
uniform vec4 uSunRoom;
${SUN_GLSL}
// Across the pane, up it, and how far in along the light, for a place or a way.
vec3 inBeam(vec3 at) {
    bool alongX = vHalf.x < 1e-4;
    float into = alongX ? -at.x / vToward.x : -at.z / vToward.z;
    vec3 back = at + vToward * into;
    return vec3(alongX ? back.z : back.x, back.y, into);
}
void main() {
    vec3 look = normalize(vAt - cameraPosition);
    vec2 half2 = vec2(vHalf.x + vHalf.z, vHalf.y);
    // A wall of glass would fill the room with haze, and a small window's beam be lost in it.
    float slim = clamp(0.5 / max(half2.x, half2.y), 0.36, 2.0);
    float lit;
    if (uFine > 0.5) {
        // Each spot of the screen has its slices a little nearer or further: no slice shows as one.
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 at = vAt + look * (grain - 0.5) * vThick;
        if (at.y < 0.0 || any(lessThan(at.xz, uSunRoom.xy)) || any(greaterThan(at.xz, uSunRoom.zw))) discard;
        vec3 beam = inBeam(at - vMiddle.xyz);
        vec2 off = abs(beam.xy) - half2;
        if (beam.z < 0.05 || max(off.x, off.y) > 0.06) discard;
        lit = sunThrough(int(vMiddle.w + 0.5), at, 0.0);
        if (lit <= 0.0) discard;
        float dust = 0.82 + 0.18 * sin(at.x * 5.1 + uDrift * 0.21 + 2.0 * sin(at.y * 3.7 - uDrift * 0.13)) * sin(at.z * 4.3 - uDrift * 0.17 + 1.7 * sin(at.x * 2.9));
        lit *= vThick * dust * exp(-${THINS.toFixed(2)} * beam.z);
    } else {
        // How long the line of sight is in the beam.
        vec3 from = inBeam(cameraPosition - vMiddle.xyz);
        vec3 way = inBeam(look);
        float floorAt = -cameraPosition.y / min(look.y, -1e-4);
        vec3 a = (vec3(-half2, 0.0) - from) / way;
        vec3 b = (vec3(half2, 100.0) - from) / way;
        vec3 near = min(a, b);
        vec3 far = max(a, b);
        vec2 c = (uSunRoom.xy - cameraPosition.xz) / look.xz;
        vec2 d = (uSunRoom.zw - cameraPosition.xz) / look.xz;
        float enter = max(max(min(c.x, d.x), min(c.y, d.y)), max(near.x, max(near.y, near.z)));
        float leave = min(min(floorAt, min(max(c.x, d.x), max(c.y, d.y))), min(far.x, min(far.y, far.z)));
        if (leave <= enter) discard;
        float into = max(0.0, from.z + way.z * 0.5 * (enter + leave));
        lit = vHalf.w * (leave - enter) * exp(-${THINS.toFixed(2)} * into);
    }
    // Drawn straight to the screen it is laid over a finished picture, where light encoded slice by slice added up to a white glare.
    bool finished = linearToOutputTexel(vec4(0.5)).r > 0.6;
    gl_FragColor = vec4(uShaft * slim * lit * (finished ? 0.45 : 1.0), 1.0);
}`;
