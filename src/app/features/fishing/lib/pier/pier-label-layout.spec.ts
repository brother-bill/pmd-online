import { FISHING_3D } from '../../config/fishing-3d.config';
import { layoutPierLabels, type LabelAsk, type LabelBox, type LabelSpot } from './pier-label-layout';

/** Where the names and bubbles stand over the lake (doc 108 §4). */

const { gap, edge, tailInset, rise } = FISHING_3D.pier.labels;
const VIEW = { width: 400, height: 300 };
const ask = (kind: LabelAsk['kind'], x: number, y: number, width = 80, height = 20): LabelAsk => ({ kind, head: { x, y }, width, height });
const boxOf = (at: LabelAsk, spot: LabelSpot): LabelBox => ({ left: spot.left, top: spot.top, right: spot.left + at.width, bottom: spot.top + at.height });
const apart = (a: LabelBox, b: LabelBox) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
const place = (asks: LabelAsk[], blocked: LabelBox[] = [], view = VIEW) => layoutPierLabels(asks, view, blocked);

describe('layoutPierLabels', () => {
    it('hangs a label over the head, in the middle', () => {
        expect(place([ask('name', 200, 150)])).toEqual([{ left: 160, top: 150 - gap - 20, shift: 0 }]);
    });

    it.each(['name', 'bubble'] as const)('keeps a %s inside every edge', kind => {
        for (const [x, y] of [[2, 150], [398, 150], [200, 5], [200, 400], [-20, -20], [420, 320]]) {
            const at = ask(kind, x, y);
            const box = boxOf(at, place([at])[0]!);
            expect(box.left).toBeGreaterThanOrEqual(edge);
            expect(box.top).toBeGreaterThanOrEqual(edge);
            expect(box.right).toBeLessThanOrEqual(VIEW.width - edge);
            expect(box.bottom).toBeLessThanOrEqual(VIEW.height - edge);
        }
    });

    it('says how far a label at the edge was slid, for its tail', () => {
        expect(place([ask('bubble', 20, 150)])[0]!.shift).toBe(edge + 40 - 20);
        expect(place([ask('bubble', 380, 150)])[0]!.shift).toBe(400 - edge - 40 - 380);
    });

    it('stands a name over its own bubble, whichever was asked first', () => {
        const name = ask('name', 200, 150);
        const bubble = ask('bubble', 200, 150, 120, 40);
        for (const asks of [[name, bubble], [bubble, name]]) {
            const spots = place(asks);
            const said = spots[asks.indexOf(bubble)]!;
            expect(said).toEqual({ left: 140, top: 150 - gap - 40, shift: 0 });
            expect(spots[asks.indexOf(name)]).toEqual({ left: 160, top: said.top - gap - 20, shift: 0 });
        }
    });

    it('moves a neighbor’s name out from under a bubble, and never sideways', () => {
        const bubble = ask('bubble', 200, 150, 120, 40);
        const name = ask('name', 250, 150);
        const [said, named] = place([bubble, name]);
        expect(named!.shift).toBe(0);
        expect(apart(boxOf(bubble, said!), boxOf(name, named!))).toBe(true);
    });

    it('stacks names that would cross, the first asked nearest its head', () => {
        const asks = [ask('name', 200, 150), ask('name', 230, 150), ask('name', 170, 150)];
        const boxes = place(asks).map((spot, i) => boxOf(asks[i], spot!));
        expect(boxes[0].bottom).toBe(150 - gap);
        expect(apart(boxes[0], boxes[1]) && apart(boxes[1], boxes[2]) && apart(boxes[0], boxes[2])).toBe(true);
    });

    it('keeps clear of what is over the lake already', () => {
        const cast: LabelBox = { left: 180, top: 120, right: 400, bottom: 160 };
        for (const kind of ['name', 'bubble'] as const) {
            const at = ask(kind, 200, 150);
            expect(apart(boxOf(at, place([at], [cast])[0]!), cast)).toBe(true);
        }
    });

    it('slides a bubble aside only as far as its tail can still point at the head', () => {
        const at = ask('bubble', 200, 150);
        const beside: LabelBox = { left: 215, top: 0, right: 400, bottom: 300 };
        const spot = place([at], [beside])[0]!;
        expect(boxOf(at, spot).right).toBe(215 - gap);
        expect(Math.abs(spot.shift)).toBeLessThanOrEqual(at.width / 2 - tailInset);
        const over: LabelBox = { left: 195, top: 0, right: 400, bottom: 300 };
        expect(place([at], [over])[0]).toBeNull();
    });

    it('leaves out what has no clear place within reach, or no room at all', () => {
        const tall: LabelBox = { left: 0, top: 150 - VIEW.height * rise - 10, right: 400, bottom: 200 };
        expect(place([ask('name', 200, 150)], [tall])).toEqual([null]);
        expect(place([ask('bubble', 200, 150, 500)])).toEqual([null]);
    });
});
