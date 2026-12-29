import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pitDungeonOn } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { classifyRejoinFollow } from './rejoin-follow';
import { usePitOrder } from '../../../../../testing/pit-order-switch';
import type { PmdPitPartyMember, PmdRunState } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PIT_ID, isPitRestFloor, isPitRestockFloor, pitFoeScale, pitSegmentDef } from '../../../../shared/config/pit-config';
import { PIT_STRENGTH, pitOrderToPark, type PitRunRules } from '../../../../shared/lib/pit-order/pit-order';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { parseRunStart } from '../../../multiplayer/lib/parse';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * Which order a Pit run takes its dungeons in, from the square (doc 106
 * §5.3): a new run the game day's while the switch is on, a parked one its
 * own, also one saved before its first floor stood, and a follower the
 * party's, whatever its own clock says. What is on the floors goes with it:
 * only a run in the order of a day has mini bosses (doc 103).
 *
 * The real launches, the real `DungeonRunService`, and every run start
 * through `parseRunStart` as JSON, over a stand-in square.
 */
const TODAY = { pitDay: '2027-01-05', pitRule: 1 };
const EARLIER = { pitDay: '2027-01-04', pitRule: 1 };
/** The strengths a run that sets out now has; a run without the word has the first. */
const NEW = { pitStrength: PIT_STRENGTH };
const NUMBER = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
const COATS = 987654;

const copy: PmdPitPartyMember = { rosterId: 'hero', species: 'Riolu', dexNo: 447, level: 40, xp: 1, moves: ['Quick Attack'] };
const parked = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: PIT_ID, dungeonId: PIT_ID, runSeed: 7, floorNumber: 37, belly: 60, inventory: [], status: 'active', mode: 'pit',
    pitParty: [copy], updatedAt: '2027-01-04T12:00:00.000Z', ...over,
});

/** The row `run` saves on its way in, before it has a team (`entry-save.spec.ts` holds the scene to it). */
const savedOnTheWayIn = (run: DungeonRunService): PmdRunState =>
    parked({ runSeed: run.runSeed(), floorNumber: 1, pitParty: undefined, ...run.coatRecord(1), pitOrder: pitOrderToPark(run.pitRules()) });

function member(opts: { rows?: PmdRunState[]; party?: boolean; alike?: boolean; older?: string[]; day?: string; packing?: () => void } = {}) {
    let day = opts.day ?? TODAY.pitDay;
    /** What the run's order was as its number was asked for. */
    const numbered: PitRunRules[] = [];
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const sent: RunStartPayload[] = [];
    const said: string[] = [];
    const changeScene = vi.fn(async () => undefined);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        run,
        storyClock: { gameDay: () => day },
        db: { listRunStates: async () => opts.rows ?? [] },
        session: {
            isActive: () => opts.party ?? false,
            supportsPitOrder: () => opts.alike ?? !opts.older?.length,
            namesOnOtherPitFloors: () => opts.older ?? [],
            broadcastRunStart: (dungeonId: string, runSeed: number, extras: object) => {
                const heard = parseRunStart(JSON.parse(JSON.stringify({ dungeonId, runSeed, ...extras })));
                expect(heard).not.toBeNull();
                sent.push(heard!);
            },
        },
        pitPartyReady: async () => true,
        offerUnfinishedRunFirst: async () => false,
        packForRun: async () => opts.packing?.(),
        gatheringLine: { during: (work: Promise<unknown>) => work },
        rejoin: { partyInRun: async () => null },
        settleFloorBoosts: async () => undefined,
        takeRunNumber: async () => {
            numbered.push(run.pitRules());
            run.setCoatSalt(COATS, NUMBER);
        },
        settleTrialPaid: async () => undefined,
        runDisplayName: () => 'the Pit',
        closeGateUi: () => undefined,
        storyText: (key: string, params?: { name?: string }) => (params?.name ? `${key} ${params.name}` : key),
        sayStory: async (lines: string[]) => void said.push(...lines),
        changeScene,
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
    const wears = (floor: number) => {
        run.pitAdvanceTo(floor);
        return run.dungeon()!.id;
    };
    return { turnDay: (to: string) => { day = to; }, numbered, run, sent, said, changeScene, wears, launch: () => call('launchPit'), follow: (start: RunStartPayload, late = false) => call('followPartyRun', start, late) };
}

beforeEach(() => TestBed.configureTestingModule({}));
afterEach(() => vi.restoreAllMocks());

describe('with the order of the day on', () => {
    usePitOrder(true);

    it('a new run takes today\'s order, and the whole party with it, a late joiner too', async () => {
        const host = member({ party: true });
        await host.launch();
        expect(host.run.pitOrder()).toEqual(TODAY);
        expect(host.sent).toHaveLength(1);
        expect(host.sent[0]).toMatchObject({ ...TODAY, ...NEW });
        // A member whose own clock is a day behind
        const guest = member({ day: EARLIER.pitDay });
        expect(await guest.follow(host.sent[0])).toBeNull();
        host.wears(12);
        const late = member({ day: EARLIER.pitDay });
        const answer = parseRunStart(JSON.parse(JSON.stringify(host.run.describeForParty(12))))!;
        expect(await late.follow(answer, true)).toBeNull();
        expect(late.run.dungeon()!.id).toBe(pitDungeonOn(TODAY, 12));
        for (const floor of [1, 5, 6, 50, 100, 521]) {
            expect([host, guest, late].map(m => m.wears(floor)), `floor ${floor}`).toEqual(Array(3).fill(pitDungeonOn(TODAY, floor)));
        }
    });

    it('one member whose game does not lay it alike, and the whole party is on the main quest\'s', async () => {
        const host = member({ party: true, alike: false });
        await host.launch();
        expect(host.run.pitOrder()).toEqual({});
        for (const field of ['pitDay', 'pitRule', 'pitStrength']) expect(host.sent[0]).not.toHaveProperty(field);
        expect(host.wears(50)).toBe(pitSegmentDef(50).id);
    });

    it('a run parked before there was another order plays on in the main quest\'s, its foes as they are', async () => {
        const m = member({ rows: [parked()], party: true });
        await m.launch();
        // Said to be the saved run, not a new one (owner 2026-12-27)
        expect(m.said).toEqual(['story.hub.parked.resume.1']);
        expect(m.run.dungeon()).toBe(pitSegmentDef(37));
        expect(m.sent[0]).not.toHaveProperty('pitRule');
        m.wears(50);
        expect(m.run.guardianStrength()).toBeUndefined();
    });

    it.each([false, true])('a run saved on its way in and continued the next day keeps its number and the day it set out on (party: %s)', async party => {
        const before = member({ party, day: EARLIER.pitDay });
        await before.launch();
        const row = savedOnTheWayIn(before.run);
        const m = member({ rows: [row], party });
        await m.launch();
        expect(m.run.pitOrder()).toEqual(EARLIER);
        expect(m.run.numberKey()).toBe(NUMBER);
        expect(m.numbered).toEqual([]);
        expect(m.run.dungeon()!.id).toBe(pitDungeonOn(EARLIER, 1));
        expect(m.sent).toHaveLength(party ? 1 : 0);
        if (party) expect(m.sent[0]).toMatchObject({ ...EARLIER, numberKey: NUMBER });
        // Saved on its way in once more, it says the same
        expect(savedOnTheWayIn(m.run).pitOrder).toEqual({ ...EARLIER, ...NEW });
    });

    it('a member saved on its way in goes on alone in the order its host set out in, not its own day\'s', async () => {
        const host = member({ party: true, day: EARLIER.pitDay });
        await host.launch();
        const guest = member();
        await guest.follow(host.sent[0]);
        const alone = member({ rows: [savedOnTheWayIn(guest.run)] });
        await alone.launch();
        expect(alone.run.pitOrder()).toEqual(EARLIER);
    });

    it('a run that set out on the main quest\'s order for a teammate\'s sake stays on it, saved on its way in and continued alone', async () => {
        const host = member({ party: true, alike: false });
        await host.launch();
        const m = member({ rows: [savedOnTheWayIn(host.run)] });
        await m.launch();
        expect(m.run.pitOrder()).toEqual({});
        expect(m.run.dungeon()).toBe(pitSegmentDef(1));
    });

    it('a message left open past the change of day: the number, the run and the party all have the new one', async () => {
        const m = member({ party: true, day: EARLIER.pitDay, packing: () => m.turnDay(TODAY.pitDay) });
        await m.launch();
        expect(m.numbered).toEqual([{ ...TODAY, ...NEW }]);
        expect(m.run.pitOrder()).toEqual(TODAY);
        expect(m.run.dungeon()!.id).toBe(pitDungeonOn(TODAY, 1));
        expect(m.sent[0]).toMatchObject(TODAY);
    });

    it('an older row of a run saved only on its way in, with neither order nor team, is on the main quest\'s: there was no other', async () => {
        const m = member({ rows: [parked({ floorNumber: 1, pitParty: undefined })] });
        await m.launch();
        expect(m.run.pitOrder()).toEqual({});
        expect(m.run.runSeed()).toBe(7);
    });
});

describe('with both switches as they ship', () => {
    const PLACES = Array.from({ length: 200 }, (_, i) => i + 1);
    /** Everything the floors of a run are laid from, floor by floor. */
    const floorsOf = (run: DungeonRunService) => PLACES.map(floor => {
        run.pitAdvanceTo(floor);
        return [run.dungeon()!.id, run.isMiniBossFloor(floor), run.isRestFloor(floor), run.isRestockFloor(floor), run.foeScaleOn(floor)];
    });
    /** The same in the release before: the main quest's order, and no mini boss anywhere. */
    const floorsBefore = (seed: number) => {
        const none = { ...BALANCE.pitMiniBoss, enabled: false };
        return PLACES.map(floor => [
            pitSegmentDef(floor).id, false, isPitRestFloor(seed, floor, undefined, none),
            BALANCE.bagLimits.enabled && isPitRestockFloor(seed, floor, undefined, undefined, none), pitFoeScale(seed, floor, undefined, none),
        ]);
    };

    it('both are on', () => {
        expect([BALANCE.pitOrder.enabled, BALANCE.pitMiniBoss.enabled]).toEqual([true, true]);
    });

    it('a new party lays the same floors for everybody, mini bosses and all', async () => {
        const host = member({ party: true });
        await host.launch();
        const guest = member({ day: EARLIER.pitDay });
        await guest.follow(host.sent[0]);
        expect(floorsOf(guest.run)).toEqual(floorsOf(host.run));
        expect(PLACES.filter(floor => host.run.isMiniBossFloor(floor))).toHaveLength(16);
    });

    it('with a member on the release before, a new run has that release\'s floors for everybody', async () => {
        const host = member({ party: true, older: ['Riley'] });
        await host.launch();
        const guest = member();
        await guest.follow(host.sent[0]);
        for (const { run } of [host, guest]) expect(floorsOf(run)).toEqual(floorsBefore(host.run.runSeed()));
        // Nothing to say: nobody stays behind
        expect(host.said).toEqual([]);
    });

    it('a run that member starts has them too, for a follower on this one', async () => {
        const guest = member();
        await guest.follow(parseRunStart({ dungeonId: PIT_ID, runSeed: 9, runId: 'r' })!);
        expect(floorsOf(guest.run)).toEqual(floorsBefore(9));
    });

    it('a run parked in the order of a day keeps its floors, and names who stays in town with an older game', async () => {
        const rows = [parked({ pitParty: [{ ...copy, ...EARLIER }] })];
        const m = member({ rows, party: true, older: ['Riley', 'Cynthia'] });
        await m.launch();
        expect(m.said).toEqual(['story.hub.parked.resume.1', 'story.hub.pit.older_member Riley', 'story.hub.pit.older_member Cynthia']);
        expect(m.sent[0]).toMatchObject(EARLIER);
        expect(m.run.isMiniBossFloor(40)).toBe(true);
        const alike = member({ rows, party: true });
        await alike.launch();
        expect(alike.said).toEqual(['story.hub.parked.resume.1']);
    });

    it.each([
        ['on floor 37', parked()],
        ['by the release before, on its way in', parked({ floorNumber: 1, pitParty: undefined, pitOrder: { pitRule: 0 } })],
        ['by one older still, on its way in', parked({ floorNumber: 1, pitParty: undefined })],
    ])('a run parked %s goes on through the floors it set out on, whoever is there', async (_, row) => {
        for (const older of [[], ['Riley']]) {
            const m = member({ rows: [row], party: true, older });
            await m.launch();
            expect(m.said).toEqual(['story.hub.parked.resume.1']);
            expect(floorsOf(m.run)).toEqual(floorsBefore(row.runSeed));
        }
    });
});

describe('whatever the switch says', () => {
    const rows = [parked({ pitParty: [{ ...copy, ...EARLIER }] })];
    /** An average wild Pokémon's base stats on `floor` of `run`. */
    const wildOn = (run: DungeonRunService, floor: number) => {
        run.pitAdvanceTo(floor);
        return run.foeStrengthOn(floor, [{ id: '0129', name: 'Magikarp' }])!.stats * 200;
    };

    it('a run under way keeps the strengths it set out with, alone and for whoever follows it, and a new one has today\'s', async () => {
        for (const [pitOrder, deep] of [[EARLIER, 460], [{ ...EARLIER, ...NEW }, 680]] as const) {
            const m = member({ rows: [parked({ pitOrder })], party: true });
            await m.launch();
            const guest = member();
            expect(await guest.follow(m.sent[0])).toBeNull();
            for (const { run } of [m, guest]) {
                expect(wildOn(run, 300)).toBeCloseTo(deep);
                expect(wildOn(run, 130)).toBeCloseTo(400);
                // Parked again, it says the same
                expect(pitOrderToPark(run.pitRules())).toEqual(pitOrder);
            }
        }
    });

    it('a parked run with strengths this build does not have waits for one that does', async () => {
        const m = member({ rows: [parked({ pitOrder: { ...EARLIER, pitStrength: PIT_STRENGTH + 1 } })] });
        await m.launch();
        expect(m.said).toEqual(['story.hub.pit.newer']);
        expect(m.run.isActive()).toBe(false);
    });

    it.each([true, false])('a parked run goes on in the order of the day it began on (alike: %s)', async alike => {
        const m = member({ rows, party: true, alike });
        await m.launch();
        expect(m.run.dungeon()!.id).toBe(pitDungeonOn(EARLIER, 37));
        expect(m.sent[0]).toMatchObject({ ...EARLIER, floor: 37 });
        m.wears(50);
        expect(m.run.guardianStrength()).toBeDefined();
    });

    it('a follower goes by the party\'s word, not its own copy of the run', async () => {
        const start = parseRunStart({ dungeonId: PIT_ID, runSeed: 7, floor: 38, runId: 'r' })!;
        expect(classifyRejoinFollow(rows, start).kind).toBe('own');
        const guest = member({ rows });
        expect(await guest.follow(start, true)).toBeNull();
        expect(guest.run.pitOrder()).toEqual({});
        expect(guest.run.dungeon()).toBe(pitSegmentDef(38));
    });

    it('a run on a rule this build does not have is not entered: parked, it stays parked and says so; a party\'s, the member stays in town', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const newer = { ...EARLIER, pitRule: 2 };
        const m = member({ rows: [parked({ pitParty: [{ ...copy, ...newer }] })], party: true });
        await m.launch();
        expect(m.said).toEqual(['story.hub.pit.newer']);
        const guest = member({ rows });
        expect(await guest.follow(parseRunStart({ dungeonId: PIT_ID, runSeed: 9, runId: 'r', ...newer })!)).toBe('unknown-dungeon');
        for (const one of [m, guest]) {
            expect(one.run.isActive()).toBe(false);
            expect(one.changeScene).not.toHaveBeenCalled();
        }
        expect(m.sent).toEqual([]);
    });

});

describe('with the order of the day off', () => {
    usePitOrder(false);

    it('a new run is on the main quest\'s, with no mini bosses', async () => {
        const m = member({ party: true });
        await m.launch();
        expect(m.run.pitOrder()).toEqual({});
        expect(m.sent[0]).not.toHaveProperty('pitRule');
        expect(m.run.dungeon()).toBe(pitSegmentDef(1));
        expect(m.run.isMiniBossFloor(10)).toBe(false);
    });
});
