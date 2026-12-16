import { describe, expect, it } from 'vitest';
import { eggHatchDueAt } from '@singularity/pmd-contracts';
import { eggReady, eggStateLines } from './egg-state';

/** 09:00 New York on a winter day: the Egg waits through the next roll and hatches at the one after. */
const ARRIVED = Date.parse('2026-12-15T14:00:00Z');
const DUE = eggHatchDueAt(new Date(ARRIVED));

describe('eggStateLines (doc 91 §9)', () => {
    it('says the steps walked and the day it can hatch from', () => {
        expect(eggStateLines({ steps: 120, receivedAt: ARRIVED }, 250, ARRIVED + 1000)).toEqual([
            { kind: 'steps', key: 'story.storage.eggs.state.steps', steps: 120, goal: 250 },
            { kind: 'due', key: 'story.storage.eggs.state.due', due: DUE },
        ]);
        // The roll after the next one: 02:00 New York on the 17th.
        expect(DUE.toISOString()).toBe('2026-12-17T07:00:00.000Z');
    });

    it('waits to hear the time while the Egg has no trusted arrival', () => {
        expect(eggStateLines({ steps: 0, receivedAt: null }, 250, ARRIVED)).toEqual([
            { kind: 'steps', key: 'story.storage.eggs.state.steps', steps: 0, goal: 250 },
            { kind: 'time', key: 'story.storage.eggs.state.time' },
        ]);
    });

    it('drops the day line once the day has come, and keeps the steps line until they are walked', () => {
        expect(eggStateLines({ steps: 30, receivedAt: ARRIVED }, 250, DUE.getTime())).toEqual([
            { kind: 'steps', key: 'story.storage.eggs.state.steps', steps: 30, goal: 250 },
        ]);
    });

    it('keeps the day line when the steps are walked and the day has not come', () => {
        expect(eggStateLines({ steps: 250, receivedAt: ARRIVED }, 250, DUE.getTime() - 1).map(line => line.kind)).toEqual([
            'steps',
            'due',
        ]);
    });

    it('is ready to hatch when both halves are met', () => {
        expect(eggStateLines({ steps: 250, receivedAt: ARRIVED }, 250, DUE.getTime())).toEqual([
            { kind: 'ready', key: 'story.storage.eggs.state.ready' },
        ]);
    });

    it('never reads the day as come on an untrusted clock', () => {
        expect(eggStateLines({ steps: 250, receivedAt: ARRIVED }, 250, null).map(line => line.kind)).toEqual([
            'steps',
            'due',
        ]);
    });
});

describe('eggReady (doc 91 §2)', () => {
    const HOUR = 3_600_000;

    it('hatches nothing at 249 steps, however long it has waited', () => {
        expect(eggReady({ steps: 249, receivedAt: ARRIVED }, 250, DUE.getTime() + 30 * 24 * HOUR)).toBe(false);
        expect(eggReady({ steps: 250, receivedAt: ARRIVED }, 250, DUE.getTime())).toBe(true);
    });

    it('hatches nothing on a moved device clock: an untrusted instant is never due', () => {
        expect(eggReady({ steps: 250, receivedAt: ARRIVED }, 250, null)).toBe(false);
        expect(eggReady({ steps: 250, receivedAt: null }, 250, DUE.getTime() + 30 * 24 * HOUR)).toBe(false);
    });

    it('is due at the next roll for an Egg won just after one, and at the roll after for one won at 09:00', () => {
        // 02:10 New York on 15 December: the next roll, 02:00 on the 16th.
        const justAfter = Date.parse('2026-12-15T07:10:00Z');
        const nextRoll = Date.parse('2026-12-16T07:00:00Z');
        expect(eggReady({ steps: 250, receivedAt: justAfter }, 250, nextRoll - 1)).toBe(false);
        expect(eggReady({ steps: 250, receivedAt: justAfter }, 250, nextRoll)).toBe(true);
        // 09:00 New York: not the roll 17 hours on, the one after it.
        expect(eggReady({ steps: 250, receivedAt: ARRIVED }, 250, nextRoll)).toBe(false);
        expect(eggReady({ steps: 250, receivedAt: ARRIVED }, 250, Date.parse('2026-12-17T07:00:00Z'))).toBe(true);
    });
});
