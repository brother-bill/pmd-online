import { describe, expect, it } from 'vitest';
import { raidForWeekKey } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../../testing/en-pack';
import { EVENTS_WIKI_SECTION, formatCountdown, jirachiEventPanel, raidEventPanel, type EventPanelClock } from './event-panel';

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

/** Thursday 2026-11-05 10:30 in New York (EST): inside raid week 2026-W45 and game day 2026-11-05. */
const NOW = new Date('2026-11-05T15:30:00Z');
const NEW_YORK: EventPanelClock = { now: NOW, lang: 'en-US', timeZone: 'America/New_York' };

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('formatCountdown', () => {
    it('writes days, hours and minutes, and seconds only in the last hour', () => {
        expect(formatCountdown(t, 3 * 24 * HOUR + 15 * HOUR + 30 * MINUTE)).toBe('3d 15h 30m');
        expect(formatCountdown(t, 5 * HOUR + 2 * MINUTE + 59 * SECOND)).toBe('5h 2m');
        expect(formatCountdown(t, 12 * MINUTE + 30 * SECOND + 400)).toBe('12m 30s');
    });

    it('never counts below zero', () => {
        expect(formatCountdown(t, 0)).toBe('any moment now');
        expect(formatCountdown(t, -5 * MINUTE)).toBe('any moment now');
        expect(formatCountdown(t, 900)).toBe('any moment now');
    });
});

describe('raidEventPanel', () => {
    const week = { weekKey: '2026-W45', raid: raidForWeekKey('2026-W45')!, source: 'server' as const };
    const panel = (over: Partial<Parameters<typeof raidEventPanel>[0]> = {}) =>
        raidEventPanel({ t, clock: NEW_YORK, ...week, claimed: false, lookOf: id => `look:${id}`, ...over });

    it('counts down to Monday 02:00 New York, and writes that time on the player clock', () => {
        const [rotates] = panel().timers;
        expect(rotates.key).toBe('raid-rotates');
        expect(rotates.label).toBe('The raid changes in');
        expect(rotates.iso).toBe('2026-11-09T07:00:00.000Z');
        expect(rotates.value).toBe('3d 15h 30m');
        expect(rotates.at).toBe('Mon 2:00 AM');
        // The same instant, read on a player's clock in Tokyo.
        const tokyo = panel({ clock: { ...NEW_YORK, timeZone: 'Asia/Tokyo' } }).timers[0];
        expect(tokyo.iso).toBe(rotates.iso);
        expect(tokyo.at).toBe('Mon 4:00 PM');
    });

    it('ticks: a later now is a shorter countdown to the same instant', () => {
        const later = panel({ clock: { ...NEW_YORK, now: new Date('2026-11-09T06:47:30Z') } }).timers[0];
        expect(later.iso).toBe('2026-11-09T07:00:00.000Z');
        expect(later.value).toBe('12m 30s');
    });

    it('names this week’s raid and the next one from the rotation', () => {
        const p = panel();
        const next = raidForWeekKey('2026-W46')!;
        expect(next.boss).not.toBe(week.raid.boss);
        expect(p.status).toBe(`This week: ${week.raid.boss} Raid`);
        expect(p.next).toBe(`Next week: ${next.boss} Raid`);
        expect(p.paragraphs[0]).toContain(`look:${week.raid.sourceDungeonId}`);
        expect(p.paragraphs[0]).toContain('20-floor');
        expect(p.paragraphs.join(' ')).toContain('Monday 2:00 AM');
    });

    it('says so when this week is claimed, and when the clock is the device’s', () => {
        expect(panel().notes).toEqual([]);
        const notes = panel({ claimed: true, source: 'local' }).notes;
        expect(notes[0]).toContain(`claimed this week's ${week.raid.boss}`);
        expect(notes[1]).toContain('Offline');
    });

    it('links the handbook’s events section', () => {
        expect(panel().wiki).toEqual({
            label: 'Read more in the handbook',
            aria: 'About the weekly raid: read more in the handbook',
            section: EVENTS_WIKI_SECTION,
        });
    });
});

describe('jirachiEventPanel', () => {
    const panel = (over: Partial<Parameters<typeof jirachiEventPanel>[0]> = {}) =>
        jirachiEventPanel({ t, clock: NEW_YORK, played: 3, length: 7, waiting: 'tomorrow', skyTowerDone: true, ...over });

    it('explains the week: what, why seven days, what you get, what ends it', () => {
        const p = panel();
        expect(p.key).toBe('jirachi-week');
        expect(p.heading).toBe("About Jirachi's Week");
        expect(p.status).toBe('Day 3 of 7 played · 4 to go');
        const text = p.paragraphs.join(' ');
        expect(text).toContain('song from the sea woke it');
        expect(text).toContain('7 days');
        expect(text).toContain('2:00 AM New York time');
        expect(text).toContain('Wish Cave');
        expect(text).toContain('Nothing can be missed');
        expect(p.wiki.section).toBe(EVENTS_WIKI_SECTION);
    });

    it('with today played: the next day at the next rollover, the last day four rollovers on', () => {
        const [next, last] = panel().timers;
        expect(next).toMatchObject({ key: 'next-day', label: 'Day 4 starts in', iso: '2026-11-06T07:00:00.000Z', value: '15h 30m', at: 'Fri 2:00 AM' });
        expect(last).toMatchObject({ key: 'last-day', label: 'Day 7, at the earliest, in', iso: '2026-11-09T07:00:00.000Z', value: '3d 15h 30m' });
    });

    it('with the next day due now: says where it plays, and the last day one rollover sooner', () => {
        const p = panel({ waiting: null });
        expect(p.notes).toEqual(['Day 4 is ready now: head to the pond at the Landing.']);
        expect(p.timers.map(x => x.key)).toEqual(['last-day']);
        expect(p.timers[0].iso).toBe('2026-11-08T07:00:00.000Z');
        expect(panel({ played: 2, waiting: null }).notes[0]).toBe('Day 3 is ready now: visit Pokémon Square.');
        expect(panel({ played: 6, waiting: null }).notes[0]).toBe('Day 7 is ready now: walk Jirachi home through Wish Cave.');
    });

    it('on the last day, one countdown, not the same one twice', () => {
        expect(panel({ played: 6 }).timers.map(x => x.key)).toEqual(['next-day']);
        expect(panel({ played: 6, waiting: null }).timers).toEqual([]);
    });

    it('waiting on Sky Tower: no countdown that would not come true, and the reason', () => {
        const p = panel({ played: 6, waiting: 'sky-tower', skyTowerDone: false });
        expect(p.timers).toEqual([]);
        expect(p.notes).toEqual(['Day 7 also waits until you have climbed Sky Tower.']);
        // Earlier in the week it is a heads-up beside the countdowns.
        expect(panel({ skyTowerDone: false }).notes).toEqual(['Day 7 also waits until you have climbed Sky Tower.']);
    });

    it('with the week not read yet: explains it and counts nothing', () => {
        const p = panel({ waiting: 'act-not-started' });
        expect(p.timers).toEqual([]);
        expect(p.paragraphs.length).toBe(4);
    });
});
