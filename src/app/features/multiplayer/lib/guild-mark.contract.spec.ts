import { WORLD_PAYLOAD_LIMITS, WORLD_PRESENCE_KEYS } from '@singularity/pmd-contracts';
import { decodeTownGuildMark, encodeTownGuildMark, WORLD_GUILD_MARK_KEY, type TownGuildMark } from './guild-mark.contract';
import { parseWorldGuildMark } from './parse';

const LAMP: TownGuildMark = { id: 7, tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' } };

/** The Guild mark by a name in town (doc 102 §4 idea 5), one string on the wire. */
describe('the Guild mark on world presence', () => {
    it('goes round the wire as one short string', () => {
        const wire = encodeTownGuildMark(LAMP);
        expect(wire).toBe('7:LAMP:shield:beacon:navy:gold');
        expect(decodeTownGuildMark(wire)).toEqual(LAMP);
        const longest = encodeTownGuildMark({ id: 2_147_483_647, tag: 'WMCW', emblem: { shape: 'hexagon', symbol: 'compass', primary: 'crimson', secondary: 'crimson' } });
        expect(decodeTownGuildMark(longest)).not.toBeNull();
        expect(longest.length).toBeLessThan(WORLD_PAYLOAD_LIMITS.maxStringChars);
    });

    it.each([
        ['', 'no mark'],
        ['7:LAMP:shield:beacon:navy', 'a part missing'],
        ['7:LAMP:shield:beacon:navy:gold:x', 'a part too many'],
        ['0:LAMP:shield:beacon:navy:gold', 'no such id'],
        ['7:LAMPS:shield:beacon:navy:gold', 'a tag too long'],
        ['7:L P:shield:beacon:navy:gold', 'a tag with a space'],
        ['7:LAMP:anvil:beacon:navy:gold', 'a shape this build has no art for'],
    ])('reads %j as none: %s', raw => {
        expect(parseWorldGuildMark(raw)).toBeNull();
    });

    it('reads anything but a string as none', () => {
        for (const raw of [undefined, null, 7, LAMP]) expect(parseWorldGuildMark(raw)).toBeNull();
    });

    // Once the library has the key, the world presence this client sends is built from it: leave it out there.
    it('is a key this client never sends', () => {
        expect(WORLD_PRESENCE_KEYS as readonly string[]).not.toContain(WORLD_GUILD_MARK_KEY);
    });
});
