import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { rescueShortcuts, type Mission } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import { stairsPrompt } from './stairs-prompt';
import { DungeonStateManager } from '../lib/dungeon-state';
import type { ShortcutOffer } from '../lib/rescue-shortcut/rescue-shortcut';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { TileInteractionHandler } from '../lib/turn-system/tile-interaction-handler';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parseRunStart } from '../../multiplayer/lib/parse';
import { parkedRunResume } from '../services/parked-resume';
import { ShortcutDialogComponent, type ShortcutAnswer } from '../ui/dialog/shortcut-dialog/shortcut-dialog.component';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import type { PmdRunState } from '../../../core/services/database/database.service';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { AppEvents, EventBus } from '../../../shared/events';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';
import { enInstant } from '../../../../testing/en-pack';
import { useRescueShortcuts } from '../../../../testing/rescue-shortcuts-switch';

/**
 * A shortcut at the stairs of a long rescue, alone (doc 105 §5, §8): the
 * engine's own question and staircase, the scene's own question, floor
 * advance, floor build and quicksave, on the real store and run. Stood in
 * for: the camera, the CDN, the turn system of the new floor and the player,
 * who answers through `dialogService`.
 *
 * An SOS from B50F of Dusk Forest, a Diamond team: `player-rescue-11` has
 * shortcuts at the stairs of B18F and B36F. The first skips 11 floors and
 * comes out on B30F, past the change of tileset on B29F.
 */
const DEF = getDungeonById('dusk-forest')!;
/** No floor built here has a Kecleon Shop on it: the scene below cannot draw a carpet. Pick another if one moves in. */
const SEED = 7920;
const STAIRS = 18;
const LANDING = 30;
const DIAMOND = 2_000;
const OFFER: ShortcutOffer = { stairsFloor: STAIRS, landing: LANDING, skipped: 11, targetFloor: 50 };
const AT = { x: 5, y: 5 };
const LANDED = 'dungeon.log.stairs.shortcut-landed';

type Call = (name: string, ...args: unknown[]) => Promise<unknown>;

function mission(id: string, targetFloor: number, over: Partial<Mission> = {}): Mission {
    return { id, type: 'rescue', kind: 'player-rescue', targetFloor, client: 'Caterpie', dungeonId: DEF.id, ...over } as Mission;
}
const accepted = (job: Mission) => ({ mission: job, doc: { id: job.id, status: 'accepted', progress: {} } });

/** A plain question is a `ConfirmData`; the shortcut's is its offer. */
interface Question {
    readonly plain?: ConfirmData;
    readonly offer?: ShortcutOffer;
    answer(value: boolean | ShortcutAnswer): void;
}

/** The visit's and the test's own listeners. */
const cleanups: (() => void)[] = [];
const tidy = () => { for (const cleanup of cleanups.splice(0)) cleanup(); };

/** A visit to `floor`: a new scene on a new run, resumed from `row` when there is one. */
function visit(floor: number, over: { def?: typeof DEF; row?: PmdRunState; jobs?: Mission[]; rankPoints?: number; clears?: number; cleared?: boolean; dueBeats?: string[] } = {}) {
    // An earlier visit is over: its scene hears no more stairs
    tidy();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const run = TestBed.inject(DungeonRunService);
    run.startRun(over.def ?? DEF, SEED);
    if (over.row) run.setResume(parkedRunResume(over.row, over.row.floorNumber));
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.resumeRunState(floor, 80, [{ itemKey: 'oran_berry', count: 3 }]);
    const state = new DungeonStateManager();
    const db = new FakeDatabaseService();
    const open: Question[] = [];
    const loaded: string[] = [];
    const party = { active: false };

    const ask = <T>(question: Omit<Question, 'answer'>, settle: (value: T) => void): Question => {
        const asked: Question = {
            ...question,
            answer: value => {
                open.splice(open.indexOf(asked), 1);
                settle(value as T);
            },
        };
        open.push(asked);
        return asked;
    };
    const dialogService = {
        ask: (data: ConfirmData) => {
            let settle!: (value: boolean) => void;
            const answer = new Promise<boolean>(resolve => (settle = resolve));
            const question = ask({ plain: data }, settle);
            return { ref: { close: (value?: boolean) => question.answer(value === true) }, answer };
        },
        open: (component: unknown, config: { data: ShortcutOffer }) => {
            expect(component).toBe(ShortcutDialogComponent);
            const closed = new Subject<ShortcutAnswer | undefined>();
            const question = ask<ShortcutAnswer>({ offer: config.data }, value => {
                closed.next(value);
                closed.complete();
            });
            return { closed, close: (value: ShortcutAnswer) => question.answer(value) };
        },
    };
    const missionsLeft: Mission[] = [];
    const scene = Object.assign(
        Object.create(DungeonScene.prototype) as object,
        fakeTileScene('atlas', dtefAtlasFrames()).scene as unknown as object,
        {
            run, db, dialogService,
            sceneVisit: {},
            currentMapName: run.floorTileset(floor),
            dungeonState: state,
            dungeonTurnStore: store,
            logger: { info: () => undefined },
            // A party here has a member on an older build: `shortcut-party.spec.ts` has the others
            session: { isActive: () => party.active, peersOnFloor: () => [], supportsShortcuts: () => false },
            progress: { whenLoaded: async () => undefined, isCleared: () => over.cleared ?? true },
            saveService: { getProfile: async () => ({ rankPoints: over.rankPoints ?? DIAMOND }) },
            townRecords: { dungeonClears: async (id: string) => (id === (over.def ?? DEF).id ? over.clears ?? 1 : 0) },
            storyDirector: { floorBeatsAt: async () => over.dueBeats ?? [] },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            auth: { isSignedIn: () => false },
            promptText: (key: string, params?: Record<string, unknown>) => enInstant(key, params),
            trans: { instant: enInstant },
            battleSfx: { play: async () => undefined },
            floorSync: { hostCarryEscorts: () => undefined },
            activeMissions: (over.jobs ?? [mission('player-rescue-11', 50)]).map(accepted),
            sharedMissionsDone: new Set(),
            foundMissionItems: new Set(),
            unfinishedFloorMissions: () => missionsLeft,
            stairsVote: null,
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            exitPlace: 0,
            bazaarStalls: [],
            bazaarStallSprites: [],
            shopCarpetSprites: [],
            dungeonLoader: {
                loadOrStandIn: async (_scene: unknown, map: string) => {
                    loaded.push(map);
                    return { mapName: map };
                },
                atlasKey: () => 'atlas',
                unloadAllExcept: () => undefined,
            },
            tilesetStandIns: () => [],
            placeStairSprites: () => undefined,
            fadeToBlack: async () => true,
            pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined,
            persistLeader: async () => undefined,
            handEscortToParty: () => undefined,
            captureCarryOver: () => undefined,
            cleanupTurnSystem: () => void call('retireLeavingQuestion'),
            clearTutorialCoach: () => undefined,
            beginFloorEntry: (entered: number) => run.notePresentOnFloor(entered),
            resolveMpSpawn: (x: number, y: number) => ({ x, y }),
            spawnLeader: () => undefined,
            followLeader: () => undefined,
            snapshotPartyVitals: () => [],
            // The new floor's turn system, as far as this spec is concerned: its quicksave
            initTurnSystem: () => call('quicksaveRun'),
            announceFloorEntry: () => undefined,
            recheckRescueReward: async () => undefined,
        },
    );
    const call: Call = (name, ...args) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(scene, ...args);

    const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
        halted: false,
        store,
        tileHandler: new TileInteractionHandler(state, store),
        regenerateOnLeaving: () => undefined,
        addMessage: (key: string, params?: Record<string, string | number>) => store.addMessage(key, params),
    }) as unknown as TurnEngine;
    Object.assign(scene, { turnEngine: engine });
    void call('wireLeavingQuestions', engine);
    let advancing: Promise<unknown> = Promise.resolve();
    const onAdvance = () => { advancing = call('leaveFloorByStairs'); };
    EventBus.on(AppEvents.FLOOR_ADVANCED, onAdvance);
    cleanups.push(() => EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance));

    return {
        scene: scene as unknown as { shortcutPending?: unknown; exitPlace: number; currentMapName: string },
        run, store, state, loaded, open, party, missionsLeft, call,
        /** Step onto the floor's stairs and answer what they ask, one answer for each question. */
        async stairs(...answers: (boolean | ShortcutAnswer)[]) {
            const asked: Question[] = [];
            const step = (engine as unknown as { resolveStairsStep(offer: object): Promise<boolean> })
                .resolveStairsStep({ kind: 'plain', at: AT });
            for (const answer of answers) {
                await vi.waitFor(() => expect(open).toHaveLength(1));
                asked.push(open[0]);
                open[0].answer(answer);
            }
            const left = await step;
            await advancing;
            expect(open).toEqual([]);
            return { left, asked };
        },
        /** Step onto the stairs and leave the question standing. */
        async standing() {
            const step = (engine as unknown as { resolveStairsStep(offer: object): Promise<boolean> })
                .resolveStairsStep({ kind: 'plain', at: AT });
            await vi.waitFor(() => expect(open).toHaveLength(1));
            return { step, question: open[0] };
        },
        logged: (key: string) => store.messages().filter(line => (line as { key?: string }).key === key),
        /** Go on to `to` as if on foot. */
        async walkTo(to: number) {
            while (store.floorNumber() < to) await call('advanceFloor');
        },
        async row(): Promise<PmdRunState> {
            return JSON.parse(JSON.stringify(await db.getRunState(DEF.id))) as PmdRunState;
        },
        /** The floor as built: its tileset, and everything the seed laid. */
        built: () => ({
            tileset: (scene as unknown as { currentMapName: string }).currentMapName,
            stairs: state.getStairLocations(),
            traps: state.getTrapLocations(),
            items: state.getItemLocations().map(({ x, y }) => ({ x, y })),
            terrain: ((scene as unknown as { dungeonGenerationResult: { generationSteps: { dungeon_data: { list_tiles: { terrain_flags: { terrain_type: number } }[][] } }[] } })
                .dungeonGenerationResult.generationSteps.at(-1)!.dungeon_data.list_tiles)
                .map(column => column.map(tile => tile.terrain_flags.terrain_type).join('')).join('\n'),
        }),
    };
}

afterEach(() => {
    tidy();
    resetGameplayRng();
});

describe('with the switch off', () => {
    useRescueShortcuts(false);

    it('the stairs ask exactly today\'s question, at once, and lead one floor down', async () => {
        const at = visit(STAIRS);
        const standing = at.standing();
        // Not a tick later: nothing is read for it
        expect(at.open.map(({ plain }) => plain)).toEqual([stairsPrompt(enInstant)]);
        const { step, question } = await standing;
        question.answer(false);
        expect(await step).toBe(false);
        const { left, asked } = await at.stairs(true);
        expect(left).toBe(true);
        expect(asked[0].offer).toBeUndefined();
        expect(at.store.floorNumber()).toBe(STAIRS + 1);
        expect(at.run.shortcutRecord()).toEqual({});
        expect(at.logged(LANDED)).toEqual([]);
    });
});

describe('a shortcut at the stairs (doc 105)', () => {
    useRescueShortcuts(true);

    it('is asked instead of Proceed / Cancel, and taken, comes out on its landing floor', async () => {
        const at = visit(STAIRS);
        const { left, asked } = await at.stairs('shortcut');
        expect(asked).toEqual([expect.objectContaining({ offer: OFFER })]);
        expect(left).toBe(true);
        expect(at.store.floorNumber()).toBe(LANDING);
        expect([at.run.floorsSkipped(), at.run.shortcutLanding()]).toEqual([11, LANDING]);
        expect(at.logged(LANDED)).toEqual([expect.objectContaining({ params: { floor: LANDING, count: 11 } })]);
        // …and is spent: the next stairs lead one floor down
        await at.stairs(true);
        expect(at.store.floorNumber()).toBe(LANDING + 1);
        expect(at.logged(LANDED)).toHaveLength(1);
    });

    it('"Take the stairs" goes one floor down and skips nothing', async () => {
        const at = visit(STAIRS);
        expect((await at.stairs('stairs')).left).toBe(true);
        expect(at.store.floorNumber()).toBe(STAIRS + 1);
        expect(at.run.shortcutRecord()).toEqual({});
        expect(at.logged(LANDED)).toEqual([]);
    });

    it('"Stay here" costs nothing, and a step off and back asks again', async () => {
        const at = visit(STAIRS);
        for (let i = 0; i < 2; i++) {
            const { left, asked } = await at.stairs('stay');
            expect(left).toBe(false);
            expect(asked[0].offer).toEqual(OFFER);
        }
        expect(at.store.floorNumber()).toBe(STAIRS);
        expect(at.logged('dungeon.log.stairs.stayed')).toHaveLength(2);
        expect((await at.stairs('shortcut')).left).toBe(true);
        expect(at.store.floorNumber()).toBe(LANDING);
    });

    it('the floor it lands on is the one reached on foot, across a tileset section', async () => {
        const onFoot = visit(LANDING - 1);
        await onFoot.walkTo(LANDING);
        const jumped = visit(STAIRS);
        await jumped.stairs('shortcut');
        expect(jumped.built()).toEqual(onFoot.built());
        expect(jumped.built().stairs.length).toBeGreaterThan(0);
        // Nothing between the two was built or fetched
        expect(DEF.tilesetSections).toEqual([{ tileset: 'DuskForest2', fromFloor: 29 }]);
        expect(jumped.loaded).toEqual(['DuskForest2']);
    });

    describe('a reload', () => {
        it('on the same floor meets the same shortcut', async () => {
            const first = visit(STAIRS - 1);
            await first.walkTo(STAIRS);
            await first.stairs('stay');
            const again = visit(STAIRS, { row: await first.row() });
            const { asked } = await again.stairs('shortcut');
            expect(asked[0].offer).toEqual(OFFER);
            expect(again.store.floorNumber()).toBe(LANDING);
        });

        it('after a landing keeps the floors skipped, and the next shortcut counts them', async () => {
            const first = visit(STAIRS);
            await first.stairs('shortcut');
            const row = await first.row();
            expect(row).toMatchObject({ floorNumber: LANDING, shortcuts: { skipped: 11, landing: LANDING } });

            const NEXT = 36;
            const back = visit(NEXT, { row });
            expect([back.run.floorsSkipped(), back.run.shortcutLanding()]).toEqual([11, LANDING]);
            const { asked } = await back.stairs('shortcut');
            const { landing, skipped } = asked[0].offer!;
            expect(back.run.floorsSkipped()).toBe(11 + skipped);
            // Less than half of the way in all
            expect(11 + skipped).toBeLessThan(25);
            expect((await back.row()).shortcuts).toEqual({ skipped: 11 + skipped, landing });
        });
    });

    it('leaving with unpaid Kecleon goods is a theft, as by the stairs', async () => {
        const at = visit(STAIRS);
        const thefts: unknown[] = [];
        const onTheft = (theft: unknown) => void thefts.push(theft);
        EventBus.on(AppEvents.KECLEON_THEFT, onTheft);
        cleanups.push(() => EventBus.off(AppEvents.KECLEON_THEFT, onTheft));
        at.store.holdForPurchase({ itemKey: 'reviver_seed', count: 1, price: 800, from: { x: 1, y: 1 } });
        await at.stairs('stay');
        expect(thefts).toEqual([]);
        await at.stairs('shortcut');
        expect(thefts).toEqual([{ value: 800 }]);
        expect(at.store.shopTheftValue()).toBe(800);
        expect(at.store.floorNumber()).toBe(LANDING);
    });

    describe('there is none, and the stairs ask today\'s question', () => {
        const plain = async (at: ReturnType<typeof visit>) => {
            const { asked } = await at.stairs(false);
            expect(asked.map(({ plain: data }) => data)).toEqual([stairsPrompt(enInstant)]);
        };

        it.each([
            ['on another floor', STAIRS + 1, {}],
            ['below Diamond', STAIRS, { rankPoints: DIAMOND - 1 }],
            ['in a dungeon never cleared', STAIRS, { cleared: false }],
            ['with no rescue', STAIRS, { jobs: [] }],
            ['with another job too near to land above it', STAIRS, { jobs: [mission('player-rescue-11', 50), mission('b', 28, { type: 'escort', kind: 'daily' })] }],
        ] as const)('%s', async (_name, floor, over) => {
            await plain(visit(floor, over as Parameters<typeof visit>[1]));
        });

        it('in the room of a hidden or sealed staircase, which has the number of its floor', async () => {
            const at = visit(STAIRS);
            at.scene.exitPlace = 1;
            await plain(at);
        });

        it('in a party with an older build in it', async () => {
            const at = visit(STAIRS);
            at.party.active = true;
            await plain(at);
        });
    });

    it('a story scene due on the way keeps the landing above it', async () => {
        // The Lost and Found waits on B20F of Silent Chasm
        const def = getDungeonById('silent-chasm')!;
        const from = 8;
        const rescueId = Array.from({ length: 5_000 }, (_, i) => `player-rescue-${i}`).find(id =>
            rescueShortcuts({ rescueId: id, targetFloor: 98, rankTier: 5 }).some(at => at.stairsFloor === from && at.lengthRoll > 0.9))!;
        const landingWith = async (dueBeats: string[]) => {
            const { asked } = await visit(from, { def, dueBeats, jobs: [mission(rescueId, 98)] }).stairs('stay');
            return asked[0].offer!.landing;
        };
        expect(await landingWith([])).toBeGreaterThan(20);
        expect(await landingWith(['act4.lost-and-found'])).toBe(19);
    });

    it('an open job on this floor asks "leave anyway?" first, and leaves by the stairs', async () => {
        const at = visit(STAIRS);
        at.missionsLeft.push(mission('here', STAIRS));
        const { asked } = await at.stairs(true);
        expect(asked[0].plain?.title).toBe(enInstant('story.dungeon.leaveMission.title'));
        expect(at.store.floorNumber()).toBe(STAIRS + 1);
    });

    describe('the floor takes the question away', () => {
        it('with the floor going: nothing leaves, nothing is said, and nothing is held for the next one', async () => {
            const at = visit(STAIRS);
            const { step } = await at.standing();
            await at.call('retireLeavingQuestion');
            expect(at.open).toEqual([]);
            expect(await step).toBe(false);
            expect(at.scene.shortcutPending).toBeUndefined();
            expect(at.logged('dungeon.log.stairs.stayed')).toEqual([]);
        });

        it('a floor torn down before the question opened opens none', async () => {
            const at = visit(STAIRS);
            const step = at.stairs();
            await at.call('retireLeavingQuestion');
            expect((await step).left).toBe(false);
        });

        it('a shortcut taken and never walked goes with it: the next way down is one floor', async () => {
            const at = visit(STAIRS);
            at.scene.shortcutPending = { from: STAIRS, landing: LANDING };
            await at.call('retireLeavingQuestion');
            await at.call('advanceFloor');
            expect(at.store.floorNumber()).toBe(STAIRS + 1);
        });
    });

    it('a team below Diamond has it from its tenth clear of the dungeon on, and tells whoever joins', async () => {
        const nine = await visit(STAIRS, { rankPoints: 0, clears: 9 }).stairs(false);
        expect(nine.asked[0].plain).toEqual(stairsPrompt(enInstant));
        const ten = visit(STAIRS, { rankPoints: 0, clears: 10 });
        const { asked } = await ten.stairs('stay');
        expect(asked[0].offer).toEqual(OFFER);
        // The tier is all a member needs, also one on a build from before clears counted
        expect(ten.run.shortcutsTold()).toEqual({ shortcuts: { rankTier: 5, skipped: 0, landing: 0 } });
    });

    it('a teammate who joins the run is told its jobs still open, and works out the same shortcut', async () => {
        const whole = { difficulty: 5, reward: { money: 100, rp: 10 }, target: 'Caterpie' } as Partial<Mission>;
        const gone = mission('player-rescue-done', 12, whole);
        const at = visit(STAIRS, { jobs: [gone, mission('player-rescue-11', 50, whole)], dueBeats: ['act4.lost-and-found'] });
        await at.call('settleShortcutWord');
        (at.scene as unknown as { activeMissions: { doc: { status: string } }[] }).activeMissions[0].doc.status = 'completed';
        await at.call('shareJobsForShortcuts');
        const told = parseRunStart(JSON.parse(JSON.stringify(at.run.describeForParty(STAIRS))))!;
        expect(told).toMatchObject({ shortcuts: { rankTier: 5, skipped: 0, landing: 0 }, storyFloors: ['act4.lost-and-found'] });
        // Its story is only for the rule: with no beat named, nobody stages it
        expect(told).not.toHaveProperty('storyBeat');
        expect(told.missions?.map(({ id }) => id)).toEqual(['player-rescue-11']);

        // The joiner's own rank is no Diamond's
        const joiner = visit(STAIRS, { jobs: told.missions, rankPoints: 0 });
        joiner.run.followShortcuts(told);
        const { asked } = await joiner.stairs('stay');
        expect(asked[0].offer).toEqual(OFFER);
    });

    it('an older build that joined while the question stood: the stairs are asked about instead', async () => {
        const at = visit(STAIRS);
        const { step, question } = await at.standing();
        at.party.active = true;
        question.answer('shortcut');
        await vi.waitFor(() => expect(at.open).toHaveLength(1));
        expect(at.open[0].plain).toEqual(stairsPrompt(enInstant));
        at.open[0].answer(false);
        expect(await step).toBe(false);
    });
});
