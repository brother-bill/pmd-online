import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    PARTICLE_FLIPBOOK_FPS,
    ParticleFlipbook,
    particleFlipbookFrame,
    particleFlipbookRow,
    particleSheetPath,
    type ParticleFlipbookSheet,
} from './particle-flipbook';

/** `Petal_Dance_Flower_Pink.None` as `particle/manifest.json` lists it (2026-11-19). */
const PETALS: ParticleFlipbookSheet = {
    key: 'Petal_Dance_Flower_Pink.None',
    image: 'Petal_Dance_Flower_Pink.None.png',
    rows: 1,
    frames_per_row: 8,
    frame_width: 16,
    frame_height: 16,
    row_directions: ['down'],
};

/** A directional sheet: eight rows, `down` the fifth. */
const DIR8: ParticleFlipbookSheet = {
    key: 'Fixture.Dir8',
    image: 'Fixture.Dir8.png',
    rows: 8,
    frames_per_row: 4,
    frame_width: 32,
    frame_height: 24,
    row_directions: ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'],
};

const FRAME_MS = 1000 / PARTICLE_FLIPBOOK_FPS;

function flipbook(sheet = PETALS, loop = true): ParticleFlipbook {
    return new ParticleFlipbook(sheet, new THREE.Texture(), { name: 'fixture-flipbook', worldPerPx: 0.5 / 16, loop });
}

/** The draws a group submits: one per visible mesh (none of these carry material groups). */
function draws(root: THREE.Object3D): number {
    let calls = 0;
    root.traverseVisible(object => {
        if (object instanceof THREE.Mesh) calls++;
    });
    return calls;
}

describe('particleFlipbookFrame — the 2D loader\'s 30 fps', () => {
    it('loops a row for as long as it plays', () => {
        expect(particleFlipbookFrame(0, 8, true)).toBe(0);
        expect(particleFlipbookFrame(FRAME_MS * 3.5, 8, true)).toBe(3);
        expect(particleFlipbookFrame(FRAME_MS * 8, 8, true)).toBe(0);
        expect(particleFlipbookFrame(FRAME_MS * 8 * 1000 + FRAME_MS * 2.5, 8, true)).toBe(2);
    });

    it('plays a one-shot once, and is gone after its last frame', () => {
        expect(particleFlipbookFrame(FRAME_MS * 7.5, 8, false)).toBe(7);
        expect(particleFlipbookFrame(FRAME_MS * 8, 8, false)).toBe(-1);
    });

    it('shows nothing before a spot starts, or for a sheet with no frames', () => {
        expect(particleFlipbookFrame(-1, 8, true)).toBe(-1);
        expect(particleFlipbookFrame(Number.NaN, 8, true)).toBe(-1);
        expect(particleFlipbookFrame(10, 0, true)).toBe(-1);
    });
});

describe('ParticleFlipbook — a 2D particle sheet as camera-facing frames in one draw', () => {
    it('reads its file and its row from the manifest row, as the 2D loader does', () => {
        expect(particleSheetPath(PETALS)).toBe('particle/Petal_Dance_Flower_Pink.None.png');
        expect(particleFlipbookRow(DIR8)).toBe(4);
        expect(particleFlipbookRow(DIR8, 'left')).toBe(6);
        expect(particleFlipbookRow(PETALS, 'up')).toBe(0);
        expect(particleFlipbookRow({ ...PETALS, row_directions: undefined })).toBe(0);
    });

    it('sizes a frame by the sheet\'s own px, and cuts the grid with row 0 at the top', () => {
        const book = new ParticleFlipbook(DIR8, new THREE.Texture(), { name: 'dir8', worldPerPx: 0.25, loop: true });
        const uniforms = book.mesh.material.uniforms;
        expect((uniforms['uSize']!.value as THREE.Vector2).toArray()).toEqual([8, 6]);
        expect((uniforms['uGrid']!.value as THREE.Vector2).toArray()).toEqual([4, 8]);
        expect(uniforms['uRow']!.value).toBe(4);
        book.dispose();
    });

    it('draws every spot as one mesh — one draw — and nothing at rest', () => {
        const book = flipbook();
        const group = new THREE.Group().add(book.mesh);
        // At rest: no spot, no draw.
        expect(book.step(0)).toBe(false);
        expect(draws(group)).toBe(0);

        book.setSpots(Array.from({ length: 5 }, (_, i) => ({ x: i, y: 0.35, z: -i, startedMs: 0 })));
        expect(book.step(FRAME_MS * 2.5)).toBe(true);
        expect(book.playing).toBe(5);
        expect(draws(group)).toBe(1);
        expect(book.mesh.geometry.instanceCount).toBe(5);
        expect(book.drawnFrames()).toEqual([2, 2, 2, 2, 2]);
        // Placed by the vertex shader: the unit quad's bounds would cull it wrongly.
        expect(book.mesh.frustumCulled).toBe(false);

        book.setSpots([]);
        book.step(FRAME_MS * 3);
        expect(draws(group)).toBe(0);
        book.dispose();
    });

    it('reads each spot\'s frame from its own start, and drops a finished one-shot from the draw', () => {
        const book = flipbook(PETALS, false);
        book.setSpots([
            { x: 0, y: 0, z: 0, startedMs: 0 },
            { x: 1, y: 0, z: 0, startedMs: FRAME_MS * 6 },
        ]);
        book.step(FRAME_MS * 7.5);
        expect(book.drawnFrames()).toEqual([7, 1]);
        const centre = book.mesh.geometry.getAttribute('aCentre');
        expect(centre.getX(1)).toBe(1);

        book.step(FRAME_MS * 9.5);
        // The first is done: the second is packed to the front.
        expect(book.drawnFrames()).toEqual([3]);
        expect(centre.getX(0)).toBe(1);

        book.step(FRAME_MS * 20);
        expect(book.playing).toBe(0);
        expect(book.mesh.visible).toBe(false);
        book.dispose();
    });

    it('draws a spot at full share without an envelope', () => {
        const book = flipbook();
        book.setSpots([{ x: 0, y: 0, z: 0, startedMs: 0 }, { x: 1, y: 0, z: 0, startedMs: 0 }]);
        book.step(FRAME_MS * 2);
        expect(book.drawnAlphas()).toEqual([1, 1]);
        expect(book.mesh.material.uniforms['uBrightness']!.value).toBe(1);
        book.dispose();
    });

    it('with an envelope, reads each spot\'s frame and opacity from it and keeps a spot at alpha 0 listed', () => {
        const seen: number[] = [];
        const book = new ParticleFlipbook(PETALS, new THREE.Texture(), {
            name: 'enveloped', worldPerPx: 1, loop: true, fps: 5, brightness: 0.8,
            envelope: (elapsedMs, frames) => {
                seen.push(elapsedMs);
                expect(frames).toBe(8);
                return elapsedMs < 100 ? { frame: 0, alpha: 0 } : { frame: 99, alpha: elapsedMs / 400 };
            },
        });
        book.setSpots([
            { x: 0, y: 0, z: 0, startedMs: 0 },
            { x: 1, y: 0, z: 0, startedMs: 150 },
            { x: 2, y: 0, z: 0, startedMs: 500 },
        ]);
        book.step(200);
        // The third has not started. The second rests at alpha 0 and still counts. A frame past the row is held to its last.
        expect(seen).toEqual([200, 50]);
        expect(book.playing).toBe(2);
        expect(book.drawnFrames()).toEqual([7, 0]);
        expect(book.drawnAlphas()).toEqual([0.5, 0]);
        expect(book.mesh.material.uniforms['uBrightness']!.value).toBe(0.8);
        // An opacity past 1 is held to the layer's own.
        book.step(900);
        expect(book.drawnAlphas()).toEqual([1, 1, 1]);
        book.dispose();
    });

    it('grows its instance list when more spots play than it was built for', () => {
        const book = flipbook();
        book.setSpots(Array.from({ length: 12 }, (_, i) => ({ x: i, y: 0, z: 0, startedMs: 0 })));
        book.step(0);
        expect(book.playing).toBe(12);
        expect(book.mesh.geometry.getAttribute('aCentre').getX(11)).toBe(11);
        expect(book.mesh.geometry.getAttribute('aAlpha').count).toBeGreaterThanOrEqual(12);
        expect(book.drawnAlphas()).toEqual(Array.from({ length: 12 }, () => 1));
        book.dispose();
    });

    it('is see-through and never writes depth, so a speck never hides the floor behind it', () => {
        const book = flipbook();
        expect(book.mesh.material.transparent).toBe(true);
        expect(book.mesh.material.depthWrite).toBe(false);
        book.setTint(0x8fa8ff);
        expect((book.mesh.material.uniforms['uTint']!.value as THREE.Color).getHex()).toBe(0x8fa8ff);
        book.dispose();
    });

    it('frees its geometry and material on dispose, leaves its texture to its loader, and draws no more', () => {
        const texture = new THREE.Texture();
        const book = new ParticleFlipbook(PETALS, texture, { name: 'freed', worldPerPx: 1, loop: true });
        const group = new THREE.Group().add(book.mesh);
        let geometryFreed = false;
        let materialFreed = false;
        let textureFreed = false;
        book.mesh.geometry.addEventListener('dispose', () => { geometryFreed = true; });
        book.mesh.material.addEventListener('dispose', () => { materialFreed = true; });
        texture.addEventListener('dispose', () => { textureFreed = true; });
        book.setSpots([{ x: 0, y: 0, z: 0, startedMs: 0 }]);
        book.dispose();
        expect(book.mesh.parent).toBeNull();
        expect(group.children).toHaveLength(0);
        expect([geometryFreed, materialFreed, textureFreed]).toEqual([true, true, false]);
        expect(book.step(0)).toBe(false);
    });
});
