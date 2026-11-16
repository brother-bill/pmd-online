import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    UI_DIALOG_HEIGHT_FRACTION,
    computeUiScaleVars,
    uiDialogHeightCap,
} from '../../../../../shared/config/ui-scale.config';

/**
 * The casino's height budget, as far as jsdom can check it (it has no
 * layout, so the "does it scroll" half lives in a headless probe — see the
 * PR for 2026-09-23's numbers).
 *
 * The complaint was "the dealt cards are below the fold" at 1440p: the table
 * was built from fixed px (60px cards, a 112px coin stage) inside a dialog
 * that only ever has ~331 authored px of height on a 16:9 desktop, and ~276
 * on a landscape phone. Two things keep that from creeping back:
 *
 * - the card is a SHARE of the frame's height cap, computed from the same
 *   model the pane zoom comes from, so it tracks the screen;
 * - nothing in the casino reserves a fixed vertical length bigger than a
 *   24px target — anything larger is a `BALANCE.casino.layout` number.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const DIR = 'src/app/features/town/ui/dialog/casino-dialog';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

const layout = BALANCE.casino.layout;

/** The frame's height cap in authored px for a viewport (16:9 or not). */
function authoredHeight(width: number, height: number): number {
    const magnification = Number(computeUiScaleVars(width, height)['--ui-magnification']);
    return (UI_DIALOG_HEIGHT_FRACTION * height) / magnification;
}

/** The clamp `CasinoTableComponent` publishes as `--casino-card-h`. */
function cardHeight(width: number, height: number): number {
    const wanted = authoredHeight(width, height) * layout.cardHeightShare;
    return Math.min(Math.max(wanted, layout.cardMinPx), layout.cardMaxPx);
}

describe('casino height budget', () => {
    it('reads the frame cap from the same expression the frame caps itself with', () => {
        const frame = read('src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts');
        // uiDialogHeightCap(share) is the frame's max-height times `share`.
        const cap = uiDialogHeightCap(1).replace(/ \* 1\)$/, ')');
        expect(frame).toContain(`max-height: ${cap}`);
        expect(read(`${DIR}/casino-table.component.ts`)).toContain('uiDialogHeightCap(');
    });

    it('gives every 16:9 desktop the ~331 authored px the layout is built for', () => {
        expect(authoredHeight(1920, 1080)).toBeCloseTo(331.2, 1);
        expect(authoredHeight(2560, 1440)).toBeGreaterThan(331);
        expect(authoredHeight(3840, 2160)).toBeGreaterThan(authoredHeight(2560, 1440));
    });

    it('scales cards with the available height, never under the 40px floor', () => {
        const sizes = [
            [844, 390],
            [1920, 1080],
            [2560, 1440],
            [3840, 2160],
        ].map(([w, h]) => cardHeight(w, h));
        expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(layout.cardMinPx);
        expect(layout.cardMinPx).toBeGreaterThanOrEqual(40);
        // A landscape phone sits at (not under) the floor, so the floor is not
        // hiding a card the share would have made smaller still.
        expect(authoredHeight(844, 390) * layout.cardHeightShare).toBeGreaterThan(
            layout.cardMinPx - 1,
        );
        // 1080p gets a card between the bounds, i.e. it is really scaling.
        expect(cardHeight(1920, 1080)).toBeGreaterThan(layout.cardMinPx);
        expect(cardHeight(1920, 1080)).toBeLessThan(layout.cardMaxPx);
    });

    it('keeps the coin stage to what the toss needs', () => {
        const stage = layout.coinPx + layout.coinArcPx + layout.coinFloorPx;
        // It used to be 112 of the phone's ~276 on its own.
        expect(stage).toBeLessThanOrEqual(authoredHeight(844, 390) / 3);
        expect(read(`${DIR}/coin-toss.component.ts`)).toContain(
            'height: calc(var(--coin-size) + var(--coin-arc) + var(--coin-floor))',
        );
    });

    it('reserves no fixed vertical length above a 24px target in any casino style', () => {
        const offenders: string[] = [];
        for (const file of [
            'casino-dialog.component.ts',
            'casino-table.component.ts',
            'casino-card.component.ts',
            'coin-toss.component.ts',
        ]) {
            for (const match of read(`${DIR}/${file}`).matchAll(
                /(?:^|[\s;{])((?:min-|max-)?height):\s*(\d+(?:\.\d+)?)px/gm,
            )) {
                if (Number(match[2]) > 24) offenders.push(`${file}: ${match[1]} ${match[2]}px`);
            }
        }
        expect(offenders).toEqual([]);
    });
});
