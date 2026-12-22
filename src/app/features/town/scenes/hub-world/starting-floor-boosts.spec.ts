import { startingFloorBoosts, type StartingFloorBoostDeps } from './starting-floor-boosts';

/** Whose bag and whose species count when a run sets out (doc 88 §8, EX-6d). */
describe('startingFloorBoosts', () => {
    const member = (id: string, species: string, partySlot: number) => ({ id, species, partySlot });
    const row = (itemId: string, stickyQty = 0) => ({ itemId, qty: 1, stickyQty });
    const save = (party: ReturnType<typeof member>[], bag: ReturnType<typeof row>[] = []) =>
        ({ getParty: async () => party, getBag: async () => bag }) as unknown as StartingFloorBoostDeps['save'];
    const TEAM = [member('a', 'Pikachu', 0), member('b', 'Natu', 1)];

    it('solo: the bag, for the leader and the allies who set out', async () => {
        expect(await startingFloorBoosts({ save: save(TEAM, [row('lively_scarf')]), leadersOnly: false })).toEqual({ hiddenStairs: true });
        expect(await startingFloorBoosts({ save: save(TEAM), leadersOnly: false })).toEqual({});
        // A sticky pile works for nobody.
        expect(await startingFloorBoosts({ save: save(TEAM, [row('lively_scarf', 1)]), leadersOnly: false })).toEqual({});
    });

    it('in a party the leaders alone stand on the floor, and anyone\'s copy counts for everyone', async () => {
        const own = save(TEAM, [row('lively_scarf'), row('kecleon_torc')]);
        expect(await startingFloorBoosts({ save: own, leadersOnly: true })).toEqual({});
        expect(await startingFloorBoosts({ save: own, leadersOnly: true, offers: [{ leader: 'Kecleon', items: [] }] })).toEqual({
            kecleonShop: true,
        });
        const theirs = [{ leader: 'Bulbasaur', items: ['licky_scarf'] }];
        expect(await startingFloorBoosts({ save: save([member('a', 'Lickitung', 0)]), leadersOnly: true, offers: theirs })).toEqual({
            kecleonShop: true,
        });
    });

    it('a resume reads the parked bag, not the town\'s, and the team still standing', async () => {
        const town = save(TEAM, [row('lively_scarf')]);
        const vitals = (rosterId: string) => ({ rosterId, hp: 1, maxHp: 1, pp: [] });
        const parked = (items: string[], ids?: string[]) => ({
            inventory: items.map(itemKey => ({ itemKey, count: 1 })),
            ...(ids ? { party: ids.map(vitals) } : {}),
        });
        expect(await startingFloorBoosts({ save: town, leadersOnly: false, parked: parked([]) })).toEqual({});
        expect(await startingFloorBoosts({ save: town, leadersOnly: false, parked: parked(['lively_scarf'], ['a', 'b']) })).toEqual({
            hiddenStairs: true,
        });
        // Natu fainted before the park.
        expect(await startingFloorBoosts({ save: town, leadersOnly: false, parked: parked(['lively_scarf'], ['a']) })).toEqual({});
    });

    it('a resumed Pit run counts the team it was parked with, not the town\'s', async () => {
        const copy = (rosterId: string, species: string) => ({ rosterId, species, dexNo: 1, level: 20, xp: 0, moves: [] });
        const parked = (...pitParty: ReturnType<typeof copy>[]) => ({ inventory: [{ itemKey: 'lively_scarf', count: 1 }], pitParty });
        // Natu is in the paused team and in storage at home.
        const town = save([member('a', 'Pikachu', 0), member('b', 'Natu', -1)]);
        const both = parked(copy('c', 'Frosmoth'), copy('b', 'Natu'));
        expect(await startingFloorBoosts({ save: town, leadersOnly: false, parked: both })).toEqual({ hiddenStairs: true });
        // In a party only the run's own leader stands on the floor.
        expect(await startingFloorBoosts({ save: town, leadersOnly: true, parked: both })).toEqual({});
        // Natu leads at home and is not in the paused team.
        expect(await startingFloorBoosts({ save: save([member('b', 'Natu', 0)]), leadersOnly: false, parked: parked(copy('c', 'Frosmoth')) })).toEqual({});
    });
});
