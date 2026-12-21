import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { TurnEngine, type WildRecruitCandidate } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { DEFAULT_ALLY_TACTIC } from '../lib/turn-system/ally-tactics';
import { EventBus } from '../../../shared/events';

/**
 * Our OWN kill on a co-op floor whose strikes the floor host resolves
 * (doc 55 §4.4): a guest's every strike, and anyone's thrown item.
 *
 * Our engine never defeats that body. The host's ordered `enemyDefeated`
 * comes back naming us and goes through `takeTeammateKill`, which paid the
 * EXP and played the faint but never asked the recruit question, so a guest
 * could recruit nothing at all, shinies included (Discord "Co op
 * Recruitment", 2026-12-17: each of two friends failed whenever the other
 * hosted). The engine here is a REAL `TurnEngine`, so the roll under test is
 * `tryWildRecruit` itself. Every wild in this file is shiny, because a shiny
 * always asks and that takes the dice out of the question.
 */

const SELF = 'aaa-self';
const FRIEND = 'bbb-friend';
const ENEMY = 'enemy-1';

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

const flush = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
};

function harness(enemyTraits: { isBoss?: boolean; spotSeed?: number } = {}) {
    const timers: { at: number; run: () => void }[] = [];
    let now = 0;
    const engineStore = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const grid = new EntityGrid();
    const engine = new TurnEngine(
        engineStore as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    (engine as unknown as { running: boolean }).running = true;
    const offers: WildRecruitCandidate[] = [];
    engine.onWildRecruit = vi.fn((candidate: WildRecruitCandidate) => {
        offers.push(candidate);
        return Promise.resolve('storage' as const);
    });

    let fainted: () => void = () => undefined;
    const enemy = {
        id: ENEMY,
        speciesName: 'Croagunk',
        position: { x: 2, y: 1 },
        direction: 'left' as const,
        stats: createEntityStats('Croagunk', 7),
        moves: ['Poison Sting', 'Astonish'],
        isPlayer: false,
        isAlly: false,
        isShiny: true,
        ...enemyTraits,
        statuses: [] as { type: string; turnsLeft: number }[],
        // The faint plays until the test says it has finished.
        playFaint: vi.fn(() => new Promise<void>(resolve => (fainted = resolve))),
        destroy: vi.fn(),
    };
    grid.add(enemy as never);
    engine.setEnemies([enemy as never]);
    vi.spyOn(engine, 'awardSharedExperience').mockResolvedValue();

    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: {
            get now() { return now; },
            delayedCall: (ms: number, run: () => void) => void timers.push({ at: now + ms, run }),
        },
        attackTimeline: new AttackTimeline({ now: () => now, after: () => undefined }, 2000),
        session: { selfId: SELF, isActive: () => true },
        floorSync: { isHosting: () => false, regularOnlyKill: () => false },
        crashReports: { reportRejection: () => () => undefined },
        turnEngine: engine,
        enemies: engine.getAllEnemies(),
        creditedDefeats: new Set<string>(),
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        dungeonTurnStore: { addMessage: vi.fn() },
    }) as DungeonScene;

    vi.spyOn(EventBus, 'emit').mockImplementation((() => true) as never);

    const finishFaint = async () => {
        now = 5000;
        for (const timer of timers.splice(0)) timer.run();
        await flush();
        fainted();
        await flush();
    };
    return { engine, enemy, scene, offers, finishFaint };
}

describe('our own host-resolved kill on a co-op floor asks the recruit question (doc 55 §4.4)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('asks once the faint has played, with the wild as our copy showed it', async () => {
        const { enemy, scene, offers, finishFaint } = harness();
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF, FRIEND]);
        // Not over the faint: the solo roll comes after the removal too.
        expect(offers).toEqual([]);

        await finishFaint();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        expect(offers).toEqual([
            {
                species: 'Croagunk',
                level: 7,
                moves: ['Poison Sting', 'Astonish'],
                position: { x: 2, y: 1 },
                shiny: true,
            },
        ]);
    });

    it("keeps a wild Spinda's spots on the offer, as the solo roll does", async () => {
        const { scene, offers, finishFaint } = harness({ spotSeed: 0x5eed });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await finishFaint();
        expect(offers[0]?.spotSeed).toBe(0x5eed);
    });

    it("a teammate's kill asks us nothing: the wild is theirs to recruit", async () => {
        const { scene, offers, finishFaint } = harness();
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);
        await finishFaint();
        expect(offers).toEqual([]);
    });

    it('a kill the team did not make (an empty roster: a trap, a status) asks nothing, as in solo', async () => {
        const { scene, offers, finishFaint } = harness();
        call(scene, 'takeTeammateKill', ENEMY, SELF, []);
        await finishFaint();
        expect(offers).toEqual([]);
    });

    it("a boss asks nothing here: its offer is the clear's", async () => {
        const { scene, offers, finishFaint } = harness({ isBoss: true });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await finishFaint();
        expect(offers).toEqual([]);
    });

    it('a repeat of the same ordered kill asks once', async () => {
        const { scene, offers, finishFaint } = harness();
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await finishFaint();
        expect(offers).toHaveLength(1);
    });

    it('a body our own engine already settled is not asked about again', async () => {
        const { engine, enemy, scene, offers, finishFaint } = harness();
        // Our engine's own defeat took it off the board (and rolled there).
        engine.removeEntity(enemy as never);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await finishFaint();
        expect(offers).toEqual([]);
    });

    it('a run that ended while the faint played asks nothing', async () => {
        const { engine, scene, offers, finishFaint } = harness();
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        (engine as unknown as { running: boolean }).running = false;
        await finishFaint();
        expect(offers).toEqual([]);
    });
});
