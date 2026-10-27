import type { ShownEvent as ColosseumEvent } from '../../services/colosseum/colosseum-shown';
import { ColosseumSim } from '../../../shared/lib/colosseum/colosseum-sim';
import { BALANCE } from '../../../shared/config/balance.config';
import { groupTurn, turnDurationMs } from './colosseum-waves';
import { DegradeMonitor, median, tierBudget } from './colosseum-degrade';
import { CROWD_EMOTES, FANS_OF, crowdTraits, rippleDelayMs } from './colosseum-crowd';
import { getEmoteDef } from '../../../shared/config/emote-registry';

const strike = (id: string, ...targets: string[]): ColosseumEvent => ({
    k: 'strike',
    id,
    move: 'Tackle',
    dir: 'right',
    hits: targets.map(t => ({ id: t, dmg: 3 })),
});
const step = (id: string): ColosseumEvent => ({ k: 'step', id, to: { x: 1, y: 1 }, dir: 'right' });

describe('presenter wave grouping', () => {
    it('plays every step in one movement beat before the strikes', () => {
        const turn = groupTurn([{ k: 'turn', n: 4, hash: 1 }, step('r0'), step('b0'), step('r1'), strike('r0', 'b0')]);
        expect(turn.n).toBe(4);
        expect(turn.steps.map(s => s.id)).toEqual(['r0', 'b0', 'r1']);
        expect(turn.waves).toHaveLength(1);
    });

    it('puts consecutive strikes with distinct fighters in one wave', () => {
        const turn = groupTurn([strike('r0', 'b0'), strike('r1', 'b1'), strike('r2', 'b2')]);
        expect(turn.waves.map(w => w.strikes.length)).toEqual([3]);
    });

    it('starts a new wave when a fighter would act or be hit twice', () => {
        const turn = groupTurn([strike('r0', 'b0'), strike('b0', 'r0'), strike('r1', 'b1'), strike('r2', 'b1')]);
        expect(turn.waves.map(w => w.strikes.map(s => s.id))).toEqual([['r0'], ['b0', 'r1'], ['r2']]);
    });

    it('caps a wave at maxPerWave strikes', () => {
        const events = Array.from({ length: 11 }, (_, i) => strike(`r${i}`, `b${i}`));
        expect(groupTurn(events, 8).waves.map(w => w.strikes.length)).toEqual([8, 3]);
    });

    it('holds a faint to the end of its wave, and world-phase faints to the tick beat', () => {
        const turn = groupTurn([
            strike('r0', 'b0'),
            { k: 'faint', id: 'b0', by: 'r0' },
            strike('r1', 'b1'),
            { k: 'tick', id: 'r2', dmg: 2 },
            { k: 'faint', id: 'r2' },
            { k: 'end', winner: 'red', reason: 'ko' },
        ]);
        expect(turn.waves).toHaveLength(1);
        expect(turn.waves[0]!.faints.map(f => f.id)).toEqual(['b0']);
        expect(turn.waves[0]!.strikes).toHaveLength(2);
        expect(turn.ticks).toHaveLength(1);
        expect(turn.tickFaints.map(f => f.id)).toEqual(['r2']);
        expect(turn.end?.winner).toBe('red');
        // Each faint also rides with the strike that felled it, so it plays when that blow lands.
        expect(turn.waves[0]!.strikeFaints.map(fs => fs.map(f => f.id))).toEqual([['b0'], []]);
    });

    it('carries the turn marker\'s status snapshot (the detail log) for the presenter to reconcile', () => {
        const turn = groupTurn([strike('r0', 'b0'), { k: 'turn', n: 3, hash: 1, st: { b0: ['Poisoned'] } }]);
        expect(turn.statuses).toEqual({ b0: ['Poisoned'] });
        expect(groupTurn([strike('r0', 'b0'), { k: 'turn', n: 3, hash: 1 }]).statuses).toBeUndefined();
    });

    it('groups a 30v30 bout into about one wave per two strikes', () => {
        const fighter = { species: 'Machop', level: 30, moves: ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'] };
        const side = Array.from({ length: 30 }, () => ({ ...fighter, moves: [...fighter.moves] }));
        const sim = new ColosseumSim(
            { id: 't', bout: 8, archetype: 'mirror', red: side, blue: side.map(f => ({ ...f })), pit: { w: 34, h: 20 } },
            { seed: 11, record: true },
        );
        let waves = 0;
        let strikes = 0;
        let turns = 0;
        let ms = 0;
        while (!sim.result) {
            const turn = groupTurn(sim.step(), BALANCE.colosseumPresenter.maxPerWave);
            waves += turn.waves.length;
            strikes += turn.waves.reduce((sum, w) => sum + w.strikes.length, 0);
            turns++;
            ms += turnDurationMs(turn, BALANCE.colosseumPresenter.speeds[2]);
        }
        expect(strikes).toBe(sim.result!.strikes);
        // Per strike, not per turn: since the start lines moved in (doc 64
        // §3.2) a 30v30 meets in fewer, fuller turns (this bout: 12 turns,
        // 125 strikes, 57 waves; before, 29 turns, 132 strikes, 60 waves),
        // so waves a turn rose while waves a bout and the bout's length fell.
        expect(waves / strikes).toBeLessThanOrEqual(0.5);
        expect(turns).toBeGreaterThan(0);
        // Doc 64 §3.7: a Finale is under about a minute at 2×, not the
        // several minutes a strike-by-strike queue would take.
        expect(ms).toBeLessThan(75_000);
    });
});

describe('degrade tiers', () => {
    const P = BALANCE.colosseumPresenter;

    function feed(monitor: DegradeMonitor, frameMs: number, windows: number, start = 0): number {
        let now = start;
        for (let w = 0; w < windows; w++) {
            // One frame more than a window holds, so each pass closes one window.
            for (let i = 0; i <= Math.ceil(P.degradeWindowMs / frameMs); i++) {
                now += frameMs;
                monitor.push(frameMs, now);
            }
        }
        return now;
    }

    it('takes the median of a window', () => {
        expect(median([5, 1, 3])).toBe(3);
        expect(median([4, 1, 3, 2])).toBe(2.5);
        expect(median([])).toBe(0);
    });

    it('stays High while frames are fast', () => {
        const monitor = new DegradeMonitor();
        feed(monitor, 16, 3);
        expect(monitor.tier).toBe('high');
    });

    it('steps High → Medium past 20 ms, then Medium → Low past 28 ms, one step a window', () => {
        const monitor = new DegradeMonitor();
        let now = feed(monitor, 22, 1);
        expect(monitor.tier).toBe('medium');
        now = feed(monitor, 24, 2, now);
        expect(monitor.tier).toBe('medium');
        feed(monitor, 33, 1, now);
        expect(monitor.tier).toBe('low');
    });

    it('a slow frame at High goes to Medium first, never straight to Low', () => {
        const monitor = new DegradeMonitor();
        feed(monitor, 40, 1);
        expect(monitor.tier).toBe('medium');
    });

    it('never steps back up during a bout', () => {
        const monitor = new DegradeMonitor();
        const now = feed(monitor, 25, 1);
        feed(monitor, 8, 4, now);
        expect(monitor.tier).toBe('medium');
    });

    it('a forced tier is pinned, and reduced motion starts at Medium', () => {
        const forced = new DegradeMonitor('high', 'high');
        feed(forced, 50, 3);
        expect(forced.tier).toBe('high');
        expect(new DegradeMonitor('high', null, true).tier).toBe('medium');
    });

    it('budgets shrink tier by tier', () => {
        expect(tierBudget('high')).toMatchObject({ vfxCap: 8, moveSheets: true, numbers: 'all' });
        expect(tierBudget('medium')).toMatchObject({ vfxCap: 4, numbers: 'backedAndCrits', particleScale: 0.5 });
        expect(tierBudget('low')).toMatchObject({ moveSheets: false, numbers: 'koAndCrits' });
    });
});

describe('the crowd (pure parts)', () => {
    it('gives every seat its own temper, pace and phase, mostly bobbing', () => {
        const traits = Array.from({ length: 2000 }, (_, i) => crowdTraits(i));
        const share = (t: string) => traits.filter(x => x.temper === t).length / traits.length;
        expect(share('bob')).toBeGreaterThan(0.62);
        expect(share('bob')).toBeLessThan(0.78);
        expect(share('breathe')).toBeGreaterThan(0.12);
        expect(share('stand')).toBeGreaterThan(0.03);
        expect(share('sit')).toBeGreaterThan(0.02);
        // No two neighbours move as one.
        expect(new Set(traits.slice(0, 50).map(t => Math.round(t.periodMs))).size).toBeGreaterThan(40);
        expect(new Set(traits.slice(0, 50).map(t => t.phase.toFixed(3))).size).toBeGreaterThan(45);
        for (const t of traits) {
            expect(t.amp).toBeGreaterThanOrEqual(0);
            expect(t.frameMs).toBeGreaterThanOrEqual(120);
        }
        // Seeded: the same seat is the same body every visit.
        expect(crowdTraits(77)).toEqual(crowdTraits(77));
    });

    it('ripples a cheer outward from the action, either way', () => {
        expect(rippleDelayMs(0)).toBe(0);
        expect(rippleDelayMs(90)).toBe(rippleDelayMs(-90));
        expect(rippleDelayMs(180)).toBeGreaterThan(rippleDelayMs(90));
    });

    it('seats Red\'s fans north and Blue\'s south', () => {
        expect(FANS_OF).toEqual({ red: 'north', blue: 'south' });
    });
});

describe('the crowd\'s emote bubbles', () => {
    it('names only emotes the registry has (bare slugs never showed)', () => {
        for (const ids of Object.values(CROWD_EMOTES)) for (const id of ids) expect(getEmoteDef(id), id).toBeDefined();
    });
});
