import * as THREE from 'three';
import { environment } from '../../../environments/environment';
import { activeGamepad, padButtonPressed, padVector } from '../../shared/lib/input/gamepad-poll';
import { prefersReducedMotion } from '../../shared/lib/motion/reduced-motion';
import { PmdBillboard } from './pmd-billboard';
import { timingHit, timingMarker, timingWindowMs, timingZoneHalf } from './spike-logic';
import {
    SKY_FRAGMENT,
    SKY_VERTEX,
    WATER_FRAGMENT,
    WATER_VERTEX,
    waveHeight,
} from './spike-shaders';
import { SPIKE_TUNING as T } from './spike-tuning';

/**
 * `?fishing3d=1` — the doc 44 rendering spike. THROWAWAY.
 *
 * main.ts dynamic-imports this INSTEAD of bootstrapping Angular, so with the
 * flag nothing of the game runs: no RxDB, no save, no sync, no Phaser, no
 * session. That is the "no game state changes" rule kept by construction
 * rather than by care. Without the flag this chunk (and three.js inside it)
 * is never requested.
 *
 * Query options (all optional): `dex=0025` species, `night=1`, `az=<deg>`
 * camera azimuth, `world=1` start in the world-space billboard mode,
 * `scale=<0.5..1>` render scale on top of the pixel-ratio cap.
 *
 * Measurement hooks live on `window.__fishing3dSpike`: `stats()`,
 * `bench(ms)`, `setNight(bool)`, `setOrbit(azDeg, polarDeg, distance)`.
 */

/** Same curve as `shoreZ` in the water shader. */
function shoreZ(x: number): number {
    return 1.5 + 2.5 * Math.sin(x * 0.07) + 1.2 * Math.sin(x * 0.19 + 1.3);
}

interface Palette {
    zenith: THREE.Color;
    horizon: THREE.Color;
    lightDir: THREE.Vector3;
    lightColor: THREE.Color;
    discSize: number;
    deep: THREE.Color;
    shallow: THREE.Color;
    foam: THREE.Color;
    hemiSky: THREE.Color;
    hemiGround: THREE.Color;
    /** Multiples of PI: three's Lambert divides irradiance by PI. */
    hemiIntensity: number;
    sunIntensity: number;
    spriteTint: THREE.Color;
    fogNear: number;
    fogFar: number;
    specular: number;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);

const DAY: Palette = {
    zenith: rgb(0.24, 0.5, 0.9),
    horizon: rgb(0.78, 0.88, 0.97),
    lightDir: new THREE.Vector3(-0.17, 0.16, -0.97).normalize(),
    lightColor: rgb(1, 0.95, 0.85),
    discSize: 0.0008,
    deep: rgb(0.04, 0.2, 0.33),
    shallow: rgb(0.14, 0.46, 0.5),
    foam: rgb(0.95, 0.97, 1),
    hemiSky: rgb(0.8, 0.88, 1),
    hemiGround: rgb(0.45, 0.4, 0.3),
    hemiIntensity: 0.5,
    sunIntensity: 0.75,
    spriteTint: rgb(1, 1, 1),
    fogNear: 60,
    fogFar: 190,
    specular: T.water.specular,
};

const NIGHT: Palette = {
    zenith: rgb(0.01, 0.02, 0.07),
    horizon: rgb(0.07, 0.1, 0.22),
    lightDir: new THREE.Vector3(-0.42, 0.17, -0.89).normalize(),
    lightColor: rgb(0.75, 0.82, 1),
    discSize: 0.0018,
    deep: rgb(0.01, 0.03, 0.07),
    shallow: rgb(0.03, 0.09, 0.13),
    foam: rgb(0.45, 0.52, 0.65),
    hemiSky: rgb(0.35, 0.42, 0.7),
    hemiGround: rgb(0.1, 0.1, 0.14),
    hemiIntensity: 0.22,
    sunIntensity: 0.3,
    spriteTint: rgb(0.58, 0.64, 0.86),
    fogNear: 40,
    fogFar: 170,
    specular: 0.9,
};

function lerpPalette(a: Palette, b: Palette, t: number, out: Palette): Palette {
    out.zenith.copy(a.zenith).lerp(b.zenith, t);
    out.horizon.copy(a.horizon).lerp(b.horizon, t);
    out.lightDir.copy(a.lightDir).lerp(b.lightDir, t).normalize();
    out.lightColor.copy(a.lightColor).lerp(b.lightColor, t);
    out.discSize = THREE.MathUtils.lerp(a.discSize, b.discSize, t);
    out.deep.copy(a.deep).lerp(b.deep, t);
    out.shallow.copy(a.shallow).lerp(b.shallow, t);
    out.foam.copy(a.foam).lerp(b.foam, t);
    out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
    out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
    out.hemiIntensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, t);
    out.sunIntensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
    out.spriteTint.copy(a.spriteTint).lerp(b.spriteTint, t);
    out.fogNear = THREE.MathUtils.lerp(a.fogNear, b.fogNear, t);
    out.fogFar = THREE.MathUtils.lerp(a.fogFar, b.fogFar, t);
    out.specular = THREE.MathUtils.lerp(a.specular, b.specular, t);
    return out;
}

function clonePalette(p: Palette): Palette {
    return lerpPalette(p, p, 0, {
        ...p,
        zenith: p.zenith.clone(),
        horizon: p.horizon.clone(),
        lightDir: p.lightDir.clone(),
        lightColor: p.lightColor.clone(),
        deep: p.deep.clone(),
        shallow: p.shallow.clone(),
        foam: p.foam.clone(),
        hemiSky: p.hemiSky.clone(),
        hemiGround: p.hemiGround.clone(),
        spriteTint: p.spriteTint.clone(),
    });
}

/** Deterministic scatter, so every screenshot has the same trees. */
function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ─── measurement ─────────────────────────────────────────────────────────

type LatencyKind = 'pointer' | 'key' | 'pad';

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return NaN;
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function summarise(values: number[]): { n: number; p50: number; p95: number; p99: number; max: number } {
    const s = [...values].sort((a, b) => a - b);
    return { n: s.length, p50: percentile(s, 0.5), p95: percentile(s, 0.95), p99: percentile(s, 0.99), max: s[s.length - 1] ?? NaN };
}

/**
 * Input latency as "event timestamp → the end of the first frame that
 * rendered its effect" (`renderer.render` returned). That is the part this
 * code owns; the compositor and the display add at least one more vsync,
 * which no page can see (doc 44 §9.2).
 */
class LatencyMeter {
    private readonly pending = new Map<LatencyKind, number>();
    private readonly samples: Record<LatencyKind, number[]> = { pointer: [], key: [], pad: [] };

    mark(kind: LatencyKind, eventTime: number): void {
        if (!this.pending.has(kind)) this.pending.set(kind, eventTime);
    }

    frameRendered(now: number): void {
        for (const [kind, t] of this.pending) {
            const s = this.samples[kind];
            s.push(now - t);
            if (s.length > 500) s.shift();
        }
        this.pending.clear();
    }

    summary() {
        return {
            pointer: summarise(this.samples.pointer),
            key: summarise(this.samples.key),
            pad: summarise(this.samples.pad),
        };
    }
}

// ─── DOM ─────────────────────────────────────────────────────────────────

const STYLE = `
.f3d-root { position: fixed; inset: 0; background: #000; overflow: hidden; font: 14px/1.35 system-ui, sans-serif; color: #f2f2f2; }
.f3d-root canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.f3d-root canvas:focus-visible { outline: 3px solid #ffd54a; outline-offset: -3px; }
.f3d-hud { position: absolute; top: 8px; left: 8px; max-width: min(420px, calc(100% - 16px)); padding: 8px 10px; background: rgba(8, 14, 28, 0.82); border: 2px solid #c9a34a; border-radius: 6px; }
.f3d-hud h1 { font-size: 15px; margin: 0 0 4px; line-height: 1.2; }
.f3d-hud pre { margin: 4px 0; font: 12px/1.3 ui-monospace, monospace; white-space: pre-wrap; }
.f3d-hud p { margin: 4px 0; font-size: 12px; }
.f3d-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.f3d-root button { min-height: 32px; min-width: 44px; padding: 4px 10px; font: inherit; color: #111; background: #f0d890; border: 2px solid #6b5220; border-radius: 4px; cursor: pointer; }
.f3d-root button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
.f3d-timing { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); width: 150px; padding: 10px; display: flex; flex-direction: column; align-items: center; gap: 8px; background: rgba(8, 14, 28, 0.82); border: 2px solid #c9a34a; border-radius: 6px; text-align: center; }
.f3d-timing h2 { margin: 0; font-size: 14px; line-height: 1.2; }
.f3d-bar { position: relative; width: 36px; height: 240px; background: #1d2430; border: 2px solid #e8e8e8; border-radius: 4px; }
.f3d-zone { position: absolute; left: 0; right: 0; background: repeating-linear-gradient(45deg, #2fae4f 0 6px, #248a3e 6px 12px); border-top: 2px solid #fff; border-bottom: 2px solid #fff; }
.f3d-marker { position: absolute; left: -8px; right: -8px; height: 6px; margin-top: -3px; background: #ffd54a; border: 2px solid #111; border-radius: 2px; }
.f3d-status { min-height: 2.7em; margin: 0; font-size: 13px; }
@media (max-width: 600px) {
  .f3d-timing { top: auto; bottom: 12px; transform: none; width: 132px; }
  .f3d-bar { height: 170px; }
  .f3d-hud pre { font-size: 10px; }
}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

// ─── the spike ───────────────────────────────────────────────────────────

export async function mountFishing3dSpike(host: HTMLElement): Promise<void> {
    const params = new URLSearchParams(location.search);
    const reducedMotion = prefersReducedMotion();
    const dex = (params.get('dex') ?? '0025').padStart(4, '0');

    // Colour management off: authored values and sprite pixels reach the
    // screen unconverted (doc 44 §5.3).
    THREE.ColorManagement.enabled = false;

    const style = el('style', { textContent: STYLE });
    document.head.append(style);
    const root = el('div', { className: 'f3d-root' });
    host.append(root);

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const renderScale = THREE.MathUtils.clamp(Number(params.get('scale') ?? 1) || 1, 0.25, 1);
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
        'aria-label',
        'Fishing spike: a Pokemon on a jetty over a lake. Arrow keys or drag to orbit the camera.',
    );
    root.append(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(T.cameraFovDeg, 1, 0.1, 1000);

    // ── sky ──
    const skyUniforms = {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uFogColor: { value: new THREE.Color() },
        uLightDir: { value: new THREE.Vector3() },
        uLightColor: { value: new THREE.Color() },
        uDiscSize: { value: 0.001 },
        uNight: { value: 0 },
        uTwinkle: { value: reducedMotion ? 0 : 1 },
        uTime: { value: 0 },
    };
    const sky = new THREE.Mesh(
        new THREE.SphereGeometry(400, 32, 16),
        new THREE.ShaderMaterial({
            uniforms: skyUniforms,
            vertexShader: SKY_VERTEX,
            fragmentShader: SKY_FRAGMENT,
            side: THREE.BackSide,
            depthWrite: false,
        }),
    );
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);

    // ── water ──
    const waterUniforms = {
        uTime: skyUniforms.uTime,
        uWaveAmp: { value: reducedMotion ? 0.35 : T.water.waveAmp },
        uZenith: skyUniforms.uZenith,
        uHorizon: skyUniforms.uHorizon,
        uFogColor: skyUniforms.uFogColor,
        uLightDir: skyUniforms.uLightDir,
        uLightColor: skyUniforms.uLightColor,
        uDiscSize: skyUniforms.uDiscSize,
        uDeep: { value: new THREE.Color() },
        uShallow: { value: new THREE.Color() },
        uFoam: { value: new THREE.Color() },
        uShininess: { value: T.water.shininess },
        uSpecular: { value: T.water.specular as number },
        uRipple: { value: T.water.rippleStrength },
        uFogNear: { value: 60 },
        uFogFar: { value: 190 },
    };
    const waterGeo = new THREE.PlaneGeometry(300, 300, 150, 150);
    waterGeo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(
        waterGeo,
        new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT }),
    );
    water.position.set(0, 0, -140);
    scene.add(water);

    // ── land, lit (Lambert: the cheapest lit material three has) ──
    const hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    scene.add(hemi, sun);
    scene.fog = new THREE.Fog(0xffffff, 60, 190);

    const landGeo = new THREE.PlaneGeometry(240, 90, 120, 45);
    landGeo.rotateX(-Math.PI / 2);
    landGeo.translate(0, 0, 40);
    const pos = landGeo.attributes['position'] as THREE.BufferAttribute;
    const colors: number[] = [];
    const wet = rgb(0.5, 0.43, 0.32);
    const sand = rgb(0.86, 0.77, 0.56);
    const grass = rgb(0.34, 0.54, 0.24);
    const grassDark = rgb(0.2, 0.38, 0.18);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const s = z - shoreZ(x);
        const inland = THREE.MathUtils.smoothstep(s, 8, 40);
        const y =
            THREE.MathUtils.clamp(s * 0.22, -1, 0.45) +
            inland * (0.8 * Math.sin(x * 0.05) + 0.6 * Math.sin(z * 0.09 + x * 0.02) + 0.9);
        pos.setY(i, y);
        if (y < 0.1) c.copy(wet);
        else if (y < 0.32) c.copy(sand);
        else c.copy(grass).lerp(grassDark, inland);
        colors.push(c.r, c.g, c.b);
    }
    landGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    landGeo.computeVertexNormals();
    scene.add(new THREE.Mesh(landGeo, new THREE.MeshLambertMaterial({ vertexColors: true })));

    // ── jetty ──
    const wood = new THREE.MeshLambertMaterial({ color: rgb(0.55, 0.37, 0.21) });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 7.5), wood);
    deck.position.set(0, 0.39, 0.25);
    scene.add(deck);
    const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);
    for (const z of [-3.4, -1, 1.4]) {
        for (const x of [-0.72, 0.72]) {
            const post = new THREE.Mesh(postGeo, wood);
            post.position.set(x, -0.35, z);
            scene.add(post);
        }
    }

    // ── trees and the far bank ──
    const rand = mulberry32(44);
    const treeCount = 70;
    const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 3.2, 7), new THREE.MeshLambertMaterial({ color: rgb(0.16, 0.36, 0.2) }), treeCount);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 1, 5), wood, treeCount);
    const m = new THREE.Matrix4();
    for (let i = 0; i < treeCount; i++) {
        let x = 0;
        let z = 0;
        do {
            x = (rand() - 0.5) * 140;
            z = shoreZ(x) + 7 + rand() * 45;
        } while (Math.abs(x) < 5 && z < 16);
        const s = 0.8 + rand() * 0.8;
        const ground = 0.45 + THREE.MathUtils.smoothstep(z - shoreZ(x), 8, 40) * (0.8 * Math.sin(x * 0.05) + 0.6 * Math.sin(z * 0.09 + x * 0.02) + 0.9);
        m.compose(new THREE.Vector3(x, ground + 0.5 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
        trunks.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x, ground + (1 + 1.6) * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
        crowns.setMatrixAt(i, m);
    }
    scene.add(crowns, trunks);
    const hillMat = new THREE.MeshLambertMaterial({ color: rgb(0.2, 0.33, 0.3), flatShading: true });
    for (let i = 0; i < 14; i++) {
        const r = 25 + rand() * 30;
        const hill = new THREE.Mesh(new THREE.ConeGeometry(r, 14 + rand() * 24, 7), hillMat);
        hill.position.set(-200 + i * 30 + rand() * 12, 2, -115 - rand() * 35);
        scene.add(hill);
    }

    // ── the leader, the bobber and the line ──
    const leaderAnchor = new THREE.Vector3(0, 0.45, -2.9);
    const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(0.28, 16),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.3, 1, 1);
    shadow.position.copy(leaderAnchor).add(new THREE.Vector3(0, 0.005, 0));
    scene.add(shadow);

    const bobber = new THREE.Group();
    const bobRed = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshLambertMaterial({ color: rgb(0.85, 0.12, 0.1) }));
    const bobWhite = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: rgb(0.96, 0.96, 0.96) }));
    bobber.add(bobRed, bobWhite);
    scene.add(bobber);
    const bobberXZ = new THREE.Vector2(0.4, -10);
    const linePts = new Float32Array(6);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePts, 3));
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xe8e8e8 }));
    line.frustumCulled = false;
    scene.add(line);

    let billboard: PmdBillboard | null = null;
    let loadError = '';
    PmdBillboard.load(environment.assetBaseUrl, dex, ['Idle', 'Walk'], { x: 0, z: -1 })
        .then(b => {
            billboard = b;
            b.setAnchor(leaderAnchor);
            scene.add(b.mesh);
        })
        .catch((err: unknown) => {
            loadError = String(err);
            console.error('[fishing3d] sprite load failed', err);
        });

    // ── day / night ──
    const palette = clonePalette(DAY);
    let nightTarget = params.get('night') === '1' ? 1 : 0;
    let night = nightTarget;
    const applyPalette = () => {
        lerpPalette(DAY, NIGHT, night, palette);
        skyUniforms.uZenith.value.copy(palette.zenith);
        skyUniforms.uHorizon.value.copy(palette.horizon);
        skyUniforms.uFogColor.value.copy(palette.horizon);
        skyUniforms.uLightDir.value.copy(palette.lightDir);
        skyUniforms.uLightColor.value.copy(palette.lightColor);
        skyUniforms.uDiscSize.value = palette.discSize;
        skyUniforms.uNight.value = night;
        waterUniforms.uDeep.value.copy(palette.deep);
        waterUniforms.uShallow.value.copy(palette.shallow);
        waterUniforms.uFoam.value.copy(palette.foam);
        waterUniforms.uSpecular.value = palette.specular;
        waterUniforms.uFogNear.value = palette.fogNear;
        waterUniforms.uFogFar.value = palette.fogFar;
        const fog = scene.fog as THREE.Fog;
        fog.color.copy(palette.horizon);
        fog.near = palette.fogNear;
        fog.far = palette.fogFar;
        hemi.color.copy(palette.hemiSky);
        hemi.groundColor.copy(palette.hemiGround);
        hemi.intensity = palette.hemiIntensity * Math.PI;
        sun.color.copy(palette.lightColor);
        sun.intensity = palette.sunIntensity * Math.PI;
        sun.position.copy(palette.lightDir).multiplyScalar(100);
    };
    applyPalette();

    // ── orbit camera ──
    const O = T.orbit;
    const target = new THREE.Vector3().copy(leaderAnchor).add(new THREE.Vector3(0, 0.7, 0));
    const goal: { az: number; polar: number; dist: number } = {
        az: params.has('az') ? THREE.MathUtils.degToRad(Number(params.get('az'))) : O.startAzimuth,
        polar: O.startPolar,
        dist: O.startDistance,
    };
    const cur = { ...goal };
    const look = new THREE.Vector3();
    const clampGoal = () => {
        goal.polar = THREE.MathUtils.clamp(goal.polar, O.minPolar, O.maxPolar);
        goal.dist = THREE.MathUtils.clamp(goal.dist, O.minDistance, O.maxDistance);
    };
    const placeCamera = () => {
        const sp = Math.sin(cur.polar);
        camera.position.set(
            target.x + cur.dist * sp * Math.sin(cur.az),
            target.y + cur.dist * Math.cos(cur.polar),
            target.z + cur.dist * sp * Math.cos(cur.az),
        );
        // Keep the lens above the swell.
        camera.position.y = Math.max(camera.position.y, 0.4);
        // Aim a little past and above the leader, along the same heading, so
        // the leader sits in the lower third with the lake and sky above.
        // The heading is unchanged, so the billboard's row pick is too.
        look.set(target.x - camera.position.x, 0, target.z - camera.position.z)
            .normalize()
            .multiplyScalar(O.lookAhead)
            .add(target);
        look.y += O.lookRise;
        camera.lookAt(look);
        sky.position.copy(camera.position);
    };

    // ── HUD + timing bar ──
    const statsPre = el('pre', { textContent: 'loading…' });
    const nightBtn = el('button', { type: 'button' });
    const modeBtn = el('button', { type: 'button' });
    const resetBtn = el('button', { type: 'button', textContent: 'Reset camera (C)' });
    let snapped = params.get('world') !== '1';
    const syncButtons = () => {
        nightBtn.textContent = nightTarget ? 'Day (N / Y)' : 'Night (N / Y)';
        nightBtn.setAttribute('aria-pressed', String(nightTarget === 1));
        modeBtn.textContent = snapped ? 'Billboard: snapped (B / X)' : 'Billboard: world (B / X)';
    };
    syncButtons();
    const hud = el(
        'section',
        { className: 'f3d-hud' },
        el('h1', { textContent: 'Fishing 3D spike (doc 44)' }),
        el('p', { textContent: 'Orbit: drag, left stick, arrows/WASD. Zoom: wheel, pinch, + / -.' }),
        statsPre,
        el('div', { className: 'f3d-row' }, nightBtn, modeBtn, resetBtn),
    );
    hud.setAttribute('aria-label', 'Spike controls and measurements');

    const zone = el('div', { className: 'f3d-zone' });
    const marker = el('div', { className: 'f3d-marker' });
    const bar = el('div', { className: 'f3d-bar' }, zone, marker);
    bar.setAttribute('aria-hidden', 'true');
    const repsText = el('p', { className: 'f3d-status' });
    const status = el('p', { className: 'f3d-status' });
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const pressBtn = el('button', { type: 'button', textContent: 'Stop (A / Space)' });
    const scaleBtn = el('button', { type: 'button' });
    const timingPanel = el('section', { className: 'f3d-timing' }, el('h2', { textContent: 'Timing (stub)' }), bar, repsText, pressBtn, scaleBtn, status);
    timingPanel.setAttribute('aria-label', 'Timing bar');
    root.append(hud, timingPanel);

    // ── timing state ──
    const TM = T.timing;
    let scaleIdx = 0;
    let timingElapsed = 0;
    let rep = 0;
    let hits = 0;
    let holdUntil = 0;
    const zoneHalf = () => timingZoneHalf(TM.zoneFraction, TM.windowScales[scaleIdx]);
    const syncTiming = () => {
        const half = zoneHalf();
        zone.style.top = `${(0.5 - half) * 100}%`;
        zone.style.bottom = `${(0.5 - half) * 100}%`;
        scaleBtn.textContent = `Window x${TM.windowScales[scaleIdx]} (${Math.round(timingWindowMs(TM.sweepMs, half))} ms)`;
        repsText.textContent = rep < TM.reps ? `Stop ${rep + 1} of ${TM.reps}` : `${hits} of ${TM.reps} hit`;
    };
    const restartTiming = () => {
        rep = 0;
        hits = 0;
        timingElapsed = 0;
        syncTiming();
        status.textContent = `Timing bar: stop the marker in the green zone, ${TM.reps} times.`;
    };
    const pressTiming = (now: number) => {
        if (now < holdUntil) return;
        if (rep >= TM.reps) {
            restartTiming();
            return;
        }
        const pos = timingMarker(timingElapsed, TM.sweepMs);
        const hit = timingHit(pos, zoneHalf());
        if (hit) hits++;
        rep++;
        syncTiming();
        if (rep >= TM.reps) {
            status.textContent = hits === TM.reps ? `Caught it! All ${TM.reps} stops hit.` : `It got away: ${hits} of ${TM.reps} hit.`;
            holdUntil = now + TM.resultHoldMs;
        } else {
            status.textContent = hit ? `Hit. Stop ${rep + 1} of ${TM.reps}.` : `Missed. Stop ${rep + 1} of ${TM.reps}.`;
        }
    };
    restartTiming();

    // ── input ──
    const latency = new LatencyMeter();
    const keys = new Set<string>();
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;

    const toggleNight = () => {
        nightTarget = nightTarget ? 0 : 1;
        if (reducedMotion) night = nightTarget;
        syncButtons();
        status.textContent = nightTarget ? 'Night.' : 'Day.';
    };
    const toggleMode = () => {
        snapped = !snapped;
        syncButtons();
    };
    const resetCamera = () => {
        goal.az = O.startAzimuth;
        goal.polar = O.startPolar;
        goal.dist = O.startDistance;
    };
    nightBtn.addEventListener('click', toggleNight);
    modeBtn.addEventListener('click', toggleMode);
    resetBtn.addEventListener('click', resetCamera);
    pressBtn.addEventListener('click', e => {
        latency.mark('pointer', e.timeStamp);
        pressTiming(performance.now());
    });
    scaleBtn.addEventListener('click', () => {
        scaleIdx = (scaleIdx + 1) % TM.windowScales.length;
        syncTiming();
    });

    canvas.addEventListener('pointerdown', e => {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        }
    });
    canvas.addEventListener('pointermove', e => {
        const prev = pointers.get(e.pointerId);
        if (!prev) return;
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
            goal.az -= dx * O.dragRadPerPx;
            goal.polar -= dy * O.dragRadPerPx;
        } else if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinchDist > 0) goal.dist *= pinchDist / d;
            pinchDist = d;
        }
        clampGoal();
        latency.mark('pointer', e.timeStamp);
    });
    const endPointer = (e: PointerEvent) => {
        pointers.delete(e.pointerId);
        pinchDist = 0;
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener(
        'wheel',
        e => {
            e.preventDefault();
            goal.dist *= 1 + e.deltaY * O.zoomPerWheelPx * 0.1;
            clampGoal();
            latency.mark('pointer', e.timeStamp);
        },
        { passive: false },
    );

    const ORBIT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract']);
    window.addEventListener('keydown', e => {
        // A focused button owns Space/Enter; do not act twice.
        if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
        if (ORBIT_KEYS.has(e.code)) {
            e.preventDefault();
            if (!keys.has(e.code)) latency.mark('key', e.timeStamp);
            keys.add(e.code);
            return;
        }
        if (e.repeat) return;
        if (e.code === 'Space' || e.code === 'Enter') {
            e.preventDefault();
            latency.mark('key', e.timeStamp);
            pressTiming(performance.now());
        } else if (e.code === 'KeyN') toggleNight();
        else if (e.code === 'KeyB') toggleMode();
        else if (e.code === 'KeyC') resetCamera();
    });
    window.addEventListener('keyup', e => keys.delete(e.code));
    window.addEventListener('blur', () => keys.clear());

    const padWas = { a: false, x: false, y: false };
    const pollPad = (dt: number) => {
        const pad = activeGamepad();
        const v = padVector(pad);
        if (v.x !== 0 || v.y !== 0) {
            goal.az -= v.x * O.stickRadPerSec * dt;
            goal.polar -= v.y * O.stickRadPerSec * dt;
            clampGoal();
        }
        // W3C standard mapping: 0 = A, 2 = X, 3 = Y.
        const a = padButtonPressed(pad, 0);
        const x = padButtonPressed(pad, 2);
        const y = padButtonPressed(pad, 3);
        if (a && !padWas.a) {
            if (pad && pad.timestamp > 0) latency.mark('pad', pad.timestamp);
            pressTiming(performance.now());
        }
        if (x && !padWas.x) toggleMode();
        if (y && !padWas.y) toggleNight();
        padWas.a = a;
        padWas.x = x;
        padWas.y = y;
    };

    const pollKeys = (dt: number) => {
        const r = O.keyRadPerSec * dt;
        if (keys.has('ArrowLeft') || keys.has('KeyA')) goal.az -= r;
        if (keys.has('ArrowRight') || keys.has('KeyD')) goal.az += r;
        if (keys.has('ArrowUp') || keys.has('KeyW')) goal.polar -= r;
        if (keys.has('ArrowDown') || keys.has('KeyS')) goal.polar += r;
        if (keys.has('Equal') || keys.has('NumpadAdd')) goal.dist -= O.zoomPerSec * dt;
        if (keys.has('Minus') || keys.has('NumpadSubtract')) goal.dist += O.zoomPerSec * dt;
        clampGoal();
    };

    // ── sizing ──
    const viewportPx = new THREE.Vector2();
    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, T.maxPixelRatio) * renderScale;
        renderer.setPixelRatio(dpr);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
        camera.updateProjectionMatrix();
        renderer.getDrawingBufferSize(viewportPx);
    };
    window.addEventListener('resize', resize);
    resize();

    // ── frame loop + stats ──
    const frameMs: number[] = [];
    let benchSink: number[] | null = null;
    let last = performance.now();
    let lastHud = 0;
    const start = last;

    const stats = () => {
        const f = summarise(frameMs);
        return {
            fps: f.n ? 1000 / (frameMs.reduce((s, v) => s + v, 0) / f.n) : 0,
            frameMs: f,
            drawingBuffer: `${viewportPx.x}x${viewportPx.y}`,
            css: `${window.innerWidth}x${window.innerHeight}`,
            pixelRatio: renderer.getPixelRatio(),
            drawCalls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            pxPerTexel: billboard?.pxPerTexel ?? null,
            direction: billboard?.directionName ?? null,
            billboard: snapped ? 'snapped' : 'world',
            night: nightTarget === 1,
            reducedMotion,
            gl: renderer.getContext().getParameter(renderer.getContext().VERSION) as string,
            latencyMs: latency.summary(),
        };
    };

    const frame = () => {
        const now = performance.now();
        const dt = Math.min((now - last) / 1000, 0.1);
        const dtMs = now - last;
        last = now;
        frameMs.push(dtMs);
        if (frameMs.length > 240) frameMs.shift();
        benchSink?.push(dtMs);

        pollKeys(dt);
        pollPad(dt);

        const k = reducedMotion ? 1 : 1 - Math.exp(-O.damping * dt);
        cur.az += (goal.az - cur.az) * k;
        cur.polar += (goal.polar - cur.polar) * k;
        cur.dist += (goal.dist - cur.dist) * k;
        placeCamera();

        if (night !== nightTarget) {
            const step = dtMs / T.dayNightBlendMs;
            night = nightTarget > night ? Math.min(nightTarget, night + step) : Math.max(nightTarget, night - step);
        }
        applyPalette();

        const t = (now - start) / 1000;
        skyUniforms.uTime.value = t;

        const bobY = waveHeight(bobberXZ.x, bobberXZ.y, t, waterUniforms.uWaveAmp.value);
        bobber.position.set(bobberXZ.x, bobY + 0.02, bobberXZ.y);
        linePts.set([leaderAnchor.x + 0.35, leaderAnchor.y + 1.25, leaderAnchor.z - 0.35, bobber.position.x, bobber.position.y + 0.1, bobber.position.z]);
        lineGeo.attributes['position'].needsUpdate = true;

        billboard?.update(now - start, {
            camera,
            viewportPx,
            tint: palette.spriteTint,
            snapped,
            worldPerTexel: T.worldPerTexel,
        });

        if (rep < TM.reps) timingElapsed += dtMs;
        const markerPos = rep < TM.reps ? timingMarker(timingElapsed, TM.sweepMs) : 0.5;
        marker.style.top = `${(1 - markerPos) * 100}%`;

        renderer.render(scene, camera);
        latency.frameRendered(performance.now());

        if (now - lastHud > 250) {
            lastHud = now;
            const s = stats();
            const lat = (x: { n: number; p50: number; p95: number }) => (x.n ? `${x.p50.toFixed(1)}/${x.p95.toFixed(1)} (n=${x.n})` : '—');
            statsPre.textContent = [
                `fps ${s.fps.toFixed(1)}  frame p50/p95 ${s.frameMs.p50.toFixed(1)}/${s.frameMs.p95.toFixed(1)} ms`,
                `buffer ${s.drawingBuffer} @${s.pixelRatio.toFixed(2)}  calls ${s.drawCalls}  tris ${s.triangles}`,
                loadError ? `sprite: ${loadError}` : `sprite ${dex} ${s.direction ?? '…'}  x${s.pxPerTexel ?? '…'} ${s.billboard}`,
                `input→frame p50/p95 ms  ptr ${lat(s.latencyMs.pointer)}`,
                `  key ${lat(s.latencyMs.key)}  pad ${lat(s.latencyMs.pad)}`,
            ].join('\n');
        }
    };
    renderer.setAnimationLoop(frame);

    (window as unknown as Record<string, unknown>)['__fishing3dSpike'] = {
        stats,
        /** Frame times over `ms` of real rendering, from a clean sample. */
        bench: (ms: number) =>
            new Promise(resolve => {
                benchSink = [];
                setTimeout(() => {
                    const sink = benchSink ?? [];
                    benchSink = null;
                    const f = summarise(sink);
                    resolve({ ...stats(), fps: sink.length / (ms / 1000), frameMs: f });
                }, ms);
            }),
        setNight: (on: boolean) => {
            nightTarget = on ? 1 : 0;
            night = nightTarget;
            syncButtons();
        },
        setOrbit: (azDeg: number, polarDeg: number, distance: number) => {
            goal.az = THREE.MathUtils.degToRad(azDeg);
            goal.polar = THREE.MathUtils.degToRad(polarDeg);
            goal.dist = distance;
            clampGoal();
            Object.assign(cur, goal);
        },
        ready: () => billboard !== null || loadError !== '',
    };
}
