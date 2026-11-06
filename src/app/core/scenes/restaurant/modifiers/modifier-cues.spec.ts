import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getBlueprint } from '../../../../shared/config/restaurant/blueprints';
import { DAYS } from '../../../../shared/config/restaurant/days.config';
import { gridOf, initKitchen, stepKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { layoutOf } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { RestaurantCheckpoint } from '../../../../shared/lib/kitchen/kitchen-run';
import { runIdOf } from '../../../../shared/lib/kitchen/kitchen-run';
import { RESTOCK_FLIGHT_TICKS, RUSH_WARN_TICKS, modifierCues } from './modifier-cues';

/**
 * The world side of the day's rule (R15) reads the machine's own state —
 * so each cue is pinned against the tick the machine ran it on.
 */

const R = BALANCE.restaurant;
const secs = (s: number) => Math.round(s * R.tickHz);
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

function openOn(day: number): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(7),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: layoutOf(getBlueprint('diner')!),
        menu: MENU,
        upgrades: [],
        till: 0,
        radio: { playlist: [], at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: 7,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 0, served: 0, lost: 0, limit: 4, stars: 1, mods: [],
        })),
        cooks: [],
    };
    const planning = initKitchen({ seed: 0, blueprintId: 'diner', menu: MENU, chefs: SOLO, resume: cp, run: { dishes: MENU } });
    return stepKitchen(planning, [{ h: { kind: 'open', roster: SOLO } }]);
}

function at(s: KitchenState, tick: number): KitchenState {
    const t = structuredClone(s);
    t.tick = tick;
    t.phase = 'service';
    return t;
}

describe('modifierCues (doc 45 §14, R15)', () => {
    it('is quiet on day 1 and in planning', () => {
        const s = openOn(1);
        const cues = modifierCues(s);
        expect(cues.outage).toBeNull();
        expect(cues.puddles).toEqual([]);
        expect(cues.crate).toBeNull();
        expect(cues.rush).toBeNull();
    });

    it('flickers the stoves in the warning and darkens them in the cut', () => {
        const s = openOn(3);
        const [from] = s.run!.today!.outages;
        expect(modifierCues(at(s, from - 1)).outage).toBe('warn');
        const out = modifierCues(at(s, from));
        expect(out.outage).toBe('out');
        expect(out.stoves.length).toBeGreaterThan(0);
        expect(out.stoves.every(c => gridOf(s).kinds[c] === 'stove')).toBe(true);
    });

    it('draws a fresh puddle wet and a drying one nearly gone', () => {
        const s = at(openOn(7), 1000);
        s.puddles = [{ c: 40, dry: 1000 + secs(40), mop: 0 }, { c: 41, dry: 1000 + secs(4), mop: secs(0.5) }];
        const [fresh, old] = modifierCues(s).puddles;
        expect(fresh.wet).toBe(1);
        expect(old.wet).toBeCloseTo(0.1, 5);
        expect(old.mop).toBeCloseTo(0.5, 5);
    });

    it('counts the rationed crate down to sold out, and flies Pelipper in before the restock', () => {
        const s = openOn(8);
        const today = s.run!.today!;
        const cue = modifierCues(at(s, s.clock.start)).crate!;
        expect(cue.count).toBeGreaterThan(0);
        const empty = at(s, s.clock.start);
        const crate = gridOf(s).stations.findIndex(st => st.kind === 'crate' && st.crate === today.short);
        empty.cells[crate].count = 0;
        expect(modifierCues(empty).crate?.soldOut).toBe(true);
        expect(modifierCues(at(s, today.restockAt - RESTOCK_FLIGHT_TICKS)).restock?.phase).toBe('incoming');
        expect(modifierCues(at(s, today.restockAt)).restock?.phase).toBe('landed');
    });

    it('gathers a crowd at the door before the rush, then pours it in', () => {
        const s = openOn(6);
        const rushAt = s.clock.start + secs(90);
        expect(modifierCues(at(s, rushAt - RUSH_WARN_TICKS - 1)).rush).toBeNull();
        expect(modifierCues(at(s, rushAt - 1)).rush?.phase).toBe('soon');
        expect(modifierCues(at(s, rushAt)).rush?.phase).toBe('on');
        const window = (DAYS[5].mods[0] as { windowSeconds: number }).windowSeconds;
        expect(modifierCues(at(s, rushAt + secs(window))).rush).toBeNull();
    });
});
