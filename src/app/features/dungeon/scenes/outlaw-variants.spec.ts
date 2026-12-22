import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import type { PokemonConfig } from '../../../shared/config/pokemon.config';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { gameplayRng, resetGameplayRng, seedGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { AppEvents } from '../../../shared/events';
import { captureEnemyCarry, createEntityStats, createOutlawStats, EnemySpawner, getDefaultMoveset, outlawLevel } from '../lib/turn-system';
import { CombatResolver } from '../lib/turn-system/combat-resolver';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { who } from '../lib/turn-system/log-ref';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';

/**
 * The thief and the impostor on the floor (#7152): both are outlaws, and the
 * scene's own `spawnMissionObjectives`, `placeSharedEnemy` (the party
 * follower's roster repair) and `redrawDroppedIllusion` stage them here over
 * a stand-in scene with a real `TurnEngine`, `EntityGrid` and store. What the
 * runner flag does is `runs-from-foes.spec.ts`; which species a guise can be
 * is `impostor-guise.spec.ts`. The third, the monster house outlaw, is
 * `outlaw-house.spec.ts`.
 */

const FLOOR_SEED = 0x7152_0001;
const FLOOR_LEVEL = 12;
const LEVEL = outlawLevel(FLOOR_LEVEL);
const TILE = { x: 4, y: 3 };
const ROUTE: PokemonConfig[] = ['Meowth', 'Pidgey', 'Rattata', 'Geodude', 'Oddish']
    .map(name => ({ id: getPMDSpriteInfo(name).spriteId, name }));

type Variant = Mission['variant'];
const job = (variant: Variant, target = 'Meowth'): Mission => ({
    id: `daily-${variant ?? 'plain'}`,
    kind: 'daily',
    type: 'defeat-outlaw',
    variant,
    dungeonId: 'tiny-woods',
    targetFloor: 1,
    client: 'Bidoof',
    target,
    difficulty: 1,
    reward: { money: 100, rp: 10 },
});

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function leaderBody(): DungeonEntity {
    return {
        id: 'player', speciesName: 'Machop', pokemonId: '0066', position: { x: TILE.x - 1, y: TILE.y },
        direction: 'right', stats: createEntityStats('Machop', 5), moves: [], isPlayer: true, isAlly: false,
        statuses: [], heldItem: null,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** One client standing on the job's floor. */
function client(mission: Mission, pool: PokemonConfig[] = ROUTE) {
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const grid = new EntityGrid();
    const leader = leaderBody();
    grid.add(leader);
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, {} as never);
    engine.setSpawnerContext({} as never, [], { loadPokemon: async () => null } as never, pool);
    const loads: string[][] = [];
    const lines: { key: string; params?: Record<string, unknown> }[] = [];
    vi.spyOn(store, 'addMessage').mockImplementation(((key: string, params?: Record<string, unknown>) => {
        lines.push({ key, params });
    }) as never);
    const findFreeMissionTile = vi.fn(() => ({ ...TILE }));
    const completeMission = vi.fn().mockResolvedValue(undefined);
    const handlers = new Map<string, (data: unknown) => void>();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        activeMissions: [{ mission, doc: { id: mission.id, status: 'accepted', progress: {} } }],
        sharedMissionsDone: new Set<string>(),
        missionClientTiles: new Map(), missionClientSprites: new Map(), missionItemTiles: new Map(),
        floorObjectiveIds: new Set<string>(),
        entityGrid: grid,
        playerAdapter: leader,
        turnEngine: engine,
        enemies: [] as EnemyEntity[],
        dungeonTurnStore: store,
        dungeonState: {},
        run: { isActive: () => true, enemyLevelFor: () => FLOOR_LEVEL, floorSeed: () => FLOOR_SEED, isSeeded: () => false },
        pokemonLoader: {
            loadPokemon: async (_scene: unknown, id: string, name: string) => {
                loads.push([id, name]);
                return {};
            },
        },
        findFreeMissionTile,
        spawnEscortClients: async () => undefined,
        spawnStoryGuest: async () => undefined,
        seededModifier: () => null,
        enemyBodiesLoading: new Set<string>(),
        enemyBodyRetryAt: new Map<string, number>(),
        enemyDriftStrikes: new Map<string, number>(),
        floorSync: { defeatReportPending: () => false, sharedEnemyRoster: () => null },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        // ── the defeat handler ──
        onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        session: { isActive: () => false },
        saveService: { completeMission },
        noteShinyKnockedOut: () => undefined,
        markMissionObjectiveDone: vi.fn(),
    });
    engine.onIllusionDropped = body => call(scene, 'redrawDroppedIllusion', body);
    const id = `outlaw-${mission.id}`;
    return {
        scene, engine, loads, lines, findFreeMissionTile, completeMission, handlers, leader,
        outlaw: () => engine.getAllEnemies().find(e => e.id === id) as EnemyEntity,
        stage: () => call(scene, 'spawnMissionObjectives') as Promise<void>,
        /** The follower's roster repair, for a body it lost. */
        rebuild: (hp?: number) => call(scene, 'placeSharedEnemy', {
            enemyId: id, species: mission.target, level: LEVEL, at: { ...TILE }, shiny: false, hp,
        }) as Promise<EnemyEntity | null>,
        hit: (hit: { damage: number; miss?: boolean }) => {
            const foe = engine.getAllEnemies().find(e => e.id === id);
            CombatResolver.applyReplicatedHit(leader, foe, 'Tackle', hit, false, engine);
        },
    };
}

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => {
    vi.restoreAllMocks();
    resetGameplayRng();
});

const spriteOf = (species: string) => [getPMDSpriteInfo(species).spriteId, species];

describe('staging an outlaw', () => {
    it.each<[Variant, string, boolean]>([
        [undefined, 'outlaw-here', false],
        ['thief', 'thief-here', true],
    ])('%s: says %s, runs from the team: %s, drawn as itself', async (variant, line, runs) => {
        const c = client(job(variant));
        await c.stage();
        expect(c.outlaw().stats.runsFromFoes === true).toBe(runs);
        expect(c.outlaw().stats.illusion).toBeUndefined();
        expect(c.loads).toEqual([spriteOf('Meowth')]);
        expect(c.lines).toEqual([{ key: `dungeon.log.mission.${line}`, params: { target: 'Meowth' } }]);
    });

    it('an impostor is drawn and named as a species of the floor, and its line names only who is wanted', async () => {
        const c = client(job('impostor'));
        await c.stage();
        const outlaw = c.outlaw();
        const guise = outlaw.stats.illusion!.species;
        expect(ROUTE.map(entry => entry.name)).toContain(guise);
        expect(guise).not.toBe('Meowth');
        expect(who(outlaw).name).toBe(guise);
        expect(c.loads).toEqual([spriteOf(guise)]);
        expect(outlaw.speciesName).toBe('Meowth');
        expect(outlaw.stats.runsFromFoes).toBeUndefined();
        expect(c.lines).toEqual([{ key: 'dungeon.log.mission.impostor-here', params: { target: 'Meowth' } }]);
        expect({ ...outlaw.stats, illusion: undefined })
            .toEqual({ ...createOutlawStats('Meowth', LEVEL), illusion: undefined });
    });

    it('an impostor with nobody to pass for is an ordinary outlaw', async () => {
        for (const pool of [[], [ROUTE[0]]]) {
            const c = client(job('impostor'), pool);
            await c.stage();
            expect(c.outlaw().stats.illusion).toBeUndefined();
            expect(c.loads).toEqual([spriteOf('Meowth')]);
            expect(c.lines.map(l => l.key)).toEqual(['dungeon.log.mission.outlaw-here']);
        }
    });

    it('draws one tile and nothing else from the gameplay stream, whatever the job', async () => {
        const next = async (variant: Variant) => {
            const c = client(job(variant));
            seedGameplayRng(7152);
            await c.stage();
            expect(c.findFreeMissionTile).toHaveBeenCalledOnce();
            return gameplayRng();
        };
        seedGameplayRng(7152);
        const untouched = gameplayRng();
        for (const variant of [undefined, 'thief', 'impostor'] as const) expect(await next(variant)).toBe(untouched);
    });
});

describe("an impostor's guise", () => {
    it('survives a miss and a hit that takes nothing, and ends on the first that takes HP', async () => {
        const c = client(job('impostor'));
        await c.stage();
        const guise = c.outlaw().stats.illusion!.species;
        c.hit({ damage: 0, miss: true });
        c.hit({ damage: 0 });
        expect(who(c.outlaw()).name).toBe(guise);
        expect(c.loads).toHaveLength(1);

        const redraw = vi.spyOn(c.outlaw(), 'swapVisual').mockImplementation(() => undefined);
        vi.spyOn(c.outlaw(), 'updateStatusIndicator').mockImplementation(() => undefined);
        c.hit({ damage: 1 });
        expect(c.outlaw().stats.illusion).toBeUndefined();
        expect(who(c.outlaw()).name).toBe('Meowth');
        await vi.waitFor(() => expect(redraw).toHaveBeenCalledOnce());
        expect(c.loads[1]).toEqual(spriteOf('Meowth'));
    });

    it("a strike this screen resolves does the same: the leader's miss keeps it, the hit ends it", async () => {
        const c = client(job('impostor'));
        await c.stage();
        vi.spyOn(c.outlaw(), 'swapVisual').mockImplementation(() => undefined);
        vi.spyOn(c.outlaw(), 'updateStatusIndicator').mockImplementation(() => undefined);
        const chop = () => CombatResolver.resolve(
            c.leader, { type: 'attack', moveName: 'Cross Chop', direction: 'right' }, c.engine,
        );
        setGameplayRng(() => 0.999);
        const [miss] = chop();
        expect(miss).toMatchObject({ damage: 0, hit: false });
        expect(miss.messages.map(line => line.key)).toEqual(['dungeon.log.combat.missed']);
        expect(c.outlaw().stats.illusion).toBeDefined();
        setGameplayRng(() => 0.5);
        expect(chop()[0].damage).toBeGreaterThan(0);
        expect(c.outlaw().stats.illusion).toBeUndefined();
    });
});

describe('the same outlaw on every screen', () => {
    it.each<Variant>([undefined, 'thief', 'impostor'])('%s: a body rebuilt from the roster is the one the host staged', async variant => {
        const host = client(job(variant));
        await host.stage();
        const staged = host.outlaw();
        const follower = client(job(variant));
        const rebuilt = await follower.rebuild(staged.stats.hp);
        expect(rebuilt).toBe(follower.outlaw());
        expect(rebuilt!.stats).toEqual(staged.stats);
        expect(rebuilt!.moves).toEqual(staged.moves);
        expect(rebuilt!.moves).toEqual(await getDefaultMoveset('Meowth', LEVEL));
        expect(rebuilt!.pokemonId).toBe(staged.pokemonId);
        expect(follower.loads).toEqual(host.loads);
        // The ×1.1 Attack and Defense the rebuild used to lose.
        const wild = createEntityStats('Meowth', LEVEL);
        expect(rebuilt!.stats.atk).toBeGreaterThan(wild.atk);
        expect(rebuilt!.stats.def).toBeGreaterThan(wild.def);
    });

    it('two clients that each stage the floor pick the same guise', async () => {
        const [a, b] = [client(job('impostor')), client(job('impostor'))];
        await a.stage();
        await b.stage();
        expect(a.outlaw().stats.illusion).toBeDefined();
        expect(b.outlaw().stats.illusion).toEqual(a.outlaw().stats.illusion);
    });

    it('a guise already dropped does not come back on a hurt body, and a hurt thief still runs', async () => {
        const impostor = client(job('impostor'));
        const body = await impostor.rebuild(5);
        expect(body!.stats.hp).toBe(5);
        expect(body!.stats.illusion).toBeUndefined();
        expect(impostor.loads).toEqual([spriteOf('Meowth')]);
        expect((await client(job('thief')).rebuild(5))!.stats.runsFromFoes).toBe(true);
    });

    it('an outlaw whose job this client does not hold is rebuilt plain, with an outlaw\'s stats', async () => {
        const c = client(job('impostor'));
        Object.assign(c.scene, { activeMissions: [] });
        expect((await c.rebuild())!.stats).toEqual(createOutlawStats('Meowth', LEVEL));
    });

    it('a wild Zoroark that comes back hurt comes back as itself, an unhurt one in its guise', async () => {
        const wild = (hp: number) => {
            const c = client(job(undefined));
            return call(c.scene, 'placeSharedEnemy', {
                enemyId: 'enemy-3', species: 'Zoroark', level: 20, at: { ...TILE }, shiny: false, hp,
            }) as Promise<EnemyEntity>;
        };
        expect((await wild(-1)).stats.illusion).toBeDefined();
        expect((await wild(3)).stats.illusion).toBeUndefined();
    });

    it('a leader switch keeps the guise and the flag, and a dropped guise stays dropped', async () => {
        const switched = async (outlaw: EnemyEntity) => {
            const loads: string[][] = [];
            const loader = { loadPokemon: async (_s: unknown, id: string, name: string) => (loads.push([id, name]), {}) };
            const [body] = await EnemySpawner.respawnCarried(
                {} as never, new EntityGrid(), loader as never, captureEnemyCarry([outlaw]),
            );
            return { body, loads };
        };
        const thief = client(job('thief'));
        await thief.stage();
        expect((await switched(thief.outlaw())).body.stats).toEqual(thief.outlaw().stats);

        const impostor = client(job('impostor'));
        await impostor.stage();
        const guise = impostor.outlaw().stats.illusion!;
        const kept = await switched(impostor.outlaw());
        expect(kept.body.stats.illusion).toEqual(guise);
        expect(kept.loads).toEqual([spriteOf(guise.species)]);

        vi.spyOn(impostor.outlaw(), 'swapVisual').mockImplementation(() => undefined);
        vi.spyOn(impostor.outlaw(), 'updateStatusIndicator').mockImplementation(() => undefined);
        impostor.hit({ damage: 1 });
        const bare = await switched(impostor.outlaw());
        expect(bare.body.stats.illusion).toBeUndefined();
        expect(bare.loads).toEqual([spriteOf('Meowth')]);
    });
});

describe('defeating one', () => {
    it.each<Variant>(['thief', 'impostor'])('%s: completes the job', async variant => {
        const mission = job(variant);
        const c = client(mission);
        await c.stage();
        call(c.scene, 'setupEventHandlers');
        c.handlers.get(AppEvents.ENTITY_DEFEATED)!({ entityId: c.outlaw().id, defeatedBy: 'player' });
        expect(c.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { defeated: true });
    });
});
