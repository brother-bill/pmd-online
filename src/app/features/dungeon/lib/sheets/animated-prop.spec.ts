import { describe, beforeEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`), and the
// loader underneath reaches for `Phaser.Loader.Events`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { ANIMATED_OBJECTS } from '../../../../shared/config/animated-objects.config';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    ensureSheetStrip,
    playAnimatedProp,
    sheetStripHandle,
    stillFrameName,
} from './animated-prop';
import { HOME_STYLES } from '../../../../shared/config/home/home-style.config';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';

/**
 * Mounting an animated `objects/` strip (design doc 30 §3.2, ticket A6).
 *
 * The two behaviours worth pinning are the ones a screenshot would not
 * catch. **The phase offset is a start DELAY, not a start frame**: a looping
 * Phaser animation restarts at frame 0 on every repeat, so a bed of flowers
 * staggered by `startFrame` would snap back into lockstep after one cycle
 * and look like one flower drawn six times — the exact thing the ticket asks
 * for and the exact thing that is invisible in a still. **Reduced motion
 * holds frame 0**: the prop still exists, it just does not move.
 *
 * The manifest here is the shipped one (`pnpm run emit:objects-manifest`),
 * so the frame counts these assertions divide by are the art's own.
 */

const TOWN_1 = 'Flowers_Town_1.Flip';

function setup(): { fake: FakePhaserScene; loader: SheetLoaderService } {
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
    const loader = TestBed.inject(SheetLoaderService);
    fake.seedJson('sheet_objects_manifest', MANIFEST);
    loader.initFromCache(fake.scene, ['objects']);
    return { fake, loader };
}

/**
 * The sprite a scene would make for a loaded strip. The fake is shaped like
 * the slice of `Sprite` this file touches, not the 150-member class, so the
 * cast is the same one every spec against `phaser-scene.fake` makes.
 */
function mount(
    fake: FakePhaserScene,
    texture: string,
    frame: string,
): { fake: FakeSprite; sprite: Phaser.GameObjects.Sprite } {
    (
        fake.scene.add as unknown as {
            sprite(x: number, y: number, t: string, f: string): FakeSprite;
        }
    ).sprite(0, 0, texture, frame);
    const made = fake.sprites[fake.sprites.length - 1];
    return { fake: made, sprite: made as unknown as Phaser.GameObjects.Sprite };
}

describe('animated props (doc 30 §3.2, A6)', () => {
    let fake: FakePhaserScene;
    let loader: SheetLoaderService;

    beforeEach(() => {
        ({ fake, loader } = setup());
    });

    it('loads a strip under the objects namespace at its declared rate', async () => {
        await expect(ensureAnimatedProp(fake.scene, loader, TOWN_1)).resolves.toBe(true);

        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: 'sheet:objects:Flowers_Town_1.Flip',
                urls: [
                    'https://cdn.test/objects/Flowers_Town_1.Flip.png',
                    'https://cdn.test/objects/Flowers_Town_1.Flip.json',
                ],
            },
        ]);
        // Looping, so the key carries the repeat — a one-shot of the same
        // sheet at the same rate is a different registration.
        expect(fake.createdAnims).toEqual(['sheet:objects:Flowers_Town_1.Flip:down@6r-1']);
    });

    it('refuses a still square: there is nothing to animate', async () => {
        await expect(ensureAnimatedProp(fake.scene, loader, 'Campfire.Flip')).resolves.toBe(false);
        expect(fake.loads).toEqual([]);
        expect(animatedPropHandle(fake.scene, loader, 'Campfire.Flip')).toBeNull();
    });

    it('has no handle until the atlas is in', async () => {
        expect(animatedPropHandle(fake.scene, loader, TOWN_1)).toBeNull();

        await ensureAnimatedProp(fake.scene, loader, TOWN_1);

        const handle = animatedPropHandle(fake.scene, loader, TOWN_1)!;
        expect(handle.texture).toBe('sheet:objects:Flowers_Town_1.Flip');
        expect(handle.stillFrame).toBe('Flowers_Town_1.Flip_000_000.png');
        // Read from the manifest, never typed in the game.
        expect(handle.frames).toBe(
            MANIFEST.sheets.find(s => s.key === TOWN_1)!.frames_per_row,
        );
        expect(handle.spec).toEqual(ANIMATED_OBJECTS[TOWN_1]);
        expect(handle.rowFrames).toEqual([handle.stillFrame]);
    });

    it('names every row of a style wall, which the pipeline cuts in two (#1583)', async () => {
        // The shipped 24×48 walls are listed as two 24×24 rows ("vertical
        // strip inferred"), so `interior-set.ts` has to draw both to show
        // the whole column.
        for (const style of [HOME_STYLES.tent, HOME_STYLES.house]) {
            const key = style.wall.sheet;
            const row = MANIFEST.sheets.find(s => s.key === key)!;
            expect({ rows: row.rows, h: row.frame_height }).toEqual({ rows: 2, h: 24 });

            const spec = { fps: style.wall.fps, loop: true };
            await ensureSheetStrip(fake.scene, loader, key, spec);
            expect(sheetStripHandle(fake.scene, loader, key, spec)!.rowFrames).toEqual([
                stillFrameName(key),
                `${key}_001_000.png`,
            ]);
        }
    });

    it('staggers instances by a start delay, so a bed never syncs back up', async () => {
        await ensureAnimatedProp(fake.scene, loader, TOWN_1);
        const handle = animatedPropHandle(fake.scene, loader, TOWN_1)!;
        const frameMs = 1000 / handle.spec.fps;

        for (const phase of [0, 1, 4]) {
            const mounted = mount(fake, handle.texture, handle.stillFrame);
            playAnimatedProp(mounted.sprite, handle, { phase });
            expect(mounted.fake.playConfig).toEqual({
                key: handle.anim,
                delay: Math.round(phase * frameMs),
            });
            // Never a start frame: that would only stagger the first cycle.
            expect(mounted.fake.playConfig?.startFrame).toBeUndefined();
        }
    });

    it('wraps a phase bigger than the strip, and a negative one', async () => {
        await ensureAnimatedProp(fake.scene, loader, TOWN_1);
        const handle = animatedPropHandle(fake.scene, loader, TOWN_1)!;
        const cycleMs = (handle.frames * 1000) / handle.spec.fps;

        for (const phase of [handle.frames, handle.frames * 3 + 2, -1, -handle.frames - 1]) {
            const mounted = mount(fake, handle.texture, handle.stillFrame);
            playAnimatedProp(mounted.sprite, handle, { phase });
            const delay = mounted.fake.playConfig?.delay ?? -1;
            expect(delay, `phase ${phase}`).toBeGreaterThanOrEqual(0);
            expect(delay, `phase ${phase}`).toBeLessThan(cycleMs);
        }
    });

    it('holds frame 0 under the reduced-motion opt-out', async () => {
        await ensureAnimatedProp(fake.scene, loader, TOWN_1);
        const handle = animatedPropHandle(fake.scene, loader, TOWN_1)!;

        const mounted = mount(fake, handle.texture, handle.stillFrame);
        playAnimatedProp(mounted.sprite, handle, { phase: 3, reducedMotion: true });

        expect(mounted.fake.played).toEqual([]);
        expect(mounted.fake.anims.isPlaying).toBe(false);
        expect(mounted.fake.frame).toBe(stillFrameName(TOWN_1));
    });

    it('stands still rather than vanishing when the sheet 404s', async () => {
        fake.failLoads('sheet:objects:Sea_Cradle.None');

        await expect(ensureAnimatedProp(fake.scene, loader, 'Sea_Cradle.None')).resolves.toBe(
            false,
        );
        expect(animatedPropHandle(fake.scene, loader, 'Sea_Cradle.None')).toBeNull();
    });
});
