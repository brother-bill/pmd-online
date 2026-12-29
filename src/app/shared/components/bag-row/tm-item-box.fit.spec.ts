import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT, uiFontAdvances } from '../../../../testing/ui-font-metrics';
import { packText, type PackLanguage } from '../../../../testing/switchable-pack';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { UI_DESIGN_FONT_SCALE } from '../../config/ui-scale.config';
import { moveBoxValues } from '../move-box/move-box-values';
import { bagTmFacts } from './bag-row-label';
import { ITEM_BOX_ART_PX } from './item-box.component';

/**
 * A TM's move in the bag's item box, laid out by arithmetic (jsdom has none):
 * the type chip, the category and the four values fill the two lines the
 * move box counts for them, for every disc, in every language, in the bag
 * panel's 600 design px. A third would push the learners or the town cue out
 * of a box that clips.
 */
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const panelWidth = Number(/\.ground-menu\s*\{[^}]*width:\s*min\((\d+)px,/.exec(read('src/app/shared/components/overlays/pmd-menu-panel.scss'))![1]);
const GAP = Number(/:host\(\.shared\) \{[^}]*column-gap:\s*([\d.]+)em/.exec(read('src/app/shared/components/move-box/move-box.component.ts'))![1]);

const FONT = 11 * UI_DESIGN_FONT_SCALE;
/** As `exclusive-item-box.fit.spec.ts`: the panel less its frame, insets, the sprite and its gap. */
const MAX = (panelWidth - 2 - (12 + 9 * UI_DESIGN_FONT_SCALE + 8) - 16 - ITEM_BOX_ART_PX) / FONT - 0.5;
/** The chip's own padding, both sides, in em of the box's text. */
const CHIP_PAD = 1;

const advances = uiFontAdvances();
const width = (text: string) => [...text].reduce((sum, c) => sum + (advances.get(c.codePointAt(0)!) ?? 1), 0);

/** The lines `pieces` take, each unbroken, a gap between two on a line. */
function lines(pieces: readonly number[]): number {
    let count = 1;
    let used = 0;
    for (const piece of pieces) {
        if (used > 0 && used + GAP + piece > MAX) {
            count += 1;
            used = 0;
        }
        used += (used > 0 ? GAP : 0) + piece;
    }
    return count;
}

describe('a TM’s move fits its two lines of the item box', () => {
    it.each<PackLanguage>(['en', 'es', 'ja'])('in %s, for every disc', language => {
        const t = (key: string, params?: Record<string, unknown>) => packText(language, key, params as Record<string, string | number>);
        const discs = Object.keys(ITEM_REGISTRY).flatMap(id => bagTmFacts(id) ?? []);
        expect(discs.length).toBeGreaterThan(200);
        const over = discs.flatMap(({ move, type }) => {
            const values = moveBoxValues(move, null, t);
            const stat = (label: string, value: string) => width(`${t(`story.moveDetails.label.${label}`)} ${value}`);
            const used = lines([
                width(type) + CHIP_PAD,
                width(values.category),
                stat('power', values.power),
                stat('range', values.range),
                stat('pp', values.pp),
                stat('accuracy', values.accuracy),
            ]);
            return used > 2 ? [`${move}: ${used} lines, ${JSON.stringify(values)}`] : [];
        });
        expect(over).toEqual([]);
    });
});
