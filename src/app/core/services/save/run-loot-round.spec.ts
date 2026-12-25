import { lootRoundOf, rememberedLootRound, runLootFlag, runLootKey } from './run-loot-round';

describe('the rounds of a seed', () => {
    it('keeps the first run\'s key as it always was, and tells a later run\'s apart', () => {
        expect(runLootKey('tiny-woods', 7)).toBe('tiny-woods:7');
        expect(runLootKey('tiny-woods', 7, 2)).toBe('tiny-woods:7#2');
    });

    it.each([
        ['loot:tiny-woods:7:oran_berry', 1],
        ['loot:tiny-woods:7#3:oran_berry', 3],
        ['loot:load:tiny-woods:7:oran_berry', 1],
        // With bag limits on: the goods' hash, then a count
        ['loot:tiny-woods:7#2:1x9kq#10', 2],
        ['loot:tiny-woods:71:oran_berry', null],
        ['loot:tiny-woods:17:oran_berry', null],
        ['loot:tiny-woods@2026-12-25T00:00:07.000Z:oran_berry', null],
        ['haul:tiny-woods:7:wood', null],
    ])('%s is round %s of seed 7', (id, round) => {
        expect(lootRoundOf(id, 7)).toBe(round);
    });

    it('remembers a round for one run of one activity', () => {
        const flags = { [runLootFlag('tiny-woods', 7, 2)]: true };
        expect(rememberedLootRound(flags, 'tiny-woods', 7)).toBe(2);
        expect(rememberedLootRound(flags, 'tiny-woods', 71)).toBeNull();
        expect(rememberedLootRound(flags, 'the-pit', 7)).toBeNull();
    });
});
