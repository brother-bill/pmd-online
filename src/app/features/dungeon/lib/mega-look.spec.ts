// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { ENTITY_SHADOW_TINT } from '../../../shared/config/entity-shadow.config';
import { SPARKLE_GOLD } from '../../../shared/lib/cutscene-stage/cutscene-director';
import {
    MEGA_CYAN,
    MEGA_VIOLET,
    MegaGlows,
    megaBurstDuration,
    megaBurstFrame,
    megaBurstRays,
    megaGlowAlpha,
    megaGlowDepth,
    megaGlowLayers,
    megaLookCenter,
    playMegaBurst,
} from './mega-look';

/** A `Graphics` that records what it was asked to do. */
function fakeGraphics() {
    const g = {
        active: true,
        calls: [] as string[],
        x: 0, y: 0, scale: 1, depth: 0, visible: true, alpha: 1,
        fillStyle: vi.fn(() => g), fillEllipse: vi.fn(() => g), lineStyle: vi.fn(() => g),
        strokeEllipse: vi.fn(() => g), strokeCircle: vi.fn(() => g), lineBetween: vi.fn(() => g), clear: vi.fn(() => g),
        setPosition: vi.fn((x: number, y: number) => ((g.x = x), (g.y = y), g)),
        setScale: vi.fn((s: number) => ((g.scale = s), g)),
        setDepth: vi.fn((d: number) => ((g.depth = d), g)),
        setVisible: vi.fn((v: boolean) => ((g.visible = v), g)),
        setAlpha: vi.fn((a: number) => ((g.alpha = a), g)),
        destroy: vi.fn(() => void (g.active = false)),
    };
    return g;
}

function fakeScene() {
    const made: ReturnType<typeof fakeGraphics>[] = [];
    const counters: { onUpdate: (t: { getValue(): number }) => void; onComplete: () => void; duration: number }[] = [];
    const scene = {
        add: { graphics: () => { const g = fakeGraphics(); made.push(g); return g; } },
        sys: { isActive: () => true },
        tweens: { addCounter: (config: (typeof counters)[number]) => void counters.push(config) },
    } as unknown as Phaser.Scene;
    return { scene, made, counters };
}

/** Hue in degrees and relative luminance (WCAG) of a 0xRRGGBB color. */
function hueAndLuminance(hex: number): { hue: number; luminance: number } {
    const [r, g, b] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(v => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let hue = 0;
    if (d > 0) {
        if (max === r) hue = 60 * (((g - b) / d) % 6);
        else if (max === g) hue = 60 * ((b - r) / d + 2);
        else hue = 60 * ((r - g) / d + 4);
    }
    const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return { hue: (hue + 360) % 360, luminance: 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) };
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe('the Mega look (owner 2026-12-21: previews first)', () => {
    it('is off until the owner approves the previews', () => {
        expect(BALANCE.megaLook.enabled).toBe(false);
    });

    it('is told apart from the team shadow and the shiny sparkle by hue AND lightness', () => {
        const golds = [ENTITY_SHADOW_TINT.team, Number.parseInt(SPARKLE_GOLD.color.slice(1), 16)];
        const violet = hueAndLuminance(MEGA_VIOLET);
        for (const gold of golds.map(hueAndLuminance)) {
            expect(hueGap(violet.hue, gold.hue)).toBeGreaterThan(90);
            // At least 3:1 between the two, so it holds with no hue at all.
            const [hi, lo] = [Math.max(violet.luminance, gold.luminance), Math.min(violet.luminance, gold.luminance)];
            expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(3);
        }
        expect(hueGap(hueAndLuminance(MEGA_CYAN).hue, hueAndLuminance(ENTITY_SHADOW_TINT.team).hue)).toBeGreaterThan(90);
    });

    it('the glow breathes slowly between its bounds, and holds still under reduced motion', () => {
        const { minAlpha, maxAlpha, pulseMs } = BALANCE.megaLook.glow;
        // One rise and fall a cycle, far under three a second (WCAG 2.3.1).
        expect(pulseMs).toBeGreaterThanOrEqual(1000);
        const samples = Array.from({ length: 60 }, (_, i) => megaGlowAlpha((i * pulseMs) / 30, false));
        expect(Math.min(...samples)).toBeGreaterThanOrEqual(minAlpha - 1e-9);
        expect(Math.max(...samples)).toBeLessThanOrEqual(maxAlpha + 1e-9);
        expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.2);
        const still = new Set(Array.from({ length: 30 }, (_, i) => megaGlowAlpha(i * 97, true)));
        expect([...still]).toEqual([(minAlpha + maxAlpha) / 2]);
    });

    it('the Low and software presets draw two layers (a fill and one rim); the rest four', () => {
        expect(megaGlowLayers(true)).toHaveLength(2);
        expect(megaGlowLayers(false)).toHaveLength(4);
        for (const low of [true, false]) expect(megaGlowLayers(low).filter(l => l.width === undefined)).toHaveLength(1);
    });

    it('the glow sits round the body\'s middle, just behind it, never on the ground under its feet', () => {
        const body = { x: 100, y: 200, displayHeight: 40, depth: 10.2 };
        expect(megaLookCenter(body)).toEqual({ x: 100, y: 190 });
        expect(megaGlowDepth(body)).toBeLessThan(10.2);
        expect(megaGlowDepth(body)).toBeGreaterThan(10.19);
    });

    it('the burst flies out and fades; under reduced motion one ring fades up and out without growing', () => {
        const start = megaBurstFrame(0, false);
        const end = megaBurstFrame(megaBurstDuration(false), false);
        expect(end.ring).toBeGreaterThan(start.ring);
        expect(end.alpha).toBe(0);
        const still = Array.from({ length: 11 }, (_, i) => megaBurstFrame((i / 10) * megaBurstDuration(true), true));
        expect(new Set(still.map(f => f.ring))).toEqual(new Set([1]));
        expect(still.every(f => f.rays === 0)).toBe(true);
        expect(still[0].alpha).toBe(0);
        expect(still[5].alpha).toBe(1);
        expect(still[10].alpha).toBe(0);
        expect(megaBurstRays()).toHaveLength(8);
    });

    it('the burst draws over the body as it moves and is gone at its end; reduced motion draws no rays', async () => {
        for (const still of [false, true]) {
            const { scene, made, counters } = fakeScene();
            const body = { x: 50, y: 60, displayHeight: 40 };
            const done = playMegaBurst(scene, () => body, still);
            counters[0].onUpdate({ getValue: () => counters[0].duration / 2 });
            expect(made[0].strokeCircle).toHaveBeenCalled();
            expect(made[0].lineBetween).toHaveBeenCalledTimes(still ? 0 : 8);
            counters[0].onComplete();
            await done;
            expect(made[0].destroy).toHaveBeenCalled();
        }
    });

    it('a burst on a body that has gone draws nothing', async () => {
        const { scene, made } = fakeScene();
        await playMegaBurst(scene, () => null, false);
        expect(made).toEqual([]);
    });
});

describe('MegaGlows: one glow per body that wants one', () => {
    const body = (x: number) => ({ x, y: 100, displayHeight: 40, depth: 10.1, alpha: 0.55 });

    it('makes, moves and drops glows by key, and fades each with its body', () => {
        const { scene, made } = fakeScene();
        const glows = new MegaGlows(scene, () => false);
        glows.sync([{ key: 'leader', body: body(10) }, { key: 'peer:p1', body: body(40) }], 0, true);
        expect(glows.keys()).toEqual(['leader', 'peer:p1']);
        expect(made).toHaveLength(2);
        expect(made[1].alpha).toBeCloseTo(megaGlowAlpha(0, true) * 0.55);

        glows.sync([{ key: 'leader', body: body(20) }], 16, true);
        expect(glows.keys()).toEqual(['leader']);
        expect(made[1].destroy).toHaveBeenCalled();
        expect(made[0].x).toBe(20);
        expect(made).toHaveLength(2);
    });

    it('a glow its scene tore down, or one from before a change to or from Low, is made again', () => {
        const { scene, made } = fakeScene();
        let low = false;
        const glows = new MegaGlows(scene, () => low);
        glows.sync([{ key: 'leader', body: body(10) }], 0, false);
        made[0].active = false; // a scene shutdown
        glows.sync([{ key: 'leader', body: body(10) }], 16, false);
        expect(made).toHaveLength(2);
        low = true;
        glows.sync([{ key: 'leader', body: body(10) }], 32, false);
        expect(made).toHaveLength(3);
        expect(made[2].strokeEllipse).toHaveBeenCalledTimes(1);
        expect(made[0].strokeEllipse).toHaveBeenCalledTimes(3);
    });

    it('a hidden body hides its glow', () => {
        const { scene, made } = fakeScene();
        const glows = new MegaGlows(scene, () => false);
        glows.sync([{ key: 'leader', body: { ...body(10), visible: false } }], 0, false);
        expect(made[0].visible).toBe(false);
    });
});
