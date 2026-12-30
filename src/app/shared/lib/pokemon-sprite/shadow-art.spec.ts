import type { Textures } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CIRCLE_WIDTH_PX, INNER_CIRCLE_WIDTH_PX, SHADOW_OVALS, SHADOW_WIDTH_PX, TEAM_CIRCLE, shadowSizeOf } from '../../config/entity-shadow.config';
import { ensureShadowTexture, fillOval, findShadowMark, keepShadowMarks, shadowFrameName, shadowMark, SHADOW_TEXTURE } from './shadow-art';

afterEach(() => vi.restoreAllMocks());

/** A canvas context double over a pixel map: the last color to fill each pixel. */
function pixels() {
    const at = new Map<string, string>();
    const context = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
            for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) at.set(`${i},${j}`, context.fillStyle);
        },
    };
    return { at, context };
}

function box(at: ReadonlyMap<string, string>, color?: string) {
    const spots = [...at].filter(([, c]) => !color || c === color).map(([key]) => key.split(',').map(Number));
    const xs = spots.map(([x]) => x);
    const ys = spots.map(([, y]) => y);
    return { left: Math.min(...xs), right: Math.max(...xs) + 1, top: Math.min(...ys), bottom: Math.max(...ys) + 1 };
}

describe('the shadow sizes (owner 2026-12-24)', () => {
    it('reads each named species off the generated table', () => {
        const sizes = Object.entries({
            Caterpie: '0010', Pikachu: '0025', Diglett: '0050', Dragonite: '0149',
            Wailord: '0321', Kyogre: '0382', Groudon: '0383', Substitute: '0000',
        }).map(([name, id]) => [name, shadowSizeOf(id)]);
        expect(Object.fromEntries(sizes)).toEqual({
            Caterpie: 'small', Pikachu: 'medium', Diglett: 'medium', Dragonite: 'large',
            Wailord: 'veryLarge', Kyogre: 'veryLarge', Groudon: 'veryLarge', Substitute: 'medium',
        });
    });

    it("takes a form's own size, a coat its form's, and medium for what it does not know", () => {
        // Charizard is large, its Megas very large, a shiny whatever it is a shiny of.
        expect(['0000', '0000/0001', '0001', '0001/0001'].map(form => shadowSizeOf('0006', form)))
            .toEqual(['large', 'large', 'veryLarge', 'veryLarge']);
        expect(shadowSizeOf('6', '0001')).toBe('veryLarge');
        expect(shadowSizeOf('0006', '0099')).toBe('large');
        expect(shadowSizeOf('9999')).toBe('medium');
        expect(shadowSizeOf('')).toBe('medium');
    });

    it('is black at the original size, and one step bigger for a circle: 14, 22, 30 and 44 px', () => {
        expect(SHADOW_WIDTH_PX).toEqual({ small: 8, medium: 14, large: 22, veryLarge: 22 });
        expect(CIRCLE_WIDTH_PX).toEqual({ small: 14, medium: 22, large: 30, veryLarge: 44 });
        expect(INNER_CIRCLE_WIDTH_PX).toEqual({ small: 8, medium: 14, large: 22, veryLarge: 36 });
    });
});

describe('the ovals', () => {
    it.each(Object.keys(SHADOW_OVALS).map(Number))('%i px: as wide as its name, whole, and centered', width => {
        const { at, context } = pixels();
        fillOval(context, width, 50, 20, 0x123456);
        const height = SHADOW_OVALS[width].length * 2;
        expect(box(at)).toEqual({ left: 50 - width / 2, right: 50 + width / 2, top: 20 - height / 2, bottom: 20 + height / 2 });
        expect(new Set(at.values())).toEqual(new Set(['#123456']));
        // Rows only widen toward the middle.
        expect([...SHADOW_OVALS[width]].sort((a, b) => a - b)).toEqual([...SHADOW_OVALS[width]]);
    });

    it("are the sheets' own three rings at 8, 14 and 22 px (sprites/0025/0000/Idle-Shadow.png)", () => {
        expect([SHADOW_OVALS[8], SHADOW_OVALS[14], SHADOW_OVALS[22]]).toEqual([[6, 8], [6, 12, 14], [8, 16, 20, 22]]);
    });
});

describe('the shared texture', () => {
    function textures() {
        const { at, context } = pixels();
        const frames = new Map<string, { x: number; y: number; w: number; h: number }>();
        const made: string[] = [];
        const manager = {
            exists: (key: string) => made.includes(key),
            createCanvas: vi.fn((key: string) => {
                made.push(key);
                return {
                    getContext: () => context,
                    add: (name: string, _source: number, x: number, y: number, w: number, h: number) => frames.set(name, { x, y, w, h }),
                    refresh: () => undefined,
                };
            }),
        };
        return { at, frames, made, manager: manager as unknown as Textures.TextureManager, createCanvas: manager.createCanvas };
    }

    it('is made once, with a frame a size and tone', () => {
        const { manager, frames, made, createCanvas } = textures();
        expect(ensureShadowTexture(manager)).toBe(true);
        expect(ensureShadowTexture(manager)).toBe(true);
        expect(made).toEqual([SHADOW_TEXTURE]);
        expect(createCanvas).toHaveBeenCalledTimes(1);
        const widths = (tone: 'plain' | 'team') =>
            (['small', 'medium', 'large', 'veryLarge'] as const).map(size => frames.get(shadowFrameName(size, tone))!.w);
        expect(widths('plain')).toEqual([8, 14, 22, 22]);
        expect(widths('team')).toEqual([14, 22, 30, 44]);
    });

    it('draws black alone, and yellow with the darker orange inside it, yellow showing all round', () => {
        const { manager, frames, at } = textures();
        ensureShadowTexture(manager);
        const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
        const inFrame = (name: string) => {
            const f = frames.get(name)!;
            return new Map([...at].filter(([key]) => {
                const [x, y] = key.split(',').map(Number);
                return x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h;
            }));
        };
        for (const size of ['small', 'medium', 'large', 'veryLarge'] as const) {
            expect(new Set(inFrame(shadowFrameName(size)).values())).toEqual(new Set(['#000000']));
            const team = inFrame(shadowFrameName(size, 'team'));
            const outer = box(team);
            const inner = box(team, css(TEAM_CIRCLE.inner));
            expect([outer.right - outer.left, inner.right - inner.left]).toEqual([CIRCLE_WIDTH_PX[size], INNER_CIRCLE_WIDTH_PX[size]]);
            // Every pixel next to an orange one is painted: the yellow closes round it.
            for (const [key, color] of team) {
                if (color !== css(TEAM_CIRCLE.inner)) continue;
                const [x, y] = key.split(',').map(Number);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(team.has(`${x + dx},${y + dy}`)).toBe(true);
            }
        }
    });

    it('says no where the renderer makes no canvas texture', () => {
        const none = { exists: () => false, createCanvas: () => null } as unknown as Textures.TextureManager;
        expect(ensureShadowTexture(none)).toBe(false);
    });
});

describe('where the shadow is on a sheet frame', () => {
    const rgba = (w: number, h: number, dots: readonly (readonly [number, number, readonly number[]])[]) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (const [x, y, color] of dots) data.set(color, (y * w + x) * 4);
        return data;
    };
    const frame = (o: object = {}) => ({
        cutX: 0, cutY: 0, cutWidth: 6, cutHeight: 6, x: 0, y: 0, realWidth: 6, realHeight: 6, ...o,
    });
    /** A loaded sheet, its frames on Phaser's one source, and the picture that source holds. */
    function sheet(frames: Record<string, ReturnType<typeof frame>>) {
        const picture = {};
        const source = { image: picture as unknown, updateSource: vi.fn((image: unknown) => { source.image = image; }) };
        for (const each of Object.values(frames)) Object.assign(each, { source });
        const texture = { source: [source], getFrameNames: () => Object.keys(frames), get: (name: string) => frames[name] };
        const textures = { exists: (key: string) => key === 'sheet', get: () => texture } as unknown as Textures.TextureManager;
        return { textures, source, picture, mark: (name: string) => shadowMark(frames[name] as unknown as Textures.Frame) };
    }
    /** A 2D context whose readback is a frame with its white pixel at 4, 3. */
    function readable() {
        const context = {
            canvas: { width: 0, height: 0 }, clearRect: vi.fn(), drawImage: vi.fn(),
            getImageData: vi.fn(() => ({ data: rgba(6, 6, [[4, 3, [255, 255, 255, 255]]]) })),
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as RenderingContext);
        return context;
    }

    it('is its one white pixel, among the colored rings', () => {
        const data = rgba(6, 6, [[0, 0, [0, 0, 255, 255]], [1, 1, [255, 0, 0, 255]], [2, 2, [0, 255, 0, 255]], [4, 3, [255, 255, 255, 255]]]);
        expect(findShadowMark(data, 6)).toEqual({ x: 4, y: 3 });
        expect(findShadowMark(rgba(6, 6, [[2, 2, [0, 255, 0, 255]]]), 6)).toBeNull();
    });

    // First: the scratch canvas is made once and kept from the first context there is.
    it('is the usual place on a sheet nobody could read, whose picture goes all the same', () => {
        // No 2D canvas at all (jsdom's own answer).
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { textures, source, picture, mark } = sheet({ a: frame({ realWidth: 40, realHeight: 56 }) });
        keepShadowMarks(textures, 'sheet');
        expect(mark('a')).toEqual({ x: 20, y: 32 });
        expect(source.image).not.toBe(picture);
    });

    it('is read for every frame at once, and outlives the picture, which becomes one clear pixel', () => {
        const context = readable();
        const { textures, source, picture, mark } = sheet({
            a: frame({ cutX: 12, cutY: 18 }),
            trimmed: frame({ cutX: 18, cutY: 18, x: 2, y: 5, realWidth: 20, realHeight: 20 }),
        });
        keepShadowMarks(textures, 'sheet');
        expect(context.drawImage.mock.calls).toEqual([
            [picture, 12, 18, 6, 6, 0, 0, 6, 6],
            [picture, 18, 18, 6, 6, 0, 0, 6, 6],
        ]);
        expect([mark('a'), mark('trimmed')]).toEqual([{ x: 4, y: 3 }, { x: 6, y: 8 }]);
        const clear = source.image as HTMLCanvasElement;
        expect([clear.width, clear.height]).toEqual([1, 1]);

        // Read already: a second body of the species asks nothing, and loses nothing.
        keepShadowMarks(textures, 'sheet');
        keepShadowMarks(textures, 'not loaded');
        expect(source.updateSource).toHaveBeenCalledTimes(1);
        expect(context.drawImage).toHaveBeenCalledTimes(2);
        expect(mark('a')).toEqual({ x: 4, y: 3 });
    });

    it('shares the one clear pixel between sheets', () => {
        readable();
        const [first, second] = [sheet({ a: frame() }), sheet({ a: frame() })];
        for (const { textures } of [first, second]) keepShadowMarks(textures, 'sheet');
        expect(first.source.image).toBe(second.source.image);
    });
});
