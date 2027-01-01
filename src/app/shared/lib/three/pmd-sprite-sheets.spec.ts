import { describe, expect, it, vi } from 'vitest';

import * as THREE from 'three';

import { FISHING_ANIMATIONS, LAKE_FLYER_ANIMATIONS } from '../../config/sprite-animation-sets';
import { FIXTURE_H, FIXTURE_OFFSETS, FIXTURE_W, fixturePixels } from '../sprites/spinda-spots/spinda-spots.fixture';
import { peerSpriteVariant, type PeerCoatSource } from '../sprites/sprite-variant';
import { SPINDA_SPRITE_RAMPS, type SpindaCoat } from '../sprites/spinda-spots/spinda-spots';
import { frameRect, PmdSpriteSheets, readPixelsOnCpu, resolveAnimationSet, type SheetImage } from './pmd-sprite-sheets';

/**
 * The 3D view's own sprite fetch (doc 44 §5.4, D8), against a fake CDN: it
 * reads the manifest the 2D manager reads, asks only for the role set's
 * atlases (never a full variant), stands on the Shadow frame, and frees
 * what it made when the view goes.
 */

const CDN = 'https://cdn.test';

function anim(name: string, extra: Record<string, unknown> = {}) {
    return {
        frame_width: 32,
        frame_height: 40,
        frame_count: 2,
        durations: [30, 30],
        files: {
            Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` },
            Shadow: { image: `${name}-Shadow.png`, json: `${name}-Shadow.json` },
            offset_data: `${name}-Offsets-Data.json`,
        },
        ...extra,
    };
}

/** Pikachu-ish: Idle, Walk, Attack, Hover and a pile of things the lake never plays. No Throw. */
const manifest = {
    id: '0025',
    name: 'Pikachu',
    default_variant: '0000',
    variants: {
        '0000': {
            metadata: { id: '0000', name: '0000', path: 'normal', is_shiny: false },
            animations: Object.fromEntries(
                ['Idle', 'Walk', 'Attack', 'Hurt', 'Hover', 'Sleep', 'Swing', 'Double'].map(n => [n, anim(n)]),
            ),
        },
        '0001': {
            metadata: { id: '0001', name: 'Shiny', path: 'shiny', is_shiny: true },
            animations: { Idle: anim('Idle') },
        },
        // A recolor picked at Chansey, drawn with only some of the animations, as many are.
        '0003': {
            metadata: { id: '0003', name: 'Altcolor', path: 'alt', is_shiny: false },
            animations: { Idle: anim('Idle') },
        },
        '0004': {
            metadata: { id: '0004', name: 'Mega', path: 'mega', is_shiny: true },
            animations: { Idle: anim('Idle'), Attack: anim('Attack') },
        },
        // A form, never a coat: only an arrived `form` asks for it.
        '0006': {
            metadata: { id: '0006', name: 'Libre', path: 'libre', is_shiny: false },
            animations: { Idle: anim('Idle') },
        },
    },
};

function atlas(prefix: string) {
    const frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
    for (let row = 0; row < 8; row++) {
        for (let f = 0; f < 2; f++) {
            const name = `${prefix}_${String(row).padStart(3, '0')}_${String(f).padStart(3, '0')}.png`;
            frames[name] = { frame: { x: f * 32, y: row * 40, w: 32, h: 40 } };
        }
    }
    return { frames };
}

function fakeCdn(maxTextureSize?: number) {
    const requested: string[] = [];
    const fetchJson = vi.fn(async (url: string) => {
        requested.push(url);
        const path = url.slice(CDN.length + 1);
        if (path.endsWith('manifest.json')) return manifest;
        const file = path.split('/').pop()!;
        if (file.endsWith('-Offsets-Data.json')) return [{ direction: 0, frames: [{ blue: [{ x: 20, y: 24 }] }] }];
        const m = /^(\w+)-(Anim|Shadow)\.json$/.exec(file);
        if (m) return atlas(`${m[1]}-${m[2]}`);
        throw new Error(`404 ${url}`);
    });
    const loadImage = vi.fn(async (url: string) => {
        requested.push(url);
        return { width: 64, height: 320, url } as unknown as SheetImage;
    });
    // Shadow frames: a blob on rows 30..32 of the 40-row frame; bodies: empty.
    const readPixels = vi.fn((image: SheetImage) => {
        const data = new Uint8ClampedArray(32 * 40 * 4);
        if ((image as { url?: string }).url?.includes('-Shadow')) {
            for (const y of [30, 31, 32]) data[(y * 32 + 16) * 4 + 3] = 255;
        }
        return { data, w: 32, h: 40 };
    });
    const renderer = { capabilities: { maxTextureSize } };
    const sheets = new PmdSpriteSheets({ resolveUrl: rel => `${CDN}/${rel}`, renderer, fetchJson, loadImage, readPixels });
    return { sheets, requested, fetchJson };
}

describe('resolveAnimationSet', () => {
    it('keeps what the species has and substitutes along the fishing fallbacks', () => {
        const roles = resolveAnimationSet(manifest.variants['0000'].animations, FISHING_ANIMATIONS);
        expect(Object.fromEntries(roles)).toEqual({ Idle: 'Idle', Throw: 'Attack' });
    });

    it('stands a species with no Idle on its Walk (the 2D rule), and drops a role nothing covers', () => {
        const roles = resolveAnimationSet({ Walk: {} }, ['Idle', 'Throw']);
        expect(Object.fromEntries(roles)).toEqual({ Idle: 'Walk' });
    });

    it('keeps distant lake wildlife to one hover animation atlas', () => {
        const roles = resolveAnimationSet(manifest.variants['0000'].animations, LAKE_FLYER_ANIMATIONS);
        expect(Object.fromEntries(roles)).toEqual({ Hover: 'Hover' });
    });
});

describe('PmdSpriteSheets', () => {
    it('fetches the manifest and ONLY the role set’s atlases — never the full variant', async () => {
        const { sheets, requested } = fakeCdn();
        const sheet = await sheets.load('25', FISHING_ANIMATIONS);
        expect(sheet.dexId).toBe('0025');
        expect(requested[0]).toBe(`${CDN}/sprites/0025/manifest.json`);
        const fetchedAnims = new Set(
            requested.slice(1).map(u => /\/normal\/(\w+)-/.exec(u)?.[1]).filter((n): n is string => !!n),
        );
        expect([...fetchedAnims].sort()).toEqual(['Attack', 'Idle']);
        expect(sheet.animations.get('Throw')?.name).toBe('Attack');
    });

    it('loads only Hover for the shared background wildlife sheet', async () => {
        const { sheets, requested } = fakeCdn();
        const sheet = await sheets.load('0278', LAKE_FLYER_ANIMATIONS);
        const fetchedAnims = new Set(
            requested.slice(1).map(u => /\/normal\/(\w+)-/.exec(u)?.[1]).filter((n): n is string => !!n),
        );
        expect([...fetchedAnims]).toEqual(['Hover']);
        expect(sheet.animations.get('Hover')?.name).toBe('Hover');
    });

    it('stands on the Shadow frame, keys frames by row and frame, and carries the hand data', async () => {
        const { sheets } = fakeCdn();
        const idle = (await sheets.load('0025', ['Idle'])).animations.get('Idle')!;
        // Blob rows 30..32 → centre 31.5 from the top of 40 → 8.5 up → 9 (rounded).
        expect(idle.feetTexels).toBe(Math.round(40 - 31.5));
        expect(frameRect(idle, 3, 1)).toEqual({ x: 32, y: 120, w: 32, h: 40 });
        expect(idle.offsets?.[0].frames[0].blue).toEqual([{ x: 20, y: 24 }]);
        expect(idle.texture.magFilter).toBe(1003); // THREE.NearestFilter
        expect(idle.texture.generateMipmaps).toBe(false);
    });

    it('wears the shiny coat when asked and the species has one', async () => {
        const { sheets, requested } = fakeCdn();
        const sheet = await sheets.load('0025', ['Idle'], { shiny: true });
        expect(sheet.variantId).toBe('0001');
        expect(requested.some(u => u.includes('/shiny/Idle-Anim.png'))).toBe(true);
    });

    it('draws the form a Pokémon arrived as when the manifest has it, its base when not', async () => {
        const { sheets, requested } = fakeCdn();
        const libre = await sheets.load('0025', ['Idle'], { form: '0006' });
        expect(libre.variantId).toBe('0006');
        expect(requested.some(u => u.includes('/libre/Idle-Anim.png'))).toBe(true);
        // Its own cache entry: the plain Pikachu beside it is not drawn Libre.
        expect((await sheets.load('0025', ['Idle'])).variantId).toBe('0000');
        expect((await sheets.load('0025', ['Idle'], { form: '0009' })).variantId).toBe('0000');
    });

    it('draws a look in its own colors, each animation it lacks in the usual ones, and a Mega as its Mega', async () => {
        const { sheets, requested } = fakeCdn();
        const look = await sheets.load('0025', FISHING_ANIMATIONS, { look: '0003' });
        expect(look.variantId).toBe('0003');
        expect([...look.animations.keys()]).toEqual(['Idle', 'Throw']);
        const atlases = () => requested.filter(url => url.endsWith('-Anim.png')).map(url => url.slice(`${CDN}/sprites/0025/`.length));
        expect(atlases()).toEqual(['alt/Idle-Anim.png', 'normal/Attack-Anim.png']);
        requested.length = 0;
        // Its own cache entry, beside the plain one's.
        expect((await sheets.load('0025', FISHING_ANIMATIONS)).variantId).toBe('0000');
        expect((await sheets.load('0025', FISHING_ANIMATIONS, { mega: 'Mega' })).variantId).toBe('0004');
        expect(atlases()).toEqual(['normal/Idle-Anim.png', 'normal/Attack-Anim.png', 'mega/Idle-Anim.png', 'mega/Attack-Anim.png']);
    });

    it('draws a teammate in the form or Mega their presence names (peerSpriteVariant)', async () => {
        const { sheets, requested, fetchJson } = fakeCdn();
        const cdn = fetchJson.getMockImplementation()!;
        const art = (id: string, name: string, path: string) => ({ metadata: { id, name, path, is_shiny: false }, animations: { Idle: anim('Idle') } });
        const marowak = { ...manifest, id: '0105', name: 'Marowak', variants: { '0000': art('0000', '0000', 'normal'), '0001': art('0001', 'Alola', 'alola') } };
        fetchJson.mockImplementation(async url => (url.endsWith('/0105/manifest.json') ? marowak as never : cdn(url)));
        const drawn = async (dexId: string, peer: PeerCoatSource) =>
            (await sheets.load(dexId, ['Idle'], peerSpriteVariant(peer, 'town'))).variantId;

        // One dex number, two sheets: only the coat tells them apart.
        expect(await drawn('0105', { species: 'Marowak' })).toBe('0000');
        expect(await drawn('0105', { species: 'Marowak-Alola' })).toBe('0001');
        expect(requested).toContain(`${CDN}/sprites/0105/alola/Idle-Anim.png`);
        expect(await drawn('0025', { species: 'Pikachu', tm: 'Mega' })).toBe('0004');
    });

    it('has the Substitute doll play what a sprite lacks, as the 2D manager does (Sirfetch’d, doc 109)', async () => {
        const { sheets, requested, fetchJson } = fakeCdn();
        const answer = fetchJson.getMockImplementation()!;
        const only = (path: string, ...names: string[]) => ({
            ...manifest,
            variants: { [path]: { metadata: { id: path, name: path, path }, animations: Object.fromEntries(names.map(n => [n, anim(n)])) } },
        });
        fetchJson.mockImplementation(async (url: string) =>
            url.endsWith('/0865/manifest.json') ? only('0000', 'Idle', 'Walk') as never
            : url.endsWith('/0000/manifest.json') ? only('0001', 'Idle', 'Attack', 'Hurt', 'Sleep') as never
            : answer(url));
        const sheet = await sheets.load('0865', ['Idle', 'Sleep']);
        expect(sheet.animations.get('Sleep')?.name).toBe('Sleep');
        expect(requested).toContain(`${CDN}/sprites/0000/0001/Sleep-Anim.png`);
        expect(requested).toContain(`${CDN}/sprites/0865/0000/Idle-Anim.png`);
        expect(requested.some(url => url.includes('0000/0001/Idle'))).toBe(false);
    });

    it('stands the doll in for a form with no sprite, and only for that form (Dusk Mane and Dawn Wings, doc 113 §10)', async () => {
        const { sheets, requested, fetchJson } = fakeCdn();
        const answer = fetchJson.getMockImplementation()!;
        const only = (id: string, path: string) => ({
            ...manifest, id, default_variant: path,
            variants: { [path]: { metadata: { id: path, name: path, path }, animations: { Idle: anim('Idle') } } },
        });
        fetchJson.mockImplementation(async (url: string) =>
            url.endsWith('/0800/manifest.json') ? only('0800', '0000') as never
            : url.endsWith('/0000/manifest.json') ? only('0000', '0001') as never
            : answer(url));
        for (const tf of ['Dusk-Mane', 'Dawn-Wings']) {
            expect((await sheets.load('800', ['Idle'], peerSpriteVariant({ species: 'Necrozma', tf }, 'town'))).dexId, tf).toBe('0000');
        }
        expect(requested.some(url => url.includes('sprites/0800'))).toBe(false);
        expect((await sheets.load('800', ['Idle'], peerSpriteVariant({ species: 'Necrozma' }, 'town'))).dexId).toBe('0800');
    });

    it('caches per registry: the same ask is one fetch', async () => {
        const { sheets, fetchJson } = fakeCdn();
        const [a, b] = await Promise.all([sheets.load('0025', ['Idle']), sheets.load('0025', ['Idle'])]);
        expect(a).toBe(b);
        expect(fetchJson.mock.calls.filter(([u]) => u.endsWith('manifest.json')).length).toBe(1);
    });

    it('folds a sheet its GPU cannot take, and cuts the frames from the copy', async () => {
        const drawImage = vi.fn();
        const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
        try {
            // Two columns of eight 40px rows, 64x320: sixteen cells that fit a 256px square eight across.
            const idle = (await fakeCdn(256).sheets.load('0025', ['Idle'])).animations.get('Idle')!;
            expect(idle.imageSize).toEqual({ w: 256, h: 80 });
            expect(idle.texture.image).toBeInstanceOf(HTMLCanvasElement);
            expect(frameRect(idle, 4, 1)).toEqual({ x: 32, y: 40, w: 32, h: 40 });
            expect(drawImage.mock.calls[9].slice(1)).toEqual([32, 160, 32, 40, 32, 40, 32, 40]);

            const whole = (await fakeCdn(320).sheets.load('0025', ['Idle'])).animations.get('Idle')!;
            expect(whole.imageSize).toEqual({ w: 64, h: 320 });
            expect(drawImage).toHaveBeenCalledTimes(16);
        } finally {
            context.mockRestore();
        }
    });

    it('frees every texture it made on dispose, and refuses new loads after', async () => {
        const { sheets } = fakeCdn();
        const sheet = await sheets.load('0025', FISHING_ANIMATIONS);
        const disposed = [...sheet.animations.values()].map(a => vi.spyOn(a.texture, 'dispose'));
        sheets.dispose();
        for (const spy of disposed) expect(spy).toHaveBeenCalled();
        await expect(sheets.load('0025', ['Idle'])).rejects.toThrow(/disposed/);
    });

    it('a load still in flight when the view closes frees its texture on arrival', async () => {
        const { sheets } = fakeCdn();
        const pending = sheets.load('0025', ['Idle']);
        sheets.dispose();
        await expect(pending).rejects.toThrow(/disposed/);
    });

    it('rejects when the standing role cannot be played at all', async () => {
        const { sheets } = fakeCdn();
        await expect(sheets.load('0025', ['Throw-nothing'])).rejects.toThrow(/cannot play/);
    });
});

/**
 * A Spinda (0327) and a Pikachu on one fake CDN, both drawn as the painter's
 * fixture Spinda (`spinda-spots.fixture.ts`): one Idle frame per row, eight
 * rows, the head dot on the DOWN row only. So any pixel that changes was the
 * painter's, and only the seed and the species decide whether it ran.
 */
function spotCdn() {
    const sheetW = FIXTURE_W;
    const sheetH = FIXTURE_H * 8;
    const spindaAnim = {
        frame_width: FIXTURE_W,
        frame_height: FIXTURE_H,
        frame_count: 1,
        durations: [30],
        files: { Anim: { image: 'Idle-Anim.png', json: 'Idle-Anim.json' }, offset_data: 'Idle-Offsets-Data.json' },
    };
    const manifestOf = (id: string, name: string) => ({
        id,
        name,
        default_variant: '0000',
        variants: {
            '0000': { metadata: { id: '0000', name: '0000', path: 'normal', is_shiny: false }, animations: { Idle: spindaAnim } },
            '0001': { metadata: { id: '0001', name: 'Shiny', path: 'shiny', is_shiny: true }, animations: { Idle: spindaAnim } },
        },
    });
    const fetchJson = vi.fn(async (url: string) => {
        const path = url.slice(CDN.length + 1);
        if (path === 'sprites/0327/manifest.json') return manifestOf('0327', 'Spinda');
        if (path === 'sprites/0025/manifest.json') return manifestOf('0025', 'Pikachu');
        if (path.endsWith('Idle-Offsets-Data.json')) return [{ direction: 0, frames: [FIXTURE_OFFSETS] }];
        if (path.endsWith('Idle-Anim.json')) {
            const frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
            for (let row = 0; row < 8; row++) {
                frames[`Idle-Anim_${String(row).padStart(3, '0')}_000.png`] = { frame: { x: 0, y: row * FIXTURE_H, w: FIXTURE_W, h: FIXTURE_H } };
            }
            return { frames };
        }
        throw new Error(`404 ${url}`);
    });
    const coatOf = (url: string): SpindaCoat => (url.includes('/shiny/') ? 'shiny' : 'normal');
    /** The stock sheet in a coat: the fixture stacked eight rows high. */
    const stock = (coat: SpindaCoat) => {
        const frame = fixturePixels(coat);
        const sheet = new Uint8ClampedArray(sheetW * sheetH * 4);
        for (let row = 0; row < 8; row++) sheet.set(frame, row * frame.length);
        return sheet;
    };
    const loadImage = vi.fn(async (url: string) => ({ width: sheetW, height: sheetH, url }) as unknown as SheetImage);
    const readPixels = vi.fn((image: SheetImage, rect: { x: number; y: number; w: number; h: number }) => {
        const sheet = stock(coatOf((image as unknown as { url: string }).url));
        const data = new Uint8ClampedArray(rect.w * rect.h * 4);
        for (let y = 0; y < rect.h; y++) {
            const from = ((rect.y + y) * sheetW + rect.x) * 4;
            data.set(sheet.subarray(from, from + rect.w * 4), y * rect.w * 4);
        }
        return { data, w: rect.w, h: rect.h };
    });
    const sheets = new PmdSpriteSheets({ resolveUrl: rel => `${CDN}/${rel}`, fetchJson, loadImage, readPixels });
    return { sheets, stock, sheetW, sheetH, fetchJson };
}

/** The pixels a sheet's texture uploads, image row 0 first (a `DataTexture` is stored bottom row first). */
function uploaded(texture: THREE.Texture, w: number, h: number): Uint8Array | null {
    if (!(texture instanceof THREE.DataTexture)) return null;
    const data = texture.image.data as Uint8Array;
    const out = new Uint8Array(data.length);
    for (let y = 0; y < h; y++) out.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
    return out;
}

function differing(a: ArrayLike<number>, b: ArrayLike<number>): number {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
    return n;
}

describe('PmdSpriteSheets: a Spinda\'s spots (doc 94 §10.5)', () => {
    const SEED = 0x2c5e91a7;

    it('gives each seed its own cache entry, and the stock sheet its own', async () => {
        const { sheets, fetchJson } = spotCdn();
        const a = await sheets.load('327', ['Idle'], { spots: SEED });
        const b = await sheets.load('327', ['Idle'], { spots: 0x13572468 });
        const stock = await sheets.load('327', ['Idle']);
        expect(new Set([a, b, stock]).size).toBe(3);
        expect(await sheets.load('0327', ['Idle'], { spots: SEED })).toBe(a);
        expect(fetchJson.mock.calls.filter(([u]) => u.endsWith('manifest.json')).length).toBe(3);
    });

    it('uploads the painted pixels for a seeded Spinda: the head changes, the rows without a head dot do not', async () => {
        const { sheets, stock, sheetW, sheetH } = spotCdn();
        const idle = (await sheets.load('0327', ['Idle'], { spots: SEED })).animations.get('Idle')!;
        const pixels = uploaded(idle.texture, sheetW, sheetH);
        expect(pixels).not.toBeNull();
        const before = stock('normal');
        const frameBytes = FIXTURE_W * FIXTURE_H * 4;
        expect(differing(pixels!.subarray(0, frameBytes), before.subarray(0, frameBytes))).toBeGreaterThan(0);
        // Rows 1..7 carry no head dot in the fixture's offsets: stock art, byte for byte.
        expect(differing(pixels!.subarray(frameBytes), before.subarray(frameBytes))).toBe(0);
        // The upload is the image's size, read the way an image texture is.
        expect(idle.imageSize).toEqual({ w: sheetW, h: sheetH });
        expect(idle.texture.magFilter).toBe(THREE.NearestFilter);
        expect(idle.texture.colorSpace).toBe(THREE.NoColorSpace);
    });

    it('paints two seeds differently, and in the drawn coat\'s ramps', async () => {
        const { sheets, stock, sheetW, sheetH } = spotCdn();
        const pixelsOf = async (opts: { spots: number; shiny?: boolean }) =>
            uploaded((await sheets.load('0327', ['Idle'], opts)).animations.get('Idle')!.texture, sheetW, sheetH)!;
        const a = await pixelsOf({ spots: SEED });
        const b = await pixelsOf({ spots: 0x13572468 });
        expect(differing(a, b)).toBeGreaterThan(0);
        // The shiny sheet is painted in the shiny ramps: every pixel the paint changed is one of its shades.
        const shiny = await pixelsOf({ spots: SEED, shiny: true });
        const shinyStock = stock('shiny');
        expect(differing(shiny, shinyStock)).toBeGreaterThan(0);
        const shades = new Set([...SPINDA_SPRITE_RAMPS.shiny.fur, ...SPINDA_SPRITE_RAMPS.shiny.spot]);
        for (let i = 0; i < shiny.length; i += 4) {
            if (shiny[i] === shinyStock[i] && shiny[i + 1] === shinyStock[i + 1] && shiny[i + 2] === shinyStock[i + 2]) continue;
            expect(shades.has((shiny[i] << 16) | (shiny[i + 1] << 8) | shiny[i + 2])).toBe(true);
        }
        // ...and they are not the normal coat's spots.
        expect(differing(shiny, a)).toBeGreaterThan(0);
    });

    it('leaves the stock pixels for a Spinda with no seed, and for any other species with one', async () => {
        const { sheets } = spotCdn();
        const plain = (await sheets.load('0327', ['Idle'])).animations.get('Idle')!;
        expect(plain.texture).not.toBeInstanceOf(THREE.DataTexture);
        const pikachu = await sheets.load('0025', ['Idle'], { spots: SEED });
        expect(pikachu.animations.get('Idle')!.texture).not.toBeInstanceOf(THREE.DataTexture);
        // A seed on another species is not part of its key: one sheet either way.
        expect(await sheets.load('0025', ['Idle'])).toBe(pikachu);
        // Nor is a value that is not a seed (0 is SpriteCollab's own art).
        expect(await sheets.load('0327', ['Idle'], { spots: 0 })).toBe(await sheets.load('0327', ['Idle']));
    });

    it('frees a painted texture on dispose as it frees the others', async () => {
        const { sheets } = spotCdn();
        const idle = (await sheets.load('0327', ['Idle'], { spots: SEED })).animations.get('Idle')!;
        const spy = vi.spyOn(idle.texture, 'dispose');
        sheets.dispose();
        expect(spy).toHaveBeenCalled();
    });
});

describe('readPixelsOnCpu', () => {
    it('reads the rect through a CPU canvas (willReadFrequently), the camp\'s readback', () => {
        const data = new Uint8ClampedArray(2 * 3 * 4).fill(7);
        const drawImage = vi.fn();
        const context = { drawImage, getImageData: vi.fn(() => ({ data })) };
        const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
        try {
            const image = { width: 10, height: 10 } as unknown as SheetImage;
            const block = readPixelsOnCpu(image, { x: 4, y: 5, w: 2, h: 3 });
            expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
            expect(drawImage).toHaveBeenCalledWith(image, 4, 5, 2, 3, 0, 0, 2, 3);
            expect(block).toEqual({ data, w: 2, h: 3 });
        } finally {
            getContext.mockRestore();
        }
    });

    it('is null where there is no 2D canvas', () => {
        const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        try {
            expect(readPixelsOnCpu({ width: 1, height: 1 } as unknown as SheetImage, { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
        } finally {
            getContext.mockRestore();
        }
    });
});
