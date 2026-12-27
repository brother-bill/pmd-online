import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEEDED_GENERATOR_PINS, gameWeekKey } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { RELEASED_EXPEDITION_ROW, RELEASED_PIT_ROW } from '../../../../../testing/parked-rows.fixture';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { ResolvedRaidWeek } from '../../../dungeon/services/raid-schedule.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { SKYREACH_BELL_ID, RASCAL_CHASE_ID } from '../../../story/config/story-runs.config';

/**
 * Every way out of the square with a run saved. Each entry goes ahead, some
 * after one question, and leaves the saved row alone; and a saved Pit run is
 * treated as any other dungeon's.
 *
 * The real launches and the real `DungeonRunService` over a stand-in square.
 */

const TARGET = getDungeonById('tiny-woods')!;
/** A day and a week this build plays the seeded runs of. */
const DAY = SEEDED_GENERATOR_PINS.find(pin => pin.version === GENERATOR_VERSION)!.fromDay;
const WEEK_KEY = gameWeekKey(new Date(Date.parse(`${DAY}T17:00:00Z`) + 7 * 24 * 60 * 60 * 1000));
const RAID_WEEK: ResolvedRaidWeek = { weekKey: WEEK_KEY, raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: 'mt-thunder' }, source: 'server' };
const RESCUE_SEED = { publicSeed: 77, layoutSeed: 77, layoutSource: 'offline' as const };

type Party = 'alone' | 'host';

function square(rows: PmdRunState[], opts: { party?: Party; answer?: boolean; rescue?: boolean } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const party = opts.party === 'host';
    const written: string[] = [];
    const said: string[] = [];
    const sent: string[] = [];
    const questions: string[] = [];
    const asked: ConfirmData[] = [];
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        run,
        hubVisitId: 1,
        auth: { accountVersion: 1 },
        db: { listRunStates: async () => rows, clearRunState: async (id: string) => void written.push(id) },
        save: new Proxy({}, { get: (_t, name: string) => async () => { written.push(name); } }),
        storyState: { hasBeat: async () => false },
        storyDirector: { bossBeatAt: async () => null },
        storyClock: { gameDay: () => DAY, gameWeek: () => WEEK_KEY },
        raidSchedule: { resolve: async () => RAID_WEEK },
        layoutSeeds: { takeFresh: async () => ({ publicSeed: 5, layoutSeed: 5, layoutSource: 'offline' }) },
        seededAttempts: { sendPendingEnds: async () => undefined, source: async () => ({ kind: 'public' }) },
        townRecords: { seeded: async () => ({}), beginSeededAttempt: async () => true },
        guildRegistry: { requestRunNumber: async () => null },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        session: {
            isActive: () => party, hasCompany: () => party, supportsPitOrder: () => true,
            broadcastRunStart: (id: string) => sent.push(id),
        },
        startPartyRun: async (id: string) => void sent.push(id),
        bagExtras: { moveOnSetOut: async () => undefined },
        rejoin: { partyInRun: async () => null },
        scene: { isActive: () => true },
        claimedRescueSeed: async () => (opts.rescue ? { seeds: RESCUE_SEED, startJobIds: null, rewardGone: false, job: null } : null),
        pitPartyReady: async () => true,
        settleFloorBoosts: async () => undefined,
        settleTrialPaid: async () => undefined,
        signalCarriedRescues: () => undefined,
        closeGateUi: () => undefined,
        trans: { instant: (key: string) => key },
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
        sayStory: async (lines: string[]) => void said.push(...lines),
        dialogService: {
            ask: (data: ConfirmData) => {
                questions.push(data.title);
                asked.push(data);
                return { ref: { closed: of(opts.answer ?? false) } };
            },
            confirm: async ({ title }: { title: string }) => {
                questions.push(title);
                return opts.answer ?? false;
            },
        },
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
    return { run, call, written, said, sent, questions, asked, entered: () => (hub['changeScene'] as ReturnType<typeof vi.fn>).mock.calls.length === 1 };
}

type Square = ReturnType<typeof square>;
const follow = (over: Partial<RunStartPayload> = {}) => (at: Square) =>
    at.call('followPartyRun', { dungeonId: TARGET.id, runSeed: 5, runId: 'r', ...over });

/** What a player meets: `asked` is the one question, answered "Set out". */
const ENTRIES: readonly [string, 'open' | 'asked', (at: Square) => Promise<unknown>, { rescue?: boolean }?][] = [
    ['a dungeon, a job\'s dungeon too', 'asked', at => at.call('launchRun', TARGET)],
    ['a rescue mission\'s dungeon', 'asked', at => at.call('launchRun', TARGET), { rescue: true }],
    ['a story run from the gate', 'asked', at => at.call('launchStoryRunFromGate', RASCAL_CHASE_ID)],
    ['a story run from its scene in the square', 'open', at => at.call('launchStoryRun', SKYREACH_BELL_ID)],
    ['the raid', 'asked', at => at.call('launchRaid')],
    ['the Daily Descent', 'open', at => at.call('launchSeeded', 'daily')],
    ['the Weekly Trial', 'open', at => at.call('launchSeeded', 'weekly')],
];

const FOLLOWS: readonly [string, (at: Square) => Promise<unknown>][] = [
    ['a dungeon', follow()],
    ['the raid', follow({ dungeonId: RAID_ID, raidWeekKey: WEEK_KEY })],
    ['a story run', follow({ dungeonId: RASCAL_CHASE_ID })],
];

const SAVED: readonly [string, PmdRunState][] = [
    ['a Pit run on B1050F', RELEASED_PIT_ROW],
    ['an expedition', RELEASED_EXPEDITION_ROW],
];

beforeEach(() => TestBed.configureTestingModule({}));
afterEach(() => vi.restoreAllMocks());

describe.each(SAVED)('with %s saved', (_name, row) => {
    describe.each<Party>(['alone', 'host'])('%s', party => {
        it.each(ENTRIES)('%s: %s, and it goes ahead', async (_entry, way, enter, opts) => {
            const at = square([row], { party, ...opts });
            await enter(at);
            expect(at.questions).toEqual(way === 'asked' ? ['story.hub.parked.unfinished.title'] : []);
            // It starts on Set out, and only a Pit run has words of its own
            for (const { body, defaultTo } of at.asked) {
                expect(defaultTo).toBe('cancel');
                expect(body).toBe(`story.hub.parked.unfinished.${row.dungeonId === PIT_ID ? 'body_pit' : 'body'}`);
            }
            expect(at.said).toEqual([]);
            expect(at.entered()).toBe(true);
            // A run of its own, never the saved one, which nothing wrote to
            expect(at.run.runSeed()).not.toBe(row.runSeed);
            expect(at.run.hasResume()).toBe(false);
            expect(at.written).toEqual([]);
        });
    });

    it.each(FOLLOWS)('a guest follows a teammate into %s, unasked', async (_entry, enter) => {
        const at = square([row]);
        expect(await enter(at)).toBeNull();
        expect(at.questions).toEqual([]);
        expect(at.entered()).toBe(true);
        expect(at.run.hasResume()).toBe(false);
        expect(at.written).toEqual([]);
    });

    it('a second run of the same place comes back to the saved one', async () => {
        const at = square([row]);
        await (row.dungeonId === PIT_ID ? at.call('launchPit') : at.call('launchRun', getDungeonById(row.dungeonId)));
        expect(at.questions).toEqual([]);
        await vi.waitFor(() => expect(at.entered()).toBe(true));
        expect(at.run.runSeed()).toBe(row.runSeed);
        expect(at.run.peekResumeFloor()).toBe(row.floorNumber);
    });

    it('a guest is asked before a teammate\'s other run of the same place: staying keeps the saved one', async () => {
        const at = square([row], { answer: false });
        expect(await follow({ dungeonId: row.dungeonId })(at)).toBe('stayed');
        expect(at.questions).toEqual(['story.hub.party.parked.title']);
        expect(at.entered()).toBe(false);
        expect(at.written).toEqual([]);
    });
});

describe('with a team waiting for a rescue', () => {
    const frozen: PmdRunState = { ...RELEASED_EXPEDITION_ROW, status: 'awaiting-rescue', rescueJobId: 5 };

    it.each([
        ['a dungeon', (at: Square) => at.call('launchRun', TARGET)],
        ['the raid', (at: Square) => at.call('launchRaid')],
        ['following a teammate', follow()],
    ])('%s is refused, a Pit run saved beside it or not', async (_entry, enter) => {
        for (const rows of [[frozen], [RELEASED_PIT_ROW, frozen]]) {
            const at = square(rows);
            await enter(at);
            expect(at.said).toHaveLength(2);
            expect(at.questions).toEqual([]);
            expect(at.entered()).toBe(false);
        }
    });

    it('the saved Pit run still comes back', async () => {
        const at = square([RELEASED_PIT_ROW, frozen]);
        await at.call('launchPit');
        expect(at.entered()).toBe(true);
        expect(at.run.peekResumeFloor()).toBe(1050);
    });
});
