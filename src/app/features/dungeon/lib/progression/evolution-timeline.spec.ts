import { BALANCE } from '../../../../shared/config/balance.config';
import { evolutionPulseSwaps, evolutionSceneMs, evolutionTimeline } from './evolution-timeline';

describe('evolutionTimeline', () => {
    it('runs intro, glow, pulse, burst and reveal in order, and is about five seconds (owner 2026-11-06)', () => {
        const cues = evolutionTimeline(false);
        expect(cues.map(c => c.phase)).toEqual(['intro', 'glow', 'pulse', 'burst', 'reveal', 'done']);
        expect(cues.map(c => c.atMs)).toEqual([0, 700, 1400, 4000, 4500, 5000]);
        expect(evolutionSceneMs(false)).toBeGreaterThanOrEqual(4500);
        expect(evolutionSceneMs(false)).toBeLessThanOrEqual(5500);
    });

    it('is one hold and one cross-fade under reduced motion: no glow, pulse, burst or reveal', () => {
        const cues = evolutionTimeline(true);
        expect(cues.map(c => c.phase)).toEqual(['intro', 'fade', 'done']);
        expect(evolutionSceneMs(true)).toBe(BALANCE.evolutionScene.reducedHoldMs + BALANCE.evolutionScene.reducedFadeMs);
        expect(evolutionSceneMs(true)).toBeLessThan(evolutionSceneMs(false) / 2);
    });
});

describe('evolutionPulseSwaps', () => {
    const swaps = evolutionPulseSwaps();
    const gaps = swaps.map((at, i) => at - (swaps[i - 1] ?? 0));

    it('swaps faster and faster, from the first gap down to the floor', () => {
        expect(gaps[0]).toBe(BALANCE.evolutionScene.pulseFirstSwapMs);
        for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1] + 1);
        expect(gaps[gaps.length - 1]).toBeLessThan(gaps[0] / 3);
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(BALANCE.evolutionScene.pulseLastSwapMs - 1);
    });

    it('fills the pulse and ends inside it, where the burst takes over', () => {
        expect(swaps.length).toBeGreaterThanOrEqual(8);
        expect(swaps[swaps.length - 1]).toBeLessThan(BALANCE.evolutionScene.pulseMs);
        expect(BALANCE.evolutionScene.pulseMs - swaps[swaps.length - 1]).toBeLessThanOrEqual(
            BALANCE.evolutionScene.pulseLastSwapMs * 2,
        );
    });

    it('stays finite on a degenerate timing', () => {
        const timing = { ...BALANCE.evolutionScene, pulseMs: 300, pulseFirstSwapMs: 100, pulseLastSwapMs: 100 };
        expect(evolutionPulseSwaps(timing)).toEqual([100, 200]);
    });
});
