import { GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem } from '@singularity/pmd-contracts';
import { guildEmblemSymbolOffset } from '../../config/guild-emblem-art';
import { recolorGuildEmblemPixels, type GuildEmblemSheetService } from './guild-emblem-sheet.service';

/** The emblem on a town map is the small art: a label is under 48 CSS px. */
export const GUILD_EMBLEM_LABEL_PX = 24;

/** One texture per emblem, whichever Guild wears it. */
export function guildEmblemKey(emblem: GuildEmblem): string {
    return `guild-emblem:${emblem.shape}:${emblem.symbol}:${emblem.primary}:${emblem.secondary}`;
}

export function sameEmblem(a: GuildEmblem | undefined, b: GuildEmblem | undefined): boolean {
    return a === b || (!!a && !!b && guildEmblemKey(a) === guildEmblemKey(b));
}

/** `GuildEmblemComponent`'s pixel art as one canvas; null when a strip or a canvas cannot be read. */
export function guildEmblemCanvas(sheet: Pick<GuildEmblemSheetService, 'cell'>, emblem: GuildEmblem): HTMLCanvasElement | null {
    const size = GUILD_EMBLEM_LABEL_PX;
    const shape = sheet.cell('shapes', GUILD_EMBLEM_SHAPES.indexOf(emblem.shape), size);
    const symbol = sheet.cell('symbols', GUILD_EMBLEM_SYMBOLS.indexOf(emblem.symbol), size);
    if (!shape || !symbol) return null;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return null;
    recolorGuildEmblemPixels(shape, emblem.primary);
    recolorGuildEmblemPixels(symbol, emblem.secondary);
    const art = new Uint8ClampedArray(shape);
    const drop = guildEmblemSymbolOffset(emblem.shape, size);
    for (let from = 0; from < symbol.length; from += 4) {
        const to = from + drop * size * 4;
        if (symbol[from + 3] && to >= 0 && to < art.length) art.set(symbol.subarray(from, from + 4), to);
    }
    context.putImageData(new ImageData(art, size, size), 0, 0);
    return canvas;
}
