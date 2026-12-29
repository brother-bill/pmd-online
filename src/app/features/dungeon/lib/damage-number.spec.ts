import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { screenTextSize } from '../../../shared/lib/canvas-text/screen-text-size';
import { DAMAGE_NUMBER, damageNumberAlpha, damageNumberPop, floatDamageNumber } from './damage-number';

/**
 * The floating damage number's look and float (owner 2026-10-30: "bigger
 * floating over pokemon who get hit"; 2026-11-01: "a little smaller in the
 * dungeon, and in colosseum. just not as hard to see as before"). The label
 * itself is a readable world text (`screen-text-size.spec.ts` holds that
 * rule); this pins the number's own floor, the size it DRAWS at on the
 * screens players have (the raster snaps a glyph box to whole 16 device px,
 * so the constants alone say little), and the pop / hold / fade it plays.
 */

/** The glyph box the number draws at, in CSS px, on a screen at `zoom`. */
function drawnCssPx(screen: { css: number; dpr: number }, zoom: number, textScale = 1): number {
    const size = screenTextSize({
        requestedWorldPx: DAMAGE_NUMBER.fontPx,
        cssPxPerWorldPx: zoom * screen.css,
        textScale,
        minCssPx: DAMAGE_NUMBER.minCssPx,
        devicePxPerWorldPx: zoom * screen.css * screen.dpr,
    });
    return size.cssPx!;
}

/** CSS px per game px is the window's height over the 1080 game px it shows (`gameWidthForViewport`). */
const DESKTOP_1080P = { css: 1, dpr: 1 };
const DESKTOP_720P = { css: 720 / 1080, dpr: 1 };
const DESKTOP_1440P = { css: 1440 / 1080, dpr: 1 };
const LAPTOP_DPR2 = { css: 900 / 1080, dpr: 2 };
/** An iPhone 13 Pro held sideways: 390 CSS px tall, 2338 game px wide upright. */
const PHONE_LANDSCAPE = { css: 390 / 1080, dpr: 3 };
const PHONE_PORTRAIT = { css: 390 / 2338, dpr: 3 };

/** What the 2026-10-30 sizes (11 world px, a 24 CSS px floor) drew, for the step down to be against. */
const BIGGER_1080P_DUNGEON = 48;
const BIGGER_1080P_COLOSSEUM = 32;
/** What the pre-2026-10-30 sizes (7 world px, the 14 CSS px floor) drew: "hard to see". */
const OLD_SMALLEST = 16;

describe('the damage number', () => {
    it('keeps a legibility floor above every other canvas label, under the 2026-10-30 one', () => {
        expect(DAMAGE_NUMBER.minCssPx).toBeGreaterThan(BALANCE.canvasTextMinCssPx);
        expect(DAMAGE_NUMBER.minCssPx).toBeLessThan(24);
    });

    it('draws a step under the 2026-10-30 size over a dungeon floor, never down at the old one', () => {
        const base = BALANCE.dungeonZoom.base;
        expect(drawnCssPx(DESKTOP_1080P, base)).toBe(32);
        expect(drawnCssPx(DESKTOP_1080P, base)).toBeLessThan(BIGGER_1080P_DUNGEON);
        expect(drawnCssPx(DESKTOP_720P, base)).toBe(32);
        expect(drawnCssPx(DESKTOP_1440P, base)).toBe(48);
        expect(drawnCssPx(LAPTOP_DPR2, base)).toBe(32);
        // Wheeled all the way out (Farsight Specs), the floor holds it.
        expect(drawnCssPx(DESKTOP_1080P, BALANCE.dungeonZoom.min)).toBe(32);
        for (const screen of [DESKTOP_1080P, DESKTOP_720P, DESKTOP_1440P, LAPTOP_DPR2]) {
            expect(drawnCssPx(screen, base)).toBeGreaterThan(OLD_SMALLEST);
            expect(drawnCssPx(screen, BALANCE.dungeonZoom.min)).toBeGreaterThan(OLD_SMALLEST);
        }
    });

    it('holds the Colosseum at its 2026-10-30 size on a desktop, whose next step down is the old 16', () => {
        for (const zoom of BALANCE.colosseumPresenter.zoomSteps) {
            expect(drawnCssPx(DESKTOP_1080P, zoom)).toBe(BIGGER_1080P_COLOSSEUM);
            expect(drawnCssPx(DESKTOP_720P, zoom)).toBe(BIGGER_1080P_COLOSSEUM);
            expect(drawnCssPx(LAPTOP_DPR2, zoom)).toBeCloseTo(24);
            expect(drawnCssPx(DESKTOP_1440P, zoom)).toBeLessThanOrEqual(32);
            expect(drawnCssPx(DESKTOP_1440P, zoom)).toBeGreaterThan(OLD_SMALLEST);
        }
    });

    it('on a phone draws the floor itself: between the old 16 and the 2026-10-30 27', () => {
        for (const screen of [PHONE_LANDSCAPE, PHONE_PORTRAIT]) {
            for (const zoom of [BALANCE.dungeonZoom.base, BALANCE.dungeonZoom.min, ...BALANCE.colosseumPresenter.zoomSteps]) {
                const px = drawnCssPx(screen, zoom);
                expect(px).toBeGreaterThanOrEqual(DAMAGE_NUMBER.minCssPx);
                expect(px).toBeGreaterThan(OLD_SMALLEST);
                expect(px).toBeLessThan(24);
            }
        }
    });

    it('grows with the player\'s text size', () => {
        const base = BALANCE.dungeonZoom.base;
        expect(drawnCssPx(DESKTOP_1080P, base, 1.5)).toBeGreaterThan(drawnCssPx(DESKTOP_1080P, base));
        expect(drawnCssPx(PHONE_PORTRAIT, 1, 1.5)).toBeGreaterThanOrEqual(DAMAGE_NUMBER.minCssPx * 1.5);
    });

    it('pops in small, overshoots, and settles at full size', () => {
        expect(damageNumberPop(0)).toBe(DAMAGE_NUMBER.popFrom);
        const peakAt = DAMAGE_NUMBER.popMs * 0.6;
        expect(damageNumberPop(peakAt)).toBeCloseTo(DAMAGE_NUMBER.popPeak);
        expect(damageNumberPop(peakAt / 2)).toBeGreaterThan(DAMAGE_NUMBER.popFrom);
        expect(damageNumberPop(peakAt / 2)).toBeLessThan(DAMAGE_NUMBER.popPeak);
        expect(damageNumberPop((peakAt + DAMAGE_NUMBER.popMs) / 2)).toBeGreaterThan(1);
        expect(damageNumberPop(DAMAGE_NUMBER.popMs)).toBe(1);
        expect(damageNumberPop(DAMAGE_NUMBER.durationMs)).toBe(1);
    });

    it('stays fully opaque through its hold, then fades out', () => {
        expect(damageNumberAlpha(0)).toBe(1);
        expect(damageNumberAlpha(DAMAGE_NUMBER.holdShare)).toBe(1);
        const mid = (DAMAGE_NUMBER.holdShare + 1) / 2;
        expect(damageNumberAlpha(mid)).toBeCloseTo(0.5);
        expect(damageNumberAlpha(1)).toBe(0);
    });

    /** A label double and a tween manager that runs one config by hand. */
    function harness() {
        const label = {
            y: 0,
            alpha: 1,
            setAlpha(a: number) {
                label.alpha = a;
                return label;
            },
        };
        let tween: { onUpdate: () => void; onComplete: () => void; targets: { progress: number } } | null = null;
        const scene = {
            tweens: {
                add: (config: typeof tween) => {
                    tween = config;
                    return {};
                },
            },
        };
        const at = (progress: number) => {
            tween!.targets.progress = progress;
            tween!.onUpdate();
        };
        return { label, scene: scene as unknown as Phaser.Scene, at, end: () => tween!.onComplete() };
    }

    it('rises from its base, stacked clear of the numbers already there, and reports when done', () => {
        const { label, scene, at, end } = harness();
        let done = false;
        floatDamageNumber(scene, label as unknown as Phaser.GameObjects.Text, 100, 2, () => (done = true));
        const base = 100 - 2 * DAMAGE_NUMBER.stackPx;
        expect(label.y).toBe(base);
        expect(label.alpha).toBe(1);
        at(0.5);
        expect(label.y).toBeLessThan(base);
        expect(label.alpha).toBe(1);
        at(1);
        expect(label.y).toBe(base - DAMAGE_NUMBER.risePx);
        expect(label.alpha).toBe(0);
        end();
        expect(done).toBe(true);
    });

    it('stands upright over the body it is about while the view is turned, and goes back with it', () => {
        const { label, scene, at } = harness();
        const turnable = Object.assign(label, {
            x: 50, rotation: 0,
            setPosition: (x: number, y: number) => Object.assign(label, { x, y }),
            setRotation: (rotation: number) => Object.assign(label, { rotation }),
        });
        let rotation = -Math.PI;
        const stand = { pivot: { x: 50, y: 114 }, rotation: () => rotation };
        floatDamageNumber(scene, turnable as unknown as Phaser.GameObjects.Text, 100, 0, () => {}, { stand });
        // 14 over the pivot on the screen is 14 under it on the board.
        expect(turnable.y).toBeCloseTo(128, 6);
        expect(turnable.rotation).toBe(-Math.PI);
        at(1);
        expect(turnable.y).toBeCloseTo(128 + DAMAGE_NUMBER.risePx, 6);
        rotation = 0;
        at(0);
        expect(turnable).toMatchObject({ x: 50, y: 100, rotation: 0 });
    });

    it('floats the usual time, and a quick hit\'s number a shorter one', () => {
        const { label, scene } = harness();
        const add = vi.spyOn(scene.tweens, 'add');
        const float = (pace?: number) =>
            floatDamageNumber(scene, label as unknown as Phaser.GameObjects.Text, 100, 0, () => {}, { pace });
        float();
        float(2);
        expect(add.mock.calls.map(([config]) => (config as { duration: number }).duration))
            .toEqual([DAMAGE_NUMBER.durationMs, DAMAGE_NUMBER.durationMs / 2]);
    });

    it('under reduced motion, holds still and only fades', () => {
        const { label, scene, at } = harness();
        floatDamageNumber(scene, label as unknown as Phaser.GameObjects.Text, 100, 0, () => {}, { reducedMotion: true });
        for (const p of [0, 0.3, 0.8, 1]) {
            at(p);
            expect(label.y).toBe(100);
        }
        expect(label.alpha).toBe(0);
    });
});
