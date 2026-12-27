import { GUILD_EMBLEM_COLORS } from '@singularity/pmd-contracts';
import { hexRgb, rgbContrast } from '../../config/guild-emblem-art';
import { guildGround } from './guild-ground';

describe('a Guild\'s color as a ground for words', () => {
    it.each(GUILD_EMBLEM_COLORS)('keeps white text at 4.5:1 on %s', color => {
        const { strong, faint } = guildGround(color);
        expect(rgbContrast(hexRgb('#ffffff'), hexRgb(strong))).toBeGreaterThanOrEqual(4.5);
        expect(rgbContrast(hexRgb('#ffffff'), hexRgb(faint))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(GUILD_EMBLEM_COLORS)('keeps a gold heading at 4.5:1 on a strip of %s', color => {
        expect(rgbContrast(hexRgb('#ffd76a'), hexRgb(guildGround(color).strip))).toBeGreaterThanOrEqual(4.5);
    });

    it('is another ground for every color', () => {
        expect(new Set(GUILD_EMBLEM_COLORS.map(color => guildGround(color).strong)).size).toBe(GUILD_EMBLEM_COLORS.length);
    });
});
