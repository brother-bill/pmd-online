import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { generateMagicSquareNoise } from 'three/addons/shaders/GTAOShader.js';
import { generatePdSamplePointInitializer } from 'three/addons/shaders/PoissonDenoiseShader.js';

import { HIDDEN_FROM_AO } from './hidden-from-ao';

/** GTAO's numbers, as three's `GTAOPass` names them. */
export interface StageAoNumbers {
    readonly radius: number;
    readonly distanceExponent: number;
    readonly thickness: number;
    readonly scale: number;
    readonly samples: number;
    /** How much of the AO is laid over the picture, 0 to 1. */
    readonly blend: number;
}

/**
 * The stage sets' ambient occlusion: three's GTAO and its denoise, term for
 * term, worked out for one pixel in four and laid over the picture along the
 * full-size depth and normals.
 *
 * Why not `GTAOPass`: at 2560x1440 it was over half of a camp's GPU frame
 * (round 8, winter). Its cost is its reads of the full-size depth, 25 a pixel
 * and scattered, so simpler arithmetic gained nothing. AO is soft (its
 * denoise is 16 px wide), so a quarter of the pixels carry it; only its edges
 * need every pixel, and `APPLY` takes those from the full-size buffers. It
 * also laid its result in two draws, a copy and a blend, where one does.
 *
 * The half-size buffer holds what the denoise and the laying both compare:
 * the AO, the view depth, and the view normal's x and y.
 */

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** View space from a depth and a point of the screen, for any perspective lens (one shifted by a dock too). */
const LENS = /* glsl */ `
uniform mat4 uProjection;
float viewZ(float depth) { return -uProjection[3][2] / (depth * 2.0 - 1.0 + uProjection[2][2]); }
vec3 viewAt(vec2 at, float z) {
    return vec3((at * 2.0 - 1.0 + vec2(uProjection[2][0], uProjection[2][1])) / vec2(uProjection[0][0], uProjection[1][1]) * -z, z);
}
vec2 screenAt(vec3 p) {
    return (p.xy * vec2(uProjection[0][0], uProjection[1][1]) / -p.z - vec2(uProjection[2][0], uProjection[2][1])) * 0.5 + 0.5;
}
vec3 unfold(vec2 n) { return vec3(n, sqrt(max(0.0, 1.0 - dot(n, n)))); }
`;

const OCCLUSION = /* glsl */ `
uniform sampler2D tNormal;
uniform highp sampler2D tDepth;
uniform sampler2D tNoise;
uniform float uRadius;
uniform float uThickness;
uniform float uScale;
varying vec2 vUv;
#include <common>
${LENS}
void look(vec3 at, vec3 from, vec3 eye, float fall, inout float horizon) {
    vec2 uv = screenAt(at);
    vec3 d = viewAt(uv, viewZ(textureLod(tDepth, uv, 0.0).x)) - from;
    if (abs(d.z) < uThickness) horizon += max(0.0, (dot(eye, d) * inversesqrt(dot(d, d)) - horizon) * fall);
}
void main() {
    // One whole texel of the full-size buffers, never a point between four.
    ivec2 texel = ivec2(gl_FragCoord.xy) * 2;
    float depth = texelFetch(tDepth, texel, 0).x;
    if (depth >= 1.0) { gl_FragColor = vec4(1.0, -1e4, 0.0, 0.0); return; }
    vec3 p = viewAt((vec2(texel) + 0.5) / vec2(textureSize(tDepth, 0)), viewZ(depth));
    vec3 normal = texelFetch(tNormal, texel, 0).rgb * 2.0 - 1.0;
    vec4 noise = textureLod(tNoise, gl_FragCoord.xy / vec2(textureSize(tNoise, 0)), 0.0);
    vec2 across = normalize(noise.xy * 2.0 - 1.0);
    float reach = uRadius * (0.5 + 0.5 * noise.w);
    vec3 eye = normalize(-p);
    float ao = 0.0;
    for (int i = 0; i < DIRECTIONS; ++i) {
        float angle = float(i) / float(DIRECTIONS) * PI;
        vec3 dir = vec3(across * cos(angle) + vec2(-across.y, across.x) * sin(angle), 0.0);
        vec3 bitangent = normalize(cross(dir, eye));
        vec3 n = normalize(normal - bitangent * dot(normal, bitangent));
        float c = dot(eye, cross(n, bitangent));
        vec2 h = vec2(c, -c);
        for (int j = 0; j < STEPS; ++j) {
            vec3 off = dir * (reach * pow(max(float(j + 1) / float(STEPS), 0.0), EXPONENT));
            float fall = 2.0 / float(j + 2);
            look(p + off, p, eye, fall, h.x);
            look(p - off, p, eye, fall, h.y);
        }
        vec2 s = sqrt(1.0 - h * h);
        ao += dot(n, cross(bitangent, eye)) * 0.5 * (acos(h.y) - acos(h.x) + s.x * h.x - s.y * h.y)
            + dot(n, eye) * 0.5 * (2.0 - dot(h, h));
    }
    gl_FragColor = vec4(pow(clamp(ao / float(DIRECTIONS), 0.0, 1.0), uScale), p.z, normal.xy);
}
`;

const DENOISE = /* glsl */ `
uniform sampler2D tAo;
uniform sampler2D tNoise;
varying vec2 vUv;
#include <common>
${LENS}
const vec3 DISK[16] = DISK_POINTS;
void main() {
    vec4 here = textureLod(tAo, vUv, 0.0);
    if (here.y < -9e3) { gl_FragColor = here; return; }
    vec2 size = vec2(textureSize(tAo, 0));
    vec3 p = viewAt(vUv, here.y);
    vec3 normal = unfold(here.zw);
    float turn = textureLod(tNoise, gl_FragCoord.xy / vec2(textureSize(tNoise, 0)), 0.0).x * 2.0 * PI;
    vec2 n = vec2(sin(turn), cos(turn));
    float total = 1.0;
    float ao = here.x;
    for (int i = 0; i < 16; i++) {
        vec3 at = DISK[i];
        // Four of these pixels are three's eight.
        vec2 off = at.xy * (0.5 + at.z * 3.5);
        vec2 uv = vUv + vec2(n.x * (off.x + off.y), n.y * (off.y - off.x)) / size;
        vec4 there = textureLod(tAo, uv, 0.0);
        float facing = max(dot(normal, unfold(there.zw)), 0.0);
        float w = facing * facing * facing
            * max(1.0 - abs(there.x - here.x) / 10.0, 0.0)
            * max(1.0 - abs(dot(p - viewAt(uv, there.y), normal)) / 2.0, 0.0);
        ao += w * there.x;
        total += w;
    }
    gl_FragColor = vec4(ao / total, here.yzw);
}
`;

const APPLY = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tNormal;
uniform highp sampler2D tDepth;
uniform sampler2D tAo;
uniform float uBlend;
varying vec2 vUv;
${LENS}
void main() {
    ivec2 texel = ivec2(gl_FragCoord.xy);
    vec4 col = texelFetch(tDiffuse, texel, 0);
    float depth = texelFetch(tDepth, texel, 0).x;
    if (depth >= 1.0) { gl_FragColor = col; return; }
    vec2 full = vec2(textureSize(tDepth, 0));
    vec3 p = viewAt(vUv, viewZ(depth));
    vec3 normal = texelFetch(tNormal, texel, 0).rgb * 2.0 - 1.0;
    // The four worked-out pixels round this one: near ones of the same surface count.
    ivec2 first = texel / 2;
    ivec2 last = textureSize(tAo, 0) - 1;
    vec2 part = vec2(texel - first * 2) * 0.5;
    float ao = 0.0;
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
        ivec2 step = ivec2(i & 1, i >> 1);
        ivec2 at = min(first + step, last);
        vec4 there = texelFetch(tAo, at, 0);
        vec2 near = mix(1.0 - part, part, vec2(step));
        vec3 q = viewAt((vec2(at * 2) + 0.5) / full, there.y);
        float facing = max(dot(normal, unfold(there.zw)), 0.0);
        float off = abs(dot(p - q, normal)) / -p.z;
        float w = (near.x * near.y + 0.02) * (facing * facing * facing * facing * exp(-off * 300.0) + 1e-4);
        ao += w * there.x;
        total += w;
    }
    gl_FragColor = vec4(col.rgb * mix(1.0, ao / total, uBlend), col.a);
}
`;

/** The denoise's turn for each pixel: 64 by 64 of even noise, the same every time. */
function turnNoise(): THREE.DataTexture {
    const rng = mulberry32(64);
    const texture = new THREE.DataTexture(Uint8Array.from({ length: 64 * 64 * 4 }, () => rng() * 256), 64, 64);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
}

export class StageAoPass extends Pass {
    readonly normals = new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1),
    });
    private readonly rough = halfTarget();
    private readonly smooth = halfTarget();
    private readonly normalMaterial = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
    private readonly squareNoise = generateMagicSquareNoise();
    private readonly turns = turnNoise();
    private readonly projection = { value: new THREE.Matrix4() };
    readonly occlusion: THREE.ShaderMaterial;
    private readonly denoise: THREE.ShaderMaterial;
    readonly apply: THREE.ShaderMaterial;
    private readonly quad = new FullScreenQuad();
    private readonly hidden: THREE.Object3D[] = [];
    private readonly clearColor = new THREE.Color();

    constructor(
        private readonly scene: THREE.Scene,
        private readonly camera: THREE.Camera,
        numbers: StageAoNumbers,
        /** What the normals must not see, read every frame. */
        private readonly hiddenFromAo: () => readonly THREE.Object3D[],
    ) {
        super();
        const directions = numbers.samples < 30 ? 3 : 5;
        const shared = { tNormal: { value: this.normals.texture }, tDepth: { value: this.normals.depthTexture }, uProjection: this.projection };
        this.occlusion = fullScreen(OCCLUSION, {
            ...shared, tNoise: { value: this.squareNoise },
            uRadius: { value: numbers.radius }, uThickness: { value: numbers.thickness }, uScale: { value: numbers.scale },
        }, {
            DIRECTIONS: directions, STEPS: Math.ceil(numbers.samples / directions), EXPONENT: numbers.distanceExponent.toFixed(4),
        });
        this.denoise = fullScreen(DENOISE.replace('DISK_POINTS', generatePdSamplePointInitializer(16, 2, 1).replace('[SAMPLES]', '[16]')), {
            tAo: { value: this.rough.texture }, tNoise: { value: this.turns }, uProjection: this.projection,
        });
        this.apply = fullScreen(APPLY, { ...shared, tDiffuse: { value: null }, tAo: { value: this.smooth.texture }, uBlend: { value: numbers.blend } });
    }

    override setSize(width: number, height: number): void {
        this.normals.setSize(width, height);
        for (const target of [this.rough, this.smooth]) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    }

    override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
        const { autoClear } = renderer;
        renderer.getClearColor(this.clearColor);
        const clearAlpha = renderer.getClearAlpha();
        renderer.autoClear = false;
        this.hide();
        try {
            renderer.setRenderTarget(this.normals);
            renderer.setClearColor(0x7777ff, 1);
            renderer.clear();
            this.scene.overrideMaterial = this.normalMaterial;
            renderer.render(this.scene, this.camera);
        } finally {
            this.scene.overrideMaterial = null;
            for (const object of this.hidden.splice(0)) object.visible = true;
            renderer.setClearColor(this.clearColor, clearAlpha);
        }
        this.projection.value.copy(this.camera.projectionMatrix);
        this.apply.uniforms['tDiffuse'].value = readBuffer.texture;
        this.draw(renderer, this.occlusion, this.rough);
        this.draw(renderer, this.denoise, this.smooth);
        this.draw(renderer, this.apply, this.renderToScreen ? null : writeBuffer);
        renderer.autoClear = autoClear;
    }

    override dispose(): void {
        for (const target of [this.normals, this.rough, this.smooth]) target.dispose();
        for (const material of [this.normalMaterial, this.occlusion, this.denoise, this.apply]) material.dispose();
        this.squareNoise.dispose();
        this.turns.dispose();
        this.quad.dispose();
    }

    private hide(): void {
        const off = (object: THREE.Object3D) => {
            if (!object.visible) return;
            object.visible = false;
            this.hidden.push(object);
        };
        this.scene.traverseVisible(object => {
            if ((object as THREE.Points).isPoints || (object as THREE.Line).isLine || object.userData[HIDDEN_FROM_AO] === true) off(object);
        });
        for (const object of this.hiddenFromAo()) off(object);
    }

    private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
        renderer.setRenderTarget(target);
        this.quad.material = material;
        this.quad.render(renderer);
    }
}

function halfTarget(): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
}

function fullScreen(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines, blending: THREE.NoBlending, depthTest: false, depthWrite: false });
}
