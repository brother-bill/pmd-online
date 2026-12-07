import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { DEFAULT_ALLY_TACTIC } from '../lib/turn-system/ally-tactics';
import { xpForLevel } from '../../../shared/lib/xp-engine/xp-engine';
import { EventBus } from '../../../shared/events';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';

/**
 * A teammate's KO, in the order the wire really delivers it (doc 55 §1.3).
 *
 * The HP lands FIRST: the floor host's own strike sends `enemyHpSet(0)` and
 * then releases `enemyDefeated`, and on the host a teammate's `damageEnemy`
 * zeroes the body before that teammate's `enemyDefeated` arrives. Both used
 * to look the enemy up through `getAllEnemies()`, which hides a 0-HP body —
 * so the KO that mattered most never fainted, never logged and never paid.
 * `peer-strike-timeline.spec.ts` drove a body at 5 HP and never saw it.
 *
 * The engine here is a REAL `TurnEngine`, because its HP filter is the bug's
 * other half; a fake one would have to be told to hide the body, and would
 * pass the day somebody changed what the real one hides.
 */

const SELF = 'aaa-self';
const FRIEND = 'bbb-friend';
const ENEMY = 'enemy-1';

class SceneClock {
    now = 0;
    private timers: { at: number; seq: number; run: () => void }[] = [];
    private seq = 0;
    delayedCall = (delayMs: number, run: () => void) => {
        this.timers.push({ at: this.now + delayMs, seq: this.seq++, run });
    };
    advanceTo(time: number): void {
        for (;;) {
            this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
            const next = this.timers[0];
            if (!next || next.at > time) break;
            this.timers.shift();
            this.now = next.at;
            next.run();
        }
        this.now = time;
    }
}

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

const flush = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
};

function harness(options: { hosting: boolean }) {
    const clock = new SceneClock();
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
    playerAdapter.stats.xp = xpForLevel(10);
    const grid = new EntityGrid();
    const engine = new TurnEngine(
        engineStore as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    // The engine only pays while the floor is live.
    (engine as unknown as { running: boolean }).running = true;

    const enemy = {
        id: ENEMY,
        speciesName: 'Rattata',
        position: { x: 2, y: 1 },
        direction: 'left' as const,
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        playFaint: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    };
    grid.add(enemy as never);
    engine.setEnemies([enemy as never]);
    const award = vi.spyOn(engine, 'awardSharedExperience');

    const log: string[] = [];
    // A swing in flight from FRIEND: the faint waits for its hit on our screen.
    const attackTimeline = new AttackTimeline(
        { now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) },
        2000,
    );
    const hostSetEnemyHp = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline,
        session: { selfId: SELF, isActive: () => true },
        floorSync: {
            isHosting: () => options.hosting,
            hostSetEnemyHp,
            reportMove: vi.fn(),
            // The host's regular-only EXP verdict: not what this file is about.
            regularOnlyKill: () => false,
        },
        turnEngine: engine,
        enemies: engine.getAllEnemies(),
        lastEnemyHpSync: new Map<string, number>(),
        creditedDefeats: new Set<string>(),
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        dungeonTurnStore: { addMessage: (key: string) => void log.push(key) },
        // adoptSharedFloor's other chores — not what this file is about
        reconcileReplicatedEscorts: () => Promise.resolve(),
        stepOffOccupiedSpawn: () => undefined,
        spawnReplicatedReinforcement: () => Promise.resolve(),
    }) as DungeonScene;

    vi.spyOn(EventBus, 'emit').mockImplementation((() => true) as never);

    return { clock, engine, enemy, scene, log, award, playerAdapter, attackTimeline, hostSetEnemyHp };
}

/** FRIEND's strike lands on our screen 300ms after its swing reaches us. */
function friendSwings(attackTimeline: AttackTimeline): void {
    attackTimeline.strike(
        FRIEND,
        { hitDelayMs: 300, animMs: 700 },
        { swing: () => undefined, hit: () => undefined, idle: () => undefined },
    );
}

/** A snapshot that says the enemy is gone, with us on its roster. */
function snapshotWithKill(): FloorSimState {
    return {
        defeatedEnemies: [ENEMY],
        enemyParticipants: { [ENEMY]: [FRIEND, SELF] },
        reinforcements: [],
        peers: {},
    } as unknown as FloorSimState;
}

describe("a teammate's KO whose HP lands before its defeat report (doc 55 §1.3)", () => {
    afterEach(() => vi.restoreAllMocks());

    it('non-host: enemyHpSet(0) then enemyDefeated faints, logs and pays once', async () => {
        const { clock, engine, enemy, scene, log, award, playerAdapter, attackTimeline } =
            harness({ hosting: false });
        const xpBefore = playerAdapter.stats.xp;
        friendSwings(attackTimeline);

        call(scene, 'applyReplicatedEnemyHp', ENEMY, 0, FRIEND);
        expect(enemy.stats.hp).toBe(0);
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);

        // Off the board at once, body still up until the strike lands
        expect(engine.findEnemyBody(ENEMY)).toBeUndefined();
        expect(enemy.destroy).not.toHaveBeenCalled();
        expect(log).toEqual([]);

        clock.advanceTo(2000);
        await flush();
        expect(enemy.playFaint).toHaveBeenCalledOnce();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        expect(log).toEqual(['dungeon.log.party.peer-defeated']);
        expect(award).toHaveBeenCalledOnce();
        expect(award).toHaveBeenCalledWith({ speciesName: 'Rattata', level: 5 }, 2, false);
        expect(playerAdapter.stats.xp).toBeGreaterThan(xpBefore ?? 0);
    });

    it("floor host: a teammate's damage that zeroes HP, then its enemyDefeated, does the same three", async () => {
        const { clock, engine, enemy, scene, log, award, attackTimeline, hostSetEnemyHp } =
            harness({ hosting: true });
        friendSwings(attackTimeline);

        call(scene, 'applyTeammateEnemyDamage', ENEMY, 999, FRIEND);
        expect(enemy.stats.hp).toBe(0);
        expect(hostSetEnemyHp).toHaveBeenCalledWith(ENEMY, 0, FRIEND);
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);

        expect(engine.findEnemyBody(ENEMY)).toBeUndefined();
        clock.advanceTo(2000);
        await flush();
        expect(enemy.playFaint).toHaveBeenCalledOnce();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        expect(log).toEqual(['dungeon.log.party.peer-defeated']);
        expect(award).toHaveBeenCalledOnce();
    });

    it('pays exactly once when the snapshot back-stop runs after the ordered event', async () => {
        const { clock, scene, award } = harness({ hosting: false });
        call(scene, 'applyReplicatedEnemyHp', ENEMY, 0, FRIEND);
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);
        call(scene, 'adoptSharedFloor', snapshotWithKill(), 'resync');
        clock.advanceTo(2000);
        await flush();
        expect(award).toHaveBeenCalledOnce();
    });

    it('pays exactly once when the snapshot back-stop beats a late ordered event', async () => {
        const { clock, engine, enemy, scene, award } = harness({ hosting: false });
        call(scene, 'applyReplicatedEnemyHp', ENEMY, 0, FRIEND);
        // The defeat report was lost; the snapshot carries the kill
        call(scene, 'adoptSharedFloor', snapshotWithKill(), 'resync');
        expect(award).toHaveBeenCalledOnce();
        expect(engine.findEnemyBody(ENEMY)).toBeUndefined();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        // …and then it turns up after all
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);
        clock.advanceTo(2000);
        await flush();
        expect(award).toHaveBeenCalledOnce();
    });

    it('a defeat nobody earned (the host\'s empty roster: a status, the weather, a trap) faints, says so, pays nobody', async () => {
        const { clock, engine, enemy, scene, log, award } = harness({ hosting: false });
        // The host's world tick felled it (`faintOnFloorClock`): no HP set
        // came first, so our copy still has the HP it had.
        call(scene, 'takeTeammateKill', ENEMY, 'aaa-host', []);
        expect(engine.findEnemyBody(ENEMY)).toBeUndefined();
        clock.advanceTo(2000);
        await flush();
        expect(enemy.stats.hp).toBe(0);
        expect(enemy.playFaint).toHaveBeenCalledOnce();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        // "A teammate defeated…" would be a lie: it just fainted.
        expect(log).toEqual(['dungeon.log.combat.fainted']);
        expect(award).not.toHaveBeenCalled();
    });

    it.each(['status', 'weather', 'aftermath', 'trap'])("'%s' is nobody's kill to the EXP fan-out", defeatedBy => {
        const { scene } = harness({ hosting: true });
        Object.assign(scene, { playerAdapter: { id: 'player' }, entityGrid: new EntityGrid() });
        expect(call(scene, 'wasPlayerKill', defeatedBy)).toBe(false);
        expect(call(scene, 'wasPlayerKill', 'player')).toBe(true);
    });

    it("never reports a strike's overkill below zero on the wire", () => {
        const { scene, enemy } = harness({ hosting: true });
        const reports: [string, number][] = [];
        Object.assign(scene, {
            playerAdapter: { stats: { travelSpeed: 1 }, direction: 'right' },
            session: { selfId: SELF, isActive: () => true },
            enemies: [enemy],
            floorSync: {
                isHosting: () => true,
                // A legacy floor: the host still sends its strike's HP
                hostResolvesCombat: () => false,
                submitIntent: vi.fn(),
                hostReportStrikeHp: (id: string, hp: number) => void reports.push([id, hp]),
                releaseStrikeReports: vi.fn(),
            },
        });
        enemy.stats.hp = -7;
        call(scene, 'mirrorStrikeToParty', {
            action: { direction: 'right', moveName: 'Tackle' },
            vfx: [],
            hitDelayMs: 300,
            animMs: 700,
        });
        expect(reports).toEqual([[ENEMY, 0]]);
    });
});
