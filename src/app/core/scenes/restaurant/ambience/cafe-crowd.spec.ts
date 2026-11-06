import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BLUEPRINTS } from '../../../../shared/config/restaurant/blueprints';
import { compileKitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import { LIGHTING_PHASES } from '../../../../shared/lib/lighting/lighting-clock';
import { lobbyWalkable, restaurantLayout } from '../restaurant-map';
import { CROWD_REMARKS, CROWD_TICK_HZ, CafeCrowd, cellCentreUnits, crowdCap } from './cafe-crowd';
import type { CrowdOptions } from './cafe-crowd';
import { enNode } from '../../../../../testing/en-pack';

/**
 * The idle café's crowd (owner 2026-11-06): sparse, on the customers' own
 * cells, never in anybody's way, and quieter at night. Every blueprint, a
 * long simulated afternoon each, on a fixed seed.
 */

const U = BALANCE.restaurant.cellUnits;
const CAST = ['Bidoof', 'Marill', 'Azurill', 'Sunflora'];
const MINUTES = (n: number) => n * 60 * CROWD_TICK_HZ;

function room(id: string): { grid: KitchenGrid; menu: readonly string[] } {
    const blueprint = BLUEPRINTS.find(b => b.id === id)!;
    return { grid: compileKitchenGrid(id, [], blueprint.defaultMenu), menu: blueprint.defaultMenu };
}

function crowdIn(id: string, phase: LightingPhase, extra: Partial<CrowdOptions> = {}, seed = 45_1106): CafeCrowd {
    const { grid, menu } = room(id);
    return new CafeCrowd({ grid, menu, cast: CAST }, { rng: mulberry32(seed), phase: () => phase, ...extra });
}

/** The cell a body centre (machine units) stands in. */
const cellOf = (grid: KitchenGrid, x: number, y: number) => Math.floor(y / U) * grid.w + Math.floor(x / U);

describe('the idle café crowd', () => {
    for (const blueprint of BLUEPRINTS) {
        describe(blueprint.id, () => {
            const { grid } = room(blueprint.id);
            const layout = restaurantLayout(blueprint.id);

            it('never holds more guests than the hub clock allows, in any phase', () => {
                for (const phase of LIGHTING_PHASES) {
                    const crowd = crowdIn(blueprint.id, phase);
                    crowd.prefill();
                    let most = crowd.guests().length;
                    for (let t = 0; t < MINUTES(10); t++) {
                        crowd.step();
                        most = Math.max(most, crowd.guests().length);
                    }
                    expect(most, phase).toBeLessThanOrEqual(crowdCap(phase));
                    // …and the room is not empty for ten minutes either.
                    expect(most, phase).toBeGreaterThan(0);
                }
            });

            it('walks only the customers’ cells, sits only on its own seat, and never stops in the doorway', () => {
                const crowd = crowdIn(blueprint.id, 'day');
                crowd.prefill();
                const ways = new Set(['path', 'door']);
                // Collected, then asserted once: an expect per guest per tick is
                // what made this slow under the full suite's load.
                const wrong: string[] = [];
                for (let t = 0; t < MINUTES(8) && wrong.length < 5; t++) {
                    crowd.step();
                    const seats = new Map<number, number>();
                    for (const party of crowd.parties) {
                        const table = grid.stations[party.table];
                        if (table.kind !== 'table') wrong.push(`t${t}: party ${party.id} at a ${table.kind}`);
                        for (const guest of party.members) {
                            if (!table.seats.includes(guest.seat)) wrong.push(`t${t}: seat ${guest.seat} is not their table's`);
                            // Every cell still to walk is the aisle, the door, or their own seat.
                            for (const cell of guest.path) {
                                if (!ways.has(grid.kinds[cell]) && cell !== guest.seat) wrong.push(`t${t}: path cell ${cell}`);
                            }
                            // Wherever the body is, it is over a cell the lobby can walk (no furniture).
                            const at = cellOf(grid, guest.x, guest.y);
                            if ((!ways.has(grid.kinds[at]) && at !== guest.seat) || !lobbyWalkable(layout, at)) {
                                wrong.push(`t${t}: standing on ${at} (${grid.kinds[at]})`);
                            }
                            // Standing still means seated (or not through the door yet): never parked in it.
                            if (guest.path.length === 0 && guest.delay === 0 && party.beat !== 'leaving' && (at !== guest.seat || at === grid.door)) {
                                wrong.push(`t${t}: stopped on ${at}, seat ${guest.seat}`);
                            }
                            if (party.beat !== 'entering' && party.beat !== 'leaving') {
                                seats.set(guest.seat, (seats.get(guest.seat) ?? 0) + 1);
                            }
                        }
                    }
                    // Nobody shares a seat.
                    for (const [seat, count] of seats) if (count > 1) wrong.push(`t${t}: ${count} on seat ${seat}`);
                }
                expect(wrong).toEqual([]);
            });

            it('turns over: parties walk in, eat and walk back out of the door', () => {
                const crowd = crowdIn(blueprint.id, 'day');
                const seen = new Set<number>();
                const beats = new Set<string>();
                for (let t = 0; t < MINUTES(10); t++) {
                    crowd.step();
                    for (const party of crowd.parties) {
                        seen.add(party.id);
                        beats.add(party.beat);
                    }
                }
                const still = new Set(crowd.parties.map(party => party.id));
                expect([...seen].filter(id => !still.has(id)).length).toBeGreaterThanOrEqual(4);
                expect([...beats].sort()).toEqual(['eat', 'entering', 'leaving', 'linger', 'order', 'wait']);
            });

            it('keeps off a seat the walker stands on and a table that is not free', () => {
                const [first, second] = grid.tables;
                const taken = new Set(grid.stations[first].seats);
                const crowd = crowdIn(blueprint.id, 'day', {
                    seatTaken: cell => taken.has(cell),
                    tableBusy: t => t === second,
                });
                crowd.prefill();
                const tables = new Set<number>();
                for (let t = 0; t < MINUTES(10); t++) {
                    crowd.step();
                    for (const party of crowd.parties) tables.add(party.table);
                }
                expect(tables.size).toBeGreaterThan(0);
                expect(tables.has(first)).toBe(false);
                expect(tables.has(second)).toBe(false);
            });
        });
    }

    it('is quieter at night than by day', () => {
        const average = (phase: LightingPhase) => {
            const crowd = crowdIn('open', phase);
            crowd.prefill();
            let sum = 0;
            const n = MINUTES(20);
            for (let t = 0; t < n; t++) {
                crowd.step();
                sum += crowd.guests().length;
            }
            return sum / n;
        };
        expect(average('night')).toBeLessThan(average('day') / 2);
    });

    it('walks in on a room part-way through its afternoon: seated, at most half the cap, nobody in the doorway', () => {
        for (const blueprint of BLUEPRINTS) {
            const crowd = crowdIn(blueprint.id, 'day');
            crowd.prefill();
            const { grid } = room(blueprint.id);
            expect(crowd.guests().length).toBeGreaterThan(0);
            expect(crowd.guests().length).toBeLessThanOrEqual(Math.floor(crowdCap('day') / 2));
            for (const guest of crowd.guests()) {
                expect(guest.path).toEqual([]);
                expect(cellOf(grid, guest.x, guest.y)).toBe(guest.seat);
                const centre = cellCentreUnits(grid.w, guest.seat);
                expect({ x: guest.x, y: guest.y }).toEqual(centre);
            }
        }
        // Night's cap of one leaves no room to prefill.
        const night = crowdIn('open', 'night');
        night.prefill();
        expect(night.guests()).toEqual([]);
    });

    it('is the same crowd for the same seed (the spec can replay any failure)', () => {
        const run = () => {
            const crowd = crowdIn('diner', 'day');
            crowd.prefill();
            for (let t = 0; t < MINUTES(3); t++) crowd.step();
            return JSON.stringify(crowd.parties);
        };
        expect(run()).toBe(run());
    });

    it('a pair walks in one behind the other, not stacked in the doorway', () => {
        const crowd = crowdIn('open', 'day', {}, 7);
        let pairs = 0;
        let stacked = 0;
        for (let t = 0; t < MINUTES(10); t++) {
            crowd.step();
            for (const party of crowd.parties) {
                if (party.beat !== 'entering' || party.members.length < 2) continue;
                const [a, b] = party.members;
                if (a.delay > 0 || b.delay > 0) continue;
                pairs++;
                if (a.x === b.x && a.y === b.y && a.path.length > 0) stacked++;
            }
        }
        expect(pairs).toBeGreaterThan(0);
        expect(stacked).toBe(0);
    });

    it('says only lines the English pack has', () => {
        for (const key of Object.values(CROWD_REMARKS).flat()) expect(typeof enNode(key), key).toBe('string');
    });
});
