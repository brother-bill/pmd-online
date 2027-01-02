import {
    HUD_PARTY_BLOCK_END_VAR,
    HUD_PARTY_INLINE_END_VAR,
} from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUD_OBSTACLE_ATTR } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { ComposerHeightSizer, composerHeight, measureComposerHeight } from './chat-composer-height';

/**
 * The desktop composer's height (#6128 item 3), over stubbed client rects:
 * the canvas box fills the window, the panel stands in the dock's
 * bottom-left lane (its foot 16px off the box's bottom edge, its fold arrow
 * riding 14px above its top), and the HUD pieces are where the dungeon HUD
 * and the hub put them.
 */

const GAP = BALANCE.chatComposerObstacleGapPx;
const HEAD = 14;
const PANEL = { left: 16, right: 560 };

/** 48dvh, today's limit with no keyboard. */
const baseLimit = (height: number) => height * 0.48;
/** The on-screen keyboard's limit: the whole height less 24px (desktop: no insets). */
const keyboardLimit = (height: number) => height - 24;

function rectOf(rect: NoticeRect): DOMRect {
    const { left, top, right, bottom } = rect;
    return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) } as DOMRect;
}

function place(element: Element, rect: NoticeRect): void {
    element.getBoundingClientRect = () => rectOf(rect);
}

interface Scene {
    readonly window: { width: number; height: number };
    /** The panel's height as it stands now (resting, or the composer's). */
    readonly panelHeight: number;
    readonly obstacles?: readonly NoticeRect[];
    /** The party column's natural foot and right edge, published on a floor. */
    readonly party?: { end: number; inlineEnd: number };
}

let restoreWindow: (() => void) | null = null;

function setWindow(width: number, height: number): void {
    const was = { width: window.innerWidth, height: window.innerHeight };
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    restoreWindow = () => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: was.width });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: was.height });
    };
}

/** Builds the scene in the document and returns the panel. */
function build(scene: Scene): HTMLElement {
    const { width, height } = scene.window;
    setWindow(width, height);
    const box = document.createElement('div');
    box.id = 'game-container';
    place(box, { left: 0, top: 0, right: width, bottom: height });
    for (const rect of scene.obstacles ?? []) {
        const piece = document.createElement('div');
        piece.setAttribute(HUD_OBSTACLE_ATTR, '');
        place(piece, rect);
        box.append(piece);
    }
    if (scene.party) {
        box.style.setProperty(HUD_PARTY_BLOCK_END_VAR, `${scene.party.end}px`);
        box.style.setProperty(HUD_PARTY_INLINE_END_VAR, `${scene.party.inlineEnd}px`);
    }
    const foot = height - 16;
    const top = foot - scene.panelHeight;
    const panel = document.createElement('section');
    panel.className = 'chat-panel';
    const head = document.createElement('div');
    head.className = 'log-head';
    const fold = document.createElement('button');
    fold.className = 'log-fold';
    place(fold, { left: PANEL.right - 60, top: top - HEAD, right: PANEL.right - 30, bottom: top + HEAD });
    head.append(fold);
    panel.append(head);
    place(panel, { ...PANEL, top, bottom: foot });
    box.append(panel);
    document.body.append(box);
    return panel;
}

afterEach(() => {
    document.body.replaceChildren();
    restoreWindow?.();
    restoreWindow = null;
    vi.restoreAllMocks();
});

/** The dungeon HUD's other pieces at 1920x1080: none of them in the log's column. */
const FLOOR_HUD: readonly NoticeRect[] = [
    { left: 1640, top: 16, right: 1904, bottom: 280 }, // the minimap
    { left: 600, top: 900, right: 1500, bottom: 1064 }, // the bar
    { left: 520, top: 16, right: 900, bottom: 80 }, // HP / Belly and the floor pill
];

describe('composerHeight on a desktop', () => {
    it('an empty town: the whole column up to the box\'s top, less the gap and the head', () => {
        const panel = build({
            window: { width: 1920, height: 1080 },
            panelHeight: 240,
            obstacles: [{ left: 1700, top: 16, right: 1904, bottom: 80 }], // the hub clock, top-right
        });
        const got = measureComposerHeight(panel, { restingHeight: 240, shift: 0, limit: baseLimit(1080), margin: GAP });
        expect(got).toEqual({ maxHeight: 1064 - GAP - HEAD, grows: 'up', drop: 0 });
        expect(got!.maxHeight).toBeGreaterThan(baseLimit(1080));
    });

    it('a floor with one member: up to the party column\'s natural foot, never onto its card', () => {
        const panel = build({
            window: { width: 1920, height: 1080 },
            panelHeight: 432,
            obstacles: [...FLOOR_HUD, { left: 16, top: 120, right: 400, bottom: 300 }],
            party: { end: 300, inlineEnd: 420 },
        });
        const got = measureComposerHeight(panel, { restingHeight: 432, shift: 0, limit: baseLimit(1080), margin: GAP });
        expect(got).toEqual({ maxHeight: 1064 - 300 - GAP - HEAD, grows: 'up', drop: 0 });
        // The head rides the gap above the column's foot, no nearer.
        expect(1064 - got!.maxHeight - HEAD).toBe(300 + GAP);
    });

    it('a floor with four: the old limit, which squeezes the cards as it always has', () => {
        // The column runs down past the resting log's top (824); its own box
        // is capped short of it (808), its natural foot is 900.
        const panel = build({
            window: { width: 1920, height: 1080 },
            panelHeight: 240,
            obstacles: [...FLOOR_HUD, { left: 16, top: 120, right: 400, bottom: 808 }],
            party: { end: 900, inlineEnd: 420 },
        });
        const got = measureComposerHeight(panel, { restingHeight: 240, shift: 0, limit: baseLimit(1080), margin: GAP });
        expect(got).toEqual({ maxHeight: baseLimit(1080), grows: 'down', drop: 0 });
    });

    it('counts the party column at its natural foot, not where its cap squeezed it', () => {
        // Two members whose column the resting log squeezed to 500: the
        // composer stops at the published 700, not at the capped box.
        const panel = build({
            window: { width: 1920, height: 1080 },
            panelHeight: 300,
            obstacles: [...FLOOR_HUD, { left: 16, top: 120, right: 400, bottom: 500 }],
            party: { end: 700, inlineEnd: 420 },
        });
        const got = measureComposerHeight(panel, { restingHeight: 300, shift: 0, limit: 0, margin: GAP });
        expect(got?.maxHeight).toBe(1064 - 700 - GAP - HEAD);
    });

    it('a short window: the free column beats 48dvh in town, and on a floor up to the party', () => {
        const town = build({ window: { width: 1280, height: 600 }, panelHeight: 200 });
        expect(measureComposerHeight(town, { restingHeight: 200, shift: 0, limit: baseLimit(600), margin: GAP })).toEqual({
            maxHeight: 584 - GAP - HEAD,
            grows: 'up',
            drop: 0,
        });
        document.body.replaceChildren();
        const floor = build({
            window: { width: 1280, height: 600 },
            panelHeight: 240,
            obstacles: [{ left: 16, top: 80, right: 300, bottom: 220 }],
            party: { end: 220, inlineEnd: 320 },
        });
        expect(measureComposerHeight(floor, { restingHeight: 240, shift: 0, limit: baseLimit(600), margin: GAP })).toEqual({
            maxHeight: 584 - 220 - GAP - HEAD,
            grows: 'up',
            drop: 0,
        });
    });

    it('the keyboard open: its whole-height limit still stands when it is the larger', () => {
        const town = build({ window: { width: 1920, height: 1080 }, panelHeight: 240 });
        expect(measureComposerHeight(town, { restingHeight: 240, shift: 0, limit: keyboardLimit(1080), margin: GAP })?.maxHeight).toBe(
            keyboardLimit(1080),
        );
        document.body.replaceChildren();
        const floor = build({
            window: { width: 1920, height: 1080 },
            panelHeight: 240,
            obstacles: [...FLOOR_HUD, { left: 16, top: 120, right: 400, bottom: 808 }],
            party: { end: 900, inlineEnd: 420 },
        });
        expect(measureComposerHeight(floor, { restingHeight: 240, shift: 0, limit: keyboardLimit(1080), margin: GAP })).toEqual({
            maxHeight: keyboardLimit(1080),
            grows: 'down',
            drop: 0,
        });
    });

    it('reads the foot where the panel rests, not where a drop moved it', () => {
        const panel = build({ window: { width: 1920, height: 1080 }, panelHeight: 240 });
        place(panel, { ...PANEL, top: 1064 - 240 + 30, bottom: 1064 + 30 });
        place(panel.querySelector('.log-fold')!, { left: 500, top: 1064 - 240 + 30 - HEAD, right: 530, bottom: 1064 - 240 + 30 + HEAD });
        expect(measureComposerHeight(panel, { restingHeight: 240, shift: 30, limit: 0, margin: GAP })?.maxHeight).toBe(1064 - GAP - HEAD);
    });
});

describe('composerHeight, the rule alone', () => {
    const bounds = { left: 0, top: 0, right: 1920, bottom: 1080 };

    it('grows down from its top when the room above is smaller than the resting height', () => {
        // A panel resting mid-screen whose head would reach a HUD piece just
        // above it: 186px of room up there, under its 200, and 864px below
        // its top, which beats the limit, so the foot drops by what keeps
        // the resting top.
        const got = composerHeight({
            left: 16,
            right: 560,
            foot: 400,
            restingHeight: 200,
            headroom: 14,
            limit: 300,
            obstacles: [{ left: 0, top: 100, right: 600, bottom: 200 - GAP }],
            bounds,
            margin: GAP,
        });
        expect(got).toEqual({ maxHeight: 1080 - GAP - 200, grows: 'down', drop: 1080 - GAP - 200 - 200 });
    });

    it('grows down by nothing when a HUD piece crosses its resting top: the limit stands', () => {
        const got = composerHeight({
            left: 16,
            right: 560,
            foot: 400,
            restingHeight: 200,
            headroom: 14,
            limit: 300,
            obstacles: [{ left: 0, top: 100, right: 600, bottom: 260 }],
            bounds,
            margin: GAP,
        });
        expect(got).toEqual({ maxHeight: 300, grows: 'down', drop: 0 });
    });

    it('keeps the limit where it is the larger, either way', () => {
        const base = { left: 16, right: 560, foot: 1064, restingHeight: 240, headroom: HEAD, bounds, margin: GAP, obstacles: [] };
        expect(composerHeight({ ...base, limit: 2000 })).toEqual({ maxHeight: 2000, grows: 'up', drop: 0 });
    });

    it('ignores what stands outside its columns', () => {
        const got = composerHeight({
            left: 16,
            right: 560,
            foot: 1064,
            restingHeight: 240,
            headroom: 0,
            limit: 0,
            obstacles: [{ left: 561, top: 0, right: 900, bottom: 1000 }],
            bounds,
            margin: 0,
        });
        expect(got.maxHeight).toBe(1064);
    });
});

describe('ComposerHeightSizer', () => {
    /** Frames requested and not yet run: `flush()` runs them, as the next frame would. */
    let frames: FrameRequestCallback[] = [];
    const flush = () => {
        const due = frames;
        frames = [];
        for (const callback of due) callback(0);
    };

    function sizer(panel: HTMLElement) {
        frames = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
            const style = real(element, pseudo);
            if (element !== panel) return style;
            // The stylesheet's limit, 48dvh at 1080, under any inline value of ours.
            return new Proxy(style, {
                get: (target, key) => (key === 'maxHeight' ? (panel.style.maxHeight ? panel.style.maxHeight : '518.4px') : Reflect.get(target, key)),
            });
        });
        return new ComposerHeightSizer(GAP);
    }

    it('writes the composer\'s max-height while composing and takes it off at rest', () => {
        const panel = build({ window: { width: 1920, height: 1080 }, panelHeight: 240 });
        const sizes = sizer(panel);
        sizes.track(panel, 'resting');
        flush();
        expect(panel.style.maxHeight).toBe('');
        sizes.track(panel, 'composing');
        flush();
        expect(panel.style.maxHeight).toBe(`${1064 - GAP - HEAD}px`);
        sizes.track(panel, 'resting');
        flush();
        expect(panel.style.maxHeight).toBe('');
        sizes.destroy();
    });

    it('over pieces the player moved, takes the room there is and not the limit (doc 116)', () => {
        // Face stands 300 over the panel's foot, in its columns.
        const face = { left: 300, top: 700, right: 480, bottom: 764 };
        const panel = build({ window: { width: 1920, height: 1080 }, panelHeight: 240, obstacles: [face] });
        const sizes = sizer(panel);
        sizes.track(panel, 'resting');
        flush();
        sizes.track(panel, 'composing');
        flush();
        expect(panel.style.maxHeight, 'in its dock').toBe('518px');
        sizes.track(panel, 'composing', true);
        flush();
        expect(panel.style.maxHeight).toBe(`${1064 - face.bottom - GAP - HEAD}px`);
        // With no room over its foot it grows by nothing.
        place(panel.parentElement!.firstElementChild!, { ...face, bottom: 900 });
        window.dispatchEvent(new Event('resize'));
        flush();
        expect(panel.style.maxHeight).toBe(`${1064 - 900 - GAP - HEAD}px`);
        sizes.destroy();
    });

    it('leaves a touch layout alone', () => {
        const panel = build({ window: { width: 1920, height: 1080 }, panelHeight: 240 });
        const sizes = sizer(panel);
        sizes.track(panel, 'composing');
        flush();
        expect(panel.style.maxHeight).not.toBe('');
        sizes.track(panel, 'off');
        flush();
        expect(panel.style.maxHeight).toBe('');
        expect(panel.style.translate).toBe('');
        sizes.destroy();
    });

    it('re-measures on a window resize', () => {
        const panel = build({ window: { width: 1920, height: 1080 }, panelHeight: 240 });
        const sizes = sizer(panel);
        sizes.track(panel, 'resting');
        flush();
        sizes.track(panel, 'composing');
        flush();
        // A taller window: the box and the panel move with it.
        setWindow(1920, 1200);
        place(panel.parentElement!, { left: 0, top: 0, right: 1920, bottom: 1200 });
        place(panel, { ...PANEL, top: 1184 - 240, bottom: 1184 });
        place(panel.querySelector('.log-fold')!, { left: 500, top: 1184 - 240 - HEAD, right: 530, bottom: 1184 - 240 + HEAD });
        window.dispatchEvent(new Event('resize'));
        flush();
        expect(panel.style.maxHeight).toBe(`${1184 - GAP - HEAD}px`);
        sizes.destroy();
    });
});
