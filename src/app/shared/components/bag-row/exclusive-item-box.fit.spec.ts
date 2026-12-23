import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT, uiFontAdvances } from '../../../../testing/ui-font-metrics';
import { describeExclusiveEffectOnly } from '../../config/exclusive-items/exclusive-effect-text';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { UI_DESIGN_FONT_SCALE } from '../../config/ui-scale.config';
import { exclusiveWhoLine } from '../../lib/items/exclusive-item-who';
import { ITEM_BOX_ART_PX, ITEM_BOX_LINES } from './item-box.component';

/**
 * Every exclusive item's box, laid out by arithmetic (jsdom has none): its
 * name, its "Helps" line, who can use it and what it does are never more
 * than `ITEM_BOX_LINES`, in English, Spanish and Japanese, in the bag
 * panel's 600 design px. The box is a fixed height and clips, so a sentence
 * one line too long would lose its end in silence. The shipped font's own
 * widths (`ui-font-metrics`), and a full em for a glyph it lacks, which may
 * break anywhere.
 */
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const panelWidth = Number(/\.ground-menu\s*\{[^}]*width:\s*min\((\d+)px,/.exec(read('src/app/shared/components/overlays/pmd-menu-panel.scss'))![1]);

const FONT = 11 * UI_DESIGN_FONT_SCALE;
/** The panel, less its frame, the shared left inset (12 + the 9px cursor + 8), the right padding, the sprite and its 0.5em gap. */
const MAX = (panelWidth - 2 - (12 + 9 * UI_DESIGN_FONT_SCALE + 8) - 16 - ITEM_BOX_ART_PX) / FONT - 0.5;

const advances = uiFontAdvances();
const width = (text: string) => [...text].reduce((sum, c) => sum + (advances.get(c.codePointAt(0)!) ?? 1), 0);

function lines(text: string): number {
    // A word, or one fallback (Japanese) glyph, is what a line breaks between.
    const pieces = text.match(/[ -~À-ÿ’]+(?= )|[ -~À-ÿ’]+|./gu)!.flatMap(run => run.split(/(?<= )/));
    let count = 1;
    let used = 0;
    for (const piece of pieces) {
        if (used > 0 && used + width(piece.trimEnd()) > MAX) {
            count += 1;
            used = 0;
        }
        used += width(piece);
    }
    return count;
}

describe('an exclusive item’s box holds all it says', () => {
    it.each(['en', 'es', 'ja'])('in %s, for every item', locale => {
        const pack = JSON.parse(read(`public/i18n/${locale}.json`)) as unknown;
        const t = (key: string, params: Record<string, string> = {}): string => {
            const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
            if (typeof text !== 'string') throw new Error(`${locale}: no row for ${key}`);
            return text.replace(/\{\{(\w+)\}\}/g, (_all, name: string) => params[name]);
        };
        const over = EXCLUSIVE_ITEMS_TABLE.flatMap(row => {
            const who = exclusiveWhoLine(exclusiveItemId(row.name), t, locale);
            const does = lines(describeExclusiveEffectOnly(row));
            const used = 2 + lines(who) + does;
            return used > ITEM_BOX_LINES || does > 2 ? [`${row.name}: ${used} lines, "${who}"`] : [];
        });
        expect(over).toEqual([]);
    });
});
