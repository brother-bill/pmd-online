import { describe, expect, it } from 'vitest';
import { beamLayout } from './beam-layout';
import { beamManifestFixture } from '../../../../../testing/sheet-manifest.fixture';
import { beamLayerPresent } from '../../../../shared/lib/rendering/sheet-manifest';

/**
 * Beam composition geometry (design doc 30 §3.3): Tail on the source tile,
 * Body tiled or stretched along the line, Head on the impact tile.
 *
 * The numbers below are for a SIX-TILE DIAGONAL at the shipped 24px tile,
 * worked out by hand: tile (2,3)→(8,9) is world (60,84)→(204,228), so the
 * line is 144px on each axis and 144√2 ≈ 203.65px long.
 */

const TILE = 24;
const from = { x: 2, y: 3 };
const to = { x: 8, y: 9 };
const LENGTH = Math.hypot(144, 144);

/** Pull a beam's layer geometry out of the fixture manifest. */
function geometry(key: string) {
    const beam = beamManifestFixture().beams.find(entry => entry.key === key)!;
    const pick = (name: 'Tail' | 'Body' | 'Head') => {
        const layer = beam.layers[name];
        return beamLayerPresent(layer)
            ? {
                  frame_width: layer.frame_width,
                  frame_height: layer.frame_height,
                  stretch: layer.stretch,
              }
            : undefined;
    };
    return { tail: pick('Tail'), body: pick('Body'), head: pick('Head') };
}

describe('beamLayout — six-tile diagonal', () => {
    it('anchors the tail on the source tile and the head on the impact tile', () => {
        const layout = beamLayout(from, to, geometry('Beam'));

        expect(layout.tail).toEqual({ x: 2.5 * TILE, y: 3.5 * TILE });
        expect(layout.head).toEqual({ x: 8.5 * TILE, y: 9.5 * TILE });
        expect(layout.lengthPx).toBeCloseTo(LENGTH, 6);
    });

    it('rotates every layer onto the line (the art points along its own +Y)', () => {
        const layout = beamLayout(from, to, geometry('Beam'));

        expect(layout.angleRad).toBeCloseTo(Math.PI / 4, 12);
        expect(layout.rotation).toBeCloseTo(-Math.PI / 4, 12);
        expect(layout.direction).toBe('down-right');
    });

    it('stretches a 1px-tall body into ONE segment spanning the whole line', () => {
        const layout = beamLayout(from, to, geometry('Beam'));

        expect(layout.body).toHaveLength(1);
        // Centred at the midpoint of source→target…
        expect(layout.body[0].x).toBeCloseTo(132, 6);
        expect(layout.body[0].y).toBeCloseTo(156, 6);
        // …and scaled from its 1px height to the full length.
        expect(layout.body[0].scaleY).toBeCloseTo(LENGTH, 6);
    });

    it("tiles Lightning's 32×128 body, landing exactly on the impact tile", () => {
        const layout = beamLayout(from, to, geometry('Lightning'));

        // 203.65 / 128 rounds to two segments, each scaled to 101.82px so the
        // pair spans the line exactly — tiling with ceil() would overshoot the
        // target by most of a segment.
        expect(layout.body).toHaveLength(2);
        expect(layout.body.map(segment => [segment.x, segment.y])).toEqual([
            [96, 120],
            [168, 192],
        ]);
        for (const segment of layout.body) {
            expect(segment.scaleY).toBeCloseTo(LENGTH / 2 / 128, 12);
        }
        // Segment centres are half a segment in from each end.
        const span = Math.hypot(
            layout.body[1].x - layout.body[0].x,
            layout.body[1].y - layout.body[0].y,
        );
        expect(span).toBeCloseTo(LENGTH / 2, 6);
    });

    it('draws no tail for a beam whose tail is the 1×1 placeholder', () => {
        // Lightning and Column_* have no tail — doc 30 §3.3.
        expect(beamLayout(from, to, geometry('Lightning')).tail).toBeNull();
        expect(beamLayout(from, to, geometry('Column_Blue')).tail).toBeNull();
        expect(beamLayout(from, to, geometry('Column_Blue')).head).not.toBeNull();
    });
});

describe('beamLayout — other geometries', () => {
    it('handles a cardinal line', () => {
        const layout = beamLayout({ x: 1, y: 4 }, { x: 6, y: 4 }, geometry('Beam'));

        expect(layout.direction).toBe('right');
        expect(layout.angleRad).toBeCloseTo(0, 12);
        expect(layout.rotation).toBeCloseTo(-Math.PI / 2, 12);
        expect(layout.lengthPx).toBeCloseTo(5 * TILE, 12);
        expect(layout.body[0].y).toBeCloseTo(4.5 * TILE, 12);
    });

    it('draws head and tail but no body when source and target are the same tile', () => {
        const layout = beamLayout({ x: 3, y: 3 }, { x: 3, y: 3 }, geometry('Beam'));

        expect(layout.lengthPx).toBe(0);
        expect(layout.body).toEqual([]);
        expect(layout.tail).toEqual(layout.head);
    });

    it('omits a layer the beam does not declare', () => {
        const layout = beamLayout(from, to, { head: geometry('Beam').head });

        expect(layout.tail).toBeNull();
        expect(layout.body).toEqual([]);
        expect(layout.head).not.toBeNull();
    });
});
