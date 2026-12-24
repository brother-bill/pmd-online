import { GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem } from '@singularity/pmd-contracts';
import { guildEmblemSymbolOffset } from '../../config/guild-emblem-art';
import type { GuildEmblemSheetService } from './guild-emblem-sheet.service';

/**
 * A Guild's banner for the hall's wall (doc 102 §4 idea 1), made of the
 * emblem's own art and nothing else: the 64 px pennant is the cloth, in the
 * emblem's second color, and the Guild's emblem hangs on it in its 24 px art.
 * Every part is drawn at its own size, so a pixel of it is a pixel of the
 * painting.
 */

/** The banner's square, px of the art. */
export const GUILD_BANNER_PX = 64;
/** The emblem's cell on the cloth, and the middle of the cloth between its rod and its point. */
const EMBLEM_PX = 24;
const EMBLEM_TOP = 17;

/** The banner's picture, or null before the emblem's strips have loaded (or when the canvas cannot be read back). */
export function guildBannerCanvas(sheet: Pick<GuildEmblemSheetService, 'partCanvas'>, emblem: GuildEmblem): HTMLCanvasElement | null {
    const cloth = sheet.partCanvas('shapes', GUILD_EMBLEM_SHAPES.indexOf('pennant'), GUILD_BANNER_PX, emblem.secondary);
    const shape = sheet.partCanvas('shapes', GUILD_EMBLEM_SHAPES.indexOf(emblem.shape), EMBLEM_PX, emblem.primary);
    const symbol = sheet.partCanvas('symbols', GUILD_EMBLEM_SYMBOLS.indexOf(emblem.symbol), EMBLEM_PX, emblem.secondary);
    const context = cloth?.getContext('2d');
    if (!cloth || !shape || !symbol || !context) return null;
    const left = (GUILD_BANNER_PX - EMBLEM_PX) / 2;
    context.drawImage(shape, left, EMBLEM_TOP);
    context.drawImage(symbol, left, EMBLEM_TOP + guildEmblemSymbolOffset(emblem.shape, EMBLEM_PX));
    return cloth;
}

/** One texture per emblem, whichever Guild wears it. */
export function guildBannerKey(emblem: GuildEmblem): string {
    return `guild-banner:${emblem.shape}:${emblem.symbol}:${emblem.primary}:${emblem.secondary}`;
}
