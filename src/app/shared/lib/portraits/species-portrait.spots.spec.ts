import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { PORTRAIT_SIZE, paintSpotPortrait, portraitFaceOf, SPINDA_PORTRAIT_RAMPS } from '../sprites/spinda-spots/spinda-spots';
import type { SpindaCoat } from '../sprites/spinda-spots/spinda-spots';
import { hashString } from '@singularity/pmd-contracts';
import type { PortraitManifest } from './portrait-loader.service';
import { PortraitLoaderService } from './portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitOf, portraitSubjectKey, speciesPortrait } from './species-portrait';
import { spotPortraitCoat } from './spot-portrait';
import type { SpotPortraitPixels, SpotPortraitRaster } from './spot-portrait';

/**
 * A spotted Spinda's portrait (doc 94 §8): the stock face, painted from the
 * Spinda's seed with the sprite's own painter, through the real loader
 * against a fake CDN and a fake raster (jsdom has no canvas). The written
 * pixels are the asserted thing, and the URL the `<img>` gets.
 */

const variant = (path: string) => ({ id: path, path, traits: ['Normal'] });

/** portraits/0327/manifest.json, trimmed to both coats of the base and of the altcolor (form 0002). */
const SPINDA: PortraitManifest = {
    id: '0327',
    default_variant: '0000',
    variants: {
        '0000': variant('0000'),
        '0000/0001': variant('0000_0001'),
        '0002': variant('0002'),
        '0002/0001': variant('0002_0001'),
    },
};

const PIKACHU: PortraitManifest = { id: '0025', default_variant: '0000', variants: { '0000': variant('0000') } };

const SEED = 0x2b1d_9e47;
const STOCK = 'https://cdn.test/portraits/0327/0000/Normal.png';

/** A 40×40 portrait in a coat: an opaque backdrop, a fur face with a stock spot, an outline and two eyes. */
function stockPortrait(coat: SpindaCoat): Uint8ClampedArray<ArrayBuffer> {
    const r = SPINDA_PORTRAIT_RAMPS[coat];
    const px = new Uint8ClampedArray(PORTRAIT_SIZE * PORTRAIT_SIZE * 4);
    const face = portraitFaceOf('Normal')!;
    for (let y = 0; y < PORTRAIT_SIZE; y++) {
        for (let x = 0; x < PORTRAIT_SIZE; x++) {
            const nx = (x + 0.5 - face.cx) / (face.rx + 1);
            const ny = (y + 0.5 - face.cy) / (face.ry + 1);
            const d = nx * nx + ny * ny;
            let c = 0x7fc7d7;
            if (d <= 1) c = d > 0.85 ? r.outline : y > 27 ? r.fur[1] : r.fur[0];
            if (x >= 10 && x <= 14 && y >= 12 && y <= 15) c = r.spot[0];
            if ((x === 14 || x === 25) && y === 20) c = r.outline;
            px.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * PORTRAIT_SIZE + x) * 4);
        }
    }
    return px;
}

/** What `paintSpotPortrait` makes of a stock portrait, painted straight: the spec's expectation. */
function paintedDirectly(coat: SpindaCoat, seed = SEED): Uint8ClampedArray {
    const px = stockPortrait(coat);
    paintSpotPortrait(px, PORTRAIT_SIZE, 'Normal', seed, coat);
    return px;
}

/** A raster over the stock portraits above (the coat read off the URL), writing `blob:painted/<n>`. */
class FakeRaster implements SpotPortraitRaster {
    readonly reads: string[] = [];
    readonly written: SpotPortraitPixels[] = [];
    failRead = false;
    failWrite = false;
    size = PORTRAIT_SIZE;

    async read(url: string): Promise<SpotPortraitPixels> {
        this.reads.push(url);
        await Promise.resolve();
        if (this.failRead) throw new Error('no canvas');
        const coat: SpindaCoat = url.includes('/0000_0001/') ? 'shiny' : url.includes('/0002_0001/') ? 'altcolor-shiny' : url.includes('/0002/') ? 'altcolor' : 'normal';
        if (this.size !== PORTRAIT_SIZE) return { pixels: new Uint8ClampedArray(this.size * this.size * 4), width: this.size, height: this.size };
        return { pixels: stockPortrait(coat), width: PORTRAIT_SIZE, height: PORTRAIT_SIZE };
    }

    async write(image: SpotPortraitPixels): Promise<string> {
        await Promise.resolve();
        if (this.failWrite) throw new Error('no PNG');
        this.written.push(image);
        return `blob:painted/${this.written.length}`;
    }
}

describe('a spotted Spinda portrait (doc 94 §8)', () => {
    let loader: PortraitLoaderService;
    let raster: FakeRaster;

    beforeEach(() => {
        const manifests: Record<string, PortraitManifest> = { '0327': SPINDA, '0025': PIKACHU };
        vi.spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL) => {
            const manifest = /portraits\/(\d{4})\/manifest\.json$/.exec(String(input));
            const found = manifest ? manifests[manifest[1]] : undefined;
            // No image bytes: the loader keeps the CDN URL, which is the stock URL this spec reads.
            return found ? ({ ok: true, json: async () => found } as Response) : ({ ok: false, status: 404 } as Response);
        }) as typeof fetch);
        TestBed.configureTestingModule({
            providers: [{ provide: AssetService, useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` } }],
        });
        loader = TestBed.inject(PortraitLoaderService);
        raster = new FakeRaster();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the subject', () => {
        it('carries the roster seed, else one derived from the id, else a peer’s sp', () => {
            expect(portraitOf({ species: 'Spinda', spotSeed: SEED, id: 'mon-1' }).spotSeed).toBe(SEED);
            expect(portraitOf({ species: 'Spinda', id: 'mon-1' }).spotSeed).toBe(hashString('mon-1') || 1);
            expect(portraitOf({ species: 'Spinda', shiny: 1, sp: SEED }).spotSeed).toBe(SEED);
            expect(portraitOf({ species: 'Spinda', shiny: 1 }).spotSeed).toBeNull();
        });

        it('is null for every other species, and for a Spinda nobody has', () => {
            expect(portraitOf({ species: 'Pikachu', spotSeed: SEED, id: 'mon-1' }).spotSeed).toBeNull();
            expect(speciesPortrait('Spinda').spotSeed).toBeNull();
        });

        it('keys the seed, so two Spinda never share a portrait', () => {
            expect(portraitSubjectKey(portraitOf({ species: 'Spinda', shiny: true, spotSeed: SEED }))).toBe(`Spinda:shiny:spots:${SEED}`);
            expect(portraitSubjectKey(speciesPortrait('Spinda'))).toBe('Spinda');
        });
    });

    it('paints a Spinda with a seed: the stock face read, the seed’s spots written', async () => {
        const url = await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Spinda', spotSeed: SEED }), raster);
        expect(url).toBe('blob:painted/1');
        expect(raster.reads).toEqual([STOCK]);
        const [image] = raster.written;
        expect([image.width, image.height]).toEqual([PORTRAIT_SIZE, PORTRAIT_SIZE]);
        expect([...image.pixels]).toEqual([...paintedDirectly('normal')]);
        expect([...image.pixels]).not.toEqual([...stockPortrait('normal')]);
    });

    it('paints the same seed once, however often and however soon it is asked', async () => {
        const subject = () => portraitOf({ species: 'Spinda', spotSeed: SEED });
        const [a, b] = await Promise.all([
            loadSpeciesPortraitUrl(loader, subject(), raster),
            loadSpeciesPortraitUrl(loader, subject(), raster),
        ]);
        const c = await loadSpeciesPortraitUrl(loader, subject(), raster);
        expect([a, b, c]).toEqual(['blob:painted/1', 'blob:painted/1', 'blob:painted/1']);
        expect(raster.written).toHaveLength(1);

        const other = await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Spinda', spotSeed: SEED + 1 }), raster);
        expect(other).toBe('blob:painted/2');
        expect([...raster.written[1].pixels]).toEqual([...paintedDirectly('normal', SEED + 1)]);
    });

    it('paints a shiny in its own portrait’s ramps', async () => {
        const url = await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Spinda', shiny: true, spotSeed: SEED }), raster);
        expect(url).toBe('blob:painted/1');
        expect(raster.reads).toEqual(['https://cdn.test/portraits/0327/0000_0001/Normal.png']);
        expect([...raster.written[0].pixels]).toEqual([...paintedDirectly('shiny')]);
    });

    it('reads the coat off the face it picked', () => {
        expect(spotPortraitCoat('0000', null)).toBe('normal');
        expect(spotPortraitCoat('0000_0001', null)).toBe('shiny');
        expect(spotPortraitCoat('0000/0001', null)).toBe('shiny');
        expect(spotPortraitCoat('0002', '0002')).toBe('altcolor');
        expect(spotPortraitCoat('0002_0001', '0002')).toBe('altcolor-shiny');
        // A shiny with no recolor picked the plain face, and a look with no
        // portrait the base one: the spots go on in what is shown.
        expect(spotPortraitCoat('0000', '0002')).toBe('normal');
    });

    it('keeps other species and speciesPortrait on the stock face, without touching the raster', async () => {
        expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Pikachu', spotSeed: SEED, id: 'mon-1' }), raster)).toBe(
            'https://cdn.test/portraits/0025/0000/Normal.png',
        );
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Spinda'), raster)).toBe(STOCK);
        expect(raster.reads).toEqual([]);
    });

    describe('a failure is the stock face', () => {
        it('when the stock face cannot be read, and a later ask paints again', async () => {
            raster.failRead = true;
            const subject = () => portraitOf({ species: 'Spinda', spotSeed: SEED });
            expect(await loadSpeciesPortraitUrl(loader, subject(), raster)).toBe(STOCK);
            raster.failRead = false;
            expect(await loadSpeciesPortraitUrl(loader, subject(), raster)).toBe('blob:painted/1');
            expect(raster.reads).toEqual([STOCK, STOCK]);
        });

        it('when no PNG can be written', async () => {
            raster.failWrite = true;
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Spinda', spotSeed: SEED }), raster)).toBe(STOCK);
        });

        it('when the portrait is not 40×40', async () => {
            raster.size = 80;
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Spinda', spotSeed: SEED }), raster)).toBe(STOCK);
            expect(raster.written).toEqual([]);
        });
    });
});
