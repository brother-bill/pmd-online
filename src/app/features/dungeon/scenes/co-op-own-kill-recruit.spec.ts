import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { DEFAULT_ALLY_TACTIC } from '../lib/turn-system/ally-tactics';
import { COLLECTOR_BOXES } from '../lib/turn-system/iq-skills';
import { treasureBoxIdFrom } from '../../../shared/config/treasure-box.config';
import { xpForLevel } from '../../../shared/lib/xp-engine/xp-engine';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { EventBus } from '../../../shared/events';

/**
 * Our OWN KO, ordered back by the floor host (#7341, doc 55 §4.4).
 *
 * A non-host's strikes resolve on the floor host (`strikesViaHost`), so its
 * own KO reaches it as an ordered `enemyDefeated` and goes through
 * `DungeonScene.takeTeammateKill`, never `TurnEngine.defeatEntity`. That path
 * used to skip the wild recruit roll and the boxes a foe may leave, so in a party
 * only the floor host could recruit. Recruitment is the KO'ing player's own
 * (recruitment.ts NETCODE), so the attacker's client rolls it here, after
 * the faint, once per enemy per floor.
 *
 * The harness is `co-op-ko-order.spec.ts`'s: a REAL `TurnEngine` behind a
 * scene built off the prototype, on a hand-driven clock.
 */

const SELF = 'aaa-self';
const FRIEND = 'bbb-friend';
const ENEMY = 'enemy-1';
const FAINT_MS = 2000;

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
    for (let i = 0; i < 12; i++) await Promise.resolve();
};

interface Offer {
    species: string;
    level: number;
    moves: string[];
    position: { x: number; y: number };
    shiny?: boolean;
    spotSeed?: number;
    gender?: 'M' | 'F' | null;
}

function harness(options: { recruits?: boolean; boss?: boolean; shiny?: boolean; collector?: boolean } = {}) {
    const clock = new SceneClock();
    const events: string[] = [];
    const engineStore = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        turnNumber: () => 1,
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
    if (options.collector) playerAdapter.stats = { ...playerAdapter.stats, iqSkills: ['Collector'] };
    const placed: { x: number; y: number; itemKey: string }[] = [];
    const grid = new EntityGrid();
    grid.add(playerAdapter as never);
    const engine = new TurnEngine(
        engineStore as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        playerAdapter as never,
        {
            getTileStateAt: () => undefined,
            setItemAt: (x: number, y: number, itemKey: string) => void placed.push({ x, y, itemKey }),
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    (engine as unknown as { running: boolean }).running = true;
    const offers: Offer[] = [];
    if (options.recruits !== false) {
        engine.onWildRecruit = recruit => {
            events.push('offer');
            offers.push(recruit);
            return Promise.resolve(null);
        };
    }

    const enemy = {
        id: ENEMY,
        speciesName: 'Rattata',
        position: { x: 2, y: 1 },
        direction: 'left' as const,
        stats: createEntityStats('Rattata', 7),
        moves: ['Tackle', 'Quick Attack'],
        isPlayer: false,
        isAlly: false,
        isBoss: options.boss === true,
        isShiny: options.shiny === true,
        statuses: [] as { type: string; turnsLeft: number }[],
        playFaint: vi.fn(() => {
            events.push('faint');
            return Promise.resolve();
        }),
        destroy: vi.fn(),
    };
    grid.add(enemy as never);
    engine.setEnemies([enemy as never]);

    // Our strike, resolved on the host, lands on our screen 300ms after its
    // swing reaches us; the faint waits for it.
    const attackTimeline = new AttackTimeline(
        { now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) },
        FAINT_MS,
    );
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline,
        session: { selfId: SELF, isActive: () => true },
        floorSync: {
            isHosting: () => false,
            reportMove: vi.fn(),
            regularOnlyKill: () => false,
        },
        turnEngine: engine,
        enemies: engine.getAllEnemies(),
        lastEnemyHpSync: new Map<string, number>(),
        creditedDefeats: new Set<string>(),
        ownKillsSettled: new Set<string>(),
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        dungeonTurnStore: { addMessage: vi.fn() },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
    }) as DungeonScene;

    vi.spyOn(EventBus, 'emit').mockImplementation((() => true) as never);

    return { clock, engine, enemy, scene, events, offers, placed, attackTimeline };
}

function swings(attackTimeline: AttackTimeline, peerId: string): void {
    attackTimeline.strike(
        peerId,
        { hitDelayMs: 300, animMs: 700 },
        { swing: () => undefined, hit: () => undefined, idle: () => undefined },
    );
}

/** Every draw wins: under any recruit chance and the Collector's. */
const winningDraws = () => setGameplayRng(() => 0);

async function settle(clock: SceneClock): Promise<void> {
    clock.advanceTo(FAINT_MS);
    await flush();
}

describe("a non-host's own ordered KO settles the recruit roll and the Collector box (#7341)", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it('(a) offers the recruit once, with the species, level and shiny flag, after the faint', async () => {
        winningDraws();
        const { clock, scene, events, offers, attackTimeline } = harness({ shiny: true });
        swings(attackTimeline, SELF);
        call(scene, 'applyReplicatedEnemyHp', ENEMY, 0, SELF);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        // Nothing asked before the strike lands and the body faints
        await flush();
        expect(offers).toEqual([]);

        await settle(clock);
        expect(offers).toHaveLength(1);
        expect(offers[0]).toMatchObject({
            species: 'Rattata',
            level: 7,
            moves: ['Tackle', 'Quick Attack'],
            position: { x: 2, y: 1 },
            shiny: true,
        });
        expect(events).toEqual(['faint', 'offer']);
    });

    it("a fallen Spinda's recruit keeps its own spots", async () => {
        winningDraws();
        const { clock, scene, enemy, offers } = harness();
        Object.assign(enemy, { spotSeed: 123456 });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(offers[0].spotSeed).toBe(123456);
    });

    it('a fallen female joins as a female', async () => {
        winningDraws();
        const { clock, scene, enemy, offers } = harness();
        enemy.stats.gender = 'F';
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(offers[0].gender).toBe('F');
    });

    it('a decoy neither asks to join nor leaves a Collector box', async () => {
        winningDraws();
        const { clock, scene, enemy, offers, placed } = harness({ collector: true });
        Object.assign(enemy, { isDecoy: true });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(offers).toEqual([]);
        expect(placed).toEqual([]);
    });

    it("(b) a teammate's KO is theirs to roll: nothing is offered here", async () => {
        winningDraws();
        const { clock, scene, offers, attackTimeline } = harness();
        swings(attackTimeline, FRIEND);
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);
        await settle(clock);
        expect(offers).toEqual([]);
    });

    it('(c) our own KO with an empty roster (a trap, a status) offers nothing', async () => {
        winningDraws();
        const { clock, scene, enemy, offers } = harness();
        call(scene, 'takeTeammateKill', ENEMY, SELF, []);
        await settle(clock);
        expect(enemy.playFaint).toHaveBeenCalledOnce();
        expect(offers).toEqual([]);
    });

    it('(d) a boss offers nothing', async () => {
        winningDraws();
        const { clock, scene, offers } = harness({ boss: true });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(offers).toEqual([]);
    });

    it('(e) a second delivery of the same enemyDefeated does not roll again', async () => {
        winningDraws();
        const { clock, scene, engine, enemy, offers } = harness();
        const settleSpy = vi.spyOn(engine, 'settleOwnOrderedKill');
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        // Even with the body somehow back on our board, the second report
        // settles nothing.
        engine.setEnemies([enemy as never]);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(settleSpy).toHaveBeenCalledOnce();
        expect(offers).toHaveLength(1);
    });

    it('(f) with onWildRecruit unset (the dojo, a seeded run) nothing is offered', async () => {
        const draws = vi.fn(() => 0);
        setGameplayRng(draws);
        const { clock, scene, engine } = harness({ recruits: false });
        const settleSpy = vi.spyOn(engine, 'settleOwnOrderedKill');
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(settleSpy).toHaveBeenCalledOnce();
        // No recruit roll was even drawn (and the leader has no Collector)
        expect(draws).not.toHaveBeenCalled();
    });

    it('with our New recruits switch off our own KO asks nobody, for the same draws, and the box still falls', async () => {
        const played = async (on: boolean) => {
            const draws = vi.fn(() => 0);
            setGameplayRng(draws);
            const { clock, scene, engine, offers, placed } = harness({ collector: true });
            engine.plainWildsMayJoin = () => on;
            call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
            await settle(clock);
            return { offers: offers.length, placed, draws: draws.mock.calls.length };
        };
        const on = await played(true);
        const off = await played(false);
        expect(on.offers).toBe(1);
        expect(off).toEqual({ ...on, offers: 0 });
    });

    it('(g) a leader with Collector IQ gets its box roll on its own ordered KO', async () => {
        winningDraws();
        const { clock, scene, placed, offers } = harness({ collector: true });
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(offers).toHaveLength(1);
        expect(placed).toHaveLength(1);
        expect(placed[0]).toMatchObject({ x: 2, y: 1 });
        expect(COLLECTOR_BOXES).toContain(placed[0].itemKey);
    });

    it("a teammate's KO leaves our Collector box alone too", async () => {
        winningDraws();
        const { clock, scene, placed } = harness({ collector: true });
        call(scene, 'takeTeammateKill', ENEMY, FRIEND, [FRIEND, SELF]);
        await settle(clock);
        expect(placed).toEqual([]);
    });

    it('our own ordered KO rolls the Treasure Box once, a second report of it included (EX-4b)', async () => {
        const draws = vi.fn(() => 0);
        setGameplayRng(draws);
        const { clock, scene, engine, enemy, placed } = harness({ recruits: false });
        engine.setTreasureBoxChance(0.02);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        engine.setEnemies([enemy as never]);
        call(scene, 'takeTeammateKill', ENEMY, SELF, [SELF]);
        await settle(clock);
        expect(draws).toHaveBeenCalledOnce();
        expect(placed).toEqual([{ x: 2, y: 1, itemKey: treasureBoxIdFrom('rattata') }]);
    });

    it.each([
        ["a teammate's KO", FRIEND, [FRIEND, SELF], false],
        ['a KO nobody is credited with', SELF, [], false],
        ['a boss of our own', SELF, [SELF], true],
    ])('%s rolls no Treasure Box here (EX-4b)', async (_what, by, roster, boss) => {
        const draws = vi.fn(() => 0);
        setGameplayRng(draws);
        const { clock, scene, engine, placed } = harness({ recruits: false, boss });
        engine.setTreasureBoxChance(1);
        call(scene, 'takeTeammateKill', ENEMY, by, roster);
        await settle(clock);
        expect(draws).not.toHaveBeenCalled();
        expect(placed).toEqual([]);
    });
});
