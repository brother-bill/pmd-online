import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The shipped UI font, read the way a layout spec needs it: which codepoints
 * it draws and how wide each one is. jsdom has no layout, so a spec that
 * holds a line of text to a width does the arithmetic itself, off the real
 * `.ttf` the app ships — `ui-scale.config.spec.ts` (the quiz's line boxes)
 * and `menu-panel.layout.spec.ts` (the Tab menus' one-line rows).
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
/** The app root: specs run from it. */
export const APP_ROOT = nodeProcess?.cwd() ?? '';

export const UI_FONT_PATH = 'public/fonts/pokemon-mystery-dungeon/pokemon-mystery-dungeon.otf';

/** The shipped UI font as a DataView plus its table offsets, by tag. */
export function readUiFont() {
    const bytes = readFileSync(join(APP_ROOT, UI_FONT_PATH));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = new Map<string, number>();
    for (let i = 0; i < view.getUint16(4); i++) {
        const record = 12 + 16 * i;
        const tag = String.fromCharCode(...[0, 1, 2, 3].map(b => view.getUint8(record + b)));
        tables.set(tag, view.getUint32(record + 8));
    }
    return { view, tables };
}

/**
 * Every codepoint the font can actually render, from its format-4 `cmap`
 * subtables. This face carries 80 of them — ASCII and a handful more — so
 * "is this string in the game font" is a real question, not a formality.
 */
export function uiFontCodepoints(): Set<number> {
    const { view, tables } = readUiFont();
    const cmap = tables.get('cmap');
    if (cmap === undefined) throw new Error('cmap table missing');
    const covered = new Set<number>();
    for (let i = 0; i < view.getUint16(cmap + 2); i++) {
        const subtable = cmap + view.getUint32(cmap + 4 + 8 * i + 4);
        if (view.getUint16(subtable) !== 4) continue;
        const segments = view.getUint16(subtable + 6) / 2;
        const startsAt = subtable + 16 + segments * 2;
        for (let seg = 0; seg < segments; seg++) {
            const end = view.getUint16(subtable + 14 + seg * 2);
            const start = view.getUint16(startsAt + seg * 2);
            if (start === 0xffff && end === 0xffff) continue;
            for (let cp = start; cp <= end; cp++) covered.add(cp);
        }
    }
    return covered;
}

/** Advance width per codepoint, in em, from the shipped font's `hmtx`. */
export function uiFontAdvances(): Map<number, number> {
    const { view, tables } = readUiFont();
    const head = tables.get('head');
    const hhea = tables.get('hhea');
    const hmtx = tables.get('hmtx');
    const cmap = tables.get('cmap');
    if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
        throw new Error('head/hhea/hmtx/cmap table missing');
    }
    const unitsPerEm = view.getUint16(head + 18);
    const numberOfHMetrics = view.getUint16(hhea + 34);
    // Past numberOfHMetrics the last advance repeats — that is the point
    // of the table's trailing shape, not a fallback.
    const advanceOf = (glyph: number) =>
        view.getUint16(hmtx + 4 * Math.min(glyph, numberOfHMetrics - 1)) / unitsPerEm;

    const advances = new Map<number, number>();
    for (let i = 0; i < view.getUint16(cmap + 2); i++) {
        const subtable = cmap + view.getUint32(cmap + 4 + 8 * i + 4);
        if (view.getUint16(subtable) !== 4) continue;
        const segmentBytes = view.getUint16(subtable + 6);
        const endAt = subtable + 14;
        const startAt = endAt + segmentBytes + 2;
        const deltaAt = startAt + segmentBytes;
        const rangeAt = deltaAt + segmentBytes;
        for (let seg = 0; seg < segmentBytes / 2; seg++) {
            const end = view.getUint16(endAt + seg * 2);
            const start = view.getUint16(startAt + seg * 2);
            if (start === 0xffff) continue;
            const delta = view.getInt16(deltaAt + seg * 2);
            const rangeOffset = view.getUint16(rangeAt + seg * 2);
            for (let cp = start; cp <= end; cp++) {
                let glyph: number;
                if (rangeOffset === 0) {
                    glyph = (cp + delta) & 0xffff;
                } else {
                    glyph = view.getUint16(
                        rangeAt + seg * 2 + rangeOffset + (cp - start) * 2,
                    );
                    if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
                }
                if (glyph !== 0) advances.set(cp, advanceOf(glyph));
            }
        }
    }
    return advances;
}
