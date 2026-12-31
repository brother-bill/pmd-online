import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { GatheringLineService } from '../../services/gathering-line.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import type { RescueJob } from '../../../dungeon/services/rescue.service';
import type { ExpeditionBoardData, ExpeditionBoardResult } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';

/**
 * A rescued team at the dungeon gate (player report 2026-12-29: "i was
 * rescued but cant resume the dungeon deep crater"). Until the player takes
 * the run up again its row still says `awaiting-rescue`, and the gate read
 * that row alone: it answered "still down, waiting for a rescue!" to a team
 * another player had already brought home. The board's own answer decides now.
 */

const CRATER = getDungeonById('deep-dark-crater')!;
const OTHER = getDungeonById('tiny-woods')!;

const sos = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: CRATER.id, dungeonId: CRATER.id, runSeed: 42, floorNumber: 4, belly: 0,
    inventory: [{ itemKey: 'oran_berry', count: 3 }],
    status: 'awaiting-rescue', rescueJobId: 7, updatedAt: '2026-12-29T00:00:00.000Z', ...over,
});
const job = (status: RescueJob['status'], id = 7) =>
    ({ id, status, claimedByName: 'Badge', postedByMe: true, claimExpiresAt: null }) as RescueJob;

function square(states: PmdRunState[], jobs: RescueJob[], duringEntry = false) {
    const said: string[] = [];
    const boards: ExpeditionBoardData[] = [];
    const closed = new Subject<ExpeditionBoardResult>();
    let entryOver = () => undefined as void;
    const done = new Promise<void>(resolve => { entryOver = resolve; });
    const listMine = vi.fn(async () => jobs);
    const launchFrozenRun = vi.fn(async () => undefined);
    const startRun = vi.fn();
    const thanked = vi.fn(async () => undefined);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1,
        auth: { accountVersion: 1 },
        scene: { isActive: () => true },
        run: { isActive: () => false, startRun },
        db: { listRunStates: async () => states },
        save: { holdSosWallets: async () => undefined },
        rescue: { listMine },
        rescueOffers: { reconcile: async () => undefined },
        rescueThanks: { offer: thanked },
        rejoin: { whenFollowSettled: async () => undefined },
        entryTurnIns: duringEntry ? { done, over: entryOver } : null,
        gatheringLine: { during: (work: Promise<unknown>) => work },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        dialogService: { open: (_: unknown, { data }: { data: ExpeditionBoardData }) => { boards.push(data); return { closed }; } },
        trans: { instant: (key: string) => key },
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
        sayStory: async (lines: string[]) => void said.push(...lines),
        launchFrozenRun,
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
    return { hub, call, said, boards, closed, listMine, launchFrozenRun, startRun, thanked, entryOver };
}

describe('the gate, with a team another player has rescued', () => {
    it.each([
        ['the dungeon it fell in', 'launchRun', CRATER],
        ['another dungeon', 'launchRun', OTHER],
        ['the raid', 'launchRaid', undefined],
    ] as const)('%s opens the expedition board, and Accept & return goes back in rested', async (_, launch, def) => {
        const at = square([sos()], [job('rescued')]);
        await at.call(launch, def);
        await vi.waitFor(() => expect(at.boards).toHaveLength(1));
        expect(at.said).toEqual([]);
        const [row] = at.boards[0].rows;
        expect(row).toMatchObject({ rescueStatus: 'rescued', rescueJob: { claimedByName: 'Badge' } });
        at.closed.next({ action: 'resume', state: row.state });
        await vi.waitFor(() => expect(at.launchFrozenRun).toHaveBeenCalledExactlyOnceWith(CRATER, row.state, true));
        expect(at.startRun).not.toHaveBeenCalled();
    });

    it('finds the rescued one among two', async () => {
        const at = square([sos({ id: OTHER.id, dungeonId: OTHER.id, rescueJobId: 8 }), sos()], [job('open', 8), job('rescued')]);
        await at.call('launchRun', OTHER);
        await vi.waitFor(() => expect(at.boards).toHaveLength(1));
        expect(at.said).toEqual([]);
    });

    it('never holds up an arrival that brought its Set Out choice along', async () => {
        // The entry waits for this start, and the board waits for the entry's turn-ins
        const at = square([sos()], [job('rescued')], true);
        await at.call('launchRun', CRATER);
        expect(at.boards).toEqual([]);
        at.entryOver();
        await vi.waitFor(() => expect(at.boards).toHaveLength(1));
    });
});

it('a rescue the expedition board learned of while it was open goes back in rested too, and thanks its rescuer', async () => {
    const at = square([sos()], [job('claimed')]);
    const review = at.call('reviewFrozenRuns');
    await vi.waitFor(() => expect(at.boards).toHaveLength(1));
    const [row] = at.boards[0].rows;
    expect(row.rescueStatus).toBe('waiting');
    at.closed.next({ action: 'resume', state: row.state, rescuedBy: 'Bree' });
    await review;
    expect(at.thanked).toHaveBeenCalledExactlyOnceWith(7, 'Bree', null);
    expect(at.launchFrozenRun).toHaveBeenCalledExactlyOnceWith(CRATER, row.state, true);
});

describe('the gate, with a team still waiting', () => {
    it.each([
        ['open', [job('open')]],
        ['claimed', [job('claimed')]],
        ['unknown: the guild gave no answer', []],
    ] as const)('refuses while its SOS is %s', async (_, jobs) => {
        const at = square([sos()], [...jobs]);
        await at.call('launchRun', CRATER);
        await at.call('launchRaid');
        expect(at.said).toEqual(['story.hub.sos.down.1', 'story.hub.sos.run.2', 'story.hub.sos.down.1', 'story.hub.sos.raid.2']);
        expect(at.boards).toEqual([]);
        expect(at.startRun).not.toHaveBeenCalled();
    });

    it('asks the guild nothing about an SOS that went out as a code', async () => {
        const at = square([sos({ rescueJobId: null, rescueCode: 'X'.repeat(20) })], [job('rescued')]);
        await at.call('launchRun', CRATER);
        expect(at.said).toEqual(['story.hub.sos.down.1', 'story.hub.sos.run.2']);
        expect(at.listMine).not.toHaveBeenCalled();
    });
});

describe('the word that the guild is being asked (owner 2026-12-30)', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
        ['the expedition review', 'reviewFrozenRuns', []],
        ['an SOS that holds no wallet, settled first', 'settlePurseSos', [() => true]],
    ] as const)('stands in the square through a slow answer to %s, and goes with it', async (_, step, args) => {
        vi.useFakeTimers();
        const at = square([sos()], []);
        const line = new GatheringLineService();
        let answer!: (jobs: RescueJob[]) => void;
        at.listMine.mockReturnValue(new Promise(resolve => { answer = resolve; }));
        Object.assign(at.hub, { gatheringLine: line, parkedRunUnresumable: async () => null });
        void at.call(step, ...args);
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.rescueCheckAfterMs - 1);
        expect(at.listMine).toHaveBeenCalledOnce();
        expect(line.line()).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(line.line()).toBe('rescue');
        answer([job('rescued')]);
        await vi.advanceTimersByTimeAsync(0);
        expect(line.line()).toBeNull();
        expect(at.boards).toHaveLength(step === 'reviewFrozenRuns' ? 1 : 0);
    });
});
