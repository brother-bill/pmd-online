import { boxView, floorTopExtension } from '../../../shared/lib/home-draw/box-views';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { RgbaImage } from '../../../shared/lib/wardrobe/wardrobe-art';

/**
 * The furniture projection audit (design doc 56 §1, ticket #1583).
 *
 * The owner's playtest of 2026-10-06 said furniture "does not sit on the
 * floor", and named the Driftwood Table: a 2×2 piece whose art is 32×26, so
 * its top is shallower than the floor it claims, drawn at an angle the room
 * is not. Doc 56 §1 writes down the projection every piece has to be drawn
 * in — PMD's fixed 3/4 top-down, floor orthographic from straight above on
 * 16 px cells, upright faces front-on — and this file is that section as
 * rules a machine can apply to every row at every rotation it allows.
 *
 * Six rules, lettered as the ticket and the doc letter them:
 *
 *   (a) `width`    the drawn width is more than 4 px off footprint.w × 16;
 *   (b) `shallow`  an object-layer row's art.h is less than footprint.h × 16,
 *                  so its top face is shallower than its footprint;
 *   (c) `feet-gap` the PNG has more than 1 source px of empty space below
 *                  the feet that the row's `feet` does not already drop;
 *   (d) `angled`   the piece stands on one corner (a base under a quarter of
 *                  the widest row) and both sides are straight diagonals —
 *                  isometric or angled art — or a human judged a side face
 *                  on the contact sheet (`JUDGED_SIDE_FACE`);
 *   (e) `one-box`  a rotatable non-square footprint with no `rotatedTexture`
 *                  — one picture for every rotation, so at rot 1 the piece
 *                  sticks out sideways or gets squashed (an `artRot` alone
 *                  only chooses which). Supported turnaround strips and box
 *                  cuts supply the missing views. A row WITH one has its rot-1 view
 *                  held to (a), (b), (c) and (f) like any other picture;
 *   (f) `aspect`   the drawn aspect differs from the PNG frame's by > 10%.
 *
 * and ONE verdict per row: `ok`, `fix-anchor` (a new `art`, a `feet` offset
 * and/or a SMALLER footprint — never a larger one, because a shrink cannot
 * make an existing save's placement overlap anything) or `new-art`.
 *
 * **Nothing here imports at runtime**, for the reason `placeholder-art.ts`
 * gives: every import is `import type`, so the audit script borrows these
 * rules without dragging the app's module graph in with them. That is also
 * why `rotatedFootprintOf` and `drawnArtOf` are written out here rather than
 * imported from the registry and `furniture-draw.ts` — and why
 * `projection-audit.spec.ts` holds them (and `feetOf`) equal to those
 * originals for every registry row, so the audit can never judge a picture
 * the game does not draw.
 */

/** Display px per floor cell — `furniture-draw.ts`'s `CELL_PX`. */
export const PROJECTION_CELL_PX = 16;

/** Source px per floor cell: the art is drawn at 24 and shown at 16 (doc 56 §1). */
export const SOURCE_CELL_PX = 24;

/** Rule (f): relative aspect difference allowed between `art` and the frame. */
export const ASPECT_TOLERANCE = 0.1;

/**
 * The smallest display/source ratio an anchor fix may draw a frame at —
 * the 16/24 standard, less the aspect tolerance. Below it, "shrink the art
 * to the footprint" is not an anchor fix any more: it throws away rows and
 * columns of pixel art (a 32 px statue at 16 px wide), which is the squash
 * doc 31's D2 removed. Such a row needs a narrower drawing.
 */
export const MIN_FIX_SCALE = (PROJECTION_CELL_PX / SOURCE_CELL_PX) * (1 - ASPECT_TOLERANCE);

/** Rule (a): how far the drawn width may sit off the footprint's, in display px. */
export const WIDTH_TOLERANCE_PX = 4;

/** Rule (c): empty source rows allowed below the feet. */
export const FEET_GAP_TOLERANCE_SOURCE_PX = 1;

/**
 * Rule (d), calibrated against all 197 standing rows on 2026-10-06.
 *
 * The ticket's wording is "the opaque width of the bottom rows is under half
 * the maximum and the sides are diagonal". Half alone flags every pot, ball,
 * lantern and doll in the catalogue: a round thing drawn front-on narrows to
 * its foot as well. Two things separate a corner-on piece from those:
 *
 *  - it stands on ONE corner (a single front leg, a point), so its base is
 *    under a QUARTER of its widest row — a pot's flat foot is wider than that;
 *  - its edges are straight diagonals: the top face's diamond and the front
 *    corner's lower edges move a steady 1–3 px a row (2:1 isometric is 2),
 *    where a round outline curves — fast at the foot, then 0 and 1 px a row.
 *
 * So a side is diagonal when its edge moves the same way by 1–3 px on each
 * of at least `ANGLED_RUN_ROWS` consecutive rows, averaging at least
 * `ANGLED_MEAN_STEP`; and (d) needs BOTH sides to have one.
 *
 * It found the corner-on pieces on the 2026-10-06 sheet (the Driftwood,
 * chess, gummi and card tables, the camping tent; all since redrawn
 * front-on). It does NOT find a piece drawn front-on-ish with a
 * visible side face — that silhouette is a rectangle — which is why the
 * contact sheet exists, and why `JUDGED_SIDE_FACE` below carries what a human
 * saw there.
 */
export const ANGLED_BASE_SHARE = 0.25;
export const ANGLED_RUN_ROWS = 5;
export const ANGLED_MEAN_STEP = 1.5;
/** A steady diagonal moves at most this many px a row; more is a step, not a slope. */
export const ANGLED_MAX_STEP = 3;

/**
 * Rule (d)'s human half: pieces the contact sheet shows drawn turned, with a
 * side face, that no silhouette rule can see — a front-on rectangle and a
 * rectangle with its right side showing have the same outline. Judged by
 * eye on the 2026-10-06 sheet (`pnpm run audit:furniture-projection`),
 * every standing row viewed at 4×. Doc 56 §1 says "no visible side faces",
 * so each of these is `new-art`.
 *
 * Only PixelLab pieces are here. The PMDO dump's own props (crates, logs,
 * stumps) are the style the doc describes and were not judged against it.
 * A row LEAVES this table when its art is redrawn; the spec fails on an id
 * the registry no longer has.
 */
export const JUDGED_SIDE_FACE: Readonly<Record<string, string>> = {
    kotatsu: 'drawn corner-on',
};

/** A pixel is drawn when its alpha is at least this (`wardrobe-art.ts`'s cutoff). */
export const OPAQUE_ALPHA = 128;

export type ProjectionRule = 'width' | 'shallow' | 'feet-gap' | 'angled' | 'one-box' | 'aspect';

/** The ticket's and doc 56's letter for each rule, in that order. */
export const PROJECTION_RULE_LETTERS: Record<ProjectionRule, string> = {
    width: 'a',
    shallow: 'b',
    'feet-gap': 'c',
    angled: 'd',
    'one-box': 'e',
    aspect: 'f',
};

/** What the audit reads off a furniture row, and nothing more. */
export type ProjectionRow = Pick<
    FurnitureDef,
    | 'id'
    | 'label'
    | 'baseTexture'
    | 'layer'
    | 'footprint'
    | 'art'
    | 'feet'
    | 'artRot'
    | 'rotatedTexture'
    | 'rotations'
    | 'placeholder'
    | 'animated'
    | 'floorTop'
    | 'boxTop'
    | 'turnaround'
>;

export interface Size {
    w: number;
    h: number;
}

/**
 * The opaque outline of ONE frame, measured once from the PNG.
 *
 * `spans[y]` is the leftmost and rightmost drawn column on source row `y`
 * (top to bottom), or null for an empty row. Everything rules (c) and (d)
 * need comes off this; the pixels themselves are never kept.
 */
export interface Silhouette {
    /** The frame, in source px — the first frame of a strip. */
    w: number;
    h: number;
    spans: readonly (readonly [number, number] | null)[];
}

export interface ProjectionFinding {
    rule: ProjectionRule;
    /**
     * The rotation it shows at: (e)'s, and any rule broken by a row's own
     * rot-1 view (`rotatedTexture`). Every other finding holds at all of them.
     */
    rot?: number;
    detail: string;
}

/** A save-safe anchor change: the row keeps its art and is drawn differently. */
export interface AnchorFix {
    /** A new display size for `art`. */
    art?: Size;
    /** Display px to drop the sprite so its feet reach the footprint's bottom edge. */
    feet?: number;
    /** A footprint no larger than today's on either axis. */
    footprint?: Size;
}

export type ProjectionVerdict =
    | { kind: 'ok' }
    | ({ kind: 'fix-anchor' } & AnchorFix)
    | { kind: 'new-art'; reason: string };

export interface ProjectionAudit {
    id: string;
    label: string;
    sheet: string;
    layer: ProjectionRow['layer'];
    footprint: Size;
    rotations: number;
    /** The display size drawn at rot 0 (declared `art`, else footprint × 16). */
    art: Size;
    /** The PNG frame in source px, when it was read. */
    frame: Size | null;
    findings: ProjectionFinding[];
    /**
     * The anchor fix the width/shallow/feet/aspect rules add up to — kept on a
     * `new-art` row too, because it is how the piece should be drawn until the
     * new art lands.
     */
    fix: AnchorFix | null;
    verdict: ProjectionVerdict;
}

// ─── the draw maths, restated (the spec pins both to the originals) ───

/** `rotatedFootprint()` from the registry. */
export function rotatedFootprintOf(row: Pick<ProjectionRow, 'footprint'>, rot: number): Size {
    return rot % 2 === 1
        ? { w: row.footprint.h, h: row.footprint.w }
        : { w: row.footprint.w, h: row.footprint.h };
}

/** `artSize()` from `furniture-draw.ts`: `artRot` at rot 1/3, declared art as is, else the rotated footprint. */
export function drawnArtOf(row: Pick<ProjectionRow, 'footprint' | 'art' | 'artRot' | 'boxTop' | 'feet' | 'turnaround'>, rot: number): Size {
    if (row.turnaround && /^Turn[248]_/.test(row.turnaround.sheet) && rot > 0) {
        const w = rotatedFootprintOf(row, rot).w * PROJECTION_CELL_PX;
        return { w, h: w * row.turnaround.art.h / row.turnaround.art.w };
    }
    if (row.boxTop !== undefined && rot > 0) {
        const view = boxView(row, rot);
        return { w: view.w, h: view.h };
    }
    if (rot % 2 === 1 && row.artRot) return { w: row.artRot.w, h: row.artRot.h };
    if (row.art) return { w: row.art.w, h: row.art.h };
    const footprint = rotatedFootprintOf(row, rot);
    return { w: footprint.w * PROJECTION_CELL_PX, h: footprint.h * PROJECTION_CELL_PX };
}

/** `feetOffset()` from `furniture-draw.ts`: the display px a rotation's sprite drops. */
export function feetOf(row: Pick<ProjectionRow, 'layer' | 'feet' | 'artRot' | 'turnaround' | 'footprint'>, rot: number): number {
    if (row.layer === 'wall') return 0;
    if (row.turnaround && /^Turn[248]_/.test(row.turnaround.sheet) && rot > 0) {
        return (row.turnaround.feet ?? 0) * (rotatedFootprintOf(row, rot).w * PROJECTION_CELL_PX / row.turnaround.art.w);
    }
    if (rot % 2 === 1 && row.artRot) return row.artRot.feet ?? 0;
    return row.feet ?? 0;
}

/** `allowedRotations()` from the registry. */
export function rotationsOf(row: Pick<ProjectionRow, 'rotations'>): number[] {
    return Array.from({ length: row.rotations }, (_, i) => i);
}

// ─── measuring a PNG ───

/**
 * The silhouette of the frame at (`x`, `y`, `w`, `h`) — by default the whole
 * image, which is right for a still; an animated strip passes its first
 * frame.
 */
export function measureSilhouette(
    image: RgbaImage,
    frame: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: image.width, h: image.height },
): Silhouette {
    const spans: (readonly [number, number] | null)[] = [];
    for (let y = 0; y < frame.h; y++) {
        let left = -1;
        let right = -1;
        for (let x = 0; x < frame.w; x++) {
            const alpha = image.data[((frame.y + y) * image.width + frame.x + x) * 4 + 3];
            if (alpha < OPAQUE_ALPHA) continue;
            if (left < 0) left = x;
            right = x;
        }
        spans.push(left < 0 ? null : [left, right]);
    }
    return { w: frame.w, h: frame.h, spans };
}

/** Empty source rows below the lowest drawn one (the whole frame if empty). */
export function feetGap(silhouette: Silhouette): number {
    for (let y = silhouette.h - 1; y >= 0; y--) {
        if (silhouette.spans[y]) return silhouette.h - 1 - y;
    }
    return silhouette.h;
}

export interface BaseProfile {
    /** Mean opaque span of the two lowest drawn rows, source px. */
    baseSpan: number;
    /** The widest row's span. */
    maxSpan: number;
    /** Longest steady diagonal run of each edge: rows, and mean px a row. */
    left: DiagonalRun;
    right: DiagonalRun;
}

export interface DiagonalRun {
    rows: number;
    meanStep: number;
}

/** The numbers rule (d) decides on, or null for an empty frame. */
export function baseProfile(silhouette: Silhouette): BaseProfile | null {
    const rows = silhouette.spans.filter((span): span is readonly [number, number] => span !== null);
    if (rows.length === 0) return null;
    const width = ([left, right]: readonly [number, number]) => right - left + 1;
    const maxSpan = Math.max(...rows.map(width));
    const bottom = rows.length - 1;
    const baseSpan = rows.length > 1 ? (width(rows[bottom]) + width(rows[bottom - 1])) / 2 : width(rows[bottom]);
    return {
        baseSpan,
        maxSpan,
        left: longestDiagonal(rows.map(([left]) => left)),
        right: longestDiagonal(rows.map(([, right]) => right)),
    };
}

/**
 * The longest run of rows over which an edge moves the same way by 1 to
 * `ANGLED_MAX_STEP` px every row and averages `ANGLED_MEAN_STEP` or more —
 * a straight diagonal, as opposed to a vertical side (0 a row), a curve (0s
 * and 1s) or a ledge (one big jump).
 */
export function longestDiagonal(edge: readonly number[]): DiagonalRun {
    let best: DiagonalRun = { rows: 0, meanStep: 0 };
    for (const sign of [1, -1]) {
        let run: number[] = [];
        for (let y = 1; y <= edge.length; y++) {
            const step = y < edge.length ? (edge[y] - edge[y - 1]) * sign : 0;
            if (step >= 1 && step <= ANGLED_MAX_STEP) {
                run.push(step);
                continue;
            }
            const meanStep = run.reduce((sum, value) => sum + value, 0) / Math.max(1, run.length);
            if (run.length >= ANGLED_RUN_ROWS && meanStep >= ANGLED_MEAN_STEP && run.length > best.rows) {
                best = { rows: run.length, meanStep };
            }
            run = [];
        }
    }
    return best;
}

/** Rule (d) on a measured profile. */
export function isAngledBase(profile: BaseProfile): boolean {
    return profile.baseSpan < profile.maxSpan * ANGLED_BASE_SHARE && profile.left.rows > 0 && profile.right.rows > 0;
}

// ─── the rules ───

/** Rule (d) applies to things that STAND on the floor or on a table. */
const STANDING_LAYERS: ReadonlySet<ProjectionRow['layer']> = new Set(['object', 'surface']);

const fmt = ({ w, h }: Size) => `${w}×${h}`;

/** Rule (a) for one view: the drawn width against the cells it stands on. */
function widthFinding(footprint: Size, drawn: Size, rot?: number): ProjectionFinding | null {
    const widthOff = drawn.w - footprint.w * PROJECTION_CELL_PX;
    if (Math.abs(widthOff) <= WIDTH_TOLERANCE_PX) return null;
    return {
        rule: 'width',
        ...(rot === undefined ? {} : { rot }),
        detail: `draws ${drawn.w} px wide on ${footprint.w * PROJECTION_CELL_PX} px of footprint (${widthOff > 0 ? '+' : ''}${widthOff})`,
    };
}

/** Rule (f) for one view: the drawn aspect against its PNG frame's. */
function aspectFinding(drawn: Size, frame: Size, rot?: number): ProjectionFinding | null {
    const off = Math.abs(drawn.w / drawn.h / (frame.w / frame.h) - 1);
    if (off <= ASPECT_TOLERANCE) return null;
    return {
        rule: 'aspect',
        ...(rot === undefined ? {} : { rot }),
        detail: `draws ${fmt(drawn)} from a ${fmt(frame)} frame (${Math.round(off * 100)}% off)`,
    };
}

/** Rule (b) for one view: a top face shallower than the floor it claims. */
function shallowFinding(row: ProjectionRow, footprint: Size, drawn: Size, rot?: number): ProjectionFinding | null {
    if (row.layer !== 'object' || drawn.h >= footprint.h * PROJECTION_CELL_PX) return null;
    return {
        rule: 'shallow',
        ...(rot === undefined ? {} : { rot }),
        detail: `art is ${drawn.h} px tall on a ${footprint.h}-row footprint (${footprint.h * PROJECTION_CELL_PX} px of top face at least)`,
    };
}

/** The `feet` that drops `gap` source px of a frame `frameH` tall drawn `h` tall, to the half px. */
function feetFor(gap: number, h: number, frameH: number): number {
    return Math.round(((gap * h) / frameH) * 2) / 2;
}

/**
 * Rule (c) for one view: what is left of the PNG's empty rows below the feet
 * once the row's own `feet` has dropped the sprite. A wall piece hangs on
 * the wall face (doc 56 §1) and has no feet, so its bottom margin is not a
 * gap. A declared `feet` that is the nearest half display px to the gap is
 * as close as the field gets, so it passes even where half a px is more
 * than one source px.
 */
function feetFinding(
    row: ProjectionRow,
    silhouette: Silhouette,
    drawn: Size,
    feet: number,
    rot?: number,
): ProjectionFinding | null {
    const gap = feetGap(silhouette);
    if (row.layer === 'wall' || gap >= silhouette.h) return null;
    const left = gap - (feet * silhouette.h) / drawn.h;
    if (Math.abs(left) <= FEET_GAP_TOLERANCE_SOURCE_PX) return null;
    if (feet > 0 && feetFor(gap, drawn.h, silhouette.h) === feet) return null;
    return {
        rule: 'feet-gap',
        ...(rot === undefined ? {} : { rot }),
        detail: feet > 0
            ? `${gap} empty source px below the feet, ${feet} display px dropped`
            : `${gap} empty source px below the feet`,
    };
}

/**
 * Audit one row. `silhouette` is its PNG's first frame and `rotated` the
 * first frame of its `rotatedTexture`, when it has one; without them (no
 * staging copy, a placeholder) only the rules that need no pixels run.
 */
export function auditRow(
    row: ProjectionRow,
    silhouette: Silhouette | null,
    rotated: Silhouette | null = null,
): ProjectionAudit {
    const art = drawnArtOf(row, 0);
    const frame = silhouette ? { w: silhouette.w, h: silhouette.h } : null;
    const base = {
        id: row.id,
        label: row.label,
        sheet: row.baseTexture,
        layer: row.layer,
        footprint: { ...row.footprint },
        rotations: row.rotations,
        art,
        frame,
    };
    if (row.placeholder || !row.baseTexture) {
        return { ...base, findings: [], fix: null, verdict: { kind: 'new-art', reason: 'no art yet (placeholder)' } };
    }

    const findings: ProjectionFinding[] = [];
    const push = (finding: ProjectionFinding | null) => {
        if (finding) findings.push(finding);
    };
    const square = row.footprint.w === row.footprint.h;
    const turns = row.rotations > 1 && !square;

    const coveredTurnaround = !!row.turnaround && /^Turn[248]_/.test(row.turnaround.sheet);

    // (e) one picture for every rotation of a non-square footprint.
    if (turns && !row.rotatedTexture && row.boxTop === undefined && !coveredTurnaround) {
        const turned = rotatedFootprintOf(row, 1);
        const drawn = drawnArtOf(row, 1);
        findings.push({
            rule: 'one-box',
            rot: 1,
            detail:
                `rot 1 stands on ${fmt(turned)} cells but draws the rot-0 picture at ${fmt(drawn)}` +
                (row.art || row.artRot ? ' (sticks out sideways)' : ' (squashed)') +
                ' — needs its own rot-1 view',
        });
    }

    // (a) and (f) at every rotation. Rot 1 and 3 of a non-square footprint
    // are (e)'s, or the rot-1 view's below; every other rotation stands on
    // the same cells with the same box as one already checked, so it is
    // checked once.
    const checked = new Set<string>();
    for (const rot of rotationsOf(row)) {
        // Turned strips have their own aspect; the supplied PNG is rot 0.
        if (coveredTurnaround && rot > 0) continue;
        const footprint = rotatedFootprintOf(row, rot);
        const drawn = drawnArtOf(row, rot);
        const key = `${fmt(footprint)} ${fmt(drawn)}`;
        if ((rot % 2 === 1 && !square && row.boxTop === undefined) || checked.has(key)) continue;
        checked.add(key);
        push(widthFinding(footprint, drawn));
        // Composed box views have their own aspect, derived from the cut.
        if (frame && (row.boxTop === undefined || rot === 0)) push(aspectFinding(drawn, frame));
    }

    // (b) a top face shallower than the floor it claims.
    // Check the floor depth supplied by the composed top, independently of the upright source aspect.
    const extension = frame && row.floorTop ? floorTopExtension(row, frame.h) : 0;
    push(shallowFinding(row, row.footprint, { w: art.w, h: art.h + extension }));

    let gap = 0;
    if (silhouette) {
        // (c) the feet.
        gap = feetGap(silhouette);
        push(feetFinding(row, silhouette, art, feetOf(row, 0)));
        // (d) the base profile of a standing piece.
        const profile = STANDING_LAYERS.has(row.layer) ? baseProfile(silhouette) : null;
        if (profile && isAngledBase(profile)) {
            findings.push({
                rule: 'angled',
                detail:
                    `stands on ${profile.baseSpan} of ${profile.maxSpan} px, edges diagonal over ` +
                    `${profile.left.rows} / ${profile.right.rows} rows at ` +
                    `${profile.left.meanStep.toFixed(1)} / ${profile.right.meanStep.toFixed(1)} px a row`,
            });
        }
    }

    const judged = JUDGED_SIDE_FACE[row.id];
    if (judged && !findings.some(f => f.rule === 'angled')) {
        findings.push({ rule: 'angled', detail: `side face, judged on the contact sheet: ${judged}` });
    }

    // The row's own rot-1 view (`rotatedTexture` + `artRot`): (a), (b), (c)
    // and (f) on the turned cells and that PNG. It is new art drawn to doc 56
    // by definition, so a miss here is a redraw, never an anchor fix.
    if (turns && row.rotatedTexture && !coveredTurnaround) {
        const footprint = rotatedFootprintOf(row, 1);
        const drawn = drawnArtOf(row, 1);
        push(widthFinding(footprint, drawn, 1));
        push(shallowFinding(row, footprint, drawn, 1));
        if (rotated) {
            push(aspectFinding(drawn, { w: rotated.w, h: rotated.h }, 1));
            push(feetFinding(row, rotated, drawn, feetOf(row, 1), 1));
        }
    }

    const fix = anchorFix(row, art, frame, gap, findings.filter(f => f.rot === undefined));
    return { ...base, findings, fix: fix.fix, verdict: verdictOf(findings, fix) };
}

interface FixOutcome {
    fix: AnchorFix | null;
    /** Why no anchor change can save it, when none can. */
    unfixable: string | null;
}

/**
 * What rules (a), (b), (c) and (f) add up to, resolved together because they
 * pull on the same two numbers: the width is the footprint's (a), the height
 * follows the frame's aspect (f), and the footprint row count is whatever
 * that height can actually cover (b). Only ever a shrink of the footprint.
 * Rot 0's view only — the rot-1 view's findings are `verdictOf`'s.
 */
function anchorFix(
    row: ProjectionRow,
    art: Size,
    frame: Size | null,
    gap: number,
    findings: readonly ProjectionFinding[],
): FixOutcome {
    const has = (rule: ProjectionRule) => findings.some(f => f.rule === rule);
    const cells = PROJECTION_CELL_PX;
    let footprint: Size = { ...row.footprint };
    let w = art.w;
    let unfixable: string | null = null;
    if (has('width')) {
        const narrower = Math.max(1, Math.round(art.w / cells));
        if (art.w < footprint.w * cells && Math.abs(art.w - narrower * cells) <= WIDTH_TOLERANCE_PX) {
            footprint = { ...footprint, w: narrower };
        } else {
            w = footprint.w * cells;
            if (frame && w < art.w && w / frame.w < MIN_FIX_SCALE) {
                unfixable =
                    `(a) ${art.w} px wide on a ${footprint.w}-cell footprint, and ${w} px would draw ` +
                    `its ${frame.w} px frame below the ${SOURCE_CELL_PX}-px-a-cell scale`;
            }
        }
    }
    const aspect = has('aspect') && frame ? frame.h / frame.w : art.h / art.w;
    const h = Math.round(w * aspect);
    const supportedHeight = h + (frame && row.floorTop ? floorTopExtension(row, frame.h) : 0);
    if (row.layer === 'object' && supportedHeight < footprint.h * cells) {
        const rows = Math.floor(supportedHeight / cells);
        if (rows >= 1) footprint = { ...footprint, h: rows };
        else unfixable ??= `(b) art is ${h} px tall at ${w} px wide — less than one cell of top face`;
    }

    const fix: AnchorFix = {};
    if (w !== art.w || h !== art.h) fix.art = { w, h };
    if (footprint.w !== row.footprint.w || footprint.h !== row.footprint.h) fix.footprint = footprint;
    if (has('feet-gap') && frame) fix.feet = feetFor(gap, h, frame.h);
    return { fix: Object.keys(fix).length > 0 ? fix : null, unfixable };
}

function verdictOf(findings: readonly ProjectionFinding[], outcome: FixOutcome): ProjectionVerdict {
    const reasons: string[] = [];
    for (const finding of findings) {
        if (finding.rule === 'angled') reasons.push(`(d) angled: ${finding.detail}`);
        else if (finding.rule === 'one-box') reasons.push(`(e) one art box for every rotation: ${finding.detail}`);
        else if (finding.rot !== undefined) {
            reasons.push(`(${PROJECTION_RULE_LETTERS[finding.rule]}) rot-${finding.rot} view: ${finding.detail}`);
        }
    }
    if (outcome.unfixable) reasons.push(outcome.unfixable);
    if (reasons.length > 0) return { kind: 'new-art', reason: reasons.join('; ') };
    if (outcome.fix) return { kind: 'fix-anchor', ...outcome.fix };
    return { kind: 'ok' };
}


// ─── the box cut (design doc 58 §2.3–2.4, ticket H58-F1b) ───

/**
 * Which `object` rows the 3D view could draw as a box cut from their own
 * art — the rows that hold or store things (doc 58 §2.4's policy). A
 * candidate gets a measured `boxTopProposed` in the audit JSON and a
 * box-cut panel on the contact sheet; it becomes a box only once a human
 * has confirmed the cut there and written `boxTop` on the row.
 */
export type BoxCandidateRow = Pick<
    FurnitureDef,
    'id' | 'layer' | 'category' | 'surfaceSlots' | 'table' | 'station' | 'interact' | 'turnaround' | 'boxTop'
>;

/**
 * Doc 58 §2.4's named rows that none of the policy's fields reach: they sit
 * on the `tables` or `statues` shelf with no slots, game or station, but
 * each is a block with a top and a front.
 */
export const BOX_BY_NAME: Readonly<Record<string, string>> = {
    stove: 'a cast-iron range',
    kitchen_stove_small: 'a cast-iron range',
    fireplace: 'a mantel block',
    extra_fireplace_small: 'a mantel block',
    pool_table: 'a table without slots',
    aquarium: 'a tank on a stand',
    arcade_cabinet: 'an upright cabinet',
    piano_upright: 'an upright cabinet',
};

/**
 * Policy rows that are not boxes by shape (doc 58 §2.4: "round or slung
 * shapes … stay cards"), plus the boards and signs `interact: 'read'`
 * brings in, which are a panel on posts with no top. They stay cards.
 */
export const NOT_A_BOX: Readonly<Record<string, string>> = {
    barrel: 'round',
    craft_barrel_of_wood: 'round',
    pokeball_bin: 'round',
    spooky_cauldron: 'round',
    cottage_honey_pot: 'round',
    berry_basket_blue: 'a basket',
    berry_basket_red: 'a basket',
    woven_basket: 'a basket',
    explorer_scrolls: 'a basket of scrolls',
    sign: 'a sign on a post',
    sign_crossroads: 'a signpost',
    mission_board: 'a board on posts',
    outlaw_board: 'a board on posts',
    cafe_menu_board: 'an easel board',
    pelipper_post_box: 'a Pelipper on a post: round, with no top face',
};

/**
 * Doc 58 §2.5's turnaround list, rows 1–21: pieces a box cannot draw, which
 * wait for their own views. Row 0, the Driftwood Table, stays a box
 * candidate (the pilot shows the owner both looks). A row leaves this set
 * when its `turnaround` lands — the field excludes it from then on.
 * The pilot alone keeps its confirmed box cut for comparison.
 */
export const PLANNED_TURNAROUNDS: ReadonlySet<string> = new Set([
    'bed', 'bunk_bed', 'bench', 'sofa_cozy', 'bed_double', 'bed_canopy', 'patchwork_quilt_bed', 'bathtub',
    'snorlax_beanbag', 'kotatsu', 'chair_soft', 'chair_wood', 'extra_armchair_leather', 'toys_rocking_horse',
    'hammock', 'spinning_wheel', 'potters_wheel', 'anvil', 'loom', 'sewing_machine', 'bath_toilet',
]);

/** Doc 58 §2.4: what holds or stores things, including the pilot's retained cut. */
export function isBoxCandidate(row: BoxCandidateRow): boolean {
    const retainedPilotCut = row.id === 'driftwood_table' && row.boxTop !== undefined;
    if (
        row.layer !== 'object' ||
        (row.turnaround && !retainedPilotCut) ||
        PLANNED_TURNAROUNDS.has(row.id) ||
        row.id in NOT_A_BOX
    ) {
        return false;
    }
    if (row.id in BOX_BY_NAME) return true;
    const holds = (row.surfaceSlots ?? 0) > 0 || row.table !== undefined || row.station !== undefined;
    return (
        holds ||
        row.interact === 'chest' ||
        row.interact === 'read' ||
        row.category === 'storage' ||
        row.category === 'workshop'
    );
}

/** Doc 31's recorded outline of the PMDO Object palette. */
export const PMDO_OUTLINE = 0x635a63;

/** A row is the top face's front edge when outline ink covers this share of the opaque width. */
export const BOX_EDGE_SHARE = 0.7;

/**
 * How far (largest channel difference) a pixel may sit from an outline ink
 * and still be outline. The PixelLab pieces shade their outline: the chess
 * table's edge is `#462917`, `#3a2211` and `#3f2513` on one line.
 */
export const BOX_INK_TOLERANCE = 32;

/**
 * The outline ink of a frame: the commonest colour on its silhouette's edge
 * (an opaque pixel with a clear or out-of-frame 4-neighbour), as `0xRRGGBB`.
 * `#635A63` on the PMDO dump's props; each PixelLab piece has its own, which
 * is why doc 58 §2.3's `#635A63` alone finds no cut on most of them.
 */
export function outlineInk(
    image: RgbaImage,
    frame: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: image.width, h: image.height },
): number | null {
    const at = (x: number, y: number) => ((frame.y + y) * image.width + frame.x + x) * 4;
    const opaque = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < frame.w && y < frame.h && image.data[at(x, y) + 3] >= OPAQUE_ALPHA;
    const counts = new Map<number, number>();
    for (let y = 0; y < frame.h; y++) {
        for (let x = 0; x < frame.w; x++) {
            if (!opaque(x, y)) continue;
            if (opaque(x - 1, y) && opaque(x + 1, y) && opaque(x, y - 1) && opaque(x, y + 1)) continue;
            const i = at(x, y);
            const colour = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
            counts.set(colour, (counts.get(colour) ?? 0) + 1);
        }
    }
    let best: number | null = null;
    for (const [colour, n] of counts) {
        // Ties go to the darker-numbered colour, so the answer never depends on scan order.
        if (best === null || n > counts.get(best)! || (n === counts.get(best)! && colour < best)) best = colour;
    }
    return best;
}

export interface BoxCut {
    /** Display px of top face at the top of the picture, to the half px: the proposed `boxTop`. */
    boxTop: number;
    /** The source row of the top face's front edge — the last row of the top strip. */
    edgeRow: number;
    /** The piece's outline ink (`outlineInk`). */
    ink: number;
}

/**
 * Doc 58 §2.3's heuristic: the first row from the top where the outline
 * runs at least `BOX_EDGE_SHARE` of the opaque width is the top face's front
 * edge. What the doc leaves open is decided here:
 *
 *  - "the outline" is the piece's own ink (`outlineInk`) or `#635A63`, each
 *    give or take `BOX_INK_TOLERANCE`;
 *  - "runs" is one unbroken run of ink along the row. Ink added up across a
 *    row passes on the outlines of whatever stands on the top — a pot, a
 *    lamp, a trophy — side by side with the back edge;
 *  - "the opaque width" is the frame's widest drawn row, so a chimney or a
 *    finial cannot pass for an edge by being narrow;
 *  - the back and the base do not count: when the topmost drawn rows are
 *    such a line (the top face's far side), that run is skipped, and so is
 *    the run that closes the bottom of the picture, below which there is no
 *    front to cut.
 *
 * The edge row belongs to the top strip. Null when no row qualifies: the
 * piece draws its top with no line under it, and a human says what to do.
 * `art` is the display size the frame is drawn at.
 */
export function proposeBoxTop(
    image: RgbaImage,
    art: Size,
    frame: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: image.width, h: image.height },
): BoxCut | null {
    const ink = outlineInk(image, frame);
    if (ink === null) return null;
    const inks = [ink, PMDO_OUTLINE].map(c => [c >> 16, (c >> 8) & 0xff, c & 0xff] as const);
    const isInk = (i: number) =>
        image.data[i + 3] >= OPAQUE_ALPHA &&
        inks.some(([r, g, b]) =>
            Math.max(Math.abs(image.data[i] - r), Math.abs(image.data[i + 1] - g), Math.abs(image.data[i + 2] - b)) <=
            BOX_INK_TOLERANCE,
        );
    const silhouette = measureSilhouette(image, frame);
    const width = Math.max(...silhouette.spans.map(span => (span ? span[1] - span[0] + 1 : 0)));
    const isEdge = (y: number) => {
        let [run, longest] = [0, 0];
        for (let x = 0; x < frame.w; x++) {
            run = isInk(((frame.y + y) * image.width + frame.x + x) * 4) ? run + 1 : 0;
            longest = Math.max(longest, run);
        }
        return longest >= width * BOX_EDGE_SHARE;
    };
    let top = silhouette.spans.findIndex(span => span !== null);
    if (top < 0) return null;
    while (top < frame.h && isEdge(top)) top++;
    let base = frame.h - 1;
    while (!silhouette.spans[base]) base--;
    while (base >= top && isEdge(base)) base--;
    for (let y = top; y <= base; y++) {
        if (isEdge(y)) return { boxTop: Math.round(((y + 1) * art.h * 2) / frame.h) / 2, edgeRow: y, ink };
    }
    return null;
}

/**
 * How much the 3D box stretches its top strip: `boxTop` display px of art
 * laid over `footprint.h × 16` px of floor (doc 58 §2.3). Over 2× is flagged
 * on the contact sheet, and it is a human's call, not a refusal.
 */
export function boxStretch(boxTop: number, footprint: Size): number {
    return (footprint.h * PROJECTION_CELL_PX) / boxTop;
}

/**
 * Box candidates whose measured cut does NOT read right on the contact
 * sheet, with what a human saw there — the box-cut counterpart of
 * `JUDGED_SIDE_FACE`. Such a row gets no `boxTop` and stays a card until
 * its art or the heuristic changes. Judged on the 2026-10-07 sheet, every
 * candidate viewed at 4×; the spec holds each id to a candidate with no
 * `boxTop`, so a row leaves this table when it is redrawn or cut.
 *
 * Two kinds: a cut found in the wrong place (the reason says where), and no
 * cut found at all, where the reason says what stands where the line
 * should be.
 */
export const BOX_CUT_REJECTED: Readonly<Record<string, string>> = {
    // The cut found is in the wrong place.
    chest_open: 'the cut is the rim of the open lid, which stands up behind the chest: the lid would lie flat as the top',
    fireplace: 'the cut is the mantel outline three source rows down: a top strip of clear corners, stretched 6.4×, is a top full of holes',
    extra_bookcase_tall: 'drawn front-on with no top face; the cut is the bottom shelf board, so the books above it would lie flat',
    extra_wardrobe_small: 'the cut is the plinth line by the feet: both doors would lie flat as the top',
    kitchen_stove_small: 'the cut is the foot of the stovepipe: the top strip is the pipe alone, and the hob stands in the front',
    kitchen_fridge: 'drawn front-on with no top face; the cut is the line above its feet, so the whole fridge would lie flat',
    // No cut found.
    block_blank: 'the pale top meets the grey front in a shade step, with no outline between them',
    block_guild: 'the pale top meets the grey front in a shade step, with no outline between them',
    block_vault: 'the pale top meets the grey front in a shade step, with no outline between them',
    storage_box: 'drawn front-on, a tall ornate case with no top face and no line across it',
    // The cut found is the bottom edge (17.5 of 18 px): the gift and its bow would lie flat. Ships as a
    // front-on card instead (Winter_Present_Front, 2026-10-16).
    winter_present: 'the only cut found is the base line: the front-on gift and its bow would lie flat, so it stays a card',
    market_stall: 'an awning on posts over an open counter: no line runs across, and a box would close the stall',
    // Crafting v2 (2026-11-18), judged on its box-cut panel.
    gummi_jar_shelf: 'the cut is the upper shelf board: the top row of jars would lie flat as the top',
    treasure_chest_deluxe: 'no cut found: drawn corner-on, with no straight line across the lid',
    kecleon_wares_crate: 'no cut found: drawn corner-on, the top and the side meeting in a shade step',
    apple_display: 'no cut found: the apples heap over the rim, so no line runs across',
    // Hearthside Kitchen (2026-11-24), judged on its box-cut panel.
    hearth_cupboard: 'no cut found: a tall dresser-cupboard drawn front-on, with no top face and no line across it',
    // Brookstone Washroom (2026-11-24), judged on its box-cut panel.
    brook_linen_cupboard: 'no cut found: a tall linen cupboard drawn front-on, its cap a thin molding with no top face',
    // Chartroom Study (2026-11-24), judged on its box-cut panel: each is drawn front-on, so the
    // measured cut sits 2 px down the rim and would stretch that sliver 8 to 16 times.
    chart_map_table: 'no cut found: the map is drawn as a shallow band on the front-on table, too thin for a 2-row top',
    chart_map_chest: 'no cut found: a low chest of drawers drawn front-on, with no top face',
    chart_bookcase_corner: 'no cut found: a corner case drawn front-on, with no top face and no line across it',
    // Emberglow Parlor (2026-11-24): the audit proposes no cut for it.
    ember_side_table: 'no cut found: a small round table whose 14 px picture is less than a cell of top face, the oval top and its rim in one band',
};

// ─── the report ───

export interface ProjectionSummary {
    rows: number;
    ok: number;
    fixAnchor: number;
    newArt: number;
    byRule: Record<ProjectionRule, number>;
}

export function summarise(audits: readonly ProjectionAudit[]): ProjectionSummary {
    const byRule = Object.fromEntries(
        (Object.keys(PROJECTION_RULE_LETTERS) as ProjectionRule[]).map(rule => [rule, 0]),
    ) as Record<ProjectionRule, number>;
    for (const audit of audits) {
        for (const rule of new Set(audit.findings.map(f => f.rule))) byRule[rule]++;
    }
    return {
        rows: audits.length,
        ok: audits.filter(a => a.verdict.kind === 'ok').length,
        fixAnchor: audits.filter(a => a.verdict.kind === 'fix-anchor').length,
        newArt: audits.filter(a => a.verdict.kind === 'new-art').length,
        byRule,
    };
}
