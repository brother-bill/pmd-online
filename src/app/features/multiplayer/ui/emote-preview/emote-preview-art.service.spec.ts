import { TestBed } from '@angular/core/testing';
import { EmotePreviewArtService } from './emote-preview-art.service';
import { AssetService } from '../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { SheetImageService } from '../../../../shared/lib/sprites/sheet-image.service';
import { EMOTE_PARTICLE_SHEETS } from '../../../../shared/config/emotes/emote-registry';

/**
 * The preview's art comes off the same files the scenes draw: the
 * speaker's coat and the first animation of the chain its manifest lists,
 * the bubble's own face, and the particle strip by its manifest key.
 */
describe('EmotePreviewArtService', () => {
    const anim = (name: string, frames: number) => ({
        frame_width: 32,
        frame_height: 48,
        frame_count: frames,
        durations: Array.from({ length: frames }, () => 4),
        files: { Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` } },
    });
    const MANIFEST = {
        id: '0025',
        name: 'Pikachu',
        default_variant: '0000',
        variants: {
            '0000': {
                metadata: { id: '0000', name: '0000', path: '0000' },
                animations: { Idle: anim('Idle', 6), Rotate: anim('Rotate', 9), Hop: anim('Hop', 10) },
            },
            '0000/0001': {
                metadata: { id: '0000/0001', name: 'Shiny', path: '0000/0001' },
                animations: { Idle: anim('Idle', 6), Twirl: anim('Twirl', 8) },
            },
        },
    };

    let fetchMock: ReturnType<typeof vi.fn>;
    let portraits: { getManifest: ReturnType<typeof vi.fn>; buildImageUrl: ReturnType<typeof vi.fn> };
    let service: EmotePreviewArtService;
    const PAINTED = { x: 4, y: 0, w: 20, h: 40 };
    let load: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(async () => ({ ok: true, json: async () => MANIFEST }));
        vi.stubGlobal('fetch', fetchMock);
        portraits = {
            getManifest: vi.fn(async (id: string) => ({
                id,
                default_variant: '0000',
                variants: {
                    '0000': { path: '0000', traits: ['Normal', 'Happy'] },
                    '0000/0001': { path: '0000/0001', traits: ['Normal'] },
                },
            })),
            buildImageUrl: vi.fn(
                (id: string, variant: { path: string }, trait: string) => `cdn/portraits/${id}/${variant.path}/${trait}.png`,
            ),
        };
        load = vi.fn(async () => ({ image: { naturalWidth: 288, naturalHeight: 384 }, bounds: () => PAINTED }));
        TestBed.configureTestingModule({
            providers: [
                { provide: SheetImageService, useValue: { load } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } },
                { provide: PortraitLoaderService, useValue: portraits },
            ],
        });
        service = TestBed.inject(EmotePreviewArtService);
    });

    afterEach(() => vi.unstubAllGlobals());

    it('takes the first animation of the chain the sprite has (the scene’s degrade)', async () => {
        const found = await service.spriteStrip({ species: 'Pikachu' }, ['Dance', 'Twirl', 'Rotate', 'Idle']);
        expect(found).toEqual({
            animation: 'Rotate',
            url: 'cdn/sprites/0025/0000/Rotate-Anim.png',
            frameW: 32,
            frameH: 48,
            sheetW: 288,
            sheetH: 384,
            durations: Array.from({ length: 9 }, () => 4),
            bounds: PAINTED,
        });
        expect(fetchMock).toHaveBeenCalledWith('cdn/sprites/0025/manifest.json');
    });

    it('draws a shiny leader in its shiny coat', async () => {
        const found = await service.spriteStrip({ species: 'Pikachu', shiny: true }, ['Dance', 'Twirl', 'Idle']);
        expect(found?.animation).toBe('Twirl');
        expect(found?.url).toBe('cdn/sprites/0025/0000/0001/Twirl-Anim.png');
    });

    it('fetches a manifest once for every preview of the same sprite', async () => {
        await service.spriteStrip({ species: 'Pikachu' }, ['Idle']);
        await service.spriteStrip({ species: 'Pikachu' }, ['Hop']);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('answers null, and asks again later, when the manifest does not load', async () => {
        fetchMock.mockResolvedValueOnce({ ok: false, json: async () => null });
        expect(await service.spriteStrip({ species: 'Pikachu' }, ['Idle'])).toBeNull();
        expect(await service.spriteStrip({ species: 'Pikachu' }, ['Idle'])).not.toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('answers null for a chain the sprite has none of', async () => {
        expect(await service.spriteStrip({ species: 'Pikachu' }, ['Dance'])).toBeNull();
    });

    it('picks the bubble’s face: the emotion, else Normal', async () => {
        expect(await service.portraitUrl({ species: 'Pikachu' }, 'Happy')).toBe('cdn/portraits/0025/0000/Happy.png');
        expect(await service.portraitUrl({ species: 'Pikachu' }, 'Teary-Eyed')).toBe('cdn/portraits/0025/0000/Normal.png');
    });

    it('wears the speaker’s coat: a shiny leader previews its shiny face', async () => {
        expect(await service.portraitUrl({ species: 'Pikachu', shiny: true }, 'Happy')).toBe(
            'cdn/portraits/0025/0000/0001/Normal.png',
        );
    });

    it('finds the face by dex number, never the sprite id (a sprite-less species is not portrait 0000)', async () => {
        // Squawkabilly has no overworld sprites, so its sprite id is the
        // Substitute's '0000'; its portrait is still its own, 0931.
        await service.portraitUrl({ species: 'Squawkabilly' }, 'Happy');
        expect(portraits.getManifest).toHaveBeenCalledWith('0931');
        expect(portraits.getManifest).not.toHaveBeenCalledWith('0000');
    });

    it('answers null for a species with no portraits, or an unknown one', async () => {
        portraits.getManifest.mockResolvedValue(null);
        expect(await service.portraitUrl({ species: 'Pikachu' }, 'Happy')).toBeNull();
        expect(await service.portraitUrl({ species: 'Missingno' }, 'Happy')).toBeNull();
    });

    it('builds every one of the nine particle strips, and nothing else', async () => {
        for (const sheet of EMOTE_PARTICLE_SHEETS) {
            const strip = (await service.particle(sheet))!;
            expect(strip.url, sheet).toBe(`cdn/particle/${sheet}.png`);
            expect(strip.durations.length, sheet).toBeGreaterThan(1);
        }
        expect(await service.particle('Emote_Laugh.None')).toBeNull();
    });

    it('answers null for a sheet that does not load, so the caller can say so', async () => {
        load.mockResolvedValue(null);
        expect(await service.particle('Emote_Angry.None')).toBeNull();
        expect(await service.spriteStrip({ species: 'Pikachu' }, ['Idle'])).toBeNull();
    });
});
