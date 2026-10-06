import type { FurnitureDef } from '../../config/furniture-registry';
import type { RgbaImage } from '../wardrobe/wardrobe-art';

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
 *                  only chooses which). A row WITH one has its rot-1 view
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
 * It finds the corner-on pieces (the Driftwood, chess, gummi and card tables,
 * the camping tent). It does NOT find a piece drawn front-on-ish with a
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
    arcade_cabinet: 'cabinet turned to show its left side',
    bed_canopy: 'canopy bed drawn corner-on',
    bed_double: 'bed drawn corner-on, foot to the bottom-left',
    bunk_bed: 'bunk frame drawn corner-on',
    cafe_menu_board: 'board turned to the right',
    crafting_table: 'bench turned, right end showing',
    dresser: 'left side face showing',
    kitchen_counter: 'counter drawn at an angle, top as a parallelogram',
    kitchen_fridge: 'right side face showing',
    kotatsu: 'drawn corner-on',
    loom: 'frame turned, both ends showing',
    piano_upright: 'turned, right side showing',
    sofa_cozy: 'sofa turned to the right',
    tech_radio: 'radio turned, side showing',
    tech_tv: 'set turned to the left',
    wardrobe_closet: 'right side face showing',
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
export function drawnArtOf(row: Pick<ProjectionRow, 'footprint' | 'art' | 'artRot'>, rot: number): Size {
    if (rot % 2 === 1 && row.artRot) return { w: row.artRot.w, h: row.artRot.h };
    if (row.art) return { w: row.art.w, h: row.art.h };
    const footprint = rotatedFootprintOf(row, rot);
    return { w: footprint.w * PROJECTION_CELL_PX, h: footprint.h * PROJECTION_CELL_PX };
}

/** `feetOffset()` from `furniture-draw.ts`: the display px a rotation's sprite drops. */
export function feetOf(row: Pick<ProjectionRow, 'layer' | 'feet' | 'artRot'>, rot: number): number {
    if (row.layer === 'wall') return 0;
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

    // (e) one picture for every rotation of a non-square footprint.
    if (turns && !row.rotatedTexture) {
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
        const footprint = rotatedFootprintOf(row, rot);
        const drawn = drawnArtOf(row, rot);
        const key = `${fmt(footprint)} ${fmt(drawn)}`;
        if ((rot % 2 === 1 && !square) || checked.has(key)) continue;
        checked.add(key);
        push(widthFinding(footprint, drawn));
        if (frame) push(aspectFinding(drawn, frame));
    }

    // (b) a top face shallower than the floor it claims.
    push(shallowFinding(row, row.footprint, art));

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
    if (turns && row.rotatedTexture) {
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
    if (row.layer === 'object' && h < footprint.h * cells) {
        const rows = Math.floor(h / cells);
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
