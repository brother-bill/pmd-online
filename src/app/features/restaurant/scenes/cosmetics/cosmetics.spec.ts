import { signal } from '@angular/core';
import { BALANCE } from '../../../../shared/config/balance.config';
import { selectAccessories, type AccessoryLook } from '../../../../shared/config/accessories.config';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import type { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { CustomerState, KitchenSetup, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import { CHEF_TOQUE, GOLDEN_TOQUE, chefLook, hatMilestonesReached } from './chef-looks';
import { CosmeticsLayer } from './cosmetics-layer';
import { CRITIC_LOOK, CUSTOMER_HAT_POOL, CUSTOMER_PIECE_POOL, customerLooks } from './customer-looks';

/** Doc 45 §16.7 / §16.9 "Looks": what the café's customers and chefs wear, and the hats a day earns. */

const SETUP: KitchenSetup = {
    seed: 99,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [{ peer: 'aaa', species: 'Pikachu' }, { peer: 'bbb', species: 'Eevee' }],
    countdownSeconds: 0,
    species: ['Fomantis', 'Wingull'],
    run: { dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle'], playlist: ['a', 'b'] },
};

function group(id: number, species: string[], critic = false): CustomerState {
    return {
        id,
        phase: 'queue',
        members: species.map(name => ({ species: name, dish: 'oran_stew', x: 0, y: 0, path: [], seat: -1 })),
        table: -1,
        patience: 0,
        patienceMax: 0,
        timer: 0,
        angry: false,
        ...(critic ? { critic: true as const } : {}),
    };
}

describe('customerLooks', () => {
    it('is a pure function of state: two calls, one answer, and the state (its rng too) untouched', () => {
        const state = initKitchen(SETUP);
        const before = kitchenHash(state);
        const rng = state.rng;
        const frozen = structuredClone(state);
        for (let id = 0; id < 50; id++) {
            const g = group(id, ['Fomantis', 'Wingull']);
            expect(customerLooks(g, 1, state)).toEqual(customerLooks(structuredClone(g), 1, frozen));
        }
        expect(state.rng).toBe(rng);
        expect(kitchenHash(state)).toBe(before);
        expect(state).toEqual(frozen);
    });

    it('does not move the machine: a run stepped with looks drawn every tick hashes as one without', () => {
        let plain = initKitchen(SETUP);
        let dressed = initKitchen(SETUP);
        for (let tick = 0; tick < 600; tick++) {
            plain = stepKitchen(plain, []);
            dressed = stepKitchen(dressed, []);
            for (const g of dressed.customers) g.members.forEach((_, m) => customerLooks(g, m, dressed));
        }
        expect(kitchenHash(dressed)).toBe(kitchenHash(plain));
    });

    it('wears at most one hat and one face-or-neck piece from the day pools, about a third of the time each', () => {
        const state = initKitchen(SETUP);
        let hats = 0;
        let pieces = 0;
        const n = 2000;
        for (let id = 0; id < n; id++) {
            const ids = customerLooks(group(id, ['Wingull']), 0, state);
            expect(selectAccessories(ids).map(def => def.id)).toEqual(ids);
            expect(ids.filter(x => CUSTOMER_HAT_POOL.includes(x)).length).toBeLessThanOrEqual(1);
            expect(ids.filter(x => CUSTOMER_PIECE_POOL.includes(x)).length).toBeLessThanOrEqual(1);
            expect(ids.every(x => CUSTOMER_HAT_POOL.includes(x) || CUSTOMER_PIECE_POOL.includes(x))).toBe(true);
            if (ids.some(x => CUSTOMER_HAT_POOL.includes(x))) hats++;
            if (ids.some(x => CUSTOMER_PIECE_POOL.includes(x))) pieces++;
        }
        const chance = BALANCE.restaurant.customerLookChance;
        expect(Math.abs(hats / n - chance)).toBeLessThan(0.05);
        expect(Math.abs(pieces / n - chance)).toBeLessThan(0.05);
        // Chefs never draw from the customer pools.
        expect([...CUSTOMER_HAT_POOL, ...CUSTOMER_PIECE_POOL]).not.toContain(CHEF_TOQUE);
    });

    it('dresses the critic in the beret and the monocle, always', () => {
        const state = initKitchen(SETUP);
        for (let id = 0; id < 20; id++) {
            expect(customerLooks(group(id, ['Chatot'], true), 0, state)).toEqual([...CRITIC_LOOK]);
        }
        expect(CRITIC_LOOK).toEqual(['critic-beret', 'monocle']);
    });

    it('varies by member, species and day, so a group is not a uniform', () => {
        const state = initKitchen(SETUP);
        const looks = new Set<string>();
        for (let id = 0; id < 40; id++) {
            for (let m = 0; m < 3; m++) looks.add(customerLooks(group(id, ['Fomantis', 'Wingull', 'Bidoof']), m, state).join(','));
        }
        expect(looks.size).toBeGreaterThan(8);
        const day2 = { ...state, run: { ...state.run!, day: 2 } };
        const differs = Array.from({ length: 40 }, (_, id) => group(id, ['Wingull']))
            .some(g => customerLooks(g, 0, state).join() !== customerLooks(g, 0, day2).join());
        expect(differs).toBe(true);
    });
});

describe('chefLook', () => {
    // Catalogue order, which is the order `selectAccessories` hands back.
    const worn = ['straw-hat', 'gold-pendant', 'sunglasses'];
    const bare = (ids: string[]): AccessoryLook => ({ ids, fit: {} });

    it('puts the toque on through service, keeping the chef\'s own face and neck pieces', () => {
        for (const phase of ['countdown', 'service', 'lastOrders'] as const) {
            expect(chefLook(phase, bare(worn), false).ids).toEqual(['gold-pendant', 'sunglasses', CHEF_TOQUE]);
            expect(chefLook(phase, bare(worn), true).ids).toEqual(['gold-pendant', 'sunglasses', GOLDEN_TOQUE]);
            expect(selectAccessories(chefLook(phase, bare(worn), false).ids)).toHaveLength(3);
        }
    });

    it('shows the wardrobe as worn in planning and from ended on', () => {
        for (const phase of ['ended', 'planning', 'over'] as const) {
            expect(chefLook(phase, bare(worn), true).ids).toEqual(worn);
            expect(chefLook(phase, bare([]), false).ids).toEqual([]);
        }
    });

    it('keeps each slot\'s nudge, so the toque sits where the chef nudged their hat', () => {
        const fit: AccessoryFit = {
            hat: { x: 2, y: -1, rotation: 15, layer: 'behind' },
            face: { x: -1, y: 0, rotation: 0, layer: 'front' },
        };
        expect(chefLook('service', { ids: worn, fit }, false)).toEqual({
            ids: ['gold-pendant', 'sunglasses', CHEF_TOQUE],
            fit,
        });
        expect(chefLook('ended', { ids: worn, fit }, false)).toEqual({ ids: worn, fit });
    });
});

describe('hatMilestonesReached', () => {
    function ended(patch: (s: KitchenState) => void): KitchenState {
        const s = structuredClone(initKitchen(SETUP));
        s.phase = 'ended';
        patch(s);
        return s;
    }
    const row = (day: number, stars: number) => ({ day, takings: 0, served: 0, lost: 0, limit: 4, stars, mods: [] });

    it('reads nothing outside a run\'s closed day', () => {
        const oneDay = initKitchen({ ...SETUP, run: undefined });
        expect(hatMilestonesReached({ ...oneDay, phase: 'ended' })).toEqual([]);
        expect(hatMilestonesReached(ended(s => s.phase = 'service'))).toEqual([]);
        expect(hatMilestonesReached(ended(() => undefined))).toEqual([]);
    });

    it('gives the bow tie for surviving day 5, but not for losing it', () => {
        expect(hatMilestonesReached(ended(s => s.run!.day = 5))).toEqual(['cafe-day-5']);
        expect(hatMilestonesReached(ended(s => {
            s.run!.day = 5;
            s.run!.status = 'lost';
        }))).toEqual([]);
    });

    it('gives the beret for serving the critic, the party hat for three 3★ days, and the toque and top hat for finishing', () => {
        expect(hatMilestonesReached(ended(s => s.score.tally.critic = 1))).toEqual(['cafe-critic']);
        expect(hatMilestonesReached(ended(s => s.run!.ledger = [row(1, 3), row(2, 2), row(3, 3)]))).toEqual([]);
        expect(hatMilestonesReached(ended(s => s.run!.ledger = [row(1, 3), row(2, 3), row(3, 3)])))
            .toEqual(['cafe-three-stars']);
        expect(hatMilestonesReached(ended(s => {
            s.run!.day = 10;
            s.run!.status = 'complete';
        }))).toEqual(['cafe-day-5', 'cafe-day-10']);
        expect(hatMilestonesReached(ended(s => {
            s.run!.day = 10;
            s.run!.status = 'complete';
            s.run!.remix = true;
        }))).toEqual(['cafe-day-5', 'cafe-day-10', 'cafe-remix']);
    });
});

describe('CosmeticsLayer', () => {
    function fakeDriver() {
        const calls: string[][] = [];
        const fits: (AccessoryFit | undefined)[] = [];
        const driver = {
            setAccessories: vi.fn((ids: readonly string[], fit?: AccessoryFit) => {
                calls.push([...ids]);
                fits.push(fit);
                return [...ids];
            }),
        };
        return { driver: driver as unknown as PMDAnimationDriver, calls, fits, raw: driver };
    }

    function setup(owned: string[] = []) {
        const drivers = [fakeDriver(), fakeDriver()];
        const grants: string[] = [];
        const ownership = {
            load: vi.fn(async () => new Set(owned)),
            owned: signal<ReadonlySet<string>>(new Set(owned)).asReadonly(),
            grantMilestone: vi.fn(async (milestone: string) => {
                grants.push(milestone);
                return [];
            }),
        };
        const layer = new CosmeticsLayer({
            self: 0,
            chefDriver: index => drivers[index]?.driver ?? null,
            // The local chef wears a straw hat and shades; the peer wears the golden toque.
            chefWears: index => (index === 0
                ? { ids: ['straw-hat', 'sunglasses'], fit: {} }
                : { ids: ['golden-toque'], fit: {} }),
            ownership,
        });
        return { layer, drivers, grants, ownership };
    }

    it('dresses every chef for service once, and back in their wardrobe at ended', () => {
        const { layer, drivers } = setup();
        const state = initKitchen(SETUP);
        const service = { ...state, phase: 'service' as const };
        layer.render(service);
        layer.render(service);
        expect(drivers[0].calls).toEqual([['sunglasses', CHEF_TOQUE]]);
        // A peer's golden toque is read off what they wear: never filtered by what this player owns.
        expect(drivers[1].calls).toEqual([[GOLDEN_TOQUE]]);
        layer.render({ ...state, phase: 'ended' });
        expect(drivers[0].calls.at(-1)).toEqual(['straw-hat', 'sunglasses']);
        expect(drivers[1].calls.at(-1)).toEqual(['golden-toque']);
    });

    it('dresses each chef with their own slot nudges, the toque taking the hat\'s, and re-dresses on a new nudge', () => {
        const selfFit: AccessoryFit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };
        const peerFit: AccessoryFit = { hat: { x: -3, y: 4, rotation: 0, layer: 'auto' } };
        const fits = { self: selfFit, peer: peerFit };
        const drivers = [fakeDriver(), fakeDriver()];
        const ownership = {
            load: vi.fn(async () => new Set<string>()),
            owned: signal<ReadonlySet<string>>(new Set()).asReadonly(),
            grantMilestone: vi.fn(async () => []),
        };
        const layer = new CosmeticsLayer({
            self: 0,
            chefDriver: index => drivers[index]?.driver ?? null,
            chefWears: index => (index === 0
                ? { ids: ['straw-hat', 'sunglasses'], fit: fits.self }
                : { ids: ['golden-toque'], fit: fits.peer }),
            ownership,
        });
        const service = { ...initKitchen(SETUP), phase: 'service' as const };
        layer.render(service);
        expect(drivers[0].calls).toEqual([['sunglasses', CHEF_TOQUE]]);
        expect(drivers[0].fits).toEqual([selfFit]);
        expect(drivers[1].fits).toEqual([peerFit]);
        // The same look next frame: nothing to redo.
        layer.render(service);
        expect(drivers[0].calls).toHaveLength(1);
        // A new nudge on the same pieces is a new look.
        fits.self = { hat: { x: 0, y: 3, rotation: 0, layer: 'auto' } };
        layer.render(service);
        expect(drivers[0].calls).toHaveLength(2);
        expect(drivers[0].fits.at(-1)).toEqual(fits.self);
    });

    it('serves an owner of the golden toque in it', () => {
        const { layer, drivers } = setup(['golden-toque']);
        layer.render({ ...initKitchen(SETUP), phase: 'countdown' });
        expect(drivers[0].calls).toEqual([['sunglasses', GOLDEN_TOQUE]]);
    });

    it('grants a closed day\'s hat milestones once, however many frames ended holds for', () => {
        const { layer, grants } = setup();
        const s = structuredClone(initKitchen(SETUP));
        s.phase = 'ended';
        s.run!.day = 10;
        s.run!.status = 'complete';
        layer.render(s);
        layer.render(s);
        layer.render({ ...s });
        expect(grants).toEqual(['cafe-day-5', 'cafe-day-10']);
    });
});
