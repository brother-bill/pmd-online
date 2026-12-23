import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { RAID_FLOORS, RAID_SCHEDULE, raidForWeekKey, type RaidWeek } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../../testing/en-pack';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../../../../core/services/clock/server-clock.service';
import { RaidScheduleService } from '../../../../services/raid-schedule.service';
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
        raidEventPanel({ t, clock: NEW_YORK, ...week, claimed: false, nextWeek: null, lookOf: id => `look:${id}`, ...over });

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
        // Everyone who cleared, not one member of the team (#7153).
        expect(p.paragraphs[2]).toContain(`everyone who cleared the raid takes their own shiny ${week.raid.boss} home`);
    });

    it('names api-time’s raid for next week when it differs from the rotation (an override, #4967)', () => {
        const override = RAID_SCHEDULE.find(r => r.boss !== week.raid.boss && r.boss !== raidForWeekKey('2026-W46')!.boss)!;
        expect(panel({ nextWeek: { weekKey: '2026-W46', raid: override } }).next).toBe(`Next week: ${override.boss} Raid`);
    });

    it('keeps the rotation’s next boss when the answer it holds is for another week', () => {
        const override = RAID_SCHEDULE.find(r => r.boss !== week.raid.boss && r.boss !== raidForWeekKey('2026-W46')!.boss)!;
        // Read last week, before the gate's week turned over: not next week's answer.
        const stale = panel({ nextWeek: { weekKey: '2026-W45', raid: override } });
        expect(stale.next).toBe(`Next week: ${raidForWeekKey('2026-W46')!.boss} Raid`);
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
        jirachiEventPanel({ t, clock: NEW_YORK, played: 3, length: 7, waiting: 'tomorrow', clearBringsForward: false, skyTowerDone: true, ...over });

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
        expect(p.wiki?.section).toBe(EVENTS_WIKI_SECTION);
    });

    it('says how a day comes: the next game day or a full clear, and the Lantern Festival only on the game day (#5705)', () => {
        const text = panel().paragraphs.join(' ');
        expect(text).toContain('next game day, or sooner, once you clear a dungeon all the way through');
        expect(text).toContain('Day 4, the Lantern Festival, always waits for the next game day');
        expect(text).toContain('one clear brings only the next day forward');
        expect(text).not.toContain('one per game day');
    });

    it('with today played and no clear that would help: the next day at the next rollover, nothing sooner', () => {
        const p = panel();
        expect(p.timers).toEqual([
            {
                key: 'next-day',
                label: 'Day 4 starts in',
                iso: '2026-11-06T07:00:00.000Z',
                value: '15h 30m',
                at: 'Fri 2:00 AM',
                note: null,
            },
        ]);
    });

    it('with a full clear able to bring it forward: the countdown says so', () => {
        const [next] = panel({ played: 4, clearBringsForward: true }).timers;
        expect(next).toMatchObject({ key: 'next-day', label: 'Day 5 starts in', iso: '2026-11-06T07:00:00.000Z' });
        expect(next.note).toBe('Or sooner, once you clear a dungeon all the way through.');
        expect(panel({ played: 4, clearBringsForward: false }).timers[0].note).toBeNull();
    });

    it('no countdown to the last day: clears can bring days forward, so a calendar end would overstate the wait', () => {
        for (const over of [{}, { clearBringsForward: true }, { waiting: null }, { played: 1, waiting: null }]) {
            expect(panel(over).timers.map(x => x.key)).not.toContain('last-day');
        }
        expect(panel({ waiting: null }).timers).toEqual([]);
    });

    it('with the next day due now: says where it plays, the Landing for day 4', () => {
        const p = panel({ waiting: null });
        expect(p.notes).toEqual(['Day 4 is ready now: head to the pond at the Landing.']);
        expect(p.timers).toEqual([]);
        expect(panel({ played: 2, waiting: null }).notes[0]).toBe('Day 3 is ready now: visit Pokémon Square.');
        expect(panel({ played: 6, waiting: null }).notes[0]).toBe('Day 7 is ready now: walk Jirachi home through Wish Cave.');
    });

    it('on the last day, one countdown', () => {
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

/**
 * The "Next week" line end to end: `RaidScheduleService.resolveNextWeek`
 * asks api-time for the week after the clock's (`GET /pmd/raid?week=`), and
 * the panel names whatever it answered, falling back to the rotation when
 * the request fails or is refused.
 */
describe('raidEventPanel next week from api-time', () => {
    const thisWeek = raidForWeekKey('2026-W45')!;
    const rotation = raidForWeekKey('2026-W46')!;
    /** A raid api-time could hold as an override: neither this week's nor the rotation's next. */
    const override: RaidWeek = RAID_SCHEDULE.find(r => r.boss !== thisWeek.boss && r.boss !== rotation.boss)!;
    let reply: PmdApiReply;
    let requests: HttpRequest<unknown>[];
    let raids: RaidScheduleService;

    beforeEach(() => {
        requests = [];
        reply = 'offline';
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } },
                answerPmdApiAsSent(request => {
                    requests.push(request);
                    return reply;
                }),
            ],
        });
        // The server's clock at NOW, trusted, and no `/pmd/daily` asked.
        TestBed.inject(ServerClock).pin({ offsetMs: NOW.getTime() - Date.now(), trusted: true });
        raids = TestBed.inject(RaidScheduleService);
    });

    afterEach(() => {
        TestBed.inject(ServerClock).unpin();
        TestBed.resetTestingModule();
    });

    const panelNow = () =>
        raidEventPanel({
            t,
            clock: { ...NEW_YORK, now: TestBed.inject(ServerClock).now() },
            weekKey: '2026-W45',
            raid: thisWeek,
            source: 'server',
            claimed: false,
            nextWeek: raids.nextWeek(),
            lookOf: id => id,
        });

    it('shows the raid api-time answers for next week', async () => {
        expect(override.boss).not.toBe(rotation.boss);
        reply = {
            body: { weekKey: '2026-W46', serverTime: NOW.toISOString(), raid: override, floors: RAID_FLOORS, dayRule: 1 },
        };
        const next = await raids.resolveNextWeek();
        expect(next).toEqual({ weekKey: '2026-W46', raid: override, source: 'server' });
        expect(requests.map(r => `${r.method} ${r.urlWithParams}`)).toEqual(['GET /api/pmd/raid?week=2026-W46']);
        expect(panelNow().next).toBe(`Next week: ${override.boss} Raid`);
    });

    it('uses the rotation when the request fails', async () => {
        reply = 'offline';
        expect(await raids.resolveNextWeek()).toEqual({ weekKey: '2026-W46', raid: rotation, source: 'local' });
        expect(panelNow().next).toBe(`Next week: ${rotation.boss} Raid`);
    });

    it('uses the rotation on a refusal', async () => {
        reply = { status: 400, body: { message: 'bad week' } };
        expect((await raids.resolveNextWeek()).source).toBe('local');
        expect(panelNow().next).toBe(`Next week: ${rotation.boss} Raid`);
    });

    it('uses the rotation when api-time answers for another week', async () => {
        reply = { body: { weekKey: '2026-W45', serverTime: NOW.toISOString(), raid: override, floors: RAID_FLOORS } };
        expect((await raids.resolveNextWeek()).source).toBe('local');
        expect(panelNow().next).toBe(`Next week: ${rotation.boss} Raid`);
    });

    it('keeps api-time’s answer for the same week when a later ask fails', async () => {
        reply = { body: { weekKey: '2026-W46', serverTime: NOW.toISOString(), raid: override, floors: RAID_FLOORS } };
        await raids.resolveNextWeek();
        reply = 'offline';
        expect(await raids.resolveNextWeek()).toEqual({ weekKey: '2026-W46', raid: override, source: 'server' });
        expect(panelNow().next).toBe(`Next week: ${override.boss} Raid`);
    });
});
