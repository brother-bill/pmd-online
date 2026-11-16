import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { StoryScript } from '../../../../shared/lib/story/story-script';
import { playOldWell } from './act2-well-cutscene';
import { playWell } from './act4-square-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { CRACKED_BELL_HANG, oldWellFootprint, oldWellLook, oldWellSheet, OLD_WELL_POINT } from './square-old-well';

/** `Well_Old.None` / `Well_Old_Gray.None`: one 42×52 frame. */
const ART = { w: 42, h: 52 } as const;

describe('the Old Well (doc 68 §3.2 item 7)', () => {
    it('is hidden until the map lists it, gray until day 7, its colour after', () => {
        expect(oldWellLook({ listed: false, remembered: false })).toBe('hidden');
        expect(oldWellLook({ listed: true, remembered: false })).toBe('gray');
        expect(oldWellLook({ listed: true, remembered: true })).toBe('remembered');
        expect(oldWellSheet('gray')).toBe('Well_Old_Gray');
        expect(oldWellSheet('remembered')).toBe('Well_Old');
    });

    it('collides at its rim, under the art', () => {
        const rim = oldWellFootprint(ART.h);
        expect(rim.y + rim.h).toBeLessThanOrEqual(OLD_WELL_POINT.y + ART.h / 2);
        expect(rim.y).toBeGreaterThan(OLD_WELL_POINT.y);
        expect(rim.x).toBeLessThan(OLD_WELL_POINT.x);
        expect(rim.x + rim.w).toBeGreaterThan(OLD_WELL_POINT.x);
        expect(rim.x).toBeGreaterThanOrEqual(OLD_WELL_POINT.x - ART.w / 2);
        expect(rim.x + rim.w).toBeLessThanOrEqual(OLD_WELL_POINT.x + ART.w / 2);
    });

    it("stands in the plaza's bottom-right corner, down and a little right of where it first stood (owner 2026-11-04)", () => {
        // It was (544,298), across the east-west road; `square-v5-reach.spec.ts` walks the roads with it standing.
        expect(OLD_WELL_POINT).toEqual({ x: 547, y: 352 });
    });

    it("hangs the cracked bell on the well's own post, inside its art", () => {
        const x = OLD_WELL_POINT.x + CRACKED_BELL_HANG.dx;
        const y = OLD_WELL_POINT.y + CRACKED_BELL_HANG.dy;
        expect(Math.abs(x - OLD_WELL_POINT.x)).toBeLessThanOrEqual(ART.w / 2);
        expect(Math.abs(y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(ART.h / 2);
    });
});

/** Just enough Phaser for `lightScene`: chainable shapes, instant tweens. */
function fakeScene(): Phaser.Scene {
    const shape = () => {
        const obj: Record<string, unknown> = { active: true, alpha: 0 };
        for (const method of ['setScrollFactor', 'setDepth', 'setAlpha', 'setY', 'setAngle', 'setPosition', 'setBlendMode', 'setOrigin']) {
            obj[method] = () => obj;
        }
        obj['destroy'] = vi.fn();
        return obj;
    };
    return {
        cameras: { main: { width: 320, height: 180, shake: vi.fn() } },
        add: { rectangle: shape, circle: shape },
        tweens: {
            add: (config: { onComplete?: () => void }) => config.onComplete?.(),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    } as unknown as Phaser.Scene;
}

function wellContext() {
    const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };
    const panTo = vi.fn(() => Promise.resolve());
    const director = new Proxy({ panTo } as Record<string, unknown>, {
        get: (target, key: string) => target[key] ?? vi.fn(() => Promise.resolve()),
    });
    const ctx = {
        scene: fakeScene(),
        director,
        script: new StoryScript({ instant: (key: string) => key } as never, { hero: speaker, partner: speaker } as never),
        speciesName: (s: string) => s,
        say: vi.fn(async () => ({})),
        reducedMotion: () => true,
        playNightTheme: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    } as unknown as Act2SquareContext;
    return { ctx, panTo };
}

describe("the well's scenes frame the well where it stands", () => {
    it('A2-5d "The old well" pans to the point it is handed', async () => {
        const { ctx, panTo } = wellContext();
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it('A4-7d, Ho-Oh at the well, pans there too', async () => {
        const { ctx, panTo } = wellContext();
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });
});
