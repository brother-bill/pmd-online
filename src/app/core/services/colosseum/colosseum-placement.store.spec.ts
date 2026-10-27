import { openFormation } from '../../../shared/lib/colosseum/colosseum-formation';
import { frontColumn } from '../../../shared/lib/colosseum/colosseum-sim';
import type { ColosseumMatchup } from '../../../shared/lib/colosseum/colosseum-types';
import { ColosseumPlacementStore, type PlacementPricing } from './colosseum-placement.store';
import { planBout } from './colosseum-run.service';

const pit = { w: 18, h: 12 };

/** A book that answers at once with `multiple` (null: refuses). */
function book(multiple: number | null, seen: unknown[][] = []): PlacementPricing {
    return {
        line: 1.9,
        price: (tiles, opts) => {
            seen.push([...tiles]);
            opts.onProgress(0.5);
            return Promise.resolve(opts.cancelled() ? 'cancelled' : { multiple });
        },
    };
}

describe('ColosseumPlacementStore', () => {
    it('resolves Start with no tiles for the default layout', async () => {
        const store = new ColosseumPlacementStore();
        const outcome = store.open(openFormation('red', 3, pit), ['a', 'b', 'c'], book(2));
        expect(store.mode()).toBe('menu');
        store.confirm();
        await expect(outcome).resolves.toEqual({ tiles: undefined });
        expect(store.edit()).toBeNull();
        expect(store.quote()).toBeNull();
    });

    it('prices a moved formation on Start, and seals it only on Accept', async () => {
        const store = new ColosseumPlacementStore();
        const seen: unknown[][] = [];
        const outcome = store.open(openFormation('red', 2, pit), ['a', 'b'], book(2.35, seen));
        store.setMode('grid');
        store.activate();
        store.move(-1, 0);
        store.move(-1, 0);
        store.activate();
        store.confirm();
        expect(store.quote()).toEqual({ state: 'pricing', done: 0.5 });
        await Promise.resolve();
        expect(store.quote()).toEqual({ state: 'priced', multiple: 2.35, line: 1.9 });
        // While the quote stands, the formation it prices cannot change.
        store.click({ x: frontColumn(pit, 'red'), y: 0 });
        store.setMode('grid');
        expect(store.mode()).toBe('menu');
        store.accept();
        const placed = await outcome;
        const tile = { x: frontColumn(pit, 'red') - 2, y: openFormation('red', 2, pit).tiles[0]!.y };
        expect(placed?.tiles?.[0]).toEqual(tile);
        expect(seen).toEqual([[tile, openFormation('red', 2, pit).tiles[1]]]);
    });

    it('a refused price, or Keep placing, goes back to placing; Back resolves null', async () => {
        const store = new ColosseumPlacementStore();
        const outcome = store.open(openFormation('red', 2, pit), ['a', 'b'], book(null));
        store.click(openFormation('red', 2, pit).tiles[0]!);
        store.click({ x: frontColumn(pit, 'red') - 1, y: 0 });
        store.confirm();
        await Promise.resolve();
        expect(store.quote()).toEqual({ state: 'refused', line: 1.9 });
        store.accept();
        expect(store.edit()).not.toBeNull();
        store.keepPlacing();
        expect(store.quote()).toBeNull();
        expect(store.mode()).toBe('menu');
        store.cancel();
        await expect(outcome).resolves.toBeNull();
    });

    it('Stop pricing cancels the run, and its late answer is dropped', async () => {
        const store = new ColosseumPlacementStore();
        let finish: (v: { multiple: number | null }) => void = () => undefined;
        let cancelled: () => boolean = () => false;
        void store.open(openFormation('red', 2, pit), ['a', 'b'], {
            line: 1.9,
            price: (_tiles, opts) => {
                cancelled = opts.cancelled;
                return new Promise(resolve => (finish = resolve));
            },
        });
        store.click(openFormation('red', 2, pit).tiles[0]!);
        store.click({ x: frontColumn(pit, 'red') - 1, y: 0 });
        store.confirm();
        expect(store.quote()?.state).toBe('pricing');
        store.keepPlacing();
        expect(cancelled()).toBe(true);
        finish({ multiple: 2 });
        await Promise.resolve();
        expect(store.quote()).toBeNull();
    });

    it('Back resolves null', async () => {
        const store = new ColosseumPlacementStore();
        const again = store.open(openFormation('blue', 2, pit), ['a', 'b'], book(2));
        store.cancel();
        await expect(again).resolves.toBeNull();
    });

    it("grid Back puts a held fighter down first, then returns to the menu", () => {
        const store = new ColosseumPlacementStore();
        void store.open(openFormation('red', 2, pit), ['a', 'b'], book(2));
        store.setMode('grid');
        store.activate();
        expect(store.edit()?.held).toBe(0);
        store.back();
        expect(store.edit()?.held).toBeNull();
        expect(store.mode()).toBe('grid');
        store.back();
        expect(store.mode()).toBe('menu');
    });

    it('a second open, or the scene closing, ends the first as Back', async () => {
        const store = new ColosseumPlacementStore();
        const first = store.open(openFormation('red', 2, pit), ['a', 'b'], book(2));
        void store.open(openFormation('red', 2, pit), ['a', 'b'], book(2));
        await expect(first).resolves.toBeNull();
        const second = store.open(openFormation('red', 2, pit), ['a', 'b'], book(2));
        store.close(null);
        await expect(second).resolves.toBeNull();
    });
});

describe('planBout with a formation', () => {
    const matchup: ColosseumMatchup = {
        id: 'f',
        bout: 0,
        archetype: 'swarm',
        red: [
            { species: 'Rattata', level: 10, moves: ['Tackle'] },
            { species: 'Rattata', level: 10, moves: ['Tackle'] },
        ],
        blue: [{ species: 'Onix', level: 12, moves: ['Tackle'] }],
        pit,
    };

    it('stands the backed side on its placement and leaves the other on the default', () => {
        const front = frontColumn(pit, 'red');
        const tiles = [
            { x: front - 2, y: 0 },
            { x: front, y: 11 },
        ];
        const plan = planBout(matchup, 1, {}, 'red', undefined, tiles);
        const red = plan.opening.filter(e => plan.sides.get(e.id) === 'red').map(e => e.position);
        expect(red).toEqual(tiles);
        const blue = plan.opening.filter(e => plan.sides.get(e.id) === 'blue').map(e => e.position);
        expect(blue).toEqual(openFormation('blue', 1, pit).tiles);
    });
});
