import { GUILD_EMBLEM_COLORS, type GuildEmblem } from '@singularity/pmd-contracts';
import { rgbContrast, type Rgb } from '../../config/guild-emblem-art';
import { HALL_LINE, hallRamp, type PixelArt } from './guild-banner';
import { GUILD_BOOK_SIZE, guildBookKey, paintGuildBook } from './guild-book-art';

/** The Guild's book as pixels (doc 102 §4 idea 8). */

const emblem = (primary: GuildEmblem['primary'], secondary: GuildEmblem['secondary']): GuildEmblem => ({ shape: 'shield', symbol: 'moon', primary, secondary });
const colors = (art: PixelArt) => {
    const seen = new Set<string>();
    for (let i = 0; i < art.data.length; i += 4) if (art.data[i + 3] === 255) seen.add([...art.data.slice(i, i + 3)].join());
    return seen;
};

describe('the Guild\'s book', () => {
    it('is bound in the Guild\'s first color with a ribbon of its second, one texture for the two', () => {
        for (const primary of GUILD_EMBLEM_COLORS) {
            const secondary = primary === 'gold' ? 'navy' : 'gold';
            const art = paintGuildBook(emblem(primary, secondary));
            expect([art.width, art.height]).toEqual([GUILD_BOOK_SIZE.width, GUILD_BOOK_SIZE.height]);
            expect(colors(art).has(hallRamp(primary).base.join()), primary).toBe(true);
            expect(colors(art).has(hallRamp(secondary).base.join()), secondary).toBe(true);
        }
        expect(guildBookKey(emblem('navy', 'gold'))).toBe(guildBookKey({ ...emblem('navy', 'gold'), symbol: 'leaf' }));
        expect(guildBookKey(emblem('navy', 'gold'))).not.toBe(guildBookKey(emblem('gold', 'navy')));
    });

    it('has a line all round that stands off its pages', () => {
        const art = paintGuildBook(emblem('navy', 'gold'));
        const paper = [...art.data.slice((8 * art.width + 4) * 4, (8 * art.width + 4) * 4 + 3)] as unknown as Rgb;
        expect(rgbContrast(HALL_LINE, paper)).toBeGreaterThanOrEqual(3);
        for (let y = 4; y < 14; y++) expect([...art.data.slice(y * art.width * 4, y * art.width * 4 + 3)], `row ${y}`).toEqual([...HALL_LINE]);
    });
});
