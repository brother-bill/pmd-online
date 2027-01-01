import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { LEAST_MOVES, NARROW_CARDS, fitMoves, logRoom, movesRange, type BarMoves, type SizedBarShape } from './bar-size';
import { BarSizer } from './bar-sizer';

const FOUR = [true, true, true, true];
const roomy = (filled = FOUR): BarMoves => ({ shape: 'roomy', filled, room: 0 });
const low = (room: number, filled = FOUR): BarMoves => ({ shape: 'cards', filled, room });

/** What a card gets: the width less the gaps, the pads and the button for the rest. */
function cardWidth(width: number, shown: number, { filled }: BarMoves): number {
    const at = NARROW_CARDS;
    const more = filled.slice(shown).some(Boolean) ? at.more + at.gap : 0;
    return (width - at.pads - more - (shown - 1) * at.gap) / shown;
}

describe('the move bar made narrower by its left edge (owner 2026-12-31)', () => {
    it.each([
        ['roomy', roomy()],
        ['low on space, as wide as it wants', low(1600)],
        ['low on space, held by its row', low(700)],
    ])('%s: the cards narrow first, then three moves, then two, and never under the readable width', (_, moves) => {
        const { least, most } = movesRange(moves);
        const steps: number[] = [];
        for (let width = most - 1; width >= least; width--) {
            const fit = fitMoves(width, moves);
            expect(fit.width).toBe(width);
            expect(cardWidth(width, fit.shown, moves), `${width}`).toBeGreaterThanOrEqual(NARROW_CARDS.card - 0.01);
            if (steps.at(-1) !== fit.shown) steps.push(fit.shown);
        }
        expect(steps).toEqual([4, 3, 2]);
        // And back out by the same steps
        const back = Array.from({ length: Math.floor(most - least) }, (_unused, i) => fitMoves(least + i, moves).shown);
        expect([...back].sort((a, b) => a - b)).toEqual(back);
        expect(new Set(back)).toEqual(new Set([2, 3, 4]));
    });

    it('stops at two moves, however narrow it is asked to be', () => {
        for (const moves of [roomy(), low(1600)]) {
            const { least } = movesRange(moves);
            expect(fitMoves(1, moves)).toEqual({ width: least, shown: LEAST_MOVES });
        }
    });

    it('is its own width with nothing chosen, or with more chosen than there is', () => {
        expect(fitMoves(null, roomy())).toEqual({ width: null, shown: 4 });
        expect(movesRange(roomy()).most).toBe(984);
        expect(fitMoves(984, roomy())).toEqual({ width: null, shown: 4 });
        expect(fitMoves(700, low(620)), 'the row is narrower than what was chosen').toEqual({ width: null, shown: 4 });
        expect(movesRange(low(1600)).most).toBe(1110);
        expect(movesRange(low(620)).most).toBe(620);
    });

    it('needs no button for empty slots left out', () => {
        const two = [true, true, false, false];
        const at = NARROW_CARDS;
        expect(movesRange(roomy(two)).least).toBe(2 * at.card + at.gap + at.pads);
        expect(movesRange(roomy()).least).toBe(2 * at.card + 2 * at.gap + at.pads + at.more);
    });

    it('leaves the log what is left of the bar, less the gap, in CSS px', () => {
        expect(logRoom({ frame: 1888, bar: 1400, realPx: 2, gap: 16 })).toBe(228);
        expect(logRoom({ frame: 1000, bar: 1000, realPx: 1, gap: 16 })).toBe(0);
    });
});

describe('BarSizer', () => {
    const KEY = 'pmd:ui-settings';
    beforeEach(() => localStorage.removeItem(KEY));
    afterEach(() => TestBed.resetTestingModule());

    function sizer(at: { shape?: SizedBarShape | null; realPx?: number; room?: number } = {}) {
        const settings = TestBed.inject(UiSettingsService);
        const shape = signal<SizedBarShape | null>(at.shape === undefined ? 'cards' : at.shape);
        const realPx = signal(at.realPx ?? 1);
        const room = signal(at.room ?? 1600);
        return { settings, shape, realPx, room, bar: new BarSizer({ settings, shape, realPx, room, filled: signal(FOUR) }) };
    }
    const drag = (bar: BarSizer, dx: number, committed = true) => {
        bar.dragStart();
        bar.dragMove({ dx, dy: 0 });
        bar.dragEnd({ committed });
    };

    // One CSS px is more design px the smaller the HUD: 0.75, 1 and 2 at 1366x768.
    it.each([1.876, 1.406, 0.703])('follows the pointer, whatever a design px is on screen (%s)', realPx => {
        const { bar } = sizer({ realPx });
        const own = bar.width();
        drag(bar, 100);
        expect(bar.width()).toBeCloseTo(own - 100 * realPx, 1);
        drag(bar, -40);
        expect(bar.width(), 'and back').toBeCloseTo(own - 60 * realPx, 1);
        expect(bar.given()).toBeCloseTo(60 * realPx, 1);
    });

    it('keeps only what was chosen: nothing for a drag put back, and nothing at its own width', () => {
        const { bar, settings } = sizer();
        drag(bar, 300, false);
        expect(settings.hudPiece('move-bar')).toBeUndefined();
        expect(bar.fit()).toEqual({ width: null, shown: 4 });
        drag(bar, 5000);
        expect(bar.fit().shown).toBe(2);
        expect(JSON.parse(localStorage.getItem(KEY)!).hudPieces['move-bar'].widthEm).toBeGreaterThan(0);
        drag(bar, -5000);
        expect(settings.hudPiece('move-bar')).toBeUndefined();
        expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty('hudPieces');
    });

    it('counts a second press before the first is drawn', () => {
        const { bar } = sizer();
        const own = bar.width();
        drag(bar, 16);
        drag(bar, 16);
        expect(bar.width()).toBeCloseTo(own - 32, 1);
    });

    it('a window with less room, and a press there that moves nothing, leave the choice alone', () => {
        const { bar, room, settings } = sizer();
        drag(bar, 300);
        const chosen = settings.hudPiece('move-bar');
        const width = bar.width();
        room.set(600);
        expect(bar.fit()).toEqual({ width: null, shown: 4 });
        drag(bar, -16);
        expect(settings.hudPiece('move-bar')).toEqual(chosen);
        room.set(1600);
        expect(bar.width()).toBeCloseTo(width, 1);
    });

    it('gives up its width, not its place, when dragged back to its own', () => {
        const { bar, settings } = sizer();
        const place = { x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 } as const;
        settings.setHudPiece('move-bar', { place });
        drag(bar, 300);
        expect(settings.hudPiece('move-bar')).toEqual({ widthEm: expect.any(Number), place });
        drag(bar, -5000);
        expect(settings.hudPiece('move-bar')).toEqual({ place });
    });

    it('has no handle and no width of its own on a phone or in the slim row', () => {
        const { bar, shape } = sizer();
        drag(bar, 5000);
        expect(bar.sizable()).toBe(true);
        shape.set(null);
        expect([bar.sizable(), bar.fit()]).toEqual([false, { width: null, shown: 4 }]);
    });
});
