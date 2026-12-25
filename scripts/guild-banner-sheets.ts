/**
 * Contact sheets of the hall's Guild banner (doc 102 §4 idea 1): every
 * banner a player can have, hanging in the hall's own painting at the size a
 * 1920×1080 screen draws it (three screen px a pixel), and next to it
 * enlarged. The banner is the game's own painter (`guild-banner.ts`), so a
 * sheet is what the hall shows.
 *
 * An emblem is a shape, a symbol and two colors: 8 × 12 × 12 × 12 = 13,824,
 * too many for a picture. Each sheet has all 96 emblems (every shape with
 * every symbol) once, and every color once as the first color and once as the
 * second. `<version>-colors.png` of the version the game uses has all 144
 * color pairs, and `banner-versions.png` the three versions side by side.
 *
 * Three versions were tried (owner, 2026-12-24). `linen-cloth` is the one the
 * game draws; the other two are painted here, from the same parts, only so
 * they can be compared.
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/guild-banner-sheets.ts
 *
 * Options: --out <dir> (default docs/design/previews/guild-corner). It also
 * prints every color pair whose symbol or shape stands off its ground by less
 * than `BANNER_MIN_CONTRAST`, by its body and by its line; none is the goal.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import {
    GUILD_EMBLEM_COLORS, GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem, type GuildEmblemColor,
} from '@singularity/pmd-contracts';
import { hexRgb, rgbContrast } from '../src/app/features/town/config/guild-emblem-art';
import {
    BANNER_MIN_CONTRAST, HALL_LINE, PixelArt, drawCords, drawRod, hallRamp, lineOn, paintGuildBanner, stampEmblem,
} from '../src/app/features/town/ui/guild-emblem/guild-banner';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art';
import { GUILD_CORNER_BANNER, GUILD_HALL_IMAGE } from '../src/app/features/town/scenes/district/guild-hall-stations';
import { resolveAssetBase } from './assets/asset-base';

const APP = resolve(import.meta.dirname, '..');
const at = process.argv.indexOf('--out');
const OUT = resolve(APP, at === -1 ? 'docs/design/previews/guild-corner' : process.argv[at + 1]);

const names = JSON.parse(readFileSync(join(APP, 'public/i18n/en.json'), 'utf8')).story.guild_roll.emblem as Record<string, Record<string, string>>;

async function png(path: string) {
    const answer = await fetch(`${resolveAssetBase().url}/${path}`);
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    return decodePng(new Uint8Array(await answer.arrayBuffer()), bytes => new Uint8Array(inflateSync(bytes)));
}

const hall = await png(GUILD_HALL_IMAGE);
const strip = await png('ui/guild-emblem-shapes-24.png');
const cells = GUILD_EMBLEM_SHAPES.map((_, cell) => {
    const pixels = new Uint8ClampedArray(24 * 24 * 4);
    for (let y = 0; y < 24; y++) pixels.set(strip.data.subarray((y * strip.width + cell * 24) * 4, (y * strip.width + cell * 24 + 24) * 4), y * 24 * 4);
    return pixels;
});
const cellOf = (emblem: GuildEmblem) => cells[GUILD_EMBLEM_SHAPES.indexOf(emblem.shape)];

// ─── the versions ───

interface Version { id: string; title: string; paint(emblem: GuildEmblem): PixelArt; x: number; y: number }

/** Leaves of the painting stay in front of `art` hung at (x, y): they are the only pixels there with more green than red. */
function behindLeaves(art: PixelArt, x: number, y: number, from: number, to: number): PixelArt {
    for (let j = 0; j < art.height; j++) {
        for (let i = 0; i < art.width; i++) {
            const k = ((y + j) * hall.width + x + i) * 4;
            if ((y + j < from || y + j > to) && hall.data[k + 1] >= hall.data[k]) art.data[(j * art.width + i) * 4 + 3] = 0;
        }
    }
    return art;
}

/** A: the cloth dyed in the emblem's second color, on the post right of the Roll, under its leaves. */
function dyedCloth(emblem: GuildEmblem): PixelArt {
    const art = new PixelArt(33, 50);
    const dye = hallRamp(emblem.secondary);
    drawCords(art, [5, 25], 8, 15, 2);
    for (let x = 0; x < 25; x++) {
        const foot = 28 + Math.floor((12.5 - Math.abs(x - 12)) * 0.6);
        for (let y = 0; y < foot; y++) {
            const edge = x === 0 || x === 24 || y === foot - 1;
            art.set(3 + x, 11 + y, edge ? HALL_LINE : x === 1 ? dye.light : x >= 22 || y === 0 ? dye.shade : dye.base);
        }
    }
    drawRod(art, 2, 8, 27);
    stampEmblem(art, cellOf(emblem), emblem, 3, 13, dye.base);
    art.castShadow(2, 2);
    return behindLeaves(art, 477, 132, 149, 170);
}

/** C: a wooden sign framed like the hall's boards, on the brick right of the Roll. */
function woodenSign(emblem: GuildEmblem): PixelArt {
    const art = new PixelArt(33, 36);
    const [line, light, frame, dark, inner, board, seam] = ['#673f1f', '#f7b747', '#df9f37', '#af6f27', '#5f371f', '#8f5f37', '#77472f'].map(hexRgb);
    for (let y = 0; y < 27; y++) {
        for (let x = 0; x < 28; x++) {
            const rim = Math.min(x, y, 27 - x, 26 - y);
            if ((x === 0 || x === 27) && (y === 0 || y === 26)) continue;
            const raised = x <= 1 || y <= 1 ? light : x >= 26 || y >= 25 ? dark : frame;
            art.set(2 + x, 6 + y, rim === 0 ? line : rim < 3 ? raised : x === 3 || y === 3 ? inner : y % 6 === 2 ? seam : board);
        }
    }
    for (const x of [8, 23]) for (let y = 0; y < 6; y++) art.set(x, y, hexRgb(y % 2 ? '#af9767' : '#77572f'));
    stampEmblem(art, cellOf(emblem), emblem, 4, 7, board);
    art.castShadow(2, 2);
    return behindLeaves(art, 461, 150, 0, 171);
}

const VERSIONS: Version[] = [
    {
        id: 'linen-cloth', title: 'Version B, the one the game draws: linen cloth on the post left of the Guild Roll',
        paint: emblem => paintGuildBanner(cellOf(emblem), emblem), ...GUILD_CORNER_BANNER.corner,
    },
    { id: 'dyed-cloth', title: 'Version A, not used: dyed cloth on the post right of the Guild Roll, under the leaves', paint: dyedCloth, x: 477, y: 132 },
    { id: 'wooden-sign', title: 'Version C, not used: a wooden sign on the brick right of the Guild Roll', paint: woodenSign, x: 461, y: 150 },
];

// ─── the emblems ───

const color = (i: number): GuildEmblemColor => GUILD_EMBLEM_COLORS[((i % 12) + 12) % 12];
/** Every shape with every symbol, the colors taking turns so no two neighbors share a pair. */
const EMBLEMS: GuildEmblem[] = GUILD_EMBLEM_SYMBOLS.flatMap((symbol, row) =>
    GUILD_EMBLEM_SHAPES.map((shape, column) => ({ shape, symbol, primary: color(row * 5 + column * 7 + 6), secondary: color(row * 5 + column * 7 + 6 + 5 + ((row + column) % 3)) })));
/** Every color once as the first color, and once as the second. */
const COLORS: GuildEmblem[] = GUILD_EMBLEM_COLORS.map((primary, i) => ({ shape: 'shield', symbol: 'star', primary, secondary: color(i + 7) }));
const PAIRS: GuildEmblem[] = GUILD_EMBLEM_COLORS.flatMap(primary => GUILD_EMBLEM_COLORS.map(secondary => ({ shape: 'crest', symbol: 'compass', primary, secondary }) as const));

const colorName = (id: GuildEmblemColor) => names['color'][id];

// ─── the drawing ───

interface Tile { x: number; y: number; art: string; w: number; h: number; dx: number; dy: number; lines: string[] }
interface Sheet { width: number; height: number; heads: { x: number; y: number; size: number; text: string }[]; tiles: Tile[]; crop: { x: number; y: number; w: number; h: number }; real: number; large: number }

const REAL = 3;
const base64 = (bytes: Uint8ClampedArray) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

function sheetOf(version: Version, blocks: { title: string; emblems: GuildEmblem[]; columns: number; lines(emblem: GuildEmblem): string[] }[], large: number): Sheet {
    const sample = version.paint(EMBLEMS[0]);
    const crop = { x: version.x - 5, y: version.y - 3, w: sample.width + 10, h: sample.height + 8 };
    const tile = { w: crop.w * REAL + (large ? sample.width * large + 12 : 0) + 14, h: Math.max(crop.h * REAL, sample.height * large) + 46 };
    const heads: Sheet['heads'] = [{ x: 16, y: 34, size: 24, text: version.title }];
    const tiles: Tile[] = [];
    let y = 56;
    for (const block of blocks) {
        heads.push({ x: 16, y: y + 22, size: 18, text: block.title });
        y += 38;
        block.emblems.forEach((emblem, i) => {
            const art = version.paint(emblem);
            tiles.push({
                x: 16 + (i % block.columns) * tile.w, y: y + Math.floor(i / block.columns) * tile.h,
                art: base64(art.data), w: art.width, h: art.height, dx: version.x - crop.x, dy: version.y - crop.y, lines: block.lines(emblem),
            });
        });
        y += Math.ceil(block.emblems.length / block.columns) * tile.h + 10;
    }
    return { width: 32 + Math.max(...blocks.map(block => block.columns)) * tile.w, height: y, heads, tiles, crop, real: REAL, large };
}

const both = (emblem: GuildEmblem) => `${colorName(emblem.primary)} and ${colorName(emblem.secondary)}`;
const sheets = new Map<string, Sheet>(VERSIONS.map(version => [`banners-${version.id}`, sheetOf(version, [
    {
        title: 'Every emblem once: 8 shapes across, 12 symbols down. Left, in the hall at real size (1920×1080 screen). Right, enlarged.', emblems: EMBLEMS, columns: 8,
        lines: emblem => [`${names['shape'][emblem.shape]}, ${names['symbol'][emblem.symbol]}`, both(emblem)],
    },
    { title: 'Every color once as the first color, and once as the second.', emblems: COLORS, columns: 6, lines: emblem => [colorName(emblem.primary), `with ${colorName(emblem.secondary)}`] },
], 5)]));
sheets.set('banners-linen-cloth-colors', sheetOf(VERSIONS[0], [
    { title: 'Every pair of colors, at real size: the first color down, the second across.', emblems: PAIRS, columns: 12, lines: emblem => [colorName(emblem.primary), `+ ${colorName(emblem.secondary)}`] },
], 0));

/** The three versions on the same piece of the hall's back wall, at real size, one emblem. */
const WALL = { x: 372, y: 92, w: 160, h: 118 };
const ONE: GuildEmblem = { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' };
sheets.set('banner-versions', {
    width: 32 + 3 * (WALL.w * REAL + 12), height: 60 + WALL.h * REAL, crop: WALL, real: REAL, large: 0,
    heads: ['A: dyed cloth, right post', 'B: linen cloth, left post (used)', 'C: wooden sign, brick'].map((text, i) => ({ x: 16 + i * (WALL.w * REAL + 12), y: 32, size: 20, text })),
    tiles: [VERSIONS[1], VERSIONS[0], VERSIONS[2]].map((version, i) => {
        const art = version.paint(ONE);
        return { x: 16 + i * (WALL.w * REAL + 12), y: 46, art: base64(art.data), w: art.width, h: art.height, dx: version.x - WALL.x, dy: version.y - WALL.y, lines: [] };
    }),
});

for (const primary of GUILD_EMBLEM_COLORS) {
    for (const secondary of GUILD_EMBLEM_COLORS) {
        const [ground, body] = [hallRamp(primary).base, hallRamp(secondary).base];
        const best = Math.max(rgbContrast(body, ground), rgbContrast(lineOn(ground, body), ground));
        if (best < BANNER_MIN_CONTRAST) console.log(`reads badly: ${primary} and ${secondary}, ${best.toFixed(2)}:1`);
    }
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    for (const [name, sheet] of sheets) {
        await page.setViewportSize({ width: sheet.width, height: sheet.height });
        await page.setContent(`<body style="margin:0"><canvas width="${sheet.width}" height="${sheet.height}" style="display:block"></canvas>`);
        await page.evaluate(({ sheet, painting }) => {
            const picture = (data: string, w: number, h: number) => {
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                canvas.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(atob(data), c => c.charCodeAt(0)), w, h), 0, 0);
                return canvas;
            };
            const hall = picture(painting.data, painting.w, painting.h);
            const g = document.querySelector('canvas')!.getContext('2d')!;
            g.imageSmoothingEnabled = false;
            g.fillStyle = '#fff';
            g.fillRect(0, 0, sheet.width, sheet.height);
            g.fillStyle = '#111';
            for (const head of sheet.heads) {
                g.font = `bold ${head.size}px 'DejaVu Sans', sans-serif`;
                g.fillText(head.text, head.x, head.y);
            }
            const { crop, real, large } = sheet;
            for (const tile of sheet.tiles) {
                const art = picture(tile.art, tile.w, tile.h);
                g.drawImage(hall, crop.x, crop.y, crop.w, crop.h, tile.x, tile.y, crop.w * real, crop.h * real);
                g.drawImage(art, tile.x + tile.dx * real, tile.y + tile.dy * real, tile.w * real, tile.h * real);
                if (large) {
                    const [w, h, left] = [tile.w * large, tile.h * large, tile.x + crop.w * real + 6];
                    g.drawImage(hall, crop.x + tile.dx, crop.y + tile.dy, tile.w, tile.h, left, tile.y, w, h);
                    g.drawImage(art, left, tile.y, w, h);
                }
                g.fillStyle = '#111';
                g.font = `14px 'DejaVu Sans', sans-serif`;
                tile.lines.forEach((line, i) => g.fillText(line, tile.x, tile.y + Math.max(crop.h * real, tile.h * large) + 16 + i * 17));
            }
        }, { sheet, painting: { data: base64(new Uint8ClampedArray(hall.data)), w: hall.width, h: hall.height } });
        await page.screenshot({ path: join(OUT, `${name}.png`) });
        console.log(`${name}.png ${sheet.width}×${sheet.height}, ${sheet.tiles.length} banners`);
    }
} finally {
    await browser.close();
}
