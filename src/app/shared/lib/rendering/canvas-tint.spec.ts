import {
    CANVAS_TINT,
    TINT_MODE,
    TintedFrameCache,
    installCanvasTint,
    objectTint,
    paintTintedFrame,
    quantizeTint,
    tintRequest,
    type TintableFrame,
    type TintableObject,
} from './canvas-tint';

const image = { width: 256, height: 256 };
const frame = (w = 40, h = 40, extra: Partial<TintableFrame> = {}): TintableFrame => ({
    cutWidth: w,
    cutHeight: h,
    canvasData: { x: 8, y: 16 },
    source: { image, resolution: 1, scaleMode: 1 },
    ...extra,
});
const tinted = (tint: number, more: Partial<TintableObject> = {}): TintableObject => ({
    type: 'Sprite',
    isTinted: true,
    tintMode: TINT_MODE.MULTIPLY,
    tintTopLeft: tint,
    tintTopRight: tint,
    tintBottomLeft: tint,
    tintBottomRight: tint,
    ...more,
});

/** A canvas whose 2D context records what was done to it. */
function recordingDocument() {
    const ops: string[] = [];
    const ctx = {
        fillStyle: '',
        globalCompositeOperation: 'source-over',
        drawImage: (...args: unknown[]) => ops.push(`drawImage ${args.slice(1).join(',')} @${ctx.globalCompositeOperation}`),
        fillRect: (...args: number[]) => ops.push(`fillRect ${args.join(',')} ${ctx.fillStyle} @${ctx.globalCompositeOperation}`),
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const doc = { createElement: () => canvas } as unknown as Document;
    return { doc, ops, canvas };
}

describe('tintRequest: which draws come from a tinted copy', () => {
    it('a black shadow, a white flash fill, a colored ring', () => {
        expect(tintRequest(tinted(0x000000), frame())).toEqual({ mode: TINT_MODE.MULTIPLY, color: 0x000000 });
        expect(tintRequest(tinted(0xffffff, { tintMode: TINT_MODE.FILL }), frame())).toEqual({ mode: TINT_MODE.FILL, color: 0xffffff });
        expect(tintRequest(tinted(0xff4040), frame())).toEqual({ mode: TINT_MODE.MULTIPLY, color: quantizeTint(0xff4040) });
    });

    it('an untinted object, or a white multiply, draws as is', () => {
        expect(tintRequest({ ...tinted(0xffffff), isTinted: false }, frame())).toBeNull();
        expect(tintRequest(tinted(0xffffff), frame())).toBeNull();
    });

    it('never a texture that is redrawn in place, a cropped object, or a frame too big to copy', () => {
        for (const type of ['Text', 'RenderTexture', 'TileSprite', 'Video']) expect(tintRequest(tinted(0, { type }), frame())).toBeNull();
        expect(tintRequest(tinted(0, { isCropped: true }), frame())).toBeNull();
        expect(tintRequest(tinted(0), frame(1, 1, { texture: { camera: {} } })), 'an image of a dynamic texture').toBeNull();
        const side = Math.ceil(Math.sqrt(CANVAS_TINT.maxFramePixels)) + 1;
        expect(tintRequest(tinted(0), frame(side, side))).toBeNull();
        expect(tintRequest(tinted(0), frame(0, 10))).toBeNull();
    });
});

describe('quantizeTint and objectTint', () => {
    it('rounds each channel to the step and keeps black and white exact', () => {
        expect(quantizeTint(0x000000)).toBe(0x000000);
        expect(quantizeTint(0xffffff)).toBe(0xffffff);
        expect(quantizeTint(0x030507)).toBe(0x000808);
        // 0xfe rounds up past 255 and is held there; 0x01 rounds to 0.
        expect(quantizeTint(0xfe0001)).toBe(0xff0000);
    });

    it('averages four corners that differ, and keeps one that does not', () => {
        expect(objectTint(tinted(0x123456))).toBe(0x123456);
        expect(objectTint({ tintTopLeft: 0x000000, tintTopRight: 0x000000, tintBottomLeft: 0xffffff, tintBottomRight: 0xffffff })).toBe(0x808080);
    });
});

describe('paintTintedFrame: the 2D context does the tint', () => {
    it('multiply: the frame, the color multiplied over it, then cut back to the frame alpha', () => {
        const { doc, ops, canvas } = recordingDocument();
        expect(paintTintedFrame(frame(40, 30), TINT_MODE.MULTIPLY, 0x000000, doc)).toBe(canvas);
        expect(canvas).toMatchObject({ width: 40, height: 30 });
        expect(ops).toEqual([
            'drawImage 8,16,40,30,0,0,40,30 @source-over',
            'fillRect 0,0,40,30 #000000 @multiply',
            'drawImage 8,16,40,30,0,0,40,30 @destination-in',
        ]);
    });

    it("fill: the color wherever the frame has alpha (a hit flash's white)", () => {
        const { doc, ops } = recordingDocument();
        paintTintedFrame(frame(8, 8), TINT_MODE.FILL, 0xffffff, doc);
        expect(ops).toEqual(['drawImage 8,16,8,8,0,0,8,8 @source-over', 'fillRect 0,0,8,8 #ffffff @source-in']);
    });

    it('add and screen use their own composite', () => {
        for (const [mode, op] of [[TINT_MODE.ADD, 'lighter'], [TINT_MODE.SCREEN, 'screen'], [TINT_MODE.HARD_LIGHT, 'hard-light']] as const) {
            const { doc, ops } = recordingDocument();
            paintTintedFrame(frame(4, 4), mode, 0x102030, doc);
            expect(ops[1]).toBe(`fillRect 0,0,4,4 #102030 @${op}`);
        }
    });
});

describe('TintedFrameCache', () => {
    const paint = (w: number, h: number) => vi.fn(() => ({ width: w, height: h }) as HTMLCanvasElement);

    it('paints a frame once per tint, and hands back a stand-in that reads as the frame', () => {
        const painter = paint(40, 40);
        const cache = new TintedFrameCache(painter);
        const f = { ...frame(), x: 3, realWidth: 64, customPivot: false } as TintableFrame & { x: number; realWidth: number };
        const a = cache.get(f, TINT_MODE.MULTIPLY, 0)!;
        const b = cache.get(f, TINT_MODE.MULTIPLY, 0)!;
        expect(a).toBe(b);
        expect(painter).toHaveBeenCalledTimes(1);
        expect(a.canvasData).toEqual({ x: 0, y: 0 });
        expect(a.source).toMatchObject({ resolution: 1, scaleMode: 1 });
        expect(a.source.image).not.toBe(image);
        // Everything else is the frame's own, live.
        expect((a as typeof f).x).toBe(3);
        expect((a as typeof f).realWidth).toBe(64);
        expect(a.cutWidth).toBe(40);
        cache.get(f, TINT_MODE.FILL, 0xffffff);
        expect(painter).toHaveBeenCalledTimes(2);
        expect(cache.size).toBe(2);
    });

    it('keeps under its pixel budget, dropping the least recently drawn first', () => {
        const painter = paint(10, 10);
        const cache = new TintedFrameCache(painter, 250);
        const [f1, f2, f3] = [frame(10, 10), frame(10, 10), frame(10, 10)];
        cache.get(f1, 0, 0);
        cache.get(f2, 0, 0);
        cache.get(f1, 0, 0); // f1 drawn again: f2 is now the oldest
        cache.get(f3, 0, 0);
        expect(cache.size).toBe(2);
        expect(cache.cachedPixels).toBe(200);
        expect(painter).toHaveBeenCalledTimes(3);
        cache.get(f1, 0, 0);
        expect(painter, 'f1 kept').toHaveBeenCalledTimes(3);
        cache.get(f2, 0, 0);
        expect(painter, 'f2 was dropped, so it is painted again').toHaveBeenCalledTimes(4);
        cache.clear();
        expect(cache.size).toBe(0);
        expect(cache.cachedPixels).toBe(0);
    });

    it('draws the frame as is when no copy can be painted', () => {
        const cache = new TintedFrameCache(() => null);
        expect(cache.get(frame(), 0, 0)).toBeNull();
        expect(cache.size).toBe(0);
    });
});

describe('installCanvasTint', () => {
    function renderer(type: number) {
        const drawn: unknown[] = [];
        const r = {
            type,
            batchSprite(this: unknown, _sprite: unknown, f: unknown, _camera?: unknown) {
                drawn.push(f);
                return this;
            },
        };
        return { r, drawn };
    }

    it('leaves the WebGL renderer alone', () => {
        const { r } = renderer(2);
        const before = r.batchSprite;
        installCanvasTint({ renderer: r })();
        expect(r.batchSprite).toBe(before);
    });

    it("on Canvas draws a tinted sprite from its copy and an untinted one as is, as the renderer's own call", () => {
        const { r, drawn } = renderer(1);
        const original = r.batchSprite;
        const stand = { stand: true };
        const cache = { get: vi.fn(() => stand), clear: vi.fn() } as unknown as TintedFrameCache;
        const release = installCanvasTint({ renderer: r }, cache);
        expect(r.batchSprite).not.toBe(original);
        const f = frame();
        expect(r.batchSprite(tinted(0x000000), f, {})).toBe(r);
        r.batchSprite({ ...tinted(0xffffff), isTinted: false }, f, {});
        expect(drawn).toEqual([stand, f]);
        expect(cache.get).toHaveBeenCalledWith(f, TINT_MODE.MULTIPLY, 0x000000);
        release();
        expect(r.batchSprite).toBe(original);
        expect(cache.clear).toHaveBeenCalled();
    });

    it('skips a sprite whose frame was destroyed instead of throwing from the render (PMD-ONLINE-M)', () => {
        // Phaser's own batchSprite reads `frame.source.resolution` first: a
        // dead frame there was a throw inside the step, and a frozen game.
        const { r, drawn } = renderer(1);
        installCanvasTint({ renderer: r });
        const dead = { ...frame(), source: null } as unknown as TintableFrame;
        expect(() => r.batchSprite(tinted(0x000000), dead, {})).not.toThrow();
        expect(() => r.batchSprite({ type: 'Sprite' }, dead, {})).not.toThrow();
        expect(drawn).toEqual([]);
    });

    it('a game with no renderer yet is left alone', () => {
        expect(() => installCanvasTint({})()).not.toThrow();
    });
});
