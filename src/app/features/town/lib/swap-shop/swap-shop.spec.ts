import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { getItemDef, isExclusiveItem } from '../../../../shared/config/item-registry';
import {
    SWAP_RECIPES,
    exclusiveHoldings,
    findSwap,
    isOfferable,
    offeredSwaps,
    swapHelpsTeam,
    swapPlan,
    type AnySwap,
    type NamedSwap,
} from './swap-shop';

/**
 * Doc 88 §2.3 and §5: the Swap Shop's recipes are the source table's, a swap
 * is offered only when every item it names can exist in this build, and a
 * swap spends exactly its inputs (or the five copies picked), by the craft
 * resolver's rule for which copies count.
 */

const named = (outputName: string): NamedSwap => {
    const recipe = SWAP_RECIPES.find(r => r.output.name === outputName);
    if (recipe?.kind !== 'named') throw new Error(`no named swap for ${outputName}`);
    return recipe;
};

const anyFive = (outputName: string): AnySwap => {
    const recipe = SWAP_RECIPES.find(r => r.output.name === outputName);
    if (recipe?.kind !== 'any') throw new Error(`no any-five swap for ${outputName}`);
    return recipe;
};

describe('SWAP_RECIPES', () => {
    it('has one swap per swap source in the table: 266 named and 340 any-five', () => {
        const sources = EXCLUSIVE_ITEMS_TABLE.flatMap(row => row.sources);
        expect(SWAP_RECIPES.filter(r => r.kind === 'named')).toHaveLength(
            sources.filter(s => s.kind === 'swap').length,
        );
        expect(SWAP_RECIPES.filter(r => r.kind === 'named')).toHaveLength(266);
        expect(SWAP_RECIPES.filter(r => r.kind === 'any')).toHaveLength(340);
        expect(new Set(SWAP_RECIPES.map(r => r.outputId)).size).toBe(SWAP_RECIPES.length);
    });

    it('follows the swap rule: two 1★ in for a 2★, the pair and the 2★ in for a 3★, five for a single 3★', () => {
        const stars = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [exclusiveItemId(row.name), row.stars]));
        for (const recipe of SWAP_RECIPES) {
            if (recipe.kind === 'any') {
                expect([recipe.output.name, recipe.output.stars, recipe.count]).toEqual([recipe.output.name, 3, 5]);
                continue;
            }
            const inputStars = recipe.inputs.map(id => stars.get(id));
            const expected = recipe.output.stars === 2 ? [1, 1] : [1, 1, 2];
            expect([recipe.output.name, inputStars]).toEqual([recipe.output.name, expected]);
        }
    });

    it("reads the request's Grass family and the Fairy family as EoS (and mainline) shape them", () => {
        expect(named('Grass Gem').inputs).toEqual(['grass_silk', 'grass_dust']);
        expect(named('Soothe Globe').inputs).toEqual(['grass_silk', 'grass_dust', 'grass_gem']);
        expect(named('Fairy Gem').inputs).toEqual(['pixie_silk', 'fairy_dust']);
        expect(named('Steel Charm').inputs).toEqual(['scizor_wing', 'scizor_card']);
        expect(anyFive('Marine Cache').count).toBe(5);
    });

    it('never trades for a legend, egg or chamber item', () => {
        for (const recipe of SWAP_RECIPES) {
            expect([recipe.output.name, recipe.output.group]).not.toEqual([recipe.output.name, 'legend']);
            expect([recipe.output.name, recipe.output.group]).not.toEqual([recipe.output.name, 'egg']);
        }
    });
});

describe('offers', () => {
    it('offers a swap only when its output and every named input have registry rows', () => {
        const recipe = named('Steel Charm');
        expect(isOfferable(recipe, () => true)).toBe(true);
        expect(isOfferable(recipe, id => id !== 'scizor_card')).toBe(false);
        expect(isOfferable(recipe, id => id !== 'steel_charm')).toBe(false);
        expect(isOfferable(anyFive('Marine Cache'), () => true)).toBe(true);
    });

    it("leaves today's one row-less output out (Evolve Charm, doc 88 §11.2) and grows with the rows", () => {
        const offered = offeredSwaps();
        expect(offered.length).toBeGreaterThan(0);
        expect(offered.every(r => isExclusiveItem(r.outputId))).toBe(true);
        expect(findSwap('evolve_charm')).toBeUndefined();
        expect(findSwap('evolve_charm', () => true)?.outputId).toBe('evolve_charm');
        expect(findSwap('grass_gem')?.kind).toBe('named');
        expect(findSwap('steel_charm')?.kind).toBe('named');
        expect(offeredSwaps(() => true)).toHaveLength(SWAP_RECIPES.length);
    });

    it('lists an any-five item for a team that can use it, by the bag hook’s species test', () => {
        const recipe = offeredSwaps().find(r => r.kind === 'any')!;
        const species = 'species' in recipe.output.appliesTo ? recipe.output.appliesTo.species[0] : '';
        expect(swapHelpsTeam(recipe, ['Pikachu', species])).toBe(true);
        expect(swapHelpsTeam(recipe, [])).toBe(false);
        // A type family's 3★ helps every member of the type.
        expect(swapHelpsTeam(named('Soothe Globe'), ['Bulbasaur'])).toBe(true);
        expect(swapHelpsTeam(named('Soothe Globe'), ['Charmander'])).toBe(false);
    });
});

describe('swapPlan', () => {
    const charm = named('Steel Charm');

    it('spends one copy of each named input, the bag before storage', () => {
        const plan = swapPlan(charm, [{ itemId: 'scizor_wing', qty: 1 }], [
            { itemId: 'scizor_wing', qty: 2 },
            { itemId: 'scizor_card', qty: 1 },
        ]);
        expect(plan).toEqual({
            ok: true,
            steps: [
                { itemId: 'scizor_wing', from: 'bag', qty: 1 },
                { itemId: 'scizor_card', from: 'storage', qty: 1 },
            ],
        });
    });

    it('spends a locked storage copy, and never a stuck bag copy', () => {
        expect(
            swapPlan(charm, [{ itemId: 'scizor_wing', qty: 1, stickyQty: 1 }], [
                { itemId: 'scizor_card', qty: 1 },
            ]),
        ).toEqual({ ok: false, reason: 'short', missing: ['scizor_wing'] });
        expect(
            swapPlan(charm, [], [
                { itemId: 'scizor_wing', qty: 0, lockedQty: 1 },
                { itemId: 'scizor_card', qty: 1 },
            ]),
        ).toEqual({
            ok: true,
            steps: [
                { itemId: 'scizor_wing', from: 'storageLocked', qty: 1 },
                { itemId: 'scizor_card', from: 'storage', qty: 1 },
            ],
        });
    });

    it('names every missing input', () => {
        expect(swapPlan(charm, [], [])).toEqual({ ok: false, reason: 'short', missing: ['scizor_wing', 'scizor_card'] });
    });

    describe('any five', () => {
        const cache = anyFive('Marine Cache');
        const rows = () => true;

        it('spends exactly the five copies picked, a repeated id once per copy, whatever their stars', () => {
            const picks = ['scizor_wing', 'scizor_wing', 'scizor_card', 'grass_silk', 'life_ring'];
            const plan = swapPlan(
                cache,
                [
                    { itemId: 'scizor_wing', qty: 2 },
                    { itemId: 'grass_silk', qty: 1 },
                    { itemId: 'oran_berry', qty: 9 },
                ],
                [
                    { itemId: 'scizor_card', qty: 3 },
                    { itemId: 'life_ring', qty: 1 },
                ],
                picks,
                rows,
            );
            expect(plan).toEqual({
                ok: true,
                steps: [
                    { itemId: 'scizor_wing', from: 'bag', qty: 2 },
                    { itemId: 'scizor_card', from: 'storage', qty: 1 },
                    { itemId: 'grass_silk', from: 'bag', qty: 1 },
                    { itemId: 'life_ring', from: 'storage', qty: 1 },
                ],
            });
        });

        it('refuses four or six picks, and a pick that is not an exclusive item', () => {
            const bag = [{ itemId: 'scizor_wing', qty: 9 }, { itemId: 'oran_berry', qty: 9 }];
            expect(swapPlan(cache, bag, [], Array(4).fill('scizor_wing'), rows)).toEqual({
                ok: false,
                reason: 'picks',
                missing: [],
            });
            expect(swapPlan(cache, bag, [], Array(6).fill('scizor_wing'), rows).ok).toBe(false);
            expect(
                swapPlan(cache, bag, [], [...Array(4).fill('scizor_wing'), 'oran_berry'], id => id !== 'oran_berry'),
            ).toEqual({ ok: false, reason: 'picks', missing: ['oran_berry'] });
        });

        it('refuses a pick held fewer times than it is named', () => {
            expect(
                swapPlan(cache, [{ itemId: 'scizor_wing', qty: 4 }, { itemId: 'grass_silk', qty: 1 }], [],
                    [...Array(5).fill('scizor_wing')], rows),
            ).toEqual({ ok: false, reason: 'short', missing: ['scizor_wing'] });
        });
    });
});

describe('exclusiveHoldings', () => {
    it('counts the usable copies of exclusive items only, across the bag and storage', () => {
        expect(getItemDef('oran_berry')).toBeDefined();
        const held = exclusiveHoldings(
            [
                { itemId: 'scizor_wing', qty: 2, stickyQty: 1 },
                { itemId: 'oran_berry', qty: 3 },
            ],
            [
                { itemId: 'scizor_wing', qty: 1, lockedQty: 1 },
                { itemId: 'red_armlet', qty: 1 },
            ],
        );
        expect([...held]).toEqual([
            ['scizor_wing', 3],
            ['red_armlet', 1],
        ]);
    });
});
