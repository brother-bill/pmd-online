import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { WORLD_TEXT_RESIZED } from '../canvas-text/canvas-text';
import { addReadableWorldText } from '../canvas-text/screen-text-size';
import {
    READABLE_VOICE_LABEL,
    RISING_VOICES,
    riseVoices as riseVoicesWith,
    risingVoiceSlots,
    risingVoiceStart,
    risingVoiceText,
    type RisingVoicesOptions,
} from './rising-voices';

/**
 * The Return's voices rising out of the well (doc 71 §9, §15 item 13):
 * readable canvas text, one after another and overlapping, each after its
 * speaker's name, announced, held once risen, still under reduced motion.
 */

interface FakeLabel {
    text: string;
    x: number;
    y: number;
    alpha: number;
    visible: boolean;
    active: boolean;
    originX: number;
    displayWidth: number;
    displayHeight: number;
    setOrigin(x: number, y?: number): FakeLabel;
    setPosition(x: number, y: number): FakeLabel;
    setDepth(depth: number): FakeLabel;
    setAlpha(alpha: number): FakeLabel;
    setVisible(visible: boolean): FakeLabel;
    on(event: string, fn: () => void): FakeLabel;
    off(event: string, fn: () => void): FakeLabel;
    emit(event: string): void;
    destroy(): void;
}

const made: { args: unknown[]; label: unknown }[] = [];

/** Stands in for the readable rule's label: records what it was asked for. */
const makeLabel = ((...args: unknown[]) => {
    const [, , x, y, text] = args as [unknown, number, number, number, string];
    const listeners = new Map<string, (() => void)[]>();
    const label: FakeLabel = {
        text,
        x,
        y,
        alpha: 1,
        visible: true,
        active: true,
        originX: 0.5,
        // 4 world px a character, one 8px row: what the readable rule would draw at its floor.
        displayWidth: text.length * 4,
        displayHeight: 8,
        setOrigin: originX => ((label.originX = originX), label),
        setPosition: (px, py) => ((label.x = px), (label.y = py), label),
        setDepth: () => label,
        setAlpha: alpha => ((label.alpha = alpha), label),
        setVisible: visible => ((label.visible = visible), label),
        on: (event, fn) => (listeners.set(event, [...(listeners.get(event) ?? []), fn]), label),
        off: (event, fn) => (listeners.set(event, (listeners.get(event) ?? []).filter(entry => entry !== fn)), label),
        emit: event => {
            for (const fn of listeners.get(event) ?? []) fn();
        },
        destroy: () => void (label.active = false),
    };
    made.push({ args, label });
    return label;
}) as unknown as typeof addReadableWorldText;

/** 640 by 360 world px around the well at zoom 3: the square's camera on a 1920 by 1080 canvas. */
const VIEW = { x: 227, y: 164, width: 640, height: 360 };
const FROM = { x: 547, y: 344 };

interface TweenCall {
    targets: FakeLabel;
    x?: number;
    y?: number;
    alpha?: number;
    duration: number;
    onComplete?: () => void;
}

function fakeScene() {
    const tweens: TweenCall[] = [];
    const scene = {
        cameras: { main: { zoom: 3, worldView: VIEW } },
        tweens: {
            add: (call: TweenCall) => void tweens.push(call),
            killTweensOf: vi.fn(),
        },
    };
    return { scene: scene as unknown as Phaser.Scene, tweens };
}

const VOICES = [
    { speaker: 'Whiscash:', text: 'Ho ho. So there\'s this well, small one…' },
    { speaker: 'Kecleon:', text: 'Eighty. …The story\'s eighty. Worth it.' },
    { speaker: 'Magnemite:', text: 'BZZT. Witness statement follows. BZZT.' },
];

const riseVoices = (scene: Phaser.Scene, voices: typeof VOICES, opts: RisingVoicesOptions) => riseVoicesWith(scene, voices, { ...opts, makeLabel });

const labels = () => made.map(entry => entry.label as FakeLabel);

beforeEach(() => {
    made.length = 0;
});

describe('risingVoiceSlots: where each line rests', () => {
    it('stacks the lines in one column centered over the point when they fit, the first on top, the last just above the point', () => {
        const boxes = [{ width: 100, height: 8 }, { width: 60, height: 8 }, { width: 80, height: 8 }];
        const slots = risingVoiceSlots(FROM, VIEW, boxes);
        expect(slots.map(slot => slot.originX)).toEqual([0.5, 0.5, 0.5]);
        expect(slots.every(slot => slot.x === FROM.x)).toBe(true);
        expect(slots[0].y).toBeLessThan(slots[1].y);
        expect(slots[1].y - slots[0].y).toBe(8 + RISING_VOICES.lineGapPx);
        expect(slots[2].y + 8).toBe(FROM.y - RISING_VOICES.pointGapPx);
    });

    it('splits into two columns when one would not fit, the first half on the left and the rest on the right, apart from the point', () => {
        const boxes = Array.from({ length: 14 }, () => ({ width: 150, height: 14 }));
        const slots = risingVoiceSlots(FROM, VIEW, boxes);
        expect(slots.slice(0, 7).every(slot => slot.originX === 1 && slot.x === FROM.x - RISING_VOICES.gutterPx)).toBe(true);
        expect(slots.slice(7).every(slot => slot.originX === 0 && slot.x === FROM.x + RISING_VOICES.gutterPx)).toBe(true);
        // Both columns end on the same row above the point, and no two lines of a column overlap.
        expect(slots[6].y).toBe(slots[13].y);
        for (const column of [slots.slice(0, 7), slots.slice(7)]) {
            for (let i = 1; i < column.length; i++) expect(column[i].y - column[i - 1].y).toBeGreaterThanOrEqual(14);
            expect(column[0].y).toBeGreaterThanOrEqual(VIEW.y + RISING_VOICES.marginPx);
        }
    });

    it('keeps a line too wide for its column inside the view', () => {
        const boxes = Array.from({ length: 14 }, (_, i) => ({ width: i === 0 || i === 13 ? 400 : 100, height: 14 }));
        const slots = risingVoiceSlots(FROM, VIEW, boxes);
        expect(slots[0].x - 400).toBe(VIEW.x + RISING_VOICES.marginPx);
        expect(slots[13].x + 400).toBe(VIEW.x + VIEW.width - RISING_VOICES.marginPx);
    });

    it('starts a column taller than the room at the top of the view and closes its gaps rather than leave it', () => {
        const boxes = Array.from({ length: 14 }, () => ({ width: 100, height: 24 }));
        const slots = risingVoiceSlots(FROM, VIEW, boxes);
        expect(slots[0].y).toBe(VIEW.y + RISING_VOICES.marginPx);
        expect(slots[1].y - slots[0].y).toBeGreaterThanOrEqual(24);
    });

    it('starts each line centered on the point, its bottom edge on it', () => {
        expect(risingVoiceStart(FROM, { x: 537, y: 200, originX: 1 }, { width: 100, height: 8 })).toEqual({ x: FROM.x + 50, y: FROM.y - 8 });
        expect(risingVoiceStart(FROM, { x: 557, y: 200, originX: 0 }, { width: 100, height: 8 })).toEqual({ x: FROM.x - 50, y: FROM.y - 8 });
        expect(risingVoiceStart(FROM, { x: FROM.x, y: 200, originX: 0.5 }, { width: 100, height: 8 })).toEqual({ x: FROM.x, y: FROM.y - 8 });
    });
});

describe('riseVoices', () => {
    it('draws every line as readable world text, its speaker\'s name first', () => {
        expect(READABLE_VOICE_LABEL).toBe(addReadableWorldText);
        const { scene } = fakeScene();
        riseVoices(scene, VOICES, { from: FROM, reducedMotion: false, wait: async () => undefined });
        expect(made).toHaveLength(3);
        expect(labels().map(label => label.text)).toEqual(VOICES.map(risingVoiceText));
        expect(labels()[0].text).toBe('Whiscash: Ho ho. So there\'s this well, small one…');
        // At the scene's camera zoom and the authored size: the readable rule raises it from there.
        expect(made[0].args[1]).toBe(3);
        expect(made[0].args[5]).toBe(RISING_VOICES.textPx);
    });

    it('raises the lines one after another from the point, overlapping, the earlier ones dimming as each next one comes, and announces each as it appears', async () => {
        const { scene, tweens } = fakeScene();
        const said: string[] = [];
        const waits: number[] = [];
        let release: () => void = () => undefined;
        let gate = Promise.resolve();
        const wait = (ms: number) => {
            waits.push(ms);
            return gate;
        };
        // Hold the first stagger, to look at the scene with one line on its way up.
        gate = new Promise(resolve => (release = resolve));
        const voices = riseVoices(scene, VOICES, { from: FROM, reducedMotion: false, wait, announce: text => void said.push(text) });
        await Promise.resolve();
        const [first, second, third] = labels();
        expect(first.visible).toBe(true);
        expect(second.visible).toBe(false);
        expect(said).toEqual([VOICES.map(risingVoiceText)[0]]);
        // It starts at the point and climbs to its place, fading in.
        const climb = tweens.find(call => call.targets === first && call.y !== undefined)!;
        expect(first.y).toBe(FROM.y - first.displayHeight);
        expect(climb.y).toBeLessThan(FROM.y - RISING_VOICES.pointGapPx);
        expect(tweens.some(call => call.targets === first && call.alpha === 1)).toBe(true);
        // The next line sets out before this one is up: they overlap.
        expect(RISING_VOICES.riseMs).toBeGreaterThan(RISING_VOICES.staggerMs);
        gate = Promise.resolve();
        release();
        await voices.risen;
        expect(waits).toEqual([RISING_VOICES.staggerMs, RISING_VOICES.staggerMs, RISING_VOICES.riseMs]);
        expect(said).toEqual(VOICES.map(risingVoiceText));
        // The first stepped back for the second and for the third.
        expect(tweens.filter(call => call.targets === first && call.alpha === RISING_VOICES.dimAlpha)).toHaveLength(2);
        expect(tweens.filter(call => call.targets === second && call.alpha === RISING_VOICES.dimAlpha)).toHaveLength(1);
        expect(tweens.filter(call => call.targets === third && call.alpha === RISING_VOICES.dimAlpha)).toHaveLength(0);
    });

    it('holds every line once risen, in its place at full strength, until it is dismissed', async () => {
        const { scene, tweens } = fakeScene();
        const voices = riseVoices(scene, VOICES, { from: FROM, reducedMotion: false, wait: async () => undefined });
        await voices.risen;
        const slots = risingVoiceSlots(FROM, VIEW, labels().map(label => ({ width: label.displayWidth, height: label.displayHeight })));
        labels().forEach((label, i) => {
            expect(label.visible).toBe(true);
            expect(label.active).toBe(true);
            expect({ x: label.x, y: label.y }).toEqual({ x: slots[i].x, y: slots[i].y });
            // The last word on its alpha is a brighten back to full.
            expect(tweens.filter(call => call.targets === label && call.alpha !== undefined).at(-1)?.alpha).toBe(1);
        });
        // Nothing takes them down on its own.
        expect(tweens.some(call => call.alpha === 0)).toBe(false);
        await voices.dismiss();
        expect(tweens.filter(call => call.alpha === 0)).toHaveLength(3);
        expect(labels().every(label => !label.active)).toBe(true);
    });

    it('under reduced motion sets each line down in its place with no climb and no fades, still one after another and announced', async () => {
        const { scene, tweens } = fakeScene();
        const said: string[] = [];
        const waits: number[] = [];
        const voices = riseVoices(scene, VOICES, {
            from: FROM,
            reducedMotion: true,
            wait: async ms => void waits.push(ms),
            announce: text => void said.push(text),
        });
        await voices.risen;
        expect(tweens).toEqual([]);
        expect(waits).toEqual([RISING_VOICES.staggerMs, RISING_VOICES.staggerMs]);
        expect(said).toEqual(VOICES.map(risingVoiceText));
        const slots = risingVoiceSlots(FROM, VIEW, labels().map(label => ({ width: label.displayWidth, height: label.displayHeight })));
        labels().forEach((label, i) => expect({ x: label.x, y: label.y, alpha: label.alpha }).toEqual({ x: slots[i].x, y: slots[i].y, alpha: 1 }));
        await voices.dismiss();
        expect(labels().every(label => !label.active)).toBe(true);
    });

    it('lays the lines out again when the readable rule redraws one bigger', async () => {
        const { scene } = fakeScene();
        const voices = riseVoices(scene, VOICES, { from: FROM, reducedMotion: true, wait: async () => undefined });
        await voices.risen;
        const before = labels()[0].y;
        for (const label of labels()) label.displayHeight = 20;
        labels()[1].emit(WORLD_TEXT_RESIZED);
        expect(labels()[0].y).toBeLessThan(before);
        expect(labels()[1].y - labels()[0].y).toBeGreaterThanOrEqual(20);
        voices.destroy();
    });

    it('takes every line down on destroy after a cancelled run, and stops raising', async () => {
        const { scene } = fakeScene();
        const said: string[] = [];
        const cancelled = new Error('cancelled');
        const voices = riseVoices(scene, VOICES, {
            from: FROM,
            reducedMotion: false,
            wait: () => Promise.reject(cancelled),
            announce: text => void said.push(text),
        });
        await expect(voices.risen).rejects.toBe(cancelled);
        voices.destroy();
        voices.destroy();
        expect(labels().every(label => !label.active)).toBe(true);
        expect(said).toHaveLength(1);
    });
});
