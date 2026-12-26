import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import Phaser from 'phaser';

import { HubWorldScene } from './hub-world.scene';
import { SceneCatalog, type SceneClass } from '../../../../core/scenes/scene-catalog';
import { CONNECTION_HEALTH } from '../../../../core/services/scene/connection-health';
import { SCENE_LOADING_RELOAD, SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { ExpeditionRow } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { GatheringLineService } from '../../services/gathering-line.service';
import { WorldMapHereService } from '../../services/world-map-here.service';

/**
 * A run started in the square whose dungeon never came up (player report
 * 2026-12-26: a parked run that could not be resumed).
 *
 * Resume starts the run first and fetches the dungeon second. When the
 * dungeon's code did not arrive, the loading card went and the player stood
 * in the square again with that run still marked as being played. From then
 * on the board's Resume / review did nothing, no square entry offered the
 * parked run, and only a reload cleared it.
 *
 * The run, the loading card and the handoff here are the real ones. Only the
 * dungeon's chunk is the spec's to answer.
 */

const PARKED = {
    id: 'mt-thunder',
    dungeonId: 'mt-thunder',
    runSeed: 4242,
    floorNumber: 5,
    belly: 60,
    inventory: [{ itemKey: 'oran_berry', count: 5 }],
    status: 'active',
    rescueJobId: null,
    updatedAt: '2026-12-26T10:00:00.000Z',
} as unknown as PmdRunState;

class DungeonStub {}

/** A fetch of the dungeon's chunk, for the test to answer. */
interface Chunk {
    resolve(scene: unknown): void;
    reject(error: Error): void;
}

describe('a run whose dungeon never came up', () => {
    let loading: SceneLoadingService;
    let run: DungeonRunService;
    let reloadPage: ReturnType<typeof vi.fn<() => void>>;
    /** One answer per fetch of the dungeon's chunk. */
    let chunks: Chunk[];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        reloadPage = vi.fn<() => void>();
        TestBed.configureTestingModule({ providers: [
            { provide: CONNECTION_HEALTH, useValue: signal('good') },
            { provide: SCENE_LOADING_RELOAD, useValue: reloadPage },
        ] });
        loading = TestBed.inject(SceneLoadingService);
        run = TestBed.inject(DungeonRunService);
        chunks = [];
    });

    afterEach(() => {
        loading.clear();
        run.endRun();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    function square() {
        const boards: ExpeditionRow[][] = [];
        const cleared: string[] = [];
        const answers: unknown[] = [];
        const crashReports = { ...fakeCrashReports(), captureDegradation: vi.fn() };
        const catalog = new SceneCatalog([{
            [Scenes.Dungeon]: {
                load: () => new Promise<SceneClass>((resolve, reject) => {
                    chunks.push({ resolve: scene => resolve(scene as SceneClass), reject });
                }),
            },
        }]);
        const phaser = { leaving: false };
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 1,
            departing: false,
            player: { inputLocked: false },
            auth: { accountVersion: 1 },
            events: new Phaser.Events.EventEmitter(),
            load: { state: 0 },
            input: { enabled: true },
            scene: { key: Scenes.HubWorld, isActive: () => true },
            sys: { isActive: () => true, isTransitioning: () => phaser.leaving, settings: { isTransition: false } },
            sceneLoading: loading,
            sceneCatalog: catalog,
            crashReports,
            run,
            awaitRejoinFollow: async () => undefined,
            rescueOffers: { reconcile: async () => undefined },
            rescue: { listMine: async () => [] },
            storyState: { hasBeat: async () => false },
            storyDirector: { bossBeatAt: async () => null },
            session: { isActive: () => false },
            save: { holdSosWallets: async () => undefined },
            db: {
                listRunStates: async () => [PARKED],
                clearRunState: async (id: string) => { cleared.push(id); },
            },
            dialogService: {
                open: (_dialog: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                    boards.push(config.data.rows);
                    return { closed: of(answers.shift()) };
                },
            },
            packForRun: async () => undefined,
            settleFloorBoosts: async () => undefined,
            signalCarriedRescues: () => undefined,
            pitGate: { cancel: () => undefined },
            gatheringLine: new GatheringLineService(),
            worldMapHere: TestBed.inject(WorldMapHereService),
            addInjectableSceneIfNotExists: async (key: string) => key,
            transitionToKey: vi.fn(() => { phaser.leaving = true; return true; }),
        }) as unknown as {
            departing: boolean;
            hubVisitId: number;
            player: { inputLocked: boolean };
            input: { enabled: boolean };
            transitionToKey: ReturnType<typeof vi.fn>;
            changeScene(): Promise<void>;
        };
        // What the board's Resume / review asks for (`OPEN_EXPEDITION_REVIEW`).
        const review = async (answer?: 'resume'): Promise<void> => {
            if (answer) answers.push({ action: answer, state: PARKED });
            await (HubWorldScene.prototype['reviewFrozenRuns'] as (this: unknown) => Promise<void>).call(hub);
            await settle();
        };
        // The global rejection handler takes a failed handoff's error in the
        // game; here it is taken off the launch that nobody awaits.
        const handOff = hub.changeScene;
        hub.changeScene = function (this: unknown) { return handOff.call(hub).catch(() => undefined); };
        return { hub, boards, cleared, crashReports, review };
    }

    const settle = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
    const { timeLimitMs, coverMs } = BALANCE.sceneLoading;

    it('the chunk fails: once the card is gone the board offers the parked run again', async () => {
        const { hub, boards, cleared, review } = square();
        await review('resume');
        expect(run.dungeon()?.id).toBe('mt-thunder');
        chunks[0].reject(new Error('Failed to fetch dynamically imported module'));
        await settle();
        expect(loading.curtain()).toMatchObject({ stalled: true, canRetry: true });

        await settle(timeLimitMs);
        expect(loading.curtain()).toBeNull();
        expect(run.isActive()).toBe(false);
        expect(hub.departing).toBe(false);

        await review();
        expect(boards).toHaveLength(2);
        expect(boards[1]).toEqual([{ state: PARKED }]);
        // The parked row, and the bag in it, were never touched.
        expect(cleared).toEqual([]);
    });

    it('the chunk is still on its way at the time limit: the square is the player\'s again, and Resume works', async () => {
        const { hub, boards, crashReports, review } = square();
        await review('resume');
        expect(hub.player.inputLocked).toBe(true);

        await settle(timeLimitMs);
        expect(loading.curtain()).toBeNull();
        expect(hub.departing).toBe(false);
        expect(hub.player.inputLocked).toBe(false);
        expect(hub.input.enabled).toBe(true);
        expect(run.isActive()).toBe(false);
        // …and the next report from this player says so.
        expect(crashReports.captureDegradation).toHaveBeenCalledWith(
            'hub/dungeon-not-entered', expect.any(String), expect.objectContaining({ 'run.id': 'mt-thunder' }),
        );

        await review('resume');
        expect(boards).toHaveLength(2);
        // The first request's answer comes in now: it opens nothing, and it
        // does not touch the second one's card.
        chunks[0].reject(new Error('late'));
        await settle();
        expect(loading.curtain()).toMatchObject({ target: Scenes.Dungeon, stalled: false });
        expect(hub.transitionToKey).not.toHaveBeenCalled();

        chunks[1].resolve(DungeonStub);
        await settle(coverMs);
        expect(hub.transitionToKey).toHaveBeenCalledOnce();
        expect(run.dungeon()?.id).toBe('mt-thunder');
        expect(run.peekResumeFloor()).toBe(5);
    });

    it('Try again on the card goes into the same run, its resume still armed', async () => {
        const { hub, review } = square();
        await review('resume');
        chunks[0].reject(new Error('offline'));
        await settle();
        const runId = run.runInstanceId();

        loading.retry();
        await settle();
        expect(run.isActive()).toBe(true);
        expect(hub.departing).toBe(true);
        chunks[1].resolve(DungeonStub);
        await settle(coverMs);

        expect(hub.transitionToKey).toHaveBeenCalledOnce();
        expect(run.runInstanceId()).toBe(runId);
        expect(run.hasResume()).toBe(true);
        await settle(timeLimitMs);
        expect(run.isActive()).toBe(true);
    });

    // The browser keeps a failed import for the life of the page: asking again
    // sends no request, so Try again could never work, on any connection.
    it('a chunk that did not download: Try again reloads the page rather than importing it again', async () => {
        const { review } = square();
        await review('resume');
        chunks[0].reject(new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-X.js'));
        await settle();
        expect(reloadPage).not.toHaveBeenCalled();

        loading.retry();
        await settle();
        expect(reloadPage).toHaveBeenCalledOnce();
        expect(chunks).toHaveLength(1);
    });

    it('Try again that fails too leaves no run behind either', async () => {
        const { boards, review } = square();
        await review('resume');
        chunks[0].reject(new Error('offline'));
        await settle();
        loading.retry();
        await settle();
        await settle(timeLimitMs);
        expect(run.isActive()).toBe(false);
        await review();
        expect(boards).toHaveLength(2);
    });

    it('Main menu on the card, then Play: the square it enters is in no run, and offers the parked one', async () => {
        const { hub, boards, review } = square();
        await review('resume');
        chunks[0].reject(new Error('offline'));
        await settle();
        // Main menu: the square shuts down with the card, and Play enters it again.
        hub.hubVisitId++;
        loading.clear();
        await settle();
        (HubWorldScene.prototype['dropUnenteredRun'] as (this: unknown) => void).call(hub);

        expect(run.isActive()).toBe(false);
        await review();
        expect(boards).toHaveLength(2);
    });

    it('a party run that never came up is not one this player left: the party can still be followed in', () => {
        run.startRun(getDungeonById('mt-thunder')!, 4242);
        run.notePartyPresence(true);
        expect(run.partyRun()).toBe(true);
        run.dropUnentered();
        expect(run.isActive()).toBe(false);
        expect(run.leftThisSession('mt-thunder', 4242)).toBe(false);
    });

    it('a dungeon that does come up keeps its run', async () => {
        const { hub, crashReports, review } = square();
        await review('resume');
        chunks[0].resolve(DungeonStub);
        await settle(coverMs);
        expect(hub.transitionToKey).toHaveBeenCalledOnce();
        await settle(timeLimitMs);
        expect(run.isActive()).toBe(true);
        expect(crashReports.captureDegradation).not.toHaveBeenCalled();
    });
});
