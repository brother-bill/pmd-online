import { describe, expect, it } from 'vitest';
import SILHOUETTES from '../../../../testing/fixtures/furniture-silhouettes.json';
import {
    FURNITURE_REGISTRY,
    allowedRotations,
    getFurnitureDef,
    rotatedFootprint,
} from '../../config/furniture-registry';
import type { RgbaImage } from '../wardrobe/wardrobe-art';
import { artSize, feetOffset } from './furniture-draw';
import {
    JUDGED_SIDE_FACE,
    auditRow,
    baseProfile,
    drawnArtOf,
    feetGap,
    feetOf,
    isAngledBase,
    longestDiagonal,
    measureSilhouette,
    rotatedFootprintOf,
    rotationsOf,
    summarise,
} from './projection-audit';
import type { ProjectionRow, Silhouette } from './projection-audit';

/**
 * The furniture projection audit (design doc 56 §1, ticket #1583).
 *
 * One block per rule, each with the smallest row that breaks it and the row
 * next to it that does not, then the Driftwood Table — the piece the owner's
 * 2026-10-06 playtest named — both as rule (b) sees it alone and as its real
 * PNG outline makes it.
 */

/** An image from rows of `#` (opaque) and `.` (clear). */
function mask(rows: readonly string[]): RgbaImage {
    const width = rows[0].length;
    const data = new Uint8Array(width * rows.length * 4);
    rows.forEach((row, y) => {
        [...row].forEach((cell, x) => {
            if (cell === '#') data[(y * width + x) * 4 + 3] = 255;
        });
    });
    return { width, height: rows.length, data };
}

const silhouette = (rows: readonly string[]): Silhouette => measureSilhouette(mask(rows));

/** A solid w×h rectangle with `gap` clear rows under it — a front-on piece. */
function block(w: number, h: number, gap = 0): Silhouette {
    return silhouette([...Array.from({ length: h }, () => '#'.repeat(w)), ...Array.from({ length: gap }, () => '.'.repeat(w))]);
}

function row(overrides: Partial<ProjectionRow>): ProjectionRow {
    return {
        id: 'probe',
        label: 'Probe',
        baseTexture: 'Probe.None',
        layer: 'object',
        footprint: { w: 1, h: 1 },
        rotations: 1,
        ...overrides,
    };
}

const rulesOf = (audit: ReturnType<typeof auditRow>) => audit.findings.map(f => f.rule);

describe('the draw maths the audit restates (doc 56 §1)', () => {
    it('matches rotatedFootprint, artSize, feetOffset and allowedRotations for every row at every rotation', () => {
        // The audit's rules may not import the registry at runtime, so these
        // four are copies — and a copy that drifts judges a picture the game
        // does not draw.
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            expect(rotationsOf(def), def.id).toEqual(allowedRotations(def));
            for (const rot of allowedRotations(def)) {
                expect(rotatedFootprintOf(def, rot), def.id).toEqual(rotatedFootprint(def, rot));
                expect(drawnArtOf(def, rot), def.id).toEqual(artSize(def, rot));
                expect(feetOf(def, rot), def.id).toEqual(feetOffset(def, rot));
            }
        }
    });

    it('matches them on the turned-view fields no registry row uses yet', () => {
        const turned = {
            ...getFurnitureDef('bench')!,
            feet: 2,
            artRot: { w: 16, h: 36, feet: 5 },
            rotatedTexture: 'Bench_Wood_Side.None',
        };
        for (const rot of [0, 1, 2, 3]) {
            expect(drawnArtOf(turned, rot), `rot ${rot}`).toEqual(artSize(turned, rot));
            expect(feetOf(turned, rot), `rot ${rot}`).toEqual(feetOffset(turned, rot));
        }
    });
});

describe('measuring a PNG', () => {
    it('reads the rows each frame draws, and the clear rows under the feet', () => {
        const shape = silhouette(['.##.', '####', '....', '....']);
        expect(shape.spans).toEqual([[1, 2], [0, 3], null, null]);
        expect(feetGap(shape)).toBe(2);
        expect(feetGap(block(4, 3))).toBe(0);
    });

    it('measures only the frame it is given — the first of a strip', () => {
        const strip = mask(['##..', '##..', '....']);
        expect(feetGap(measureSilhouette(strip, { x: 0, y: 0, w: 2, h: 3 }))).toBe(1);
        expect(measureSilhouette(strip, { x: 2, y: 0, w: 2, h: 3 }).spans).toEqual([null, null, null]);
    });

    it('finds a steady diagonal and refuses a curve, a ledge and a vertical side', () => {
        expect(longestDiagonal([0, 2, 4, 6, 8, 10])).toEqual({ rows: 5, meanStep: 2 });
        expect(longestDiagonal([10, 8, 6, 4, 2, 0]).rows).toBe(5);
        // A curve: 0s and 1s, under the 1.5 px a row a diagonal averages.
        expect(longestDiagonal([0, 1, 1, 2, 2, 3, 4, 5]).rows).toBe(0);
        // A ledge: one jump bigger than a slope.
        expect(longestDiagonal([0, 0, 0, 12, 12, 12]).rows).toBe(0);
        expect(longestDiagonal([3, 3, 3, 3, 3, 3]).rows).toBe(0);
    });
});

describe('(a) width against the footprint', () => {
    it('passes art within 4 px of footprint.w × 16', () => {
        const audit = auditRow(row({ art: { w: 20, h: 24 } }), block(30, 36));
        expect(rulesOf(audit)).not.toContain('width');
    });

    it('shrinks a footprint that is wider than its art — never grows one', () => {
        const audit = auditRow(row({ footprint: { w: 2, h: 1 }, art: { w: 16, h: 20 } }), block(24, 30));
        expect(rulesOf(audit)).toContain('width');
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', footprint: { w: 1, h: 1 } });
    });

    it('narrows art that overhangs sideways while that keeps the 24-px-a-cell scale', () => {
        const audit = auditRow(row({ art: { w: 22, h: 22 } }), block(24, 24));
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', art: { w: 16, h: 16 } });
    });

    it('asks for new art when narrowing would squash it — the statues', () => {
        const statue = getFurnitureDef('statue_guild')!;
        expect(statue.art).toEqual({ w: 32, h: 32 });
        const audit = auditRow(statue, block(32, 32));
        expect(audit.verdict.kind).toBe('new-art');
        expect(audit.verdict.kind === 'new-art' && audit.verdict.reason).toMatch(/^\(a\)/);
    });
});

describe('(b) a top face shallower than the footprint', () => {
    it('flags an object row whose art.h is under footprint.h × 16, and shrinks the footprint to what the art covers', () => {
        const audit = auditRow(row({ footprint: { w: 2, h: 2 }, art: { w: 32, h: 26 } }), block(48, 39));
        expect(rulesOf(audit)).toEqual(['shallow']);
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', footprint: { w: 2, h: 1 } });
    });

    it('is an object-layer rule: a rug lies flat and a wall piece hangs', () => {
        for (const layer of ['rug', 'wall', 'floor', 'surface'] as const) {
            const audit = auditRow(row({ layer, footprint: { w: 2, h: 2 }, art: { w: 32, h: 26 } }), block(48, 39));
            expect(rulesOf(audit), layer).not.toContain('shallow');
        }
    });

    it('asks for new art when the art cannot cover even one row — the dining table', () => {
        const audit = auditRow(getFurnitureDef('dining_table')!, block(48, 18));
        expect(audit.verdict).toEqual({
            kind: 'new-art',
            reason: '(b) art is 12 px tall at 32 px wide — less than one cell of top face',
        });
    });
});

describe('(c) empty space below the feet', () => {
    it('allows one source px and flags two, with the drop in display px', () => {
        expect(auditRow(row({}), block(24, 23, 1)).verdict).toEqual({ kind: 'ok' });
        const audit = auditRow(row({}), block(24, 21, 3));
        expect(rulesOf(audit)).toEqual(['feet-gap']);
        // 3 source px of a 24 px frame drawn 16 tall: 2 display px.
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', feet: 2 });
    });

    it('does not apply to a wall piece, which hangs on the wall face', () => {
        expect(auditRow(row({ layer: 'wall' }), block(24, 18, 6)).verdict).toEqual({ kind: 'ok' });
    });

    it('passes once the row declares the feet it proposed — the fix applied is ok', () => {
        expect(auditRow(row({ feet: 2 }), block(24, 21, 3)).verdict).toEqual({ kind: 'ok' });
        // The chest as shipped: 8 clear rows of a 40 px frame drawn 16 tall
        // is 3.2 display px, and the half px nearest is as close as it gets.
        const chest = getFurnitureDef('chest')!;
        expect(chest.feet).toBe(3);
        expect(auditRow(chest, block(40, 32, 8)).verdict).toEqual({ kind: 'ok' });
    });

    it('flags feet that drop the art below the floor, and proposes the right ones', () => {
        const audit = auditRow(row({ feet: 4 }), block(24, 21, 3));
        expect(rulesOf(audit)).toEqual(['feet-gap']);
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', feet: 2 });
    });
});

describe('(d) an angled or isometric base', () => {
    const diamond = silhouette(
        Array.from({ length: 12 }, (_, y) => {
            const half = y < 6 ? 2 * y + 1 : 2 * (11 - y) + 1;
            return '.'.repeat(12 - half) + '#'.repeat(half * 2) + '.'.repeat(12 - half);
        }),
    );

    it('flags a diamond and passes a front-on box', () => {
        expect(isAngledBase(baseProfile(diamond)!)).toBe(true);
        expect(isAngledBase(baseProfile(block(24, 24))!)).toBe(false);
        expect(auditRow(row({}), diamond).verdict.kind).toBe('new-art');
    });

    it('finds the corner-on tables in their real PNG outlines', () => {
        for (const id of ['driftwood_table', 'chess_table'] as const) {
            expect(isAngledBase(baseProfile(silhouette(SILHOUETTES[id]))!), id).toBe(true);
        }
    });

    it('passes round things drawn front-on, which narrow to their foot too', () => {
        // The calibration case: half the widest row (the ticket's first
        // threshold) flags both of these. A quarter and a straight edge do not.
        for (const id of ['clay_vase', 'beach_ball'] as const) {
            const profile = baseProfile(silhouette(SILHOUETTES[id]))!;
            expect(profile.baseSpan, id).toBeLessThan(profile.maxSpan / 2);
            expect(isAngledBase(profile), id).toBe(false);
        }
    });

    it('applies to standing pieces only', () => {
        expect(rulesOf(auditRow(row({ layer: 'rug' }), diamond))).not.toContain('angled');
        expect(auditRow(row({ layer: 'surface' }), diamond).verdict.kind).toBe('new-art');
    });

    it('carries the side faces a human judged on the contact sheet', () => {
        for (const id of Object.keys(JUDGED_SIDE_FACE)) {
            const def = getFurnitureDef(id);
            expect(def, id).toBeDefined();
            expect(def!.placeholder, id).toBeFalsy();
            const audit = auditRow(def!, null);
            expect(rulesOf(audit), id).toContain('angled');
            expect(audit.verdict.kind, id).toBe('new-art');
        }
    });
});

describe('(e) one art box for every rotation', () => {
    it('flags a rotatable non-square footprint at rot 1', () => {
        const audit = auditRow(getFurnitureDef('bench')!, block(48, 24));
        expect(audit.findings).toContainEqual(expect.objectContaining({ rule: 'one-box', rot: 1 }));
        expect(audit.verdict.kind).toBe('new-art');
    });

    it('is not cleared by artRot alone: the turned view is still the rot-0 picture', () => {
        const bench = { ...getFurnitureDef('bench')!, artRot: { w: 16, h: 32 } };
        const audit = auditRow(bench, block(48, 24));
        expect(rulesOf(audit)).toContain('one-box');
        expect(audit.verdict.kind).toBe('new-art');
    });

    it('is cleared by a rotatedTexture, whose rot-1 view is then held to the rules', () => {
        const turned = {
            ...getFurnitureDef('bench')!,
            art: { w: 32, h: 16 },
            artRot: { w: 16, h: 32 },
            rotatedTexture: 'Bench_Wood_Side.None',
        };
        // A 24×48 drawing of the turned bench, drawn to spec: ok.
        expect(auditRow(turned, block(48, 24), block(24, 48)).verdict).toEqual({ kind: 'ok' });
        // …and one with air under its feet is redrawn, never re-anchored.
        const gappy = auditRow(turned, block(48, 24), block(24, 42, 6));
        expect(gappy.findings).toContainEqual(expect.objectContaining({ rule: 'feet-gap', rot: 1 }));
        expect(gappy.verdict).toEqual({ kind: 'new-art', reason: '(c) rot-1 view: 6 empty source px below the feet' });
        expect(gappy.fix).toBeNull();
        // A turned box wider than the turned cells is (a), even with no PNG.
        const wide = auditRow({ ...turned, artRot: { w: 32, h: 32 } }, null);
        expect(wide.findings).toContainEqual(expect.objectContaining({ rule: 'width', rot: 1 }));
        expect(wide.verdict.kind).toBe('new-art');
    });

    it('lets a square footprint mirror, and a one-rotation piece never turns', () => {
        expect(rulesOf(auditRow(row({ footprint: { w: 2, h: 2 }, rotations: 4 }), block(48, 48)))).toEqual([]);
        expect(rulesOf(auditRow(row({ footprint: { w: 2, h: 1 } }), block(48, 24)))).toEqual([]);
    });
});

describe('(f) art aspect against the frame', () => {
    it('flags a frame squashed into its footprint and redraws it at the frame aspect', () => {
        // `house_normal` as it was before #1583 applied the fix: no art, so
        // its 112² frame drew 64×48 on 4×3.
        const house = getFurnitureDef('house_normal')!;
        const audit = auditRow({ ...house, art: undefined }, block(112, 112));
        expect(rulesOf(audit)).toEqual(['aspect']);
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', art: { w: 64, h: 64 } });
        // …which is the art it ships with now, and that is ok.
        expect(house.art).toEqual({ w: 64, h: 64 });
        expect(auditRow(house, block(112, 112)).verdict).toEqual({ kind: 'ok' });
    });

    it('allows 10%', () => {
        expect(rulesOf(auditRow(row({ art: { w: 16, h: 22 } }), block(24, 30)))).toEqual([]);
    });
});

describe('the Driftwood Table (owner playtest 2026-10-06)', () => {
    // The row as the owner played it, before its front-on redraw landed.
    const played: ProjectionRow = {
        ...getFurnitureDef('driftwood_table')!,
        baseTexture: 'Table_Driftwood.None',
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 2 },
    };

    it('was a fix-anchor by rule (b) alone: a 2×1 footprint is what 26 px of art covers', () => {
        const audit = auditRow(played, block(48, 39));
        expect(rulesOf(audit)).toEqual(['shallow']);
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', footprint: { w: 2, h: 1 } });
    });

    it('was new art as drawn — corner-on — and kept the anchor fix for until it landed', () => {
        const audit = auditRow(played, silhouette(SILHOUETTES.driftwood_table));
        expect(rulesOf(audit)).toEqual(['shallow', 'angled']);
        expect(audit.verdict.kind).toBe('new-art');
        expect(audit.fix).toEqual({ footprint: { w: 2, h: 1 } });
    });

    it('is redrawn front-on at 32×19 on that 2×1, and only its turn is still open', () => {
        // A 48×28 front-on drawing stands square on its two cells. Its
        // `rotations: 2` turns it onto 1×2, which needs a rot-1 drawing (e).
        const driftwood = getFurnitureDef('driftwood_table')!;
        expect(driftwood.baseTexture).toBe('Table_Driftwood_Front.None');
        expect(driftwood.footprint).toEqual({ w: 2, h: 1 });
        expect(driftwood.art).toEqual({ w: 32, h: 19 });
        const audit = auditRow(driftwood, block(48, 28));
        expect(rulesOf(audit)).toEqual(['one-box']);
        expect(rulesOf(auditRow({ ...driftwood, rotations: 1 }, block(48, 28)))).toEqual([]);
    });
});

describe('verdicts', () => {
    it('gives a placeholder row new art and nothing else', () => {
        const audit = auditRow(row({ baseTexture: '', placeholder: true }), null);
        expect(audit.verdict).toEqual({ kind: 'new-art', reason: 'no art yet (placeholder)' });
    });

    it('runs the pixel-free rules with no PNG', () => {
        const audit = auditRow(row({ footprint: { w: 2, h: 2 }, art: { w: 32, h: 26 } }), null);
        expect(audit.frame).toBeNull();
        expect(audit.verdict).toEqual({ kind: 'fix-anchor', footprint: { w: 2, h: 1 } });
    });

    it('never proposes a footprint larger than the row has', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            const fix = auditRow(def, null).fix;
            if (!fix?.footprint) continue;
            expect(fix.footprint.w, def.id).toBeLessThanOrEqual(def.footprint.w);
            expect(fix.footprint.h, def.id).toBeLessThanOrEqual(def.footprint.h);
        }
    });

    it('counts one verdict per row and rows per rule', () => {
        const summary = summarise([
            auditRow(row({}), block(24, 24)),
            auditRow(row({}), block(24, 21, 3)),
            auditRow(getFurnitureDef('bench')!, block(48, 24)),
        ]);
        expect(summary).toMatchObject({ rows: 3, ok: 1, fixAnchor: 1, newArt: 1 });
        expect(summary.byRule).toMatchObject({ 'feet-gap': 1, 'one-box': 1, width: 0 });
    });
});
