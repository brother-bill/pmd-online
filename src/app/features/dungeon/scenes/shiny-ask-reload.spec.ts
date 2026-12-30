import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { DatabaseService, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A page that closes between a shiny's knockout and the Pokémon on the
 * roster: at every point the shiny is neither lost nor there twice.
 *
 * The engine, the run, the save and the database's own methods are real, over
 * an in-memory save. A "page" is a scene with an engine and a run of its own
 * over that one save: a reload drops one and resumes the parked row in the
 * next, and two tabs are two of them side by side.
 */

const DUNGEON = 'tiny-woods';
const FLOOR = 2;
const SEED = 4242;
const SHINY = { id: 'enemy-4', species: 'Rattata', level: 7, moves: ['Tackle', 'Tail Whip'], x: 5, y: 3, draw: 9 };

type Any = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Any)[method].apply(scene, args);

let db: FakeDatabaseService;
let save: SaveService;

function body(over: Partial<DungeonEntity> & { id: string }): DungeonEntity {
    return {
        speciesName: SHINY.species, pokemonId: '0019', position: { x: SHINY.x, y: SHINY.y }, direction: 'down',
        stats: createEntityStats(SHINY.species, SHINY.level), moves: [...SHINY.moves], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        playFaint: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

const parked = () => db.getRunState(DUNGEON);
const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero');

/** One page in the run: fresh on the floor with the shiny standing, or resuming the parked row. */
async function page(from: 'fresh' | 'resume' = 'fresh') {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(getDungeonById(DUNGEON)!, SEED);
    if (from === 'resume') {
        const row = (await parked())!;
        run.setResume(parkedRunResume(row, row.floorNumber));
    } else {
        await db.saveRunState({
            dungeonId: DUNGEON, runSeed: SEED, floorNumber: FLOOR, belly: 80, inventory: [], status: 'active',
            rescueJobId: null, ...run.coatRecord(FLOOR),
        });
    }
    const log: string[] = [];
    const store = {
        addMessage: (line: string | { key: string }) => log.push(typeof line === 'string' ? line : line.key),
        syncEntities: vi.fn(), setPhase: vi.fn(), inventory: () => [], floorNumber: () => FLOOR, turnNumber: () => 1,
        belly: () => 100, currentWeather: () => null, allyTactic: () => 'normal',
    };
    const grid = new EntityGrid();
    const leader = body({
        id: 'player', speciesName: 'Pikachu', position: { x: 4, y: 3 }, stats: createEntityStats('Pikachu', 8), isPlayer: true, isAlly: true,
    });
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => ({ type: 1 }) } as never, leader as never,
        { getTileStateAt: () => null, isShopTileAt: () => false, getStairLocations: () => [] } as never,
    );
    grid.add(leader);
    const shiny = body({ id: SHINY.id, isShiny: true, coatDraw: SHINY.draw });
    if (from === 'fresh') {
        grid.add(shiny);
        engine.setEnemies([shiny]);
    }
    Object.assign(engine, { running: true });
    vi.spyOn(engine as unknown as { awardExperience: () => Promise<void> }, 'awardExperience').mockResolvedValue(undefined);

    /** The questions this page put to the player, each waiting for its answer. */
    const questions: { title: string; answer: (yes: boolean) => void }[] = [];
    const placed: { entry: PmdRosterEntry; at: unknown }[] = [];
    const reported: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        turnEngine: engine, entityGrid: grid, playerAdapter: leader, dungeonTurnStore: store, run, db, saveService: save,
        session: { selfId: 'me', isActive: () => false, peers: () => [] },
        trans: { instant: (key: string) => key },
        dialogService: {
            confirm: (data: { title: string }) => {
                // No nickname: the second question is `recruit-nickname-ask.spec.ts`'s
                if (data.title === 'story.dungeon.recruit.nickname.title') return Promise.resolve(false);
                return new Promise<boolean>(answer => questions.push({ title: data.title, answer }));
            },
        },
        battleSfx: { play: async () => undefined },
        crashReports: { reportRejection: (where: string) => () => reported.push(where) },
        acquisitionRun: null, acquisitionRefusalsSaid: new Set<string>(),
        inBossArena: () => false, ringWalkable: () => () => true, freeTileNear: () => ({ x: 1, y: 1 }),
        spawnAllyEntity: async (entry: PmdRosterEntry, at: unknown) => {
            placed.push({ entry, at });
            return true;
        },
    });
    engine.onWildRecruit = recruit => call(scene, 'offerWildRecruit', recruit) as Promise<'party' | 'storage' | null>;
    engine.onRecruitPassed = coat => void call(scene, 'closeRecruitAsk', coat);
    return {
        scene, engine, run, log, questions, placed, reported,
        /** The blow lands: the shiny is at zero and the scene has heard of it, its faint still to play. */
        hit: async (by = 'player') => {
            shiny.stats.hp = 0;
            call(scene, 'noteShinyKnockedOut', shiny.id, by === 'player');
            await db.saveSettled();
        },
        /** …and the engine settles the faint, up to the question. */
        faint: async (killer: DungeonEntity = leader) => {
            const done = engine.defeatEntity(shiny, killer);
            if (killer === leader) await asked(questions, 1);
            return done;
        },
        /** What the floor build does with the parked questions, once the floor is up. */
        askAgain: () => call(scene, 'askOpenRecruits') as Promise<void>,
        openAsks: async () => ((await parked())?.recruitAsks ?? []).length,
    };
}

const asked = (questions: readonly unknown[], times: number) => vi.waitFor(() => expect(questions).toHaveLength(times));

/** The shiny is beaten and its question is on the screen. */
async function questionOpen() {
    const first = await page();
    await first.hit();
    const settled = first.faint();
    await asked(first.questions, 1);
    return { ...first, settled };
}

beforeEach(async () => {
    db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    save = TestBed.inject(SaveService);
    await db.store['pmdRoster'].insert({
        id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
    });
    await save.updateProfile({ heroRosterId: 'hero' });
});
afterEach(() => vi.restoreAllMocks());

describe('the page closes before the player has answered', () => {
    it('the question is on the parked run, in the write that marks the shiny knocked out', async () => {
        const first = await page();
        const patches: string[][] = [];
        const { pmdRunState } = db.store;
        const findOne = pmdRunState.findOne.bind(pmdRunState);
        vi.spyOn(pmdRunState, 'findOne').mockImplementation(id => {
            const query = findOne(id);
            return { ...query, exec: async () => {
                const doc = await query.exec();
                return doc && { ...doc, incrementalPatch: (patch: Record<string, unknown>) => {
                    patches.push(Object.keys(patch).sort());
                    return doc.incrementalPatch(patch);
                } };
            } };
        });
        await first.hit();
        expect(patches).toEqual([['coatsTaken', 'recruitAsks']]);
        const { species, level, moves, x, y, draw } = SHINY;
        expect((await parked())?.recruitAsks).toEqual([{ species, level, moves, x, y, draw, floor: FLOOR }]);
    });

    it.each([
        ['while the shiny was still fainting', async () => { await (await page()).hit(); }],
        ['with the question on the screen', async () => { await questionOpen(); }],
    ])('%s: the resume asks again, and a yes brings that same Pokémon, once', async (_when, stopHere) => {
        await stopHere();
        const back = await page('resume');
        expect(back.run.coatsTakenOn(FLOOR)).toEqual([SHINY.draw]);
        const done = back.askAgain();
        await asked(back.questions, 1);
        expect(back.questions[0].title).toBe('story.dungeon.recruit.title-shiny');
        expect(back.log).toEqual(['dungeon.log.recruit.offer-shiny']);
        back.questions[0].answer(true);
        await done;

        const [entry, ...more] = await recruits();
        expect(more).toEqual([]);
        expect(entry).toMatchObject({ species: SHINY.species, level: SHINY.level, moves: SHINY.moves, shiny: true, origin: 'wild' });
        await db.saveSettled();
        expect(await back.openAsks()).toBe(0);
        expect(back.reported).toEqual([]);

        const again = await page('resume');
        await again.askAgain();
        expect(again.questions).toEqual([]);
        expect(await recruits()).toHaveLength(1);
    });

    it('it stands up on the tile it fell on, or beside the leader when that is taken', async () => {
        await questionOpen();
        await save.updateProfile({ storyFlags: {} });
        vi.spyOn(save, 'addToRoster').mockImplementation(async species => ({ id: 'new', species, partySlot: 1, shiny: true }) as PmdRosterEntry);
        const back = await page('resume');
        const done = back.askAgain();
        await asked(back.questions, 1);
        back.questions[0].answer(true);
        await done;
        expect(back.placed.map(p => p.at)).toEqual([{ x: SHINY.x, y: SHINY.y }]);

        const ask = { ...SHINY, floor: FLOOR };
        expect(call(back.scene, 'openAskTile', { ...ask, x: 4, y: 3 })).toEqual({ x: 1, y: 1 });
        expect(call(back.scene, 'openAskTile', { ...ask, floor: FLOOR + 1 })).toEqual({ x: 1, y: 1 });
    });

    it('a second reload over the same question asks once more; a no closes it for good', async () => {
        await questionOpen();
        const second = await page('resume');
        void second.askAgain();
        await asked(second.questions, 1);

        const third = await page('resume');
        const done = third.askAgain();
        await asked(third.questions, 1);
        third.questions[0].answer(false);
        await done;
        await db.saveSettled();
        expect(await third.openAsks()).toBe(0);
        expect(await recruits()).toEqual([]);
        const fourth = await page('resume');
        await fourth.askAgain();
        expect(fourth.questions).toEqual([]);
    });

    it('any park in between carries it: the floor\'s quicksave, a Rest, an SOS', async () => {
        const open = await questionOpen();
        expect(open.run.coatRecord(FLOOR).recruitAsks).toHaveLength(1);
        expect(open.run.coatRecord(FLOOR + 1).recruitAsks).toHaveLength(1);
    });

    it('a dialog that a Rest closed is no answer', async () => {
        const open = await questionOpen();
        open.run.endRun();
        open.questions[0].answer(false);
        await open.settled;
        await db.saveSettled();
        expect(await open.openAsks()).toBe(1);
    });
});

describe('the page closes after the yes', () => {
    it.each(['noteShinyTaken', 'closeRunRecruitAsk'])('before %s: it is on the roster, and the resume does not ask', async step => {
        const open = await questionOpen();
        if (step === 'noteShinyTaken') vi.spyOn(save, 'noteShinyTaken').mockReturnValueOnce(new Promise(() => undefined));
        else vi.spyOn(db as unknown as { closeRunRecruitAsk: () => Promise<void> }, 'closeRunRecruitAsk').mockReturnValueOnce(new Promise(() => undefined));
        open.questions[0].answer(true);
        await vi.waitFor(async () => expect(await recruits()).toHaveLength(1));
        expect(await open.openAsks()).toBe(1);

        const back = await page('resume');
        await back.askAgain();
        expect(back.questions).toEqual([]);
        expect(await recruits()).toHaveLength(1);
        await db.saveSettled();
        expect(await back.openAsks()).toBe(0);
    });

    it('…and one that left the roster before the resume is not asked about again', async () => {
        const open = await questionOpen();
        vi.spyOn(save, 'noteShinyTaken').mockReturnValueOnce(new Promise(() => undefined));
        open.questions[0].answer(true);
        await vi.waitFor(async () => expect(await recruits()).toHaveLength(1));
        await save.removeFromRoster([(await recruits())[0].id]);

        const back = await page('resume');
        await back.askAgain();
        expect(back.questions).toEqual([]);
        expect(await recruits()).toEqual([]);
    });

    it('a plain wild is on the roster while its slot is still being asked for', async () => {
        const one = await page();
        Object.assign(one.scene, {
            acquisitionRun: { runId: one.run.runInstanceId(), grant: { runKey: 'run' } },
            guildRegistry: { requestSlot: () => new Promise(() => undefined) },
        });
        void call(one.scene, 'offerWildRecruit', { species: 'Whismur', level: 4, moves: ['Pound'], position: { x: 3, y: 3 } });
        await asked(one.questions, 1);
        one.questions[0].answer(true);
        await vi.waitFor(async () => expect(await recruits()).toHaveLength(1));
        expect((await recruits())[0]).toMatchObject({ species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' });
    });
});

describe('two tabs, and a run given up from the board', () => {
    async function twoTabs() {
        const first = await questionOpen();
        const second = await page('resume');
        const done = second.askAgain();
        await asked(second.questions, 1);
        return { first, second, done };
    }

    it('a yes in both brings one', async () => {
        const { first, second, done } = await twoTabs();
        first.questions[0].answer(true);
        second.questions[0].answer(true);
        await Promise.all([first.settled, done]);
        expect(await recruits()).toHaveLength(1);
        expect([...first.reported, ...second.reported]).toEqual([]);
    });

    it('both writing at the very same moment still bring one', async () => {
        const { first, second, done } = await twoTabs();
        // A real insert refuses an id that is there, which the double does not
        const roster = db.store['pmdRoster'];
        const insert = roster.insert.bind(roster);
        vi.spyOn(roster, 'insert').mockImplementation(async doc => {
            if (await roster.findOne(String(doc['id'])).exec()) throw new Error('CONFLICT');
            return insert(doc);
        });
        const read = save.getRoster.bind(save);
        const before = await read();
        vi.spyOn(save, 'getRoster').mockResolvedValueOnce(before).mockResolvedValueOnce(before);
        first.questions[0].answer(true);
        second.questions[0].answer(true);
        await Promise.all([first.settled, done]);
        expect(await recruits()).toHaveLength(1);
    });

    it('a yes in one, the Pokémon set free, then a yes in the other: none comes back', async () => {
        const { first, second, done } = await twoTabs();
        first.questions[0].answer(true);
        await first.settled;
        await save.removeFromRoster([(await recruits())[0].id]);
        second.questions[0].answer(true);
        await done;
        expect(await recruits()).toEqual([]);
    });

    it('a tab that parks the run again after the other one answered does not bring the question back', async () => {
        const { first, second } = await twoTabs();
        first.questions[0].answer(true);
        await first.settled;
        await db.saveRunState({ ...(await parked())!, ...second.run.coatRecord(FLOOR) });
        expect(await first.openAsks()).toBe(1);

        const back = await page('resume');
        await back.askAgain();
        expect(back.questions).toEqual([]);
        expect(await recruits()).toHaveLength(1);
    });

    it('given up with the question open: the question goes with the run, and a yes in the tab still open brings one', async () => {
        const open = await questionOpen();
        await db.clearRunState(DUNGEON);
        open.questions[0].answer(true);
        await open.settled;
        expect(await recruits()).toHaveLength(1);
        expect(await parked()).toBeNull();
    });

    it('given up after it joined, and the same run entered again with no parked row: it is plain there, and never asks twice', async () => {
        const open = await questionOpen();
        const salt = open.run.coatSalt(1);
        open.questions[0].answer(true);
        await open.settled;
        await db.clearRunState(DUNGEON);

        const again = await page();
        again.run.setCoatSalt(salt);
        const met = call(again.scene, 'runMet') as Parameters<SaveService['shiniesTaken']>[0];
        again.run.setShiniesJoined(await save.shiniesTaken(met));
        expect(again.run.coatsTakenOn(FLOOR)).toEqual([SHINY.draw]);
        expect(again.run.coatsTakenOn(FLOOR + 1)).toEqual([]);
        // …and should a host stand it up shiny here all the same
        await again.hit();
        await again.engine.defeatEntity(body({ id: SHINY.id, isShiny: true, coatDraw: SHINY.draw }), undefined);
        expect(await call(again.scene, 'offerWildRecruit', {
            species: SHINY.species, level: SHINY.level, moves: SHINY.moves, position: { x: 5, y: 3 }, shiny: true, coat: { floor: FLOOR, draw: SHINY.draw },
        })).toBeNull();
        expect(again.questions).toEqual([]);
        expect(await recruits()).toHaveLength(1);
    });

    it('the same seed played again is another run, whose shiny asks', async () => {
        const open = await questionOpen();
        open.questions[0].answer(true);
        await open.settled;
        const other = await questionOpen();
        other.questions[0].answer(true);
        await other.settled;
        expect(await recruits()).toHaveLength(2);
    });
});

describe('who is asked about at all', () => {
    it('an ally\'s kill leaves no question, and one the leader did not land after all takes it off', async () => {
        const one = await page();
        await one.hit('ally-1');
        expect(await one.openAsks()).toBe(0);
        expect((await parked())?.coatsTaken).toEqual([SHINY.draw]);

        const two = await page();
        await two.hit();
        expect(await two.openAsks()).toBe(1);
        await two.faint(body({ id: 'ally-1', isAlly: true, position: { x: 9, y: 9 } }));
        await db.saveSettled();
        expect(await two.openAsks()).toBe(0);
        expect(two.questions).toEqual([]);
    });

    it('a mode that recruits nobody writes none', async () => {
        const one = await page();
        one.engine.onWildRecruit = undefined;
        await one.hit();
        expect(await one.openAsks()).toBe(0);
    });

    it('a full roster says so and closes the question, as it always has', async () => {
        const one = await page();
        vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
        await one.hit();
        await one.engine.defeatEntity(one.engine.findEnemyBody(SHINY.id)!, (one.scene as { playerAdapter: DungeonEntity }).playerAdapter);
        expect(one.log).toContain('story.register.cap.wild');
        expect(one.questions).toEqual([]);
        await db.saveSettled();
        expect(await one.openAsks()).toBe(0);
        expect(BALANCE.rosterCap).toBeGreaterThan(0);
    });
});
