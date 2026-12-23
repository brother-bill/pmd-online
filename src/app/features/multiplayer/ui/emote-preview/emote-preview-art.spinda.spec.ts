import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { EmotePreviewArtService } from './emote-preview-art.service';
import { EMOTE_STRIP_RASTER } from './emote-strip-raster';
import type { EmoteStripRaster, StripPixels } from './emote-strip-raster';
import { AssetService } from '../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { SheetImageService } from '../../../../shared/lib/sprites/sheet-image.service';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { paintSpotFrames } from '../../../../shared/lib/sprites/spinda-spots/spinda-spots';
import type { SpindaCoat, SpotFrame } from '../../../../shared/lib/sprites/spinda-spots/spinda-spots';
import {
    FIXTURE_H,
    FIXTURE_OFFSETS,
    FIXTURE_W,
    fixturePixels,
} from '../../../../shared/lib/sprites/spinda-spots/spinda-spots.fixture';

/**
 * A Spinda's emote strip wears its own spots (doc 94 §10.5): row 0 of its
 * sheet, painted by the shared painter on the animation's `offset_data`,
 * as an object URL. Any other species, and any failure, draws the stock
 * sheet.
 */
describe('EmotePreviewArtService, a Spinda’s spots', () => {
    const SEED = 0x2c5e91a7;
    const FRAMES = 2;
    const SPINDA = getPMDSpriteInfo('Spinda').spriteId;

    const anim = (name: string) => ({
        frame_width: FIXTURE_W,
        frame_height: FIXTURE_H,
        frame_count: FRAMES,
        durations: Array.from({ length: FRAMES }, () => 4),
        files: { Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` }, offset_data: `${name}-Offsets.json` },
    });
    const manifestOf = (id: string, name: string) => ({
        id,
        name,
        default_variant: '0000',
        variants: {
            '0000': { metadata: { id: '0000', name: '0000', path: '0000' }, animations: { Idle: anim('Idle'), Hop: anim('Hop') } },
            '0000/0001': { metadata: { id: '0000/0001', name: 'Shiny', path: '0000/0001' }, animations: { Idle: anim('Idle') } },
        },
    });
    /** Row 0's dots, then a row the strip never shows. */
    const OFFSETS = [
        { direction: 0, frames: Array.from({ length: FRAMES }, () => FIXTURE_OFFSETS) },
        { direction: 1, frames: [] },
    ];

    let fetchMock: ReturnType<typeof vi.fn>;
    let encoded: StripPixels[];
    let raster: {
        read: Mock<EmoteStripRaster['read']>;
        encode: Mock<EmoteStripRaster['encode']>;
        revoke: Mock<EmoteStripRaster['revoke']>;
    };
    let service: EmotePreviewArtService;

    const ok = (body: unknown) => ({ ok: true, json: async () => body });

    beforeEach(() => {
        fetchMock = vi.fn(async (url: string) => {
            if (url === `cdn/sprites/${SPINDA}/manifest.json`) return ok(manifestOf(SPINDA, 'Spinda'));
            if (url === 'cdn/sprites/0025/manifest.json') return ok(manifestOf('0025', 'Pikachu'));
            if (url.endsWith('-Offsets.json')) return ok(OFFSETS);
            return { ok: false, json: async () => null };
        });
        vi.stubGlobal('fetch', fetchMock);
        encoded = [];
        raster = {
            read: vi.fn<EmoteStripRaster['read']>(async (url, w, h) => ({
                data: fixturePixels(url.includes('/0000/0001/') ? 'shiny' : 'normal', FRAMES),
                w: Math.min(w, FIXTURE_W * FRAMES),
                h: Math.min(h, FIXTURE_H),
            })),
            encode: vi.fn<EmoteStripRaster['encode']>(async pixels => {
                encoded.push(pixels);
                return `blob:strip-${encoded.length}`;
            }),
            revoke: vi.fn<EmoteStripRaster['revoke']>(),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } },
                { provide: PortraitLoaderService, useValue: {} },
                { provide: SheetImageService, useValue: { load: async () => ({ image: { naturalWidth: FIXTURE_W * FRAMES, naturalHeight: FIXTURE_H }, bounds: (w: number, h: number) => ({ x: 0, y: 0, w, h }) }) } },
                { provide: EMOTE_STRIP_RASTER, useValue: raster satisfies EmoteStripRaster },
            ],
        });
        service = TestBed.inject(EmotePreviewArtService);
    });

    afterEach(() => vi.unstubAllGlobals());

    /** The fixture strip painted directly, as the service should have. */
    function paintedDirectly(coat: SpindaCoat, animation = 'Idle'): Uint8ClampedArray {
        const px = fixturePixels(coat, FRAMES);
        const frames: SpotFrame[] = Array.from({ length: FRAMES }, (_, index) => ({
            x: index * FIXTURE_W, y: 0, w: FIXTURE_W, h: FIXTURE_H, row: 0, offsets: FIXTURE_OFFSETS, animation, index,
        }));
        paintSpotFrames(px, FIXTURE_W * FRAMES, frames, SEED, coat);
        return px;
    }

    it('paints a seeded Spinda’s row 0 with its own pattern, on the animation’s offset_data', async () => {
        const strip = await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Dance', 'Idle']);
        expect(strip?.animation).toBe('Idle');
        expect(strip?.url).toBe('blob:strip-1');
        expect(raster.read).toHaveBeenCalledWith(`cdn/sprites/${SPINDA}/0000/Idle-Anim.png`, FIXTURE_W * FRAMES, FIXTURE_H);
        expect(fetchMock).toHaveBeenCalledWith(`cdn/sprites/${SPINDA}/0000/Idle-Offsets.json`);
        const [pixels] = encoded;
        expect(pixels.w).toBe(FIXTURE_W * FRAMES);
        expect(pixels.h).toBe(FIXTURE_H);
        expect(pixels.data).toEqual(paintedDirectly('normal'));
        expect(pixels.data).not.toEqual(fixturePixels('normal', FRAMES));
    });

    it('paints a shiny Spinda in the shiny coat’s ramps', async () => {
        const strip = await service.spriteStrip({ species: 'Spinda', shiny: true, spotSeed: SEED }, ['Idle']);
        expect(strip?.url).toBe('blob:strip-1');
        expect(raster.read).toHaveBeenCalledWith(`cdn/sprites/${SPINDA}/0000/0001/Idle-Anim.png`, FIXTURE_W * FRAMES, FIXTURE_H);
        expect(encoded[0].data).toEqual(paintedDirectly('shiny'));
    });

    it('derives the seed from the roster id for a Spinda saved before seeds', async () => {
        const strip = await service.spriteStrip({ species: 'Spinda', id: 'roster-spinda-1' }, ['Idle']);
        expect(strip?.url).toBe('blob:strip-1');
    });

    it('paints once per seed and animation', async () => {
        const first = await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']);
        const again = await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']);
        expect(again?.url).toBe(first?.url);
        expect(raster.read).toHaveBeenCalledTimes(1);

        expect((await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Hop']))?.url).toBe('blob:strip-2');
        expect((await service.spriteStrip({ species: 'Spinda', spotSeed: SEED + 1 }, ['Idle']))?.url).toBe('blob:strip-3');
        expect(raster.read).toHaveBeenCalledTimes(3);
    });

    it('leaves every other species on the stock sheet', async () => {
        const strip = await service.spriteStrip({ species: 'Pikachu', spotSeed: SEED, id: 'roster-pikachu' }, ['Idle']);
        expect(strip?.url).toBe('cdn/sprites/0025/0000/Idle-Anim.png');
        expect(raster.read).not.toHaveBeenCalled();
        expect(raster.encode).not.toHaveBeenCalled();
    });

    it('falls back to the stock sheet when the sheet fails, and tries again next time', async () => {
        raster.read.mockRejectedValueOnce(new Error('decode failed'));
        const failed = await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']);
        expect(failed?.url).toBe(`cdn/sprites/${SPINDA}/0000/Idle-Anim.png`);
        expect(raster.encode).not.toHaveBeenCalled();

        const retried = await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']);
        expect(retried?.url).toBe('blob:strip-1');
    });

    it('falls back to the stock sheet when the offset_data or the encode fails', async () => {
        fetchMock.mockImplementation(async (url: string) =>
            url.endsWith('-Offsets.json') ? { ok: false, json: async () => null } : ok(manifestOf(SPINDA, 'Spinda')),
        );
        expect((await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']))?.url).toBe(
            `cdn/sprites/${SPINDA}/0000/Idle-Anim.png`,
        );

        fetchMock.mockImplementation(async (url: string) => ok(url.endsWith('-Offsets.json') ? OFFSETS : manifestOf(SPINDA, 'Spinda')));
        raster.encode.mockRejectedValueOnce(new Error('toBlob gave nothing'));
        expect((await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']))?.url).toBe(
            `cdn/sprites/${SPINDA}/0000/Idle-Anim.png`,
        );
    });

    it('frees every painted strip when the service is destroyed', async () => {
        await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Idle']);
        await service.spriteStrip({ species: 'Spinda', spotSeed: SEED }, ['Hop']);
        TestBed.resetTestingModule();
        expect(raster.revoke.mock.calls.map(([url]) => url).sort()).toEqual(['blob:strip-1', 'blob:strip-2']);
    });
});
