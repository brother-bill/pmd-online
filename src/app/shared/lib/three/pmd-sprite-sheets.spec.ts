import { describe, expect, it, vi } from 'vitest';

import { FISHING_ANIMATIONS, LAKE_FLYER_ANIMATIONS } from '../../config/sprite-animation-sets';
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

function fakeCdn() {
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
        if ((image as unknown as { url: string }).url.includes('-Shadow')) {
            for (const y of [30, 31, 32]) data[(y * 32 + 16) * 4 + 3] = 255;
        }
        return { data, w: 32, h: 40 };
    });
    const sheets = new PmdSpriteSheets({ resolveUrl: rel => `${CDN}/${rel}`, fetchJson, loadImage, readPixels });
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

    it('caches per registry: the same ask is one fetch', async () => {
        const { sheets, fetchJson } = fakeCdn();
        const [a, b] = await Promise.all([sheets.load('0025', ['Idle']), sheets.load('0025', ['Idle'])]);
        expect(a).toBe(b);
        expect(fetchJson.mock.calls.filter(([u]) => u.endsWith('manifest.json')).length).toBe(1);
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
