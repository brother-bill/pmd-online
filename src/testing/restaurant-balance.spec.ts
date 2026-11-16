import { describe, expect, it } from 'vitest';
import type { KitchenSetup } from '../app/features/restaurant/lib/kitchen/kitchen-machine';
import { KitchenAutopilot } from '../app/features/restaurant/lib/kitchen/kitchen-autopilot';
import { BLUEPRINTS } from '../app/features/restaurant/config/restaurant/blueprints';
import { FakeKitchenRoom, SyncRig } from './restaurant-sync.harness';

/**
 * The star ladder against a steady day (doc 45 §13.1, #708): two chefs, the
 * crew bot on each client (`KitchenAutopilot`, the same crew
 * `__pmdTestApi.restaurantBot` runs), a real `KitchenSession` pair in the
 * fake room at a FIXED one-way latency, the layout's quick-start menu under
 * the relaxed-patience assist, a whole four-minute day 1 of a run. R24 runs
 * the same matrix at its ≈7-cells/s base pace and with Running Shoes: a
 * steady crew must still earn a star without making 3★ automatic.
 *
 * Nobody can be lost under relaxed patience, so the only way that day is
 * lost is 0★ — and R17 measured exactly that: a steady day, nobody lost, 0★,
 * the run over. The ladders were re-fitted to the arrival curve for it; this
 * is the guard that a steady day clears the first rung in every layout at
 * the latencies a party actually plays at.
 */

const PAIR = [
    { peer: 'aaa', species: 'Pikachu' },
    { peer: 'bbb', species: 'Chikorita' },
];

function steadyDay(blueprintId: string, menu: readonly string[], latencyMs: number, shoes: boolean) {
    const room = new FakeKitchenRoom({ seed: 45_0708, latencyMs: [latencyMs, latencyMs] });
    const rig = new SyncRig(room);
    const start: KitchenSetup = {
        seed: 45_0923,
        blueprintId,
        menu,
        chefs: PAIR,
        countdownSeconds: 1,
        assists: { patience: 3, speed: 0, burn: 0 },
        appliances: shoes ? ['running_shoes'] : [],
        run: { playlist: ['a', 'b', 'c', 'd'] },
    };
    for (const chef of PAIR) {
        const session = rig.add(chef.peer, { setup: start, hostId: 'aaa' });
        const pilot = new KitchenAutopilot();
        session.onApplied = state => pilot.applied(state, session);
    }
    const host = rig.session('aaa');
    expect(rig.runUntil(() => host.current()?.phase === 'ended', 400_000)).toBe(true);
    return host.current()!;
}

describe('restaurant balance — a steady two-chef day earns 1–2 stars (doc 45 §13.1)', () => {
    for (const blueprint of BLUEPRINTS) {
        for (const latencyMs of [20, 60]) {
            for (const shoes of [false, true]) {
                const pace = shoes ? 'Running Shoes' : 'base speed';
                it(`${blueprint.id}, ${pace}, relaxed patience, ${latencyMs} ms one way: 1–2★ and the run goes on`, () => {
                    const s = steadyDay(blueprint.id, blueprint.defaultMenu, latencyMs, shoes);
                    expect(s.score.lost).toBe(0);
                    expect(s.score.served).toBeGreaterThan(0);
                    expect(s.score.stars).toBeGreaterThanOrEqual(1);
                    expect(s.score.stars).toBeLessThan(3);
                    expect(s.run!.status).toBe('on');
                    // A four-minute day of a cooking crew, twice over (host and guest).
                }, 60_000);
            }
        }
    }
});
