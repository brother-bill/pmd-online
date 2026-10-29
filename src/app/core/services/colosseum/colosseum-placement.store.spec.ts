import { openFormation } from '../../../shared/lib/colosseum/colosseum-formation';
import { frontColumn } from '../../../shared/lib/colosseum/colosseum-sim';
import type { ColosseumMatchup } from '../../../shared/lib/colosseum/colosseum-types';
import { ColosseumPlacementStore } from './colosseum-placement.store';
import { planBout } from './colosseum-run.service';

const pit = { w: 18, h: 12 };

describe('ColosseumPlacementStore', () => {
    it('resolves Start with no tiles for the default layout', async () => {
        const store = new ColosseumPlacementStore();
        const outcome = store.open(openFormation('red', 3, pit), ['a', 'b', 'c']);
        expect(store.mode()).toBe('menu');
        store.confirm();
        await expect(outcome).resolves.toEqual({ tiles: undefined, finalBet: false });
        expect(store.edit()).toBeNull();
    });

    it('seals a moved formation on Start, unpriced (doc 64 v2 §2.1 C1)', async () => {
        const store = new ColosseumPlacementStore();
        const outcome = store.open(openFormation('red', 2, pit), ['a', 'b']);
        store.setMode('grid');
        store.activate();
        store.move(-1, 0);
        store.move(-1, 0);
        store.activate();
        store.confirm();
        const tile = { x: frontColumn(pit, 'red') - 2, y: openFormation('red', 2, pit).tiles[0]!.y };
        await expect(outcome).resolves.toEqual({ tiles: [tile, openFormation('red', 2, pit).tiles[1]], finalBet: false });
    });

    it('a held fighter is put down where it was before Start seals', async () => {
        const store = new ColosseumPlacementStore();
        const outcome = store.open(openFormation('red', 2, pit), ['a', 'b']);
        store.setMode('grid');
        store.activate();
        store.move(-1, 0);
        store.confirm();
        await expect(outcome).resolves.toEqual({ tiles: undefined, finalBet: false });
    });

    it('the Final bet rides only when offered and taken, and can be left again', async () => {
        const store = new ColosseumPlacementStore();
        const plain = store.open(openFormation('red', 2, pit), ['a', 'b']);
        store.setBet(true);
        expect(store.betTaken()).toBe(false);
        store.confirm();
        await expect(plain).resolves.toEqual({ tiles: undefined, finalBet: false });

        const final = store.open(openFormation('red', 2, pit), ['a', 'b'], { finalBet: 2700 });
        expect(store.finalBet()).toBe(2700);
        store.setBet(true);
        store.setBet(false);
        store.setBet(true);
        store.confirm();
        await expect(final).resolves.toEqual({ tiles: undefined, finalBet: true });
        expect(store.finalBet()).toBeNull();
        expect(store.betTaken()).toBe(false);

        // A purse of 0 offers no bet (§6.2 B3).
        const empty = store.open(openFormation('red', 2, pit), ['a', 'b'], { finalBet: 0 });
        expect(store.finalBet()).toBeNull();
        store.setBet(true);
        store.confirm();
        await expect(empty).resolves.toEqual({ tiles: undefined, finalBet: false });
    });

    it('Back resolves null', async () => {
        const store = new ColosseumPlacementStore();
        const again = store.open(openFormation('blue', 2, pit), ['a', 'b']);
        store.cancel();
        await expect(again).resolves.toBeNull();
    });

    it("grid Back puts a held fighter down first, then returns to the menu", () => {
        const store = new ColosseumPlacementStore();
        void store.open(openFormation('red', 2, pit), ['a', 'b']);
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
        const first = store.open(openFormation('red', 2, pit), ['a', 'b']);
        void store.open(openFormation('red', 2, pit), ['a', 'b']);
        await expect(first).resolves.toBeNull();
        const second = store.open(openFormation('red', 2, pit), ['a', 'b']);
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
