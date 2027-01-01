import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { WalkEffectFrame } from '../../services/walk-frame';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { EmoteParticles, emoteParticleMs, emoteParticleSpot } from './home-3d-emote-particles';
import { HOME_3D_WORLD_PER_PX } from './home-3d-layout';

/** An `Emote_*` sheet as the 2D manifest lists it: 6 frames of 32 x 32, one row. */
const HEART: ParticleFlipbookSheet = {
    key: 'Emote_Heart.None', image: 'Emote_Heart.None.png', rows: 1, frames_per_row: 6, frame_width: 32, frame_height: 32,
};

function emote(over: Partial<WalkEffectFrame> = {}): WalkEffectFrame {
    return { id: 1, kind: 'emote', x: 64, y: 96, startedMs: 1_000, sheet: HEART.key, lift: 40, ...over };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('emote particles in a 3D walk view (gap 5 of the 2026-11-18 parity audit)', () => {
    it("plays the sheet once from the emote's start, at 2D's 30 fps, as high over the feet as 2D plays it", () => {
        expect(emoteParticleMs(HEART)).toBeCloseTo(200, 6);
        const spot = emoteParticleSpot(emote(), { x: 2, y: 0.5, z: 3 }, HEART);
        expect(spot).toEqual({ sheet: HEART.key, x: 2, y: 0.5 + 40 * HOME_3D_WORLD_PER_PX, z: 3, startedMs: 1_000, endMs: 1_200 });
    });

    it('starts each emote once, on the first frame that lists it, and lets it play out', async () => {
        const place = vi.fn(() => ({ x: 0, y: 0, z: 0 }));
        const texture = vi.fn(async () => new THREE.Texture());
        const particles = new EmoteParticles({ name: 'spec-emote', sheet: key => (key === HEART.key ? HEART : null), texture, place });
        particles.sync([emote()]);
        await settle();
        particles.sync([emote()]);
        expect(place).toHaveBeenCalledOnce();
        expect(texture).toHaveBeenCalledOnce();
        particles.step(1_050);
        expect(particles.playing()).toBe(1);
        expect(particles.meshes()).toHaveLength(1);
        particles.step(1_250);
        expect(particles.playing()).toBe(0);
        particles.dispose();
        expect(particles.meshes()).toHaveLength(0);
    });

    it('plays nothing for another kind, a sheet the manifest lacks, or a body the view cannot place', async () => {
        const texture = vi.fn(async () => new THREE.Texture());
        const particles = new EmoteParticles({ name: 'spec-emote', sheet: key => (key === HEART.key ? HEART : null), texture, place: () => null });
        particles.sync([
            emote({ id: 1, kind: 'water' }),
            emote({ id: 2, sheet: 'Emote_Missing' }),
            emote({ id: 3 }),
        ]);
        await settle();
        particles.step(1_050);
        expect(particles.playing()).toBe(0);
        particles.dispose();
    });
});
