import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { FISHING_3D as F } from '../config/fishing-3d.config';
import { freezeLake, lakeFrames, stageAnglers, lakeLook, lakePieces, LAKE_STOP_BLEND, lakeToClient, pinLakeStop, poseLake } from './lakeside-probe';
import { LakesideScene } from './lakeside-scene';

/**
 * The lake probe's probe-only half (`lakeside-probe.ts`, #4819): the pins
 * `scripts/probe-lake-look.cjs` takes its captures under. A pinned stop
 * holds against the view's clock and gives the clock back on release; a
 * frozen clock reaches every draw; the look target names the lake's pieces
 * by slot and its leader.
 */

function headlessRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
    return {
        domElement: canvas,
        outputColorSpace: '',
        setAnimationLoop: () => undefined,
        setPixelRatio: () => undefined,
        setSize: () => undefined,
        getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
        render: () => undefined,
        info: { render: { calls: 0, triangles: 0 } },
        getContext: () => ({ getExtension: () => null, getParameter: () => '' }),
        dispose: () => undefined,
        forceContextLoss: () => undefined,
    } as unknown as THREE.WebGLRenderer;
}

const offline = (): Promise<never> => Promise.reject(new Error('nothing loads in this spec'));

function buildLake(): LakesideScene {
    return new LakesideScene(document.createElement('canvas'), {
        night: 0.2,
        twilight: 'dusk',
        reducedMotion: true,
        resolveAssetUrl: rel => rel,
        createRenderer: headlessRenderer,
        spriteSheets: { fetchJson: offline, loadImage: offline },
        models: { fetch: offline },
    });
}

/** The scene's own members the probe reads, for the spec to look at. */
function inside(scene: LakesideScene): { night: number; nightTarget: number; twilight: string; draw(dt: number, now: number): void; skyUniforms: { uTime: { value: number } } } {
    return scene as unknown as ReturnType<typeof inside>;
}

let lake: LakesideScene | null = null;
afterEach(() => {
    lake?.dispose();
    lake = null;
});

describe('lakeside probe', () => {
    it('pins each palette stop at its blend, holds it against the clock, and gives the clock back', () => {
        lake = buildLake();
        for (const stop of ['day', 'dawn', 'dusk', 'night'] as const) {
            expect(pinLakeStop(lake, stop)).toBe(true);
            expect(inside(lake).night).toBe(LAKE_STOP_BLEND[stop].night);
            expect(inside(lake).twilight).toBe(LAKE_STOP_BLEND[stop].twilight);
        }
        // The view's clock speaks while pinned: kept, not applied.
        lake.setNightTarget(0.8, 'dawn');
        expect(inside(lake).nightTarget).toBe(1);
        pinLakeStop(lake, null);
        expect(inside(lake).nightTarget).toBe(0.8);
        expect(inside(lake).twilight).toBe('dawn');
        expect(pinLakeStop(null, 'day')).toBe(false);
    });

    it('counts drawn frames and hands every draw the frozen clock', () => {
        lake = buildLake();
        expect(lakeFrames(lake)).toBe(0);
        freezeLake(lake, 2_500);
        inside(lake).draw(0.016, 99_999);
        const frozen = inside(lake).skyUniforms.uTime.value;
        inside(lake).draw(0.016, 123_456);
        expect(inside(lake).skyUniforms.uTime.value).toBe(frozen);
        expect(frozen).toBeCloseTo(2.5, 6);
        expect(lakeFrames(lake)).toBe(2);
        freezeLake(lake, null);
        inside(lake).draw(0.016, 123_456);
        expect(inside(lake).skyUniforms.uTime.value).not.toBe(frozen);
    });

    it('holds the lens at a pose, and projects a world point onto the canvas', () => {
        lake = buildLake();
        lake.resize(640, 360, 1);
        poseLake(lake, { az: 0.7, dist: 18 });
        inside(lake).draw(0.016, 1_000);
        const far = lake.camera.position.clone();
        poseLake(lake, null);
        inside(lake).draw(0.016, 1_000);
        // The view's own camera is absent in this spec: the start pose, nearer.
        expect(far.distanceTo(new THREE.Vector3(...F.leaderAnchor))).toBeGreaterThan(lake.camera.position.distanceTo(new THREE.Vector3(...F.leaderAnchor)));
        const leader = lakeToClient(lake, ...F.leaderAnchor);
        expect(leader).not.toBeNull();
        // Behind the camera is nowhere on the canvas.
        const behind = lake.camera.position.clone().add(lake.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(-5));
        expect(lakeToClient(lake, behind.x, behind.y, behind.z)).toBeNull();
    });

    it('stages made-up anglers on the pier, arms and all, and clears them', () => {
        lake = buildLake();
        const pier = () => lake!.graphicsState().anglers.listed;
        for (const n of [3, 12, 49]) {
            expect(stageAnglers(lake, n)).toBe(true);
            expect(pier()).toBe(n);
        }
        expect(lakePieces(lake, 'lake_jetty')).toHaveLength(3);
        stageAnglers(lake, 0);
        expect(pier()).toBe(0);
        expect(lakePieces(lake, 'lake_jetty')).toHaveLength(1);
        expect(stageAnglers(null, 3)).toBe(false);
    });

    it('names each dressing slot as a piece, and no flat ambient or post chain', () => {
        lake = buildLake();
        const look = lakeLook(lake);
        expect(look).not.toBeNull();
        expect(look!.target.ambient).toBeNull();
        expect(look!.target.post()).toBeNull();
        expect(look!.target.pieceObjects('lake_jetty')).toHaveLength(1);
        expect(look!.target.pieceObjects('no_such_slot')).toEqual([]);
        // The jetty stands its procedural placeholder until its file is in.
        const [jetty] = lakePieces(lake, 'lake_jetty');
        expect(jetty.model).toBe(false);
        expect(jetty.height).toBeGreaterThan(1);
        expect(lakeLook(null)).toBeNull();
    });
});
