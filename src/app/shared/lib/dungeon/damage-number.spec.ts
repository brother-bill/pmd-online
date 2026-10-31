import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { DAMAGE_NUMBER, damageNumberAlpha, damageNumberPop, floatDamageNumber } from './damage-number';

/**
 * The floating damage number's look and float (owner 2026-10-30: "bigger
 * floating over pokemon who get hit"). The label itself is a readable world
 * text (`screen-text-size.spec.ts` holds that rule); this pins the number's
 * own floor and the pop / hold / fade it plays.
 */

describe('the damage number', () => {
    it('keeps a legibility floor well over every other canvas label', () => {
        expect(DAMAGE_NUMBER.minCssPx).toBeGreaterThanOrEqual(1.5 * BALANCE.canvasTextMinCssPx);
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
