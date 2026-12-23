import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT, uiFontAdvances } from '../../../../testing/ui-font-metrics';
import { describeExclusiveEffectOnly } from '../../config/exclusive-items/exclusive-effect-text';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { TYPE_LABEL_KEYS } from '../../config/type-labels.config';
import { UI_DESIGN_FONT_SCALE } from '../../config/ui-scale.config';
import { EXCLUSIVE_WHO_KEYS, exclusiveItemWho } from '../../lib/items/exclusive-item-who';
import { ITEM_BOX_ART_PX, ITEM_BOX_LINES, ITEM_BOX_WIDE_WHO } from '../bag-row/item-box.component';

/**
 * Every exclusive item's box, laid out by arithmetic (jsdom has none): its
 * name, its "Helps" line, everyone who can use it and what it does are never
 * more than `ITEM_BOX_LINES`, in English, Spanish and Japanese, in the bag
 * panel's 600 design px. The box is a fixed height and clips, so a list one
 * line too long would lose Pokémon in silence. The shipped font's own widths
 * (`ui-font-metrics`), and a full em for a glyph it lacks.
 */
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const WHO = read('src/app/shared/components/exclusive-who/exclusive-who.component.ts');
const PANEL = read('src/app/shared/components/overlays/pmd-menu-panel.scss');

function css(source: string, pattern: RegExp): number {
    const match = pattern.exec(source);
    if (!match) throw new Error(`${pattern} no longer matches its stylesheet`);
    return Number(match[1]);
}

const FACE = css(WHO, /width:\s*var\(--exclusive-who-face, ([\d.]+)em\)/);
const FACE_GAP = css(WHO, /\.one\s*\{[^}]*gap:\s*([\d.]+)em/);
const COLUMN_GAP = css(WHO, /column-gap:\s*([\d.]+)em/);

const FONT = 11 * UI_DESIGN_FONT_SCALE;
/** The panel, less its frame, the shared left inset (12 + the 9px cursor + 8) and the right padding. */
const CONTENT = css(PANEL, /\.ground-menu\s*\{[^}]*width:\s*min\((\d+)px,/) - 2 - (12 + 9 * UI_DESIGN_FONT_SCALE + 8) - 16;
const WIDE = CONTENT / FONT;
/** Beside the sprite and its 0.5em gap. */
const BESIDE = (CONTENT - ITEM_BOX_ART_PX) / FONT - 0.5;

const advances = uiFontAdvances();
const width = (text: string) => [...text].reduce((sum, c) => sum + (advances.get(c.codePointAt(0)!) ?? 1), 0);

/** Lines a flow of unbreakable pieces takes, `gap` between two on a line. */
function lines(pieces: readonly number[], gap: number, max: number): number {
    let count = 1;
    let used = 0;
    for (const piece of pieces) {
        if (used > 0 && used + gap + piece > max) {
            count += 1;
            used = 0;
        }
        used += (used > 0 ? gap : 0) + piece;
    }
    return count;
}

describe('an exclusive item’s box holds everyone who can use it', () => {
    it.each(['en', 'es', 'ja'])('in %s, for every item', locale => {
        const pack = JSON.parse(read(`public/i18n/${locale}.json`)) as unknown;
        const t = (key: string): string => {
            const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
            if (typeof text !== 'string') throw new Error(`${locale}: no row for ${key}`);
            return text;
        };
        const over = EXCLUSIVE_ITEMS_TABLE.flatMap(row => {
            const who = exclusiveItemWho(exclusiveItemId(row.name))!;
            const names = who.kind === 'type' ? [t(TYPE_LABEL_KEYS[who.type])] : who.species;
            const wide = names.length > ITEM_BOX_WIDE_WHO;
            const max = wide ? WIDE : BESIDE;
            const list = lines([width(t(EXCLUSIVE_WHO_KEYS[who.kind])), ...names.map(name => FACE + FACE_GAP + width(name))], COLUMN_GAP, max);
            const does = lines(describeExclusiveEffectOnly(row).split(' ').map(width), width(' '), max);
            // The name, the "Helps" line, the list, then what it does.
            const used = 2 + list + does;
            return used > ITEM_BOX_LINES || does > (wide ? 1 : 2) ? [`${row.name}: list ${list}, effect ${does}`] : [];
        });
        expect(over).toEqual([]);
    });
});
