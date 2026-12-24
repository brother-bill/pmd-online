import { HubWorldScene } from './hub-world.scene';
import { startCarriedRescues } from './carried-rescue-start';
import { GatheringLineService } from '../../services/gathering-line.service';
import { rescueJobToMission, type RescueJob } from '../../../dungeon/services/rescue.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { offlineSeeds } from '../../../../shared/lib/run-seeds/run-seeds';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * A claimed board rescue lapses unless the server hears its claimer set out
 * inside the start window. Only a fresh run from the gate said so: a parked
 * run resumed, a party member following the starter and a run on an SOS code
 * went in silently with the claims they carried. One case per way in, each
 * through the real scene method.
 */
const DUNGEON = getDungeonById('tiny-woods')!;

const job = (id: number, extra: Partial<RescueJob> = {}): RescueJob => ({
    id, dungeonId: DUNGEON.id, dungeonIndex: 1, floor: 2, seed: '987654', teamName: 'Team Fallen',
    leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '2026-11-10T00:00:00Z', ...extra,
});
const carrying = (id: number, status = 'accepted') =>
    ({ id: `player-rescue-${id}`, status, missionJson: rescueJobToMission(job(id)) });
const CODE = { id: 'player-rescue-code-ABCDEFGH', status: 'accepted', missionJson: { dungeonId: DUNGEON.id } };

/** Two live claims carried here, one already started, one turned in, one posted by me and claimed by a friend. */
const MINE = [job(42), job(43), job(44, { startedAt: '2026-11-10T01:00:00Z' }), job(45), job(46, { postedByMe: true })];
const MISSIONS = [carrying(42), carrying(43), carrying(44), carrying(45, 'completed')];

const PARKED = { dungeonId: DUNGEON.id, runSeed: 7, floorNumber: 2, belly: 50, inventory: [], status: 'active' };

function square(over: { missions?: object[]; listMine?: () => Promise<RescueJob[]>; parked?: object[]; offline?: boolean } = {}) {
    const start = vi.fn(async (_id: number) => ({ kind: 'unsupported' as const }));
    const listMine = vi.fn(over.listMine ?? (async () => MINE));
    const changeScene = vi.fn(async () => undefined);
    const report = vi.fn();
    // Every run method these launches call, as a no-op that answers nothing.
    const startRun = vi.fn();
    const run = new Proxy({ startRun, totalFloors: () => DUNGEON.floors } as Record<string, unknown>, {
        get: (target, name: string) => (target[name] ??= vi.fn()),
    });
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        run, changeScene,
        save: { getMissions: async () => over.missions ?? MISSIONS },
        rescue: { listMine, listOpen: async () => [], start },
        rescueCodes: { read: () => ({ ok: true, seed: 55, code: { offline: true }, dungeon: DUNGEON }) },
        layoutSeeds: { resolveCode: async (code: { seed: number }) => offlineSeeds(code.seed) },
        gatheringLine: new GatheringLineService(),
        db: { listRunStates: async () => over.parked ?? [] },
        storyDirector: { bossBeatAt: async () => null },
        session: { isActive: () => false },
        settleFloorBoosts: async () => undefined,
        closeGateUi: () => undefined,
        sayStory: async () => ({}),
        storyText: (key: string) => key,
        runDisplayName: (id: string) => id,
        trans: { instant: (key: string) => key },
        crashReports: { reportRejection: () => report },
    });
    const enter = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(hub, ...args);
    const started = () => start.mock.calls.map(([id]) => id);
    return { enter, started, start, listMine, changeScene, startRun, report };
}

describe('every way into a dungeon starts the board rescues carried there', () => {
    it('a fresh run from the gate: every live, unstarted claim, off one board read', async () => {
        const h = square();
        await h.enter('launchRun', DUNGEON);
        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(h.started()).toEqual([42, 43]);
        expect(h.listMine).toHaveBeenCalledOnce();
    });

    it('a parked run resumed from the board', async () => {
        const h = square();
        await h.enter('launchFrozenRun', DUNGEON, PARKED);
        expect(h.changeScene).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(h.started()).toEqual([42, 43]));
    });

    it('a parked run the gate resumes', async () => {
        const h = square({ parked: [PARKED] });
        await h.enter('launchRun', DUNGEON);
        await vi.waitFor(() => expect(h.started()).toEqual([42, 43]));
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it.each([['setting off', false], ['already down there', true]])('a party member following the starter in, %s', async (_when, inProgress) => {
        const h = square();
        expect(await h.enter('followPartyRun', { dungeonId: DUNGEON.id, runSeed: 9, runId: 'party' }, inProgress)).toBeNull();
        expect(h.changeScene).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(h.started()).toEqual([42, 43]));
    });

    it('a run on an SOS code, for the board rescues carried beside it', async () => {
        const h = square({ missions: [CODE, ...MISSIONS] });
        await h.enter('launchRun', DUNGEON);
        expect(h.startRun).toHaveBeenCalledWith(DUNGEON, offlineSeeds(55));
        await vi.waitFor(() => expect(h.started()).toEqual([42, 43]));
    });
});

describe('no entry waits on the board, or asks it for nothing', () => {
    const silent = () => new Promise<RescueJob[]>(() => undefined);

    it.each([
        ['an offline code rescue', [CODE, ...MISSIONS], 'launchRun', [DUNGEON]],
        ['a resume', MISSIONS, 'launchFrozenRun', [DUNGEON, PARKED]],
        ['a follow', MISSIONS, 'followPartyRun', [{ dungeonId: DUNGEON.id, runSeed: 9, runId: 'party' }]],
    ])('%s is in the dungeon while the board never answers', async (_what, missions, name, args) => {
        const h = square({ missions, listMine: silent });
        await h.enter(name, ...args);
        expect(h.changeScene).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(h.listMine).toHaveBeenCalledOnce());
        expect(h.start).not.toHaveBeenCalled();
    });

    it('a code rescue with no board rescue beside it asks the board nothing', async () => {
        const h = square({ missions: [CODE] });
        await h.enter('launchRun', DUNGEON);
        await new Promise(resolve => setTimeout(resolve));
        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(h.listMine).not.toHaveBeenCalled();
    });

    it('a follow into the Pit starts no rescue', async () => {
        const h = square();
        await h.enter('followPartyRun', { dungeonId: PIT_ID, runSeed: 9, runId: 'party' });
        await new Promise(resolve => setTimeout(resolve));
        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(h.listMine).not.toHaveBeenCalled();
    });

    it('a read that throws is reported, and the run goes on', async () => {
        const h = square({ listMine: async () => { throw new Error('board down'); } });
        await h.enter('launchFrozenRun', DUNGEON, PARKED);
        await vi.waitFor(() => expect(h.report).toHaveBeenCalledOnce());
        expect(h.changeScene).toHaveBeenCalledOnce();
    });

    it('a rescue carried for another dungeon is left alone', async () => {
        const start = vi.fn();
        const listMine = vi.fn(async () => MINE);
        await startCarriedRescues({ save: { getMissions: async () => MISSIONS as never }, rescue: { listMine, start } }, 'mt-steel');
        expect(listMine).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
    });
});
