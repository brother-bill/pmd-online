import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { CHASM_CREW, storyDescentDungeon, storyDescentFor } from '../../story/config/story-descents.config';
import { bossWaveBreak } from '../config/boss-encounters.config';
import { PECHARUNT_FIRST } from './keeper-scenes.act4';
import { keeperSceneKeys } from './keeper-scene';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { AppEvents, EventBus } from '../../../shared/events';

/**
 * Pecharunt's Phase 1 is three waves of the re-bound Loyal Three, one at a
 * time (doc 71 A4-5c, `boss-waves.ts`): Pecharunt stands beside Okidogi,
 * each wave's fall says its line and stands the next on its tile, and the
 * fight ends when Pecharunt and the last wave have fallen. Driven over a
 * stand-in `DungeonScene`, as `boss-forme-phases.spec.ts` drives Deoxys.
 */

type Floor = BossFloor & Record<string, unknown>;

const CHASM_DESCENT = storyDescentFor('silent-chasm', 'act4.pecharunt')!;
const CHASM = storyDescentDungeon(getDungeonById('silent-chasm')!, CHASM_DESCENT);

function harness(opts: { party?: boolean; kind?: readonly string[] } = {}) {
    const grid = new EntityGrid();
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => {
        const sprite = { scene: {}, destroy: vi.fn(), setTint: vi.fn() };
        const shadow = { scene: {}, destroy: vi.fn() };
        return { sprite, shadow } as unknown as ReturnType<PMDAnimationDriver['initSprites']>;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => {});
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => {});
    vi.spyOn(EnemyEntity.prototype, 'dressAsForme').mockImplementation(() => {});
    const board: EnemyEntity[] = [];
    const engine = {
        getAllEnemies: () => [...board],
        addReplicatedEnemy: vi.fn((enemy: EnemyEntity) => {
            board.push(enemy);
            return true;
        }),
        replaceEnemy: vi.fn((previous: EnemyEntity, next: EnemyEntity) => {
            board.splice(board.indexOf(previous), 1, next);
            return true;
        }),
        isLive: () => true,
        addMessage: vi.fn(),
        recheckAnnihilation: vi.fn(),
    };
    const say = vi.fn().mockResolvedValue({});
    const errors: unknown[] = [];
    const kind = new Set(opts.kind ?? []);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        player: {},
        entityGrid: grid,
        turnEngine: engine,
        playerAdapter: { holdPrompt: () => vi.fn() },
        bossArena: { bossSpawns: [{ x: 9, y: 4 }, { x: 11, y: 4 }] },
        run: {
            dungeon: () => CHASM,
            descent: () => CHASM_DESCENT,
            runInstanceId: () => 'run-1',
            runSeed: () => 42,
            contentsRunSeed: () => 42,
            bossLevel: () => 60,
            guardianStrength: () => undefined,
            dl: () => 30,
            isRaid: () => false,
            isPit: () => false,
            isActive: () => true,
        },
        storyState: { getChoice: async (id: string) => (kind.has(id) ? 'kind' : null) },
        dungeonTurnStore: { floorNumber: () => 40, setCutsceneActive: vi.fn() },
        session: { isActive: () => !!opts.party, peers: () => [] },
        pokemonLoader: {
            loadPokemon: vi.fn(async () => ({ getCurrentVariantId: () => '0000' })),
        },
        crashReports: { reportRejection: () => (error: unknown) => errors.push(error) },
        storySay: { say, close: vi.fn() },
        buildDungeonStoryScript: async () => ({
            as: (speaker: object) => (key: string, emotion: string) => ({ text: key, speaker: { ...speaker, emotion } }),
            hero: (key: string) => ({ text: key }),
            partner: (key: string) => ({ text: key }),
            narrator: (key: string) => ({ text: key }),
        }),
        floorEncounterStage: () => null,
        seedFloorSyncEnemies: vi.fn(),
        _cutsceneActive: false,
    });
    const floor = (scene as unknown as { bossFloor: Floor }).bossFloor;
    /** A body leaves the board as the engine takes it off: the board first, then the hook. */
    const fall = (enemy: EnemyEntity) => {
        board.splice(board.indexOf(enemy), 1);
        floor.waveLeftBoard(enemy);
    };
    return { scene, floor, grid, board, engine, fall, say, errors };
}

/** Let the wave change in flight finish (its load and its line). */
async function settle(floor: BossFloor): Promise<void> {
    await vi.waitFor(() => expect(floor.waveSnapshot()?.changing).toBe(false));
}

const said = (say: ReturnType<typeof vi.fn>) => say.mock.calls.map(([lines]) => (lines as { text: string }[]).map(line => line.text));

describe('Pecharunt\'s Phase 1 in three waves (doc 71 A4-5c)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('opens on Pecharunt beside Okidogi alone, under spawnBosses\' own ids', async () => {
        const h = harness();
        const bosses = await h.floor.spawnBosses();
        expect(bosses.map(b => [b.id, b.speciesName])).toEqual([['boss-0', 'Pecharunt'], ['boss-1', 'Okidogi']]);
        expect(bosses.map(b => b.position)).toEqual([{ x: 9, y: 4 }, { x: 11, y: 4 }]);
        expect(h.floor.waveSnapshot()).toEqual({ members: ['Okidogi', 'Munkidori', 'Fezandipiti'], index: 0, standing: 0, changing: false });
    });

    it('stands Munkidori, then Fezandipiti, on the fallen wave\'s tile at full HP, each fall saying its line in its own face', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        okidogi.position = { x: 7, y: 5 };

        h.fall(okidogi);
        // The board still holds Pecharunt; the change is in flight.
        expect(h.floor.waveSnapshot()?.changing).toBe(true);
        await settle(h.floor);
        const munkidori = h.board[1];
        expect([munkidori.id, munkidori.speciesName]).toEqual(['boss-1-wave-1', 'Munkidori']);
        expect(munkidori.position).toEqual({ x: 7, y: 5 });
        expect(munkidori.stats.hp).toBe(munkidori.stats.maxHp);
        expect(munkidori.isBoss).toBe(true);
        expect(h.engine.addMessage).toHaveBeenCalledWith('dungeon.log.boss.wave', { name: 'Munkidori' });
        expect(h.scene.seedFloorSyncEnemies).toHaveBeenCalledOnce();
        const [lines] = h.say.mock.calls[0] as [{ text: string; speaker: Record<string, unknown> }[]];
        expect(lines.map(line => line.text)).toEqual(['story.act4.pecharunt.first.waves.okidogi']);
        expect(lines[0].speaker).toMatchObject({ species: 'Okidogi', dexNo: 1014, emotion: 'Pain' });

        munkidori.position = { x: 8, y: 6 };
        h.fall(munkidori);
        await settle(h.floor);
        expect(h.board.map(b => [b.id, b.speciesName])).toEqual([['boss-0', 'Pecharunt'], ['boss-1-wave-2', 'Fezandipiti']]);
        expect(h.board[1].position).toEqual({ x: 8, y: 6 });

        h.fall(h.board[1]);
        await settle(h.floor);
        // The last wave says its line; nothing stands after it.
        expect(h.board.map(b => b.id)).toEqual(['boss-0']);
        expect(said(h.say)).toEqual([
            ['story.act4.pecharunt.first.waves.okidogi'],
            ['story.act4.pecharunt.first.waves.munkidori'],
            ['story.act4.pecharunt.first.waves.fezandipiti'],
        ]);
        expect(h.floor.waveSnapshot()).toMatchObject({ index: 2, standing: 2, changing: false });
        expect(h.errors).toEqual([]);
    });

    it('stands nothing for Pecharunt\'s own fall, and never stands a wave twice from one body', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        h.fall(pecharunt);
        expect(h.floor.waveSnapshot()?.changing).toBe(false);
        h.fall(okidogi);
        await settle(h.floor);
        h.floor.waveLeftBoard(okidogi);
        await settle(h.floor);
        expect(h.engine.addReplicatedEnemy).toHaveBeenCalledOnce();
    });

    it('says a teammate\'s quick second fall after the first line closes, never two boxes at once', async () => {
        const h = harness();
        let closeFirst = () => {};
        h.say.mockImplementationOnce(() => new Promise(resolve => (closeFirst = () => resolve({}))));
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        h.fall(okidogi);
        // Munkidori stands while Okidogi's line is still up, and falls at once.
        await vi.waitFor(() => expect(h.board.map(b => b.id)).toContain('boss-1-wave-1'));
        h.fall(h.board[1]);
        await vi.waitFor(() => expect(h.board.map(b => b.id)).toContain('boss-1-wave-2'));
        expect(h.say).toHaveBeenCalledOnce();
        closeFirst();
        await settle(h.floor);
        expect(said(h.say)).toEqual([
            ['story.act4.pecharunt.first.waves.okidogi'],
            ['story.act4.pecharunt.first.waves.munkidori'],
        ]);
    });

    it('holds the annihilation gate while a wave changes, the last one\'s line included', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        h.fall(pecharunt);
        h.fall(okidogi);
        expect(h.floor.holdForNextWave()).toBe(true);
        await settle(h.floor);
        expect(h.floor.holdForNextWave()).toBe(false);
        h.fall(h.board[0]);
        await settle(h.floor);
        h.fall(h.board[0]);
        expect(h.floor.holdForNextWave()).toBe(true);
        await settle(h.floor);
        // Pecharunt and the last wave have fallen: nothing holds the end, and the gate is asked again.
        expect(h.board).toEqual([]);
        expect(h.floor.holdForNextWave()).toBe(false);
        expect(h.engine.recheckAnnihilation).toHaveBeenCalled();
    });

    it('weakens each wave the team was kind to, solo (`loyal-mercy`)', async () => {
        const plain = harness();
        const [, okidogiPlain] = await plain.floor.spawnBosses();
        plain.board.push(okidogiPlain);
        plain.fall(okidogiPlain);
        await settle(plain.floor);
        const munkidoriPlain = plain.board[0].stats.maxHp;
        vi.restoreAllMocks();

        const kind = harness({ kind: ['loyal-mercy-okidogi', 'loyal-mercy-munkidori'] });
        const [pecharunt, okidogi] = await kind.floor.spawnBosses();
        kind.board.push(okidogi);
        kind.fall(okidogi);
        await settle(kind.floor);
        const munkidori = kind.board[0];
        expect(pecharunt.stats.maxHp).toBeGreaterThan(0);
        expect(okidogi.stats.maxHp).toBeLessThan(okidogiPlain.stats.maxHp);
        expect(munkidori.stats.maxHp).toBeLessThan(munkidoriPlain);
        expect(munkidori.stats.maxHp / munkidoriPlain).toBeCloseTo(BALANCE.loyalMercyHpScale, 1);
    });

    it('reads no mercy in a party: every client builds the same HP', async () => {
        const solo = harness();
        const [, okidogiSolo] = await solo.floor.spawnBosses();
        vi.restoreAllMocks();
        const party = harness({ party: true, kind: ['loyal-mercy-okidogi'] });
        const [, okidogiParty] = await party.floor.spawnBosses();
        expect(okidogiParty.stats.maxHp).toBe(okidogiSolo.stats.maxHp);
    });

    it('restores the carried wave and its HP on a same-floor rebuild, and stands no fallen wave', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        h.fall(okidogi);
        await settle(h.floor);
        const munkidori = h.board[1];
        const rebuilt = await h.floor.spawnBosses([
            { id: 'boss-0', position: { x: 2, y: 2 }, hp: 30 },
            { id: munkidori.id, position: { x: 3, y: 2 }, hp: 11 },
        ]);
        expect(rebuilt.map(b => [b.id, b.speciesName, b.stats.hp])).toEqual([
            ['boss-0', 'Pecharunt', 30],
            ['boss-1-wave-1', 'Munkidori', 11],
        ]);
        expect(h.floor.waveSnapshot()).toMatchObject({ index: 1, standing: 1 });
    });

    it('stands no wave on a floor rebuilt after the last one fell', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        h.fall(okidogi);
        await settle(h.floor);
        h.fall(h.board[1]);
        await settle(h.floor);
        h.fall(h.board[1]);
        await settle(h.floor);
        const rebuilt = await h.floor.spawnBosses([{ id: 'boss-0', position: { x: 2, y: 2 }, hp: 30 }]);
        expect(rebuilt.map(b => b.id)).toEqual(['boss-0']);
    });

    it('stands the wave that was still loading when the floor was rebuilt, on the fallen one\'s tile', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        okidogi.position = { x: 6, y: 6 };
        h.fall(okidogi);
        // The change starts, and the floor is rebuilt (a new engine) before it lands.
        Object.assign(h.scene, { turnEngine: { ...h.engine, recheckAnnihilation: vi.fn() } });
        const rebuilt = await h.floor.spawnBosses([{ id: 'boss-0', position: { x: 9, y: 4 }, hp: 50 }]);
        expect(rebuilt.map(b => [b.id, b.speciesName])).toEqual([['boss-0', 'Pecharunt'], ['boss-1-wave-1', 'Munkidori']]);
        expect(rebuilt[1].position).toEqual({ x: 6, y: 6 });
        expect(rebuilt[1].stats.hp).toBe(rebuilt[1].stats.maxHp);
    });

    it('replaces a plain copy the roster repair stood under the wave\'s id, keeping its HP', async () => {
        const h = harness();
        const [pecharunt, okidogi] = await h.floor.spawnBosses();
        h.board.push(pecharunt, okidogi);
        const copy = { id: 'boss-1-wave-1', speciesName: 'Munkidori', stats: { hp: 5 } } as unknown as EnemyEntity;
        h.fall(okidogi);
        h.board.push(copy);
        await settle(h.floor);
        expect(h.engine.replaceEnemy).toHaveBeenCalledWith(copy, expect.objectContaining({ id: 'boss-1-wave-1' }));
        expect(h.board[1].isBoss).toBe(true);
        expect(h.board[1].stats.hp).toBe(5);
    });

    it('has no waves on any other boss floor', async () => {
        const h = harness();
        Object.assign(h.scene.run, { dungeon: () => getDungeonById('silent-chasm'), descent: () => undefined });
        expect(h.floor.waveSnapshot()).toBeNull();
        expect(h.floor.holdForNextWave()).toBe(false);
    });
});

describe('Pecharunt\'s waves in the scene spec', () => {
    it('says each friend\'s break line mid-fight, not in the outro, and keeps every key the spec can speak', () => {
        for (const member of CHASM_CREW.slice(1)) {
            expect(bossWaveBreak('silent-chasm', member.species), member.species).not.toBeNull();
        }
        expect(bossWaveBreak('silent-chasm', 'Pecharunt')).toBeNull();
        const outro = JSON.stringify(PECHARUNT_FIRST.outro);
        expect(outro).not.toContain('waves.okidogi');
        expect(outro).toContain('waves.0');
        expect(keeperSceneKeys(PECHARUNT_FIRST)).toEqual(
            expect.arrayContaining(['okidogi', 'munkidori', 'fezandipiti'].map(who => `story.act4.pecharunt.first.waves.${who}`)),
        );
    });
});

/** The waves as a real `TurnEngine` fights them: the engine's hook and gate, as `DungeonScene` wires them. */
describe('Dev tools\' Defeat every enemy on Pecharunt\'s waves', () => {
    afterEach(() => vi.restoreAllMocks());

    it('fells Pecharunt and every wave in turn through the real defeat, and wins once, after the last', async () => {
        const h = harness();
        const store = { inventory: () => [], addMessage: () => undefined, setEndReason: vi.fn(), endDungeon: vi.fn(), syncEntities: vi.fn() };
        const release = vi.fn();
        const playerAdapter = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 1, y: 3 },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 30),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
            lockInput: vi.fn(),
            holdPrompt: vi.fn(() => release),
        };
        const engine = new TurnEngine(store as never, h.grid, { getTileAt: () => ({ type: 2 }) } as never, playerAdapter as never, {} as never);
        (engine as unknown as { running: boolean }).running = true;
        engine.setAnnihilationVictory(true);
        engine.setAnnihilationGate(() => !h.floor.holdForNextForme() && !h.floor.holdForNextWave());
        engine.onEnemyLeftBoard = enemy => h.floor.waveLeftBoard(enemy);
        const wins: string[][] = [];
        const won = vi.fn(() => {
            wins.push(engine.getAllEnemies().map(e => e.id));
        });
        engine.onAnnihilationVictory = won;
        Object.assign(h.scene, { turnEngine: engine });
        vi.spyOn(EnemyEntity.prototype, 'playFaint').mockResolvedValue(undefined);
        const fallen: string[] = [];
        const onDefeat = (data: { entityId: string }) => fallen.push(data.entityId);
        EventBus.on(AppEvents.ENTITY_DEFEATED, onDefeat);
        try {
            engine.setEnemies(await h.floor.spawnBosses());
            const felled = await h.floor.resolveWholeFightForDev(false, next => engine.debugDefeatAllEnemies({ next }));
            expect(felled).toBe(4);
            expect(fallen).toEqual(['boss-0', 'boss-1', 'boss-1-wave-1', 'boss-1-wave-2']);
            expect(h.say).not.toHaveBeenCalled();
            expect(won).toHaveBeenCalledOnce();
            expect(wins).toEqual([[]]);
            expect(engine.isLive()).toBe(false);
            expect(h.errors).toEqual([]);
        } finally {
            EventBus.off(AppEvents.ENTITY_DEFEATED, onDefeat);
        }
    });
});
