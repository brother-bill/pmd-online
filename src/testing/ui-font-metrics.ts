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

export const UI_FONT_PATH = 'public/fonts/PixelOperator.ttf';

/** Effective glyph scale from the actual shipped @font-face descriptor. */
export function uiFontFaceScale(): number {
    const styles = readFileSync(join(APP_ROOT, 'src/styles.scss'), 'utf8');
    const face = /@font-face\s*\{([^}]+)\}/.exec(styles)?.[1];
    const percent = /size-adjust:\s*([\d.]+)%/.exec(face ?? '')?.[1];
    if (percent === undefined) throw new Error('UI font size-adjust missing');
    return Number(percent) / 100;
}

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

/** Actual nonzero glyph mappings, excluding cmap ranges mapped to .notdef. */
export function uiFontCodepoints(): Set<number> {
    return new Set(uiFontAdvances().keys());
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
    const faceScale = uiFontFaceScale();
    // Past numberOfHMetrics the last advance repeats — that is the point
    // of the table's trailing shape, not a fallback.
    const advanceOf = (glyph: number) =>
        (view.getUint16(hmtx + 4 * Math.min(glyph, numberOfHMetrics - 1)) / unitsPerEm) * faceScale;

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
