import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    RustleTracker,
    ambientFrame,
    ambientPhaseMs,
    ambientRowDepth,
    cyclePalette,
    idleFrameMs,
    maskKeeps,
    paletteStep,
    parseAmbientAnim,
} from './ambient-anims';
import type { AmbientAnimDef } from './ambient-anims';

/**
 * Ambient animation over a painting (owner 2026-10-22): water, flowers and
 * bushes move; a bush rustles when somebody walks into it; under reduced
 * motion everything is frame 0, which is the painting itself.
 */

const BOUNDS = { width: 944, height: 704 };
const tuning = BALANCE.ambientAnims;

const flowers: AmbientAnimDef = { id: 'flowers-00', kind: 'flowers', rect: { x: 569, y: 412, w: 32, h: 20 }, sheet: 's.png', frames: 4, frameMs: 320 };
const bush: AmbientAnimDef = { id: 'hedge-02', kind: 'bush', rect: { x: 223, y: 337, w: 51, h: 23 }, sheet: 'h.png', frames: 4, frameMs: 280 };

describe('reading a row', () => {
    it('a good row, whole', () => {
        const problems: string[] = [];
        const row = parseAmbientAnim(
            { id: 'w', kind: 'water', rect: [1, 2, 3, 4], sheet: 'w.png', frames: 1, frameMs: 100, mask: 'm.png', palette: { colours: ['#000001', 2], stepMs: 90 } },
            'anims[0]', BOUNDS, problems,
        );
        expect(problems).toEqual([]);
        expect(row).toEqual({
            id: 'w', kind: 'water', rect: { x: 1, y: 2, w: 3, h: 4 }, sheet: 'w.png', frames: 1, frameMs: 100,
            mask: 'm.png', palette: { colours: [1, 2], stepMs: 90 },
        });
    });

    it.each([
        ['no id', { kind: 'water' }],
        ['an unknown kind', { id: 'x', kind: 'lava' }],
        ['a fractional rect', { id: 'x', kind: 'water', rect: [0.5, 0, 4, 4] }],
        ['a rect off the painting', { id: 'x', kind: 'water', rect: [940, 0, 8, 4] }],
        ['no sheet', { id: 'x', kind: 'water', rect: [0, 0, 4, 4] }],
        ['zero frames', { id: 'x', kind: 'water', rect: [0, 0, 4, 4], sheet: 's', frames: 0, frameMs: 10 }],
    ])('%s: dropped, with the reason', (_name, raw) => {
        const problems: string[] = [];
        expect(parseAmbientAnim(raw, 'anims[3]', BOUNDS, problems)).toBeNull();
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('anims[3]');
    });

    it('a one-frame row\'s broken palette is reported and the row kept still', () => {
        const problems: string[] = [];
        const row = parseAmbientAnim({ id: 'x', kind: 'water', rect: [0, 0, 4, 4], sheet: 's', frames: 1, frameMs: 10, palette: { colours: ['#fff'] } }, 'a', BOUNDS, problems);
        expect(row?.palette).toBeUndefined();
        expect(problems).toHaveLength(1);
    });
});

describe('the clock', () => {
    it('frames advance at frameMs, from a phase seeded by the row id', () => {
        const phase = ambientPhaseMs(flowers.id, flowers.frameMs * flowers.frames);
        const seen = Array.from({ length: 8 }, (_, i) => ambientFrame(flowers, i * flowers.frameMs - phase + 1, false));
        expect(seen).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    });

    it('neighbouring beds do not move in step, and every player sees the same bed in the same frame', () => {
        const phases = new Set(Array.from({ length: 10 }, (_, i) => ambientPhaseMs(`flowers-${i}`, 1280)));
        expect(phases.size).toBeGreaterThan(5);
        expect(ambientFrame(flowers, 12_345, false)).toBe(ambientFrame({ ...flowers }, 12_345, false));
    });

    it('a bush sways slower than it rustles', () => {
        expect(idleFrameMs(bush)).toBe(bush.frameMs * tuning.bushIdleSlowdown);
        expect(idleFrameMs(flowers)).toBe(flowers.frameMs);
    });

    it('a rustle plays at the authored pace for rustleCycles loops, then the sway resumes', () => {
        const start = 50_000;
        const during = Array.from({ length: bush.frames * tuning.rustleCycles }, (_, i) => ambientFrame(bush, start + i * bush.frameMs, false, start));
        expect(during).toEqual(Array.from({ length: during.length }, (_, i) => i % bush.frames));
        const after = start + bush.frames * tuning.rustleCycles * bush.frameMs;
        expect(ambientFrame(bush, after, false, start)).toBe(ambientFrame(bush, after, false));
    });

    it('reduced motion: frame 0, the painting, whatever the clock or a rustle says', () => {
        for (const t of [0, 999, 123_456]) {
            expect(ambientFrame(flowers, t, true)).toBe(0);
            expect(ambientFrame(bush, t, true, t)).toBe(0);
        }
        expect(paletteStep({ colours: [1, 2, 3], stepMs: 100 }, 250, true)).toBe(0);
    });

    it('a palette steps once per stepMs and wraps', () => {
        const palette = { colours: [1, 2, 3], stepMs: 100 };
        expect([0, 99, 100, 250, 300].map(t => paletteStep(palette, t, false))).toEqual([0, 0, 1, 2, 0]);
    });
});

describe('the rustle', () => {
    const tracker = () => new RustleTracker([bush]);
    // The leader's feet box at the hedge's top edge, stopped by its collider.
    const atTop = { id: 'leader', x: 248, y: 337 - 6, halfW: 6, halfH: 6 };

    it('a feet box stopped AT the hedge (it is a collider) still brushes it', () => {
        expect(tracker().update([atTop], 0)).toEqual(['hedge-02']);
    });

    it('a point needs to be inside the brush margin', () => {
        const t = tracker();
        expect(t.update([{ id: 'p', x: 248, y: 337 - tuning.rustleBrushPx - 1 }], 0)).toEqual([]);
        expect(t.update([{ id: 'p', x: 248, y: 337 - tuning.rustleBrushPx }], 16)).toEqual(['hedge-02']);
    });

    it('fires on entering, not on standing in it', () => {
        const t = tracker();
        expect(t.update([atTop], 0)).toEqual(['hedge-02']);
        expect(t.update([atTop], 5000)).toEqual([]);
    });

    it('a peer walking in rustles it too, and the cooldown holds a second entry back', () => {
        const t = tracker();
        expect(t.update([atTop], 0)).toEqual(['hedge-02']);
        const peer = { id: 'peer-1', x: 260, y: 350 };
        expect(t.update([atTop, peer], tuning.rustleCooldownMs - 1)).toEqual([]);
        // Out and back in after the cooldown: rustles again.
        expect(t.update([], tuning.rustleCooldownMs)).toEqual([]);
        expect(t.update([peer], tuning.rustleCooldownMs + 10)).toEqual(['hedge-02']);
    });
});

describe('baking', () => {
    it('a palette step recolours only the cycle\'s colours, alpha untouched', () => {
        const pixels = new Uint8ClampedArray([0x00, 0x00, 0x01, 200, 9, 9, 9, 255]);
        cyclePalette(pixels, { colours: [0x000001, 0x000002], stepMs: 10 }, 1);
        expect([...pixels]).toEqual([0, 0, 2, 200, 9, 9, 9, 255]);
    });

    it('a mask is binary: any grey keeps, black or transparent hides', () => {
        // A greyscale mask decodes opaque, its grey in RGB (r4 water: 64/128/192 are speeds).
        const mask = [64, 64, 64, 255, 0, 0, 0, 255, 192, 192, 192, 0, 255, 255, 255, 255];
        expect([3, 7, 11, 15].map(i => maskKeeps(mask, i))).toEqual([true, false, false, true]);
    });

    it('every row its own depth: water under the rest, trees in the band above', () => {
        const depths = { ground: 2, above: 9 };
        const rows: Pick<AmbientAnimDef, 'kind'>[] = [{ kind: 'flowers' }, { kind: 'water' }, { kind: 'bush' }, { kind: 'tree' }];
        const got = rows.map((row, i) => ambientRowDepth(row, i, depths));
        expect(new Set(got).size).toBe(rows.length);
        expect(got[1]).toBeLessThan(got[0]);
        expect(got[1]).toBeLessThan(got[2]);
        expect(Math.floor(got[3])).toBe(9);
        expect(got.slice(0, 3).every(depth => Math.floor(depth) === 2)).toBe(true);
    });
});
