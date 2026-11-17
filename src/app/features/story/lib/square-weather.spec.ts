import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { StorySnapshot } from './campaign';
import { ACT2_CAMPAIGN } from './campaigns/act2.campaign';
import { squareWeather, weatherOnDay } from './square-weather';

function at(today: string | null, beats: readonly string[]): StorySnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(['act1.complete', ...beats]),
        ...(today ? { clock: { today, source: 'local' as const, playedOn: {} } } : {}),
    };
}

describe('the two weathers (doc 68 §2.5 A2-3a)', () => {
    it('alternates rain and sun one game day at a time, across a month end', () => {
        expect(weatherOnDay('2026-11-30')).not.toBe(weatherOnDay('2026-12-01'));
        expect(weatherOnDay('2026-12-01')).not.toBe(weatherOnDay('2026-12-02'));
        expect(weatherOnDay('2026-11-30')).toBe(weatherOnDay('2026-12-02'));
    });

    it('runs only once Movement 3 opens, and the Clash ends it', () => {
        expect(squareWeather(ACT2_CAMPAIGN, at('2026-11-10', []))).toBeNull();
        expect(squareWeather(ACT2_CAMPAIGN, at('2026-11-10', ['act2.ho-oh']))).toBe(weatherOnDay('2026-11-10'));
        expect(squareWeather(ACT2_CAMPAIGN, at('2026-11-10', ['act2.ho-oh', 'act2.clash']))).toBeNull();
    });

    it('says nothing without a clock, or before Act 2 is active', () => {
        expect(squareWeather(ACT2_CAMPAIGN, at(null, ['act2.ho-oh']))).toBeNull();
        const beforeAct2: StorySnapshot = { ...emptyGateSnapshot(), beats: new Set(['act2.ho-oh']) };
        expect(squareWeather(ACT2_CAMPAIGN, { ...beforeAct2, clock: { today: '2026-11-10', source: 'local', playedOn: {} } })).toBeNull();
    });
});
