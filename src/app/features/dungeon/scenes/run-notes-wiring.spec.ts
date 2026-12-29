import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { DungeonScene } from './dungeon.scene';
import { DEF, SEED, enter, stopEntry } from '../../../../testing/dungeon-entry';
import { EnemySpawner, PlayerEntityAdapter } from '../lib/turn-system';
import { PLAY_NUMBERS_KEY, readPlayNumbers } from '../../../core/services/play-numbers/play-numbers-state';
import { PlayNumbersService, provideRunNotes } from '../../../core/services/play-numbers/play-numbers.service';
import { RUN_NOTES, type RunNotes, type RunStart } from '../../../core/services/play-numbers/run-notes';
import { AppEvents } from '../../../shared/events';
import { resetGameplayRng } from '../../../shared/lib/util/rng';

/** What the dungeon tells the player numbers (`RunNotes`), through its own code. */
describe('the dungeon notes its runs', () => {
    const progress = { isCleared: () => false };

    beforeEach(() => {
        localStorage.clear();
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
        vi.spyOn(PlayerEntityAdapter.prototype, 'waitForAction').mockReturnValue(new Promise(() => undefined));
    });

    afterEach(() => {
        stopEntry();
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    function listen() {
        const calls: [string, ...unknown[]][] = [];
        const hear = (name: string) => (...args: unknown[]) => void calls.push([name, ...args]);
        const notes = {
            begin: hear('begin'), floorReached: hear('floorReached'), requestFinished: hear('requestFinished'),
            walkedOut: hear('walkedOut'),
            itemUsed: hear('itemUsed'), itemReturned: hear('itemReturned'), felledBy: hear('felledBy'), closed: hear('closed'), reopened: hear('reopened'), endedFromTown: hear('endedFromTown'),
        } satisfies RunNotes;
        TestBed.configureTestingModule({ providers: [{ provide: RUN_NOTES, useValue: notes }] });
        return { notes, calls };
    }

    const begun = (calls: [string, ...unknown[]][]) => calls.filter(([name]) => name === 'begin').map(([, start]) => start as RunStart);

    it('says so once the first floor stands, with the team that is on it', async () => {
        const { notes, calls } = listen();
        const { run } = await enter('Bulbasaur', false, { runNotes: notes, progress, allyRoster: new Map([['partner', {}]]) });
        expect(calls).toEqual([['begin', {
            runId: run.runInstanceId(), mode: 'expedition', dungeon: DEF.id, seed: SEED,
            floor: 1, boss: false, players: 1, team: 2, level: 8, first: true, resumed: false, bag: [],
        }]]);
    });

    it('leaves an escort client out of the team, counts the party, and knows a cleared dungeon', async () => {
        const { notes, calls } = listen();
        await enter('Bulbasaur', false, {
            runNotes: notes, progress: { isCleared: () => true },
            session: new Proxy({ isActive: () => false, peers: () => [{}, {}] }, { get: (own, key) => Reflect.get(own, key) as unknown ?? (() => undefined) }),
        }, run => run.notePartyPresence(true));
        expect(begun(calls)).toMatchObject([{ team: 1, players: 3, first: false }]);
    });

    it('names a run that carries a player\'s SOS a rescue', async () => {
        const { notes, calls } = listen();
        await enter('Bulbasaur', false, { runNotes: notes, progress, activeMissions: [{ mission: { id: 'player-rescue-42', type: 'rescue' } }] });
        expect(begun(calls)).toMatchObject([{ mode: 'rescue', dungeon: DEF.id }]);
    });

    it('says a parked run comes back', async () => {
        const { notes, calls } = listen();
        await enter('Bulbasaur', false, { runNotes: notes, progress, resumedStoryGuest: async () => null }, run =>
            run.setResume({ floor: 3, belly: 80, inventory: [] }));
        expect(begun(calls)).toMatchObject([{ floor: 3, resumed: true }]);
    });

    it('says each new floor, and nothing for the same floor built again', async () => {
        const { notes, calls } = listen();
        const { store, run, rebuild } = await enter('Bulbasaur', false, { runNotes: notes, progress });
        calls.length = 0;
        await rebuild(true);
        expect(calls).toEqual([]);
        store.advanceFloor();
        await rebuild();
        expect(calls).toEqual([['floorReached', 2, false, 1]]);
        run.enterBossFloor();
        store.advanceFloor();
        await rebuild();
        expect(calls.at(-1)).toEqual(['floorReached', 3, true, 1]);
    });

    it('closes with the reason and the floor, once, and reopens on a revive', async () => {
        const { notes, calls } = listen();
        const { store } = await enter('Bulbasaur', false, { runNotes: notes, progress });
        calls.length = 0;
        store.setEndReason('defeat');
        store.endDungeon();
        store.endDungeon();
        store.resumeDungeon();
        store.setEndReason('clear');
        store.endDungeon();
        expect(calls).toEqual([['closed', 'defeat', 1, null], ['reopened'], ['closed', 'clear', 1, null]]);
    });

    /** The scene's `SUSPEND_RUN` handler, over a run of the given kind. */
    async function rest(kind: { isTutorial?: boolean; isDojo?: boolean; isSeeded?: boolean }) {
        const { notes, calls } = listen();
        const handlers = new Map<string, () => Promise<void>>();
        DungeonScene.prototype['setupEventHandlers'].call({
            input: {}, debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            runNotes: notes,
            run: {
                isActive: () => true, sparring: () => null,
                isTutorial: () => !!kind.isTutorial, isSeeded: () => !!kind.isSeeded, isDojo: () => !!kind.isDojo,
            },
            dungeonTurnStore: { setEndReason: (reason: string) => calls.push(['reason', reason]) },
            turnEngine: { stop: () => calls.push(['stop']) },
            leaveDebugRun: () => calls.push(['leave']),
        } as unknown as DungeonScene);
        await handlers.get(AppEvents.SUSPEND_RUN)!();
        return calls;
    }

    it('a dojo bout and the tutorial walked out of are given up, said before they close', async () => {
        expect(await rest({ isDojo: true })).toEqual([['walkedOut'], ['reason', 'defeat'], ['stop']]);
        expect(await rest({ isTutorial: true })).toEqual([['walkedOut'], ['leave']]);
        // A daily or weekly run closes as an escape, which is giving up already.
        expect(await rest({ isSeeded: true })).toEqual([['reason', 'escape'], ['stop']]);
    });

    it('writes nothing and sends nothing while turns are played', async () => {
        TestBed.configureTestingModule({ providers: [provideRunNotes()] });
        const notes = TestBed.inject(PlayNumbersService);
        notes.start();
        let turns = 12;
        let atRest: () => void = () => undefined;
        const played = new Promise<void>(resolve => { atRest = resolve; });
        let floorUp: () => void = () => undefined;
        const begun = new Promise<void>(resolve => { floorUp = resolve; });
        vi.spyOn(PlayerEntityAdapter.prototype, 'waitForAction').mockImplementation(async () => {
            await begun;
            if (turns-- > 0) return { type: 'wait' };
            atRest();
            return new Promise(() => undefined);
        });
        const { store } = await enter('Bulbasaur', false, { runNotes: notes, progress, spawnPartyAllies: async () => undefined });
        const before = localStorage.getItem(PLAY_NUMBERS_KEY);
        expect(readPlayNumbers().open).toMatchObject([{ dungeon: DEF.id, floor: 1, end: null }]);
        const write = vi.spyOn(Storage.prototype, 'setItem');
        const from = store.turnNumber();
        floorUp();
        await played;
        expect(store.turnNumber()).toBeGreaterThanOrEqual(from + 12);
        notes.requestFinished();
        expect(write.mock.calls.filter(([key]) => key.startsWith('pmd.playNumbers'))).toEqual([]);
        expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBe(before);
        TestBed.inject(HttpTestingController).expectNone(request => request.url.includes('play-numbers'));
    });
});
