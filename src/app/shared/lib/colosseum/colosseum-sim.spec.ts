import { BALANCE, getEnemyBpCap } from '../../config/balance.config';
import { gameplayRng, seedGameplayRng, resetGameplayRng, withSeededRng } from '../dungeon/rng';
import { CombatResolver } from '../dungeon/turn-system/combat-resolver';
import { EnemyAI } from '../dungeon/turn-system/enemy-ai';
import type { DungeonEntity, TurnEngineContext } from '../dungeon/turn-system/entity-types';
import { estimateOdds } from './colosseum-book';
import { ColosseumSim, colosseumTurnLimit, spawnTiles } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const times = (n: number, spec: ColosseumFighterSpec) => Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));

const MACHOP = f('Machop', 20, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy']);

function matchup(red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[], w = 16, h = 10): ColosseumMatchup {
    return { id: 'spec', bout: 0, archetype: 'spec', red, blue, pit: { w, h } };
}

const SWARM = matchup(times(3, f('Rattata', 12, ['Tackle', 'Quick Attack', 'Tail Whip'])), [
    f('Onix', 17, ['Tackle', 'Rock Throw', 'Bind', 'Screech']),
]);

function log(m: ColosseumMatchup, seed: number): ColosseumEvent[] {
    const sim = new ColosseumSim(m, { seed, record: true });
    const out: ColosseumEvent[] = [];
    while (!sim.result) out.push(...sim.step());
    return out;
}

beforeEach(() => {
    // RangeResolver traces every strike at debug level.
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('ColosseumSim', () => {
    it('is deterministic in its seed, and seeds differ', () => {
        expect(log(SWARM, 7)).toEqual(log(SWARM, 7));
        const outcomes = new Set(Array.from({ length: 12 }, (_, s) => JSON.stringify(log(SWARM, s + 1))));
        expect(outcomes.size).toBeGreaterThan(1);
    });

    it('ends every bout by KO or by the turn limit, with one end event', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const events = log(SWARM, seed);
            const ends = events.filter(e => e.k === 'end');
            expect(ends).toHaveLength(1);
            expect(events[events.length - 1]!.k).toBe('end');
            const result = new ColosseumSim(SWARM, { seed }).run();
            expect(result.turns).toBeLessThanOrEqual(colosseumTurnLimit(4));
            if (result.reason === 'ko') expect(result.survivors[result.winner === 'red' ? 'blue' : 'red']).toBe(0);
        }
    });

    it('faints each body once, and never a body still standing', () => {
        const events = log(SWARM, 3);
        const fainted = events.filter(e => e.k === 'faint').map(e => (e as { id: string }).id);
        expect(new Set(fainted).size).toBe(fainted.length);
        const sim = new ColosseumSim(SWARM, { seed: 3 });
        sim.run();
        for (const e of sim.entities) expect(fainted.includes(e.id)).toBe(e.stats.hp <= 0);
    });

    it('honours a turn limit and decides on team HP share', () => {
        const result = new ColosseumSim(SWARM, { seed: 1, turnLimit: 2 }).run();
        expect(result.turns).toBe(2);
        expect(result.reason).toBe('turnLimit');
        if (result.winner) expect(result.hpShare[result.winner]).toBeGreaterThan(result.hpShare[result.winner === 'red' ? 'blue' : 'red']);
    });

    it('uses the long turn limit from 30 bodies', () => {
        expect(colosseumTurnLimit(29)).toBe(BALANCE.colosseum.turnLimit);
        expect(colosseumTurnLimit(30)).toBe(BALANCE.colosseum.turnLimitLarge);
    });

    it('spawns the two sides as mirror images across the pit', () => {
        const pit = { w: 34, h: 20 };
        const red = spawnTiles(30, pit, 'red');
        const blue = spawnTiles(30, pit, 'blue');
        expect(new Set(red.map(t => `${t.x},${t.y}`)).size).toBe(30);
        red.forEach((t, i) => {
            expect(blue[i]!.y).toBe(t.y);
            expect(blue[i]!.x).toBe(pit.w - 1 - t.x);
            expect(t.x).toBeGreaterThanOrEqual(0);
            expect(t.y).toBeGreaterThanOrEqual(0);
            expect(t.y).toBeLessThan(pit.h);
        });
    });

    it('flips a seeded coin for which gate each colour walks out of', () => {
        const m = matchup([MACHOP], [{ ...MACHOP, moves: [...MACHOP.moves] }], 34, 20);
        const gates = new Set(Array.from({ length: 16 }, (_, s) => new ColosseumSim(m, { seed: s + 1 }).redGate));
        expect(gates).toEqual(new Set(['red', 'blue']));
        const west = new ColosseumSim(m, { seed: 1, gates: 'redWest' });
        const east = new ColosseumSim(m, { seed: 1, gates: 'redEast' });
        expect(west.entities[0]!.position.x).toBeLessThan(17);
        expect(west.entities[0]!.direction).toBe('right');
        expect(east.entities[0]!.position.x).toBeGreaterThan(17);
        expect(east.entities[0]!.direction).toBe('left');
    });

    it('fits 30v30 in the largest pit and plays it out', () => {
        const m = matchup(times(30, MACHOP), times(30, f('Geodude', 20, ['Rock Throw', 'Tackle', 'Defense Curl', 'Magnitude'])), 34, 20);
        const result = new ColosseumSim(m, { seed: 5 }).run();
        expect(result.turns).toBeGreaterThan(0);
        expect(result.strikes).toBeGreaterThan(30);
    });

    it('heals kit regen by its fraction of max HP, carried over turns, never a whole HP a turn', () => {
        // 0.5% of a level-17 Onix's max HP is well under 1 HP a turn.
        const regen = { id: 'r', rarity: 'rare' as const, affixes: [{ kind: 'regenPct' as const, value: 0.5 }] };
        const sim = new ColosseumSim(SWARM, { seed: 3, record: true, kits: { blue: [regen] } });
        const onix = sim.entities.find(e => e.speciesName === 'Onix')!;
        const perTurn = (onix.stats.maxHp * 0.5) / 100;
        expect(perTurn).toBeLessThan(1);
        let healed = 0;
        while (!sim.result) {
            for (const e of sim.step()) if (e.k === 'tick' && e.id === onix.id) healed += e.healed ?? 0;
        }
        // The old whole-HP floor healed 1 every turn alive: as many HP as turns.
        expect(healed).toBeGreaterThan(0);
        expect(healed).toBeLessThanOrEqual(Math.floor(perTurn * sim.result.turns + 1e-9));
    });
});

describe('neutralSides: the two colours fight as equals', () => {
    function pair(): { red: DungeonEntity; blue: DungeonEntity; context: TurnEngineContext } {
        const sim = new ColosseumSim(matchup([MACHOP], [{ ...MACHOP, moves: [...MACHOP.moves] }]), { seed: 1 });
        const [red, blue] = sim.entities as [DungeonEntity, DungeonEntity];
        red.position = { x: 5, y: 5 };
        blue.position = { x: 6, y: 5 };
        // Re-index after the hand move (the grid keys on position).
        const grid = (sim as unknown as { grid: { remove(e: DungeonEntity): void; add(e: DungeonEntity): void } }).grid;
        grid.remove(red);
        grid.remove(blue);
        grid.add(red);
        grid.add(blue);
        return { red, blue, context: sim.context };
    }

    it('a Blue strike does exactly what the same Red strike does (no enemy tuning, no 340/256)', () => {
        const a = pair();
        const redHit = withSeededRng(42, () =>
            CombatResolver.resolve(a.red, { type: 'attack', moveName: 'Karate Chop', direction: 'right' }, a.context),
        );
        const b = pair();
        const blueHit = withSeededRng(42, () =>
            CombatResolver.resolve(b.blue, { type: 'attack', moveName: 'Karate Chop', direction: 'left' }, b.context),
        );
        expect(redHit[0]!.damage).toBeGreaterThan(0);
        expect(blueHit[0]!.damage).toBe(redHit[0]!.damage);
    });

    it('without neutralSides the same Blue strike is tuned down (the dungeon rule still holds)', () => {
        const a = pair();
        const redHit = withSeededRng(42, () =>
            CombatResolver.resolve(a.red, { type: 'attack', moveName: 'Karate Chop', direction: 'right' }, a.context),
        );
        const b = pair();
        const dungeon = { ...b.context, neutralSides: false };
        const blueHit = withSeededRng(42, () =>
            CombatResolver.resolve(b.blue, { type: 'attack', moveName: 'Karate Chop', direction: 'left' }, dungeon),
        );
        expect(blueHit[0]!.damage).toBeLessThan(redHit[0]!.damage);
    });

    it('lifts the enemy move-power cap: the sim reports a dungeon level past every row', () => {
        expect(getEnemyBpCap(BALANCE.colosseum.dungeonLevel)).toBe(Infinity);
    });

    it('both sides see the whole pit and close in from turn one (no fog, no leader to follow)', () => {
        const m = matchup([MACHOP], [{ ...MACHOP, moves: [...MACHOP.moves] }], 34, 20);
        const events = new ColosseumSim(m, { seed: 9, record: true, gates: 'redWest' }).step();
        const steps = events.filter((e): e is Extract<ColosseumEvent, { k: 'step' }> => e.k === 'step');
        const red = steps.find(s => s.id === 'r0');
        const blue = steps.find(s => s.id === 'b0');
        expect(red && red.to.x > 1).toBe(true);
        expect(blue && blue.to.x < 32).toBe(true);
    });

    it('a mirror match splits evenly (identical teams, mirrored spawn)', () => {
        const odds = estimateOdds(matchup([MACHOP], [{ ...MACHOP, moves: [...MACHOP.moves] }]), 400, 0x5eed);
        // 3 standard errors at n = 400 is 7.5pp; the harness's `calibrate`
        // holds every mirror size to 50 ± 2pp at thousands of sims.
        expect(Math.abs(odds.red - odds.blue)).toBeLessThan(0.15);
    });
});

describe('the sim owns its random stream', () => {
    afterEach(() => resetGameplayRng());

    it('leaves the gameplay stream exactly where it was', () => {
        seedGameplayRng(1234);
        const expected = [gameplayRng(), gameplayRng(), gameplayRng(), gameplayRng()];
        seedGameplayRng(1234);
        const got = [gameplayRng(), gameplayRng()];
        new ColosseumSim(SWARM, { seed: 99 }).run();
        got.push(gameplayRng(), gameplayRng());
        expect(got).toEqual(expected);
    });

    it('plays the same bout whatever the gameplay stream holds', () => {
        seedGameplayRng(1);
        const a = new ColosseumSim(SWARM, { seed: 5 }).run();
        seedGameplayRng(987654);
        gameplayRng();
        const b = new ColosseumSim(SWARM, { seed: 5 }).run();
        expect(b).toEqual(a);
    });
});

describe("EnemyAI's roster fast path", () => {
    it('picks exactly what the tile scan picks, on a crowded 30v30 board', () => {
        const geodude = f('Geodude', 20, ['Rock Throw', 'Tackle', 'Defense Curl', 'Magnitude']);
        const m = matchup(times(30, MACHOP), times(30, geodude), 34, 20);
        const sim = new ColosseumSim(m, { seed: 11 });
        // Play into the melee so the board is mixed, then compare decisions.
        for (let t = 0; t < 6 && !sim.result; t++) sim.step();
        const scan: TurnEngineContext = { ...sim.context, getAllCombatants: undefined };
        let compared = 0;
        for (const entity of sim.entities) {
            if (entity.stats.hp <= 0) continue;
            // decide() writes the AI's target memory: start both from the same state.
            const stats = structuredClone(entity.stats);
            const direction = entity.direction;
            const fast = withSeededRng(compared + 1, () => EnemyAI.decide(entity, sim.context));
            entity.stats = structuredClone(stats);
            entity.direction = direction;
            const slow = withSeededRng(compared + 1, () => EnemyAI.decide(entity, scan));
            expect(fast).toEqual(slow);
            compared++;
        }
        expect(compared).toBeGreaterThan(20);
    });
});
