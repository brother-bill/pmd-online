import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { ACT3_SQUARE_LINES, HOUR_BEFORE_STAGING, playHourBefore } from './act3-square-cutscenes';
import { PAINTING_FOLD, PaintingCast } from './painting-cast';

/**
 * A3-2a The Hour Before, Palkia's arrival (doc 70 §14 item 4): "Then the
 * air folds, and Palkia is there too." The title screen has no Palkia
 * animation, so Palkia comes on the fallback the doc names, a flash and a
 * wipe (`PaintingCast.enter`'s `fold`, its own behavior pinned in
 * `painting-cast.spec.ts`). This pins the scene's side: Palkia enters with
 * the fold as the opening line shows, and under Reduce motion is cut onto its
 * mark with no flash.
 *
 * Every painting texture is cached, a tween lands at once, a delayed call
 * fires at once, and the box's script is `instant`, so a line's text is its key.
 */

interface FakeObject {
    x: number;
    y: number;
    alpha: number;
    scaleX: number;
    active: boolean;
    width: number;
    height: number;
    displayHeight: number;
    fill?: number;
    [setter: string]: unknown;
}

function fakeObject(size = { width: 32, height: 32 }, fill?: number): FakeObject {
    const object: FakeObject = { x: 0, y: 0, alpha: 1, scaleX: 1, active: true, displayHeight: size.height, fill, ...size };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setVisible: chain(() => undefined),
        setOrigin: chain(() => undefined),
        setAlpha: chain(alpha => void (object.alpha = alpha)),
        setTint: chain(() => undefined),
        setScale: chain(scale => void (object.scaleX = scale)),
        setPosition: chain((x, y) => void ((object.x = x), (object.y = y))),
        setAngle: chain(() => undefined),
        setText: chain(() => undefined),
        setTintMode: chain(() => undefined),
        setBlendMode: chain(() => undefined),
        fillStyle: chain(() => undefined),
        fillCircle: chain(() => undefined),
        style: { update: () => undefined },
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

function harness(still: boolean) {
    /** The line the box is showing, as each thing happens. */
    let showing = '';
    const spawned: { species: string; sprite: FakeObject; line: string }[] = [];
    const tweens: { target: unknown; props: Record<string, unknown> }[] = [];
    const sheets: FakeObject[] = [];
    /** Palkia's sprite as each line showed (the scene's end lifts everything to alpha 0). */
    const palkiaAt = new Map<string, { x: number; y: number; alpha: number; scaleX: number }>();
    const camera = { width: 320, height: 180, zoom: 1, shake: vi.fn(), once: vi.fn(), off: vi.fn(), fadeOut: vi.fn(), fadeIn: vi.fn(), stopFollow: vi.fn(), centerOn: vi.fn() };
    const scene = {
        cameras: { main: camera },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load: { isLoading: () => false, once: vi.fn(), on: vi.fn(), off: vi.fn(), image: vi.fn(), start: vi.fn() },
        textures: { exists: () => true },
        add: {
            rectangle: vi.fn((_x: number, _y: number, _w: number, _h: number, fill: number) => {
                const sheet = fakeObject(undefined, fill);
                sheets.push(sheet);
                return sheet;
            }),
            image: vi.fn(() => fakeObject({ width: 320, height: 180 })),
            graphics: vi.fn(() => fakeObject()),
            text: vi.fn(() => fakeObject()),
        },
        tweens: {
            add: vi.fn((tween: { targets: object; duration: number; delay?: number; ease?: string; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, duration: _duration, delay: _delay, ease: _ease, onComplete, ...props } = tween;
                tweens.push({ target: targets, props });
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn((_ms: number, fn: () => void) => fn()) },
    };
    const stage = {
        ensureLoaded: vi.fn(async () => undefined),
        spawn: vi.fn(async (species: string, _at: BackdropPoint, opts: { facing?: string }) => {
            const sprite = fakeObject();
            spawned.push({ species, sprite, line: showing });
            return {
                sprite,
                shadow: fakeObject(),
                driver: { pinDepth: vi.fn(), playWalk: vi.fn() },
                face: vi.fn(),
                facing: opts.facing,
                species,
            };
        }),
        remove: vi.fn(),
        destroyAll: vi.fn(),
    };
    const ctx = {
        scene,
        stage,
        director: { wait: vi.fn(async () => undefined), emote: vi.fn(async () => undefined), panTo: vi.fn(async () => undefined) },
        script: new StoryScript({ instant: (key: string) => key }, { hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' }, partner: { species: 'Eevee', dexNo: 133, name: 'Partner' } }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                showing = line.text;
                line.onShow?.();
                // Let a cue's entrance land, as a box's read time would.
                await new Promise(resolve => setTimeout(resolve, 0));
                const palkia = spawned.find(body => body.species === 'Palkia')?.sprite;
                if (palkia) palkiaAt.set(line.text, { x: palkia.x, y: palkia.y, alpha: palkia.alpha, scaleX: palkia.scaleX });
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        npcAt: () => null,
        stationAt: () => null,
        playerSprite: { x: 500, y: 500 },
        reducedMotion: () => still,
        setPlayerVisible: vi.fn(),
        playScoreCue: vi.fn(),
        playMusic: vi.fn(),
        playSfx: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    };
    return { ctx: ctx as unknown as Act2SquareContext, spawned, tweens, sheets, palkiaAt };
}

const OPEN = ACT3_SQUARE_LINES.offer.open[0].key;

afterEach(() => {
    vi.restoreAllMocks();
});

describe('A3-2a The Hour Before: Palkia folds in (doc 70 §14 item 4)', () => {
    it('enters Palkia with the fold, as the opening line shows, over the 900ms the fade took', async () => {
        const enter = vi.spyOn(PaintingCast.prototype, 'enter');
        const h = harness(false);
        await playHourBefore(h.ctx, { wellReply: null });
        const palkia = enter.mock.calls.filter(([id]) => id === 'palkia');
        expect(palkia).toHaveLength(1);
        const [, role, inMs, opts] = palkia[0];
        expect(role).toMatchObject({ species: 'Palkia', at: HOUR_BEFORE_STAGING.palkia.at });
        expect(inMs).toBe(900);
        expect(opts).toEqual({ arrive: 'fold' });
        // Line 0 of the opening, and nobody else arrives by a fold.
        expect(h.spawned.find(body => body.species === 'Palkia')?.line).toBe(OPEN);
        for (const [id, , , rest] of enter.mock.calls) if (id !== 'palkia') expect(rest?.arrive, id).toBeUndefined();
    });

    it('flashes once, pale and under the door\'s dusk flare, and opens Palkia from its seam to full width', async () => {
        const h = harness(false);
        await playHourBefore(h.ctx, { wellReply: null });
        const flashes = h.sheets.filter(sheet => sheet.fill === PAINTING_FOLD.flashColor);
        expect(flashes).toHaveLength(1);
        const peaks = h.tweens.filter(tween => tween.target === flashes[0]).map(tween => tween.props['alpha'] as number);
        expect(Math.max(...peaks)).toBe(PAINTING_FOLD.flashPeak);
        expect(PAINTING_FOLD.flashPeak).toBeLessThan(0.45);
        const palkia = h.spawned.find(body => body.species === 'Palkia')!;
        const unfold = h.tweens.filter(tween => tween.target === palkia.sprite && 'scaleX' in tween.props);
        expect(unfold).toHaveLength(1);
        expect(unfold[0].props['scaleX']).toBe(HOUR_BEFORE_STAGING.scale);
        expect(h.palkiaAt.get(OPEN)).toMatchObject({ x: HOUR_BEFORE_STAGING.palkia.at.x, alpha: 1, scaleX: HOUR_BEFORE_STAGING.scale });
    });

    it('under Reduce motion cuts Palkia onto its mark: no flash and no wipe', async () => {
        const h = harness(true);
        await playHourBefore(h.ctx, { wellReply: null });
        const palkia = h.spawned.find(body => body.species === 'Palkia')!;
        expect(palkia.line).toBe(OPEN);
        expect(h.sheets.filter(sheet => sheet.fill === PAINTING_FOLD.flashColor)).toEqual([]);
        expect(h.tweens.filter(tween => tween.target === palkia.sprite)).toEqual([]);
        // Whole, at full width, on its mark as the line shows.
        expect(h.palkiaAt.get(OPEN)).toEqual({ x: HOUR_BEFORE_STAGING.palkia.at.x, y: HOUR_BEFORE_STAGING.palkia.at.y, alpha: 1, scaleX: HOUR_BEFORE_STAGING.scale });
    });
});
