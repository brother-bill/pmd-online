import { describe, expect, it } from 'vitest';
import { storyCampaigns } from './campaign-registry';
import { FESTIVAL_AFTERGLOWS, festivalAfterglow } from './festival-afterglow';

/**
 * A Lantern Festival lingers on the game day it played, until the next beat
 * (owner, R14 point 30): A2-4b until Jirachi's day 5, A4-4a until the Long
 * Walk.
 */

const TODAY = '2026-11-28';
const read = (clockDays: Record<string, string>, played: string[], today = TODAY) =>
    festivalAfterglow({ clockDays, today, played: beat => played.includes(beat) });

describe('the festival afterglow', () => {
    it('lasts the day each festival played, until the beat after it', () => {
        expect(read({ 'act2.jirachi-day-4': TODAY }, ['act2.jirachi-day-4'])).toBe('act2');
        expect(read({ 'act4.festival': TODAY }, ['act4.festival'])).toBe('act4');
        // The next plot point played: gone.
        expect(read({ 'act2.jirachi-day-4': TODAY }, ['act2.jirachi-day-4', 'act2.jirachi-day-5'])).toBeNull();
        expect(read({ 'act4.festival': TODAY }, ['act4.festival', 'act4.walk'])).toBeNull();
    });

    it("ends at the game day's turn, and needs the festival played, not only stamped", () => {
        expect(read({ 'act2.jirachi-day-4': '2026-11-27' }, ['act2.jirachi-day-4'])).toBeNull();
        expect(read({ 'act4.festival': TODAY }, [])).toBeNull();
        expect(read({}, ['act4.festival'])).toBeNull();
    });

    it("names beats the campaigns have, each next beat waiting on its festival's next game day", () => {
        const beats = new Map(storyCampaigns().flatMap(campaign => campaign.beats.map(beat => [beat.id, beat] as const)));
        for (const row of FESTIVAL_AFTERGLOWS) {
            expect(beats.has(row.beat), row.beat).toBe(true);
            const next = beats.get(row.next);
            expect(next, row.next).toBeDefined();
            // So "the rest of the day" and "until the next plot point" are one span.
            expect(next!.clock).toMatchObject({ kind: 'next-game-day', after: row.beat });
        }
    });
});
