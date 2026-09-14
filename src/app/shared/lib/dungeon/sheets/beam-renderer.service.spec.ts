import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`), and the
// loader reaches for `Phaser.Loader.Events` — mock the module, event names
// included.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import { BeamRenderer } from './beam-renderer.service';
import { SheetLoaderService } from './sheet-loader.service';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
} from '../../../../../testing/phaser-scene.fake';
import { beamManifestFixture } from '../../../../../testing/sheet-manifest.fixture';

/**
 * `BeamRenderer` turns `beamLayout` into sprites (design doc 30 §3.3).
 * The geometry itself is pinned in `beam-layout.spec.ts`; what is asserted
 * here is the drawing contract: every layer on one clock, over the
 * entities it connects, and removed when it is done — a beam that leaks its
 * sprites would pin a texture and paint over the floor for the rest of the
 * run.
 */

const from = { x: 2, y: 3 };
const to = { x: 8, y: 9 };

function setup(): { fake: FakePhaserScene; renderer: BeamRenderer } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    fake.seedJson('sheet_beam_manifest', beamManifestFixture());
    TestBed.inject(SheetLoaderService).initFromCache(fake.scene, ['beam']);
    return { fake, renderer: TestBed.inject(BeamRenderer) };
}

describe('BeamRenderer.play', () => {
    it('draws tail, body and head, all on the line and over the entities', async () => {
        const { fake, renderer } = setup();

        const beam = await renderer.play(fake.scene, from, to, 'Beam', { fps: 12 });

        expect(beam.sprites).toHaveLength(3);
        expect(
            beam.sprites.map(sprite => (sprite as unknown as { texture: string }).texture),
        ).toEqual([
            'sheet:beam:Beam.Tail.None',
            'sheet:beam:Beam.Body.None',
            'sheet:beam:Beam.Head.None',
        ]);
        for (const sprite of beam.sprites) {
            expect(sprite.depth).toBe(10.5);
            expect(sprite.rotation).toBeCloseTo(-Math.PI / 4, 12);
        }
        expect([beam.sprites[0].x, beam.sprites[0].y]).toEqual([60, 84]);
        expect([beam.sprites[2].x, beam.sprites[2].y]).toEqual([204, 228]);
    });

    it('runs every layer on one clock at the requested rate', async () => {
        const { fake, renderer } = setup();

        const beam = await renderer.play(fake.scene, from, to, 'Beam', { fps: 20 });

        for (const sprite of beam.sprites) {
            const anims = sprite.anims as unknown as { frameRate: number; repeat: number };
            expect(anims.frameRate).toBe(20);
            // One cycle, then gone — no hold was asked for.
            expect(anims.repeat).toBe(0);
        }
        expect(
            beam.sprites.map(sprite => (sprite as unknown as { played: string[] }).played[0]),
        ).toEqual([
            'sheet:beam:Beam.Tail.None:down@20',
            'sheet:beam:Beam.Body.None:down@20',
            'sheet:beam:Beam.Head.None:down@20',
        ]);
    });

    it('removes itself when the clock layer finishes', async () => {
        const { fake, renderer } = setup();

        const beam = await renderer.play(fake.scene, from, to, 'Beam');
        const sprites = beam.sprites as unknown as { destroyed: boolean }[];
        expect(sprites.every(sprite => sprite.destroyed)).toBe(false);

        (beam.sprites[0] as unknown as { emit(event: string): void }).emit(
            Phaser.Animations.Events.ANIMATION_COMPLETE,
        );
        await beam.whenComplete;

        expect(sprites.every(sprite => sprite.destroyed)).toBe(true);
    });

    it('loops for holdMs when asked to hold, then removes itself', async () => {
        const { fake, renderer } = setup();

        const beam = await renderer.play(fake.scene, from, to, 'Beam', { holdMs: 600 });

        expect((beam.sprites[0].anims as unknown as { repeat: number }).repeat).toBe(-1);
        expect(fake.timers.map(timer => timer.delay)).toEqual([600]);

        fake.fireTimers();
        await beam.whenComplete;
        expect((beam.sprites as unknown as { destroyed: boolean }[]).every(s => s.destroyed)).toBe(
            true,
        );
    });

    it('skips the layers the beam does not have', async () => {
        const { fake, renderer } = setup();

        // Lightning: no tail, and a 32×128 body that tiles into two segments.
        const beam = await renderer.play(fake.scene, from, to, 'Lightning');

        expect(
            beam.sprites.map(sprite => (sprite as unknown as { texture: string }).texture),
        ).toEqual([
            'sheet:beam:Lightning.Body.None',
            'sheet:beam:Lightning.Body.None',
            'sheet:beam:Lightning.Head.None',
        ]);
        expect(beam.layout?.tail).toBeNull();
        expect(beam.sprites[0].scaleY).toBeCloseTo(Math.hypot(144, 144) / 2 / 128, 12);
    });

    it('holds ONE still frame under reduced motion (A5)', async () => {
        const { fake, renderer } = setup();

        // What `emitColumn` sends when the player has asked for less motion:
        // a 14-frame rise becomes a single flash (doc 30 §3.3, SC 2.3.3).
        const beam = await renderer.play(fake.scene, from, to, 'Column_Blue', {
            holdMs: 180,
            flashFrame: 6,
        });

        expect(beam.sprites.length).toBeGreaterThan(0);
        for (const sprite of beam.sprites) {
            // Nothing is playing — that IS the reduced-motion behaviour.
            expect((sprite as unknown as { played: string[] }).played).toEqual([]);
            expect((sprite as unknown as { frame: string }).frame).toMatch(/_000_006\.png$/);
        }
        // A still frame has no ANIMATION_COMPLETE to wait on, so the timer is
        // the only thing that can tear it down.
        expect(fake.timers.map(timer => timer.delay)).toEqual([180]);
        fake.fireTimers();
        await beam.whenComplete;
        expect((beam.sprites as unknown as { destroyed: boolean }[]).every(s => s.destroyed)).toBe(
            true,
        );
    });

    it('clamps a flash frame past the end of the strip', async () => {
        const { fake, renderer } = setup();

        // `Beam` is two frames; a constant that outlived a re-rip must land
        // on the last frame, never on a missing-texture box.
        const beam = await renderer.play(fake.scene, from, to, 'Beam', {
            holdMs: 50,
            flashFrame: 99,
        });
        expect((beam.sprites[0] as unknown as { frame: string }).frame).toMatch(/_000_001\.png$/);
    });

    it('degrades to nothing for a beam the manifest does not have', async () => {
        const { fake, renderer } = setup();

        const beam = await renderer.play(fake.scene, from, to, 'Not_A_Beam');

        expect(beam.sprites).toEqual([]);
        expect(beam.layout).toBeNull();
        await expect(beam.whenComplete).resolves.toBeUndefined();
        expect(fake.loads).toEqual([]);
    });

    it('degrades to nothing when the sheets 404', async () => {
        const { fake, renderer } = setup();
        fake.failLoads(
            'sheet:beam:Beam.Tail.None',
            'sheet:beam:Beam.Body.None',
            'sheet:beam:Beam.Head.None',
        );

        const beam = await renderer.play(fake.scene, from, to, 'Beam');

        expect(beam.sprites).toEqual([]);
        await expect(beam.whenComplete).resolves.toBeUndefined();
    });
});
