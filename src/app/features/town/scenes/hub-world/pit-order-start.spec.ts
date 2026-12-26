import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pitDungeonOn } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { classifyRejoinFollow } from './rejoin-follow';
import { usePitOrder } from '../../../../../testing/pit-order-switch';
import type { PmdPitPartyMember, PmdRunState } from '../../../../core/services/database/database.service';
import { PIT_ID, pitSegmentDef } from '../../../../shared/config/pit-config';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { parseRunStart } from '../../../multiplayer/lib/parse';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * Which order a Pit run takes its dungeons in, from the square (doc 106
 * §5.3): a new run the game day's while the switch is on, a parked one its
 * own, and a follower the party's, whatever its own clock says.
 *
 * The real launches, the real `DungeonRunService`, and every run start
 * through `parseRunStart` as JSON, over a stand-in square.
 */
const TODAY = { pitDay: '2027-01-05', pitRule: 1 };
const EARLIER = { pitDay: '2027-01-04', pitRule: 1 };

const copy: PmdPitPartyMember = { rosterId: 'hero', species: 'Riolu', dexNo: 447, level: 40, xp: 1, moves: ['Quick Attack'] };
const parked = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: PIT_ID, dungeonId: PIT_ID, runSeed: 7, floorNumber: 37, belly: 60, inventory: [], status: 'active', mode: 'pit',
    pitParty: [copy], updatedAt: '2027-01-04T12:00:00.000Z', ...over,
});

function member(opts: { rows?: PmdRunState[]; party?: boolean; alike?: boolean; day?: string } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const sent: RunStartPayload[] = [];
    const said: string[] = [];
    const changeScene = vi.fn(async () => undefined);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        run,
        storyClock: { gameDay: () => opts.day ?? TODAY.pitDay },
        db: { listRunStates: async () => opts.rows ?? [] },
        session: {
            isActive: () => opts.party ?? false,
            supportsPitOrder: () => opts.alike ?? true,
            broadcastRunStart: (dungeonId: string, runSeed: number, extras: object) => {
                const heard = parseRunStart(JSON.parse(JSON.stringify({ dungeonId, runSeed, ...extras })));
                expect(heard).not.toBeNull();
                sent.push(heard!);
            },
        },
        pitPartyReady: async () => true,
        offerUnfinishedRunFirst: async () => false,
        packForRun: async () => undefined,
        settleFloorBoosts: async () => undefined,
        takeRunNumber: async () => undefined,
        settleTrialPaid: async () => undefined,
        runDisplayName: () => 'the Pit',
        closeGateUi: () => undefined,
        storyText: (key: string) => key,
        sayStory: async (lines: string[]) => void said.push(...lines),
        changeScene,
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
    const wears = (floor: number) => {
        run.pitAdvanceTo(floor);
        return run.dungeon()!.id;
    };
    return { run, sent, said, changeScene, wears, launch: () => call('launchPit'), follow: (start: RunStartPayload, late = false) => call('followPartyRun', start, late) };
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
        expect(host.sent[0]).toMatchObject(TODAY);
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
        for (const field of ['pitDay', 'pitRule']) expect(host.sent[0]).not.toHaveProperty(field);
        expect(host.wears(50)).toBe(pitSegmentDef(50).id);
    });

    it('a run parked before there was another order plays on in the main quest\'s, its foes as they are', async () => {
        const m = member({ rows: [parked()], party: true });
        await m.launch();
        expect(m.run.dungeon()).toBe(pitSegmentDef(37));
        expect(m.sent[0]).not.toHaveProperty('pitRule');
        m.wears(50);
        expect(m.run.guardianStrength()).toBeUndefined();
    });

    it('a run saved only on its way in, with no team in the row, takes today\'s as a new one does', async () => {
        const m = member({ rows: [parked({ floorNumber: 1, pitParty: undefined })] });
        await m.launch();
        expect(m.run.pitOrder()).toEqual(TODAY);
        expect(m.run.runSeed()).toBe(7);
    });
});

describe('whatever the switch says', () => {
    const rows = [parked({ pitParty: [{ ...copy, ...EARLIER }] })];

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

    it('a new run is on the main quest\'s with the switch off, as shipped', async () => {
        const m = member({ party: true });
        await m.launch();
        expect(m.run.pitOrder()).toEqual({});
        expect(m.sent[0]).not.toHaveProperty('pitRule');
        expect(m.run.dungeon()).toBe(pitSegmentDef(1));
    });
});
