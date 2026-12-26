import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats, createFoeStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats, FoeStrength } from '../lib/turn-system/entity-types';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { bossHpMultiplier } from '../../multiplayer/lib/run-entrants';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/**
 * A Pit foe's strength through the scene (doc 106 §3, PD-3): the trial's
 * guardian, and the body a party member builds for a foe its host names. The
 * wild Pokémon and the mini boss are `pit-mini-boss-floor.spec.ts`.
 */

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

let run: DungeonRunService;

beforeEach(() => {
    TestBed.configureTestingModule({});
    run = TestBed.inject(DungeonRunService);
    run.startPitRun(7);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => {
        const part = () => ({ scene: {}, destroy: vi.fn() });
        return { sprite: part(), shadow: part() } as never;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

/** The guardian of the trial on `floor`, as the arena stands it up for one player alone. */
async function guardianOn(floor: number): Promise<EnemyEntity> {
    run.pitAdvanceTo(floor);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        player: {},
        entityGrid: new EntityGrid(),
        bossArena: { bossSpawns: [{ x: 4, y: 4 }] },
        run,
        dungeonTurnStore: { floorNumber: () => floor },
        session: { isActive: () => false },
        battleSfx: { preload: vi.fn() },
        pokemonLoader: { loadPokemon: vi.fn(async () => ({ getCurrentVariantId: () => '0000' })) },
    });
    const [boss] = await (scene as unknown as { bossFloor: BossFloor }).bossFloor.spawnBosses();
    return boss;
}

/** The body this client builds for a foe the party's roster names. */
function copyOf(foe: { enemyId: string; species: string; level: number }, floorStrength: FoeStrength | undefined): Promise<EnemyEntity> {
    const bodies: EnemyEntity[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        floorStrength,
        entityGrid: new EntityGrid(),
        turnEngine: {
            getAllEnemies: () => bodies,
            findEnemyBody: () => undefined,
            spawnPool: () => [],
            addReplicatedEnemy: (body: EnemyEntity) => bodies.push(body) > 0,
        },
        dungeonTurnStore: { floorNumber: () => 9 },
        pokemonLoader: { loadPokemon: async () => ({}) },
        seededModifier: () => null,
        enemyBodiesLoading: new Set<string>(),
        enemyBodyRetryAt: new Map<string, number>(),
        enemyDriftStrikes: new Map<string, number>(),
        floorSync: { defeatReportPending: () => false, sharedEnemyRoster: () => null },
    });
    return call(scene, 'placeSharedEnemy', { ...foe, at: { x: 2, y: 2 }, shiny: false }) as Promise<EnemyEntity>;
}

/** A guardian's body: its strength first, then the HP a boss has. */
function expected(species: string, strength: FoeStrength | undefined): EntityStats {
    const stats = createFoeStats(species, run.bossLevel(), strength);
    const maxHp = Math.round(stats.maxHp * bossHpMultiplier({ extraMembers: 0, isSwarm: false, isRaid: false }));
    return { ...stats, maxHp, hp: maxHp };
}

describe('on a run in the order of a day', () => {
    beforeEach(() => run.startPitRun(7, { pitDay: '2027-01-04', pitRule: 1 }));

    it('a guardian has its measured number', async () => {
        for (const floor of [100, 150]) {
            const boss = await guardianOn(floor);
            const strength = run.guardianStrength()!;
            expect(strength.stats).not.toBe(1);
            expect(boss.stats).toEqual(expected(boss.speciesName, strength));
        }
    });

    it("a party member's copy of a foe is the host's: the floor's strength on a wild one, the guardian's on a guardian", async () => {
        run.pitAdvanceTo(100);
        const floorStrength = { stats: 0.6, exp: 0.7 };
        const wild = await copyOf({ enemyId: 'enemy-3', species: 'Dragonite', level: 9 }, floorStrength);
        expect(wild.stats).toEqual(createFoeStats('Dragonite', 9, floorStrength));
        const boss = await copyOf({ enemyId: 'boss-0', species: 'Lugia', level: 87 }, floorStrength);
        expect(boss.stats).toEqual(createFoeStats('Lugia', 87, run.guardianStrength()));
    });

    it("a teammate's kill pays what the foe is worth on this floor", () => {
        const awardSharedExperience = vi.fn();
        const stats = createFoeStats('Dragonite', 9, { stats: 0.6, exp: 0.7 });
        const scene = {
            session: { selfId: 'me' },
            creditedDefeats: new Set<string>(),
            turnEngine: { findEnemyBody: () => ({ speciesName: 'Dragonite', stats }), awardSharedExperience },
        };
        call(scene, 'creditSharedDefeat', 'enemy-3', ['me', 'you'], false);
        expect(awardSharedExperience).toHaveBeenCalledWith({ speciesName: 'Dragonite', level: 9, expFactor: 0.7 }, 2, false);
    });
});

describe("on a run in the main quest's order", () => {
    it('a guardian and a copy are as their species and level make them', async () => {
        for (const floor of [50, 100]) {
            const boss = await guardianOn(floor);
            expect(boss.stats).toEqual(expected(boss.speciesName, undefined));
            expect(boss.stats).not.toHaveProperty('strength');
        }
        const copy = await copyOf({ enemyId: 'boss-0', species: 'Lugia', level: 87 }, undefined);
        expect(copy.stats).toEqual(createEntityStats('Lugia', 87));
    });
});
