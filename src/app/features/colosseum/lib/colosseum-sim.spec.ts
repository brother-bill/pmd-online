import { BALANCE, getEnemyBpCap } from '../../../shared/config/balance.config';
import { gameplayRng, seedGameplayRng, resetGameplayRng, withSeededRng } from '../../../shared/lib/util/rng';
import { CombatResolver } from '../../dungeon/lib/turn-system/combat-resolver';
import { EnemyAI } from '../../dungeon/lib/turn-system/enemy-ai';
import { RangeResolver } from '../../dungeon/lib/turn-system/range-resolver';
import type { DungeonEntity, TurnEngineContext } from '../../dungeon/lib/turn-system/entity-types';
import { estimateOdds } from './colosseum-odds';
import { hasStatus } from '../../dungeon/lib/turn-system/status-engine';
import { ColosseumSim, colosseumTurnLimit, formationArea, frontColumn, spawnTiles, startTiles, validFormation } from './colosseum-sim';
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

    it('Red always fights from the west gate and Blue from the east, front lines a fixed gap apart', () => {
        for (const row of BALANCE.colosseum.ladder) {
            const pit = { w: row.pit[0], h: row.pit[1] };
            expect(frontColumn(pit, 'blue') - frontColumn(pit, 'red')).toBe(BALANCE.colosseum.frontGap);
            expect(frontColumn(pit, 'red') + frontColumn(pit, 'blue')).toBe(pit.w - 1);
        }
        const m = matchup([MACHOP], [{ ...MACHOP, moves: [...MACHOP.moves] }], 34, 20);
        for (let seed = 1; seed <= 16; seed++) {
            const [red, blue] = new ColosseumSim(m, { seed }).entities;
            expect(red!.position.x).toBe(frontColumn(m.pit, 'red'));
            expect(red!.direction).toBe('right');
            expect(blue!.position.x).toBe(frontColumn(m.pit, 'blue'));
            expect(blue!.direction).toBe('left');
        }
    });

    it('fills the default formation from the front line back, inside the placement area', () => {
        for (const row of BALANCE.colosseum.ladder) {
            const pit = { w: row.pit[0], h: row.pit[1] };
            const count = Math.min(BALANCE.colosseum.maxPerSide, row.bodies[1] - 1);
            for (const side of ['red', 'blue'] as const) {
                const tiles = spawnTiles(count, pit, side);
                expect(validFormation(tiles, count, pit, side)).toBe(true);
                expect(tiles[0]!.x).toBe(frontColumn(pit, side));
            }
        }
    });

    it('takes a valid placement and refuses one out of its area, doubled up or short', () => {
        const pit = { w: 16, h: 10 };
        const area = formationArea(pit, 'red');
        expect(area.x1 - area.x0 + 1).toBe(BALANCE.colosseum.formationDepth);
        const placed = [{ x: area.x0, y: 0 }, { x: area.x1, y: 9 }];
        expect(validFormation(placed, 2, pit, 'red')).toBe(true);
        expect(startTiles(2, pit, 'red', placed)).toEqual(placed);
        // Too far back: past the depth limit.
        expect(validFormation([{ x: area.x0 - 1, y: 0 }, { x: area.x1, y: 1 }], 2, pit, 'red')).toBe(false);
        // Over the front line, into the gap.
        expect(validFormation([{ x: area.x1 + 1, y: 0 }, { x: area.x1, y: 1 }], 2, pit, 'red')).toBe(false);
        // Blue's half.
        expect(validFormation(placed, 2, pit, 'blue')).toBe(false);
        expect(validFormation([{ x: area.x1, y: 2 }, { x: area.x1, y: 2 }], 2, pit, 'red')).toBe(false);
        expect(validFormation([{ x: area.x1, y: 2 }], 2, pit, 'red')).toBe(false);
        expect(validFormation([{ x: area.x1, y: 2.5 }, { x: area.x1, y: 1 }], 2, pit, 'red')).toBe(false);
        expect(startTiles(2, pit, 'red', [{ x: 0, y: 0 }, { x: 0, y: 1 }])).toEqual(spawnTiles(2, pit, 'red'));

        const m = matchup(times(2, MACHOP), [MACHOP], 16, 10);
        const sim = new ColosseumSim(m, { seed: 3, formation: { red: placed } });
        expect(sim.entities.slice(0, 2).map(e => e.position)).toEqual(placed);
    });

    it('never frightens a fighter off: Run Away does not fire in the pit', () => {
        // Rattata carry Run Away; a strong Onix takes them under half HP fast.
        const m = matchup(times(4, f('Rattata', 12, ['Tackle', 'Quick Attack', 'Tail Whip'])), [f('Onix', 20, ['Tackle', 'Rock Throw', 'Bind', 'Screech'])]);
        for (let seed = 1; seed <= 12; seed++) {
            const sim = new ColosseumSim(m, { seed });
            while (!sim.result) {
                sim.step();
                for (const e of sim.entities) expect(hasStatus(e, 'terrified')).toBe(false);
            }
        }
    });

    it('never steps away from every foe: a blocked fighter waits rather than runs round', () => {
        // Ranged fire, packed lines: the bout that used to send hurt fighters backwards.
        const m = matchup(
            times(8, f('Ponyta', 19, ['Tail Whip', 'Ember', 'Flame Wheel', 'Stomp'])),
            times(4, f('Victreebel', 18, ['Razor Leaf', 'Sleep Powder', 'Spit Up'])),
            18,
            12,
        );
        let steps = 0;
        for (let seed = 1; seed <= 8; seed++) {
            const sim = new ColosseumSim(m, { seed, record: true });
            const pos = new Map(sim.entities.map(e => [e.id, { ...e.position }]));
            while (!sim.result) {
                const events = sim.step();
                const confusedNow = new Set(sim.entities.filter(e => hasStatus(e, 'confusion')).map(e => e.id));
                for (const e of events) {
                    if (e.k !== 'step') continue;
                    const from = pos.get(e.id)!;
                    const foes = sim.entities.filter(o => o.stats.hp > 0 && sim.sideOf(o.id) !== sim.sideOf(e.id));
                    const near = (p: { x: number; y: number }) =>
                        Math.min(...foes.map(o => { const q = pos.get(o.id)!; return Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)); }));
                    if (!confusedNow.has(e.id)) expect(near(e.to)).toBeLessThanOrEqual(near(from));
                    pos.set(e.id, { ...e.to });
                    steps++;
                }
            }
        }
        expect(steps).toBeGreaterThan(20);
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

describe('the Explorers conditions in the pit (doc 83 §3.15, §3.18)', () => {
    it('a fighter whose one attack is False Swipe still finishes a foe on 1 HP', () => {
        const m = matchup([f('Farfetch’d', 30, ['False Swipe', 'Sand Attack'])], [f('Rattata', 8, ['Tail Whip'])]);
        for (let seed = 1; seed <= 5; seed++) {
            const sim = new ColosseumSim(m, { seed });
            const result = sim.run();
            expect(result, `seed ${seed}`).toMatchObject({ winner: 'red', reason: 'ko' });
        }
    });

    it('the log tells the damage to the foe an attacker was thrown into, which no hit names', () => {
        const m = matchup([f('Machoke', 40, ['Vital Throw'])], [f('Rattata', 20, ['Tackle']), f('Rattata', 20, ['Tackle'])]);
        let thrown = 0;
        for (let seed = 1; seed <= 6; seed++) {
            const events = log(m, seed);
            events.forEach((event, i) => {
                if (event.k !== 'tick' || event.dmg !== BALANCE.flingDamage) return;
                thrown++;
                // Straight after the strike it answered, and on the other foe.
                const strike = events[i - 1]!;
                expect(strike.k).toBe('strike');
                if (strike.k === 'strike') expect(strike.id).not.toBe(event.id);
            });
        }
        expect(thrown).toBeGreaterThan(0);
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
        // No setup move: a Focus Energy in sight of a foe out of reach is a
        // turn spent on itself (the AI's setup picker), not a step.
        const walker = { ...MACHOP, moves: MACHOP.moves.filter(move => move !== 'Focus Energy') };
        const m = matchup([walker], [{ ...walker, moves: [...walker.moves] }], 34, 20);
        const events = new ColosseumSim(m, { seed: 9, record: true }).step();
        const steps = events.filter((e): e is Extract<ColosseumEvent, { k: 'step' }> => e.k === 'step');
        const red = steps.find(s => s.id === 'r0');
        const blue = steps.find(s => s.id === 'b0');
        expect(red && red.to.x > frontColumn(m.pit, 'red')).toBe(true);
        expect(blue && blue.to.x < frontColumn(m.pit, 'blue')).toBe(true);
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

describe('friendly fire in the pit (BALANCE.colosseum.aiFriendlyFireWeight)', () => {
    const quakes = (m: ColosseumMatchup, move: string, seeds = 6) => {
        let used = 0;
        for (let seed = 1; seed <= seeds; seed++) {
            for (const e of log(m, seed)) if (e.k === 'strike' && e.move === move) used++;
        }
        return used;
    };

    it('nine Geodudes never Magnitude each other while the foes do not outweigh them', () => {
        // Magnitude is Ground and room-wide: Geodude (Rock/Ground) takes it
        // super-effectively (PMD's ×1.4), Machop neutrally. Judged when the
        // move is CHOSEN; earlier strikes in the same turn may thin the room
        // before it lands.
        const geodude = f('Geodude', 24, ['Rock Throw', 'Magnitude', 'Tackle', 'Defense Curl']);
        const m = matchup(times(9, geodude), times(6, f('Machop', 24, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])), 22, 14);
        const decide = EnemyAI.decide.bind(EnemyAI);
        let chosen = 0;
        const spy = vi.spyOn(EnemyAI, 'decide').mockImplementation((entity, context, movementOnly) => {
            const action = decide(entity, context, movementOnly);
            if (action.type === 'attack' && action.moveName === 'Magnitude') {
                chosen++;
                const facing = entity.direction;
                entity.direction = action.direction!;
                const caught = RangeResolver.findTargetsInRange(entity, 'Magnitude', context).filter(e => e.id !== entity.id && e.stats.hp > 0);
                entity.direction = facing;
                const own = caught.filter(e => e.isAlly === entity.isAlly).length;
                const foes = caught.length - own;
                expect(foes - BALANCE.colosseum.aiFriendlyFireWeight * 1.4 * own).toBeGreaterThanOrEqual(BALANCE.colosseum.aiAreaMinNet);
            }
            return action;
        });
        // Eight seeds. How fast the Geodude side thins moves with every combat
        // change: stat moves at EoS's counts (Leer one step, not two), the
        // fixed and HP-based damage rules, and Leer reaching only the foe in
        // front (its Explorers range). Measured on all three together
        // (2026-12-05): a quake comes out in seeds 1, 3, 4, 7 and 8.
        for (let seed = 1; seed <= 8; seed++) new ColosseumSim(m, { seed }).run();
        spy.mockRestore();
        // It still comes out once the Geodude side has thinned.
        expect(chosen).toBeGreaterThan(0);
    });

    it('a Geodude among flyers quakes the foe at will', () => {
        const geodude = f('Geodude', 24, ['Rock Throw', 'Magnitude', 'Tackle', 'Defense Curl']);
        const pidgey = f('Pidgey', 24, ['Gust', 'Quick Attack', 'Sand Attack', 'Tackle']);
        const m = matchup([geodude, ...times(4, pidgey)], times(5, f('Machop', 22, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])), 22, 14);
        expect(quakes(m, 'Magnitude')).toBeGreaterThan(0);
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
