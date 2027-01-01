import { CAMP_MODEL_BOUNDS } from '../app/features/home/config/camp-model-bounds.generated';
import { FURNITURE_MODEL_BOUNDS, type FurnitureModelBounds } from '../app/features/home/config/furniture-model-bounds.generated';
import { furniture3dFitRow, type Furniture3dFitRow } from '../app/features/home/config/furniture-3d-fit.config';
import {
    FURNITURE_3D_HEIGHTS,
    furniture3dFlatModelWorld,
    furniture3dHeightBand,
    furniture3dPress,
    type Furniture3dHeightBandName,
} from '../app/features/home/config/furniture-3d-heights.config';
import { FURNITURE_3D_FIT, furniture3dFit, furniture3dOwnSize, furniture3dSpotPlan } from '../app/features/home/lib/furniture-3d-fit';
import { home3dPiece } from '../app/features/home/view-3d/shared/home-3d-layout';
import { cropOf } from '../app/shared/config/crops.config';
import { flatModelAsk } from '../app/shared/config/flat-furniture-3d.config';
import { isFlowerRow } from '../app/shared/config/flower-genetics';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../app/shared/config/furniture-registry';
import { HOME_3D } from '../app/shared/config/home-3d.config';
import { MODEL_REGISTRY, roomModelId, type ModelRow } from '../app/shared/config/model-registry';
import type { PlacedItem, RoomLayout } from '../app/shared/lib/home-layout/placement';

/**
 * The fit audit of every furniture model (part of #4859, decorating): each
 * furniture row with a shipped model, stood at rot 0 by the one fit rule
 * (`furniture3dFit`) from its measured box (`FURNITURE_MODEL_BOUNDS`), with
 * no three.js. What it reads per row: the file's pivot against its box, the
 * share of the footprint the stood model fills on each axis, its height
 * against its 2D picture, the leader's sprite and its height band
 * (`furniture3dHeightBand`), and what held it down (the picture's height
 * cap, the table press, its row's `scale` and `heightCells`).
 *
 * `furniture-3d-fit-audit.spec.ts` holds every row to the thresholds
 * (`FURNITURE_3D_FIT_AUDIT`) unless its fit row carries an `exception`, and
 * checks these numbers against the room's own stand (`home3dStandModel`);
 * `pnpm run audit:furniture-fit -- --write` writes them into
 * `docs/implementation/3d-look/furniture-fit.md`. The yard stands a fitted model on
 * the same spot plan, so rot 0 in a room away from its walls is both views.
 */
export const FURNITURE_3D_FIT_AUDIT = {
    /** A floor piece's model fills at least this share of its footprint's long axis. */
    minLongFill: 0.9,
    /** …and this of its short axis, unless its row stands it against the back wall (`anchor: 'back'`) and that axis is its depth. */
    minShortFill: 0.6,
} as const;

/** What a row misses: an axis's fill, or its height band from below or above. */
export type FurnitureFitAuditMiss = 'long-fill' | 'short-fill' | 'height-low' | 'height-high';

export interface FurnitureFitAuditRow {
    readonly furnitureId: string;
    readonly modelId: string;
    readonly layer: FurnitureDef['layer'];
    readonly footprint: { readonly w: number; readonly h: number };
    /** The file's box center off its pivot, file units (y: the box's middle, so its base is `pivot.y - size.y / 2`). */
    readonly pivot: { readonly x: number; readonly y: number; readonly z: number };
    /** The file's box, file units, after its row's `yaw` (x across, z deep, at rot 0). */
    readonly fileSize: { readonly x: number; readonly y: number; readonly z: number };
    /** The fit as `furniture3dFit` returns it. */
    readonly fit: { readonly scale: number; readonly press: number; readonly stretchX: number; readonly stretchZ: number };
    /** The model as it stands, world units. */
    readonly stood: { readonly w: number; readonly d: number; readonly h: number };
    /** The share of the footprint the stood model fills, per axis, and which is the long one. */
    readonly fill: { readonly x: number; readonly z: number; readonly longAxis: 'x' | 'z'; readonly long: number; readonly short: number };
    /** The piece's 2D picture's height, world units (the spot's `maxH`). */
    readonly pictureH: number;
    readonly toPicture: number;
    readonly toLeader: number;
    /** The stood height in table tops (`FURNITURE_3D_HEIGHTS.tableTopCells`): the bands' unit. */
    readonly tops: number;
    readonly band: { readonly band: Furniture3dHeightBandName; readonly min: number; readonly max?: number };
    /**
     * What held the uniform scale under the footprint's fit, each a share
     * (1: nothing): the picture's height cap (`heightAllowance`), the table
     * press's shrink (`furniture3dPress`), its row's `scale`, its row's
     * `heightCells`, and all of them together.
     */
    readonly held: { readonly picture: number; readonly tableShrink: number; readonly rowScale: number; readonly rowHeight: number; readonly total: number };
    readonly misses: readonly FurnitureFitAuditMiss[];
    /** Its row's `exception`, when it has one. */
    readonly exception?: string;
}

export interface FurnitureFitAudit {
    readonly rows: readonly FurnitureFitAuditRow[];
    /** Furniture rows whose shipped model has no measured box in either table. */
    readonly unmeasured: readonly { readonly furnitureId: string; readonly modelId: string }[];
}

/** A room big enough for any footprint, with the piece away from every wall. */
const ROOM: RoomLayout = { id: 'main', w: 14, h: 12, placed: [] };
const AT = { x: 3, y: 3 } as const;

/** The furniture row's model slot as the views ask it (`home3dModelSpot`), or null for none. */
export function furnitureFitModelId(def: FurnitureDef): string | null {
    if (isFlowerRow(def.id) || cropOf(def.id)) return null;
    return flatModelAsk(def) ?? (def.layer === 'object' || def.layer === 'surface' ? roomModelId(def.id) : null);
}

/**
 * A furniture model's measured box: its own (`FURNITURE_MODEL_BOUNDS`), or
 * for a flat row that stands a landscape slot (the weeds' grass clump) the
 * camp's table (`CAMP_MODEL_BOUNDS`).
 */
export function furnitureFitBounds(modelId: string): FurnitureModelBounds | undefined {
    return FURNITURE_MODEL_BOUNDS[modelId] ?? CAMP_MODEL_BOUNDS[modelId];
}

/** The placement the audit stands a row at: rot 0, away from the walls. */
export function furnitureFitPlacement(def: FurnitureDef): PlacedItem {
    return { instanceId: `${def.id}-fit`, furnitureId: def.id, x: AT.x, y: AT.y, rot: 0, layer: def.layer };
}

/** The room the audit stands a row in (`furnitureFitPlacement` places it there). */
export function furnitureFitRoom(def: FurnitureDef): RoomLayout {
    return { ...ROOM, placed: [furnitureFitPlacement(def)] };
}

/**
 * A wall row's model's scale as its spot bounds it (`home3dModelSpot`'s
 * `wall`): uniform, to the
 * footprint's width, the picture's height and the wall's depth cap, whichever
 * binds.
 */
function hangScale(size: { readonly x: number; readonly y: number; readonly z: number }, spot: { readonly w: number; readonly d: number; readonly maxH: number }): number {
    return Math.min(spot.w / size.x, size.y > 0 ? spot.maxH / size.y : Infinity, size.z > 0 ? spot.d / size.z : Infinity);
}

/** One row's audit, or null when it has no shipped, measured model. */
export function furnitureFitAuditRow(def: FurnitureDef, registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): FurnitureFitAuditRow | null {
    const modelId = furnitureFitModelId(def);
    const bounds = modelId ? furnitureFitBounds(modelId) : undefined;
    if (!modelId || !bounds || registry[modelId]?.status !== 'shipped') return null;
    const item = furnitureFitPlacement(def);
    const room = furnitureFitRoom(def);
    const piece = home3dPiece(room, item);
    if (!piece) return null;
    // A wall row's model hangs on the face: its width the footprint's, its
    // depth the wall's cap (`HOME_3D.wallPanel.modelDepth`), scaled whole, never stretched or pressed.
    const hung = piece.kind === 'wall';
    const plan = hung
        ? { w: def.footprint.w * HOME_3D.cellWorld, d: HOME_3D.wallPanel.modelDepth, topH: undefined }
        : furniture3dSpotPlan(room, item, def, false);
    const flat = flatModelAsk(def) !== null;
    const pictureH = (flat && !hung ? furniture3dFlatModelWorld(def) : undefined) ?? piece.h;
    const row: Furniture3dFitRow = furniture3dFitRow(modelId);

    const raw = [0, 1, 2].map(i => bounds.max[i] - bounds.min[i]);
    const yaw = row.yaw ?? 0;
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const fileSize = { x: c * raw[0] + s * raw[2], y: raw[1], z: s * raw[0] + c * raw[2] };
    const spot = { w: plan.w, d: plan.d, maxH: pictureH, ...(plan.topH !== undefined ? { topH: plan.topH } : {}) };
    // A model at its own size (the fence) stands at its registry row's, in the room as in the yard.
    const own = furniture3dOwnSize(modelId, registry);
    const fit = own
        ? { scale: registry[modelId].scale, press: 1, stretchX: 1, stretchZ: 1 }
        : hung
          ? { scale: hangScale(fileSize, spot), press: 1, stretchX: 1, stretchZ: 1 }
          : furniture3dFit(fileSize, spot, row);
    const stood = {
        w: fileSize.x * fit.scale * fit.stretchX,
        d: fileSize.z * fit.scale * fit.stretchZ,
        h: fileSize.y * fit.scale * fit.press,
    };

    // What held the scale under the footprint's own fit, step by step as `furniture3dFit` takes them.
    const fill = FURNITURE_3D_FIT.footprintFill;
    const footprintScale = Math.min((plan.w * fill) / fileSize.x, (plan.d * fill) / fileSize.z);
    const pictureScale = fileSize.y > 0 && pictureH > 0 ? (pictureH * FURNITURE_3D_FIT.heightAllowance) / fileSize.y : Infinity;
    const afterPicture = Math.min(footprintScale, pictureScale);
    const { shrink } = furniture3dPress(fileSize.y * afterPicture, plan.topH);
    const rowScale = row.scale ?? 1;
    const beforeHeight = afterPicture * shrink * rowScale;
    const held = own || hung ? { picture: 1, tableShrink: 1, rowScale: 1, rowHeight: 1, total: fit.scale / footprintScale } : {
        picture: afterPicture / footprintScale,
        tableShrink: shrink,
        rowScale,
        rowHeight: fit.scale / beforeHeight,
        total: fit.scale / footprintScale,
    };

    const fx = stood.w / plan.w;
    const fz = stood.d / plan.d;
    const longAxis: 'x' | 'z' = plan.w > plan.d ? 'x' : plan.d > plan.w ? 'z' : fz > fx ? 'z' : 'x';
    const long = longAxis === 'x' ? fx : fz;
    const short = longAxis === 'x' ? fz : fx;
    const band = furniture3dHeightBand(def);
    const misses: FurnitureFitAuditMiss[] = [];
    if (def.layer !== 'surface') {
        if (long < FURNITURE_3D_FIT_AUDIT.minLongFill) misses.push('long-fill');
        // A hung piece's depth is the wall's cap, not a footprint to fill: only its width is held.
        const backed = (row.anchor === 'back' || hung) && longAxis === 'x';
        if (short < FURNITURE_3D_FIT_AUDIT.minShortFill && !backed) misses.push('short-fill');
    }
    const eps = 1e-9;
    if (stood.h < band.min - eps) misses.push('height-low');
    if (band.max !== undefined && stood.h > band.max + eps) misses.push('height-high');

    const leader = FURNITURE_3D_HEIGHTS.leaderSpriteWorld;
    const top = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;
    return {
        furnitureId: def.id,
        modelId,
        layer: def.layer,
        footprint: { w: def.footprint.w, h: def.footprint.h },
        pivot: { x: (bounds.max[0] + bounds.min[0]) / 2, y: (bounds.max[1] + bounds.min[1]) / 2, z: (bounds.max[2] + bounds.min[2]) / 2 },
        fileSize,
        fit,
        stood,
        fill: { x: fx, z: fz, longAxis, long, short },
        pictureH,
        toPicture: stood.h / pictureH,
        toLeader: stood.h / leader,
        tops: stood.h / top,
        band,
        held,
        misses,
        ...(row.exception !== undefined ? { exception: row.exception } : {}),
    };
}

/** Every furniture row's audit, in `FURNITURE_REGISTRY` order. */
export function furnitureFitAudit(registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): FurnitureFitAudit {
    const rows: FurnitureFitAuditRow[] = [];
    const unmeasured: { furnitureId: string; modelId: string }[] = [];
    for (const def of Object.values(FURNITURE_REGISTRY)) {
        const modelId = furnitureFitModelId(def);
        if (!modelId || registry[modelId]?.status !== 'shipped') continue;
        const row = furnitureFitAuditRow(def, registry);
        if (row) rows.push(row);
        else unmeasured.push({ furnitureId: def.id, modelId });
    }
    return { rows, unmeasured };
}

// ---------------------------------------------------------------------------
// The review file's generated section (`docs/implementation/3d-look/furniture-fit.md`)
// ---------------------------------------------------------------------------

/** The markers around the review file's generated section. */
export const FURNITURE_FIT_REVIEW_BEGIN = '<!-- audit:furniture-fit:begin -->';
export const FURNITURE_FIT_REVIEW_END = '<!-- audit:furniture-fit:end -->';

const n2 = (value: number): string => value.toFixed(2);
const n3 = (value: number): string => value.toFixed(3);

/** What held a row's scale, the factors under 1 only, and its stretch over 1. */
function heldCell(row: FurnitureFitAuditRow): string {
    const parts: string[] = [];
    const under = (value: number): boolean => value < 1 - 5e-4;
    if (under(row.held.picture)) parts.push(`picture ×${n2(row.held.picture)}`);
    if (under(row.fit.press) || under(row.held.tableShrink)) parts.push(`top: press ${n2(row.fit.press)}, ×${n2(row.held.tableShrink)}`);
    if (row.held.rowScale !== 1) parts.push(`row scale ×${n2(row.held.rowScale)}`);
    if (under(row.held.rowHeight)) parts.push(`row height ×${n2(row.held.rowHeight)}`);
    const over = (value: number): boolean => value > 1 + 5e-3;
    if (over(row.fit.stretchX) || over(row.fit.stretchZ)) parts.push(`stretch ${n2(row.fit.stretchX)} / ${n2(row.fit.stretchZ)}`);
    return parts.join('; ') || '—';
}

function pivotCell(row: FurnitureFitAuditRow): string {
    const { x, y, z } = row.pivot;
    return Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 0.0015 ? '0' : `${n3(x)}, ${n3(y)}, ${n3(z)}`;
}

function bandCell(row: FurnitureFitAuditRow): string {
    if (row.band.max === undefined) return row.band.band;
    const top = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;
    return `${row.band.band} ${n2(row.band.min / top)}–${n2(row.band.max / top)}`;
}

/**
 * The generated section: the audit's census, the re-export list its
 * exceptions name, and every row. Deterministic (no date of its own: the
 * boxes' is `FURNITURE_MODEL_BOUNDS_MEASURED`), so the spec can hold the
 * file to it.
 */
export function renderFurnitureFitReview(audit: FurnitureFitAudit, measured: string): string {
    const { rows } = audit;
    const excused = rows.filter(row => row.exception !== undefined);
    const passing = rows.filter(row => row.exception === undefined);
    const byReason = new Map<string, FurnitureFitAuditRow[]>();
    for (const row of excused) byReason.set(row.exception!, [...(byReason.get(row.exception!) ?? []), row]);
    const fixed = rows.filter(row => {
        const fit = furniture3dFitRow(row.modelId);
        return fit.scale !== undefined || fit.heightCells !== undefined || fit.stretch !== undefined || fit.anchor !== undefined;
    });
    // A stretch on both axes alike is a scale in plan; only one axis pulled past the other distorts.
    const lopsided = (row: FurnitureFitAuditRow): number => Math.max(row.fit.stretchX, row.fit.stretchZ) / Math.min(row.fit.stretchX, row.fit.stretchZ);
    const stretched = rows.filter(row => lopsided(row) > 1.5 + 1e-9);
    // One entry a FILE: a stand-in (a cushion on a set's floor cushion) is listed once, at its own row when it has one.
    const ownRow = new Set(rows.filter(row => row.modelId === row.furnitureId).map(row => row.modelId));
    const offPivot = rows.filter(row => pivotCell(row) !== '0' && (row.modelId === row.furnitureId || !ownRow.has(row.modelId)))
        .filter((row, i, all) => all.findIndex(other => other.modelId === row.modelId) === i);
    const lines: string[] = [];
    lines.push(
        `Generated by \`pnpm run audit:furniture-fit -- --write\` from \`FURNITURE_MODEL_BOUNDS\` (measured ${measured}) and the fit rule; do not edit this section by hand. ` +
        `${rows.length} furniture rows stand a shipped, measured model; ${passing.length} meet every threshold and ${excused.length} carry an exception. ` +
        `Thresholds: long-axis fill at least ${FURNITURE_3D_FIT_AUDIT.minLongFill}, short-axis fill at least ${FURNITURE_3D_FIT_AUDIT.minShortFill} ` +
        '(or a back-wall piece whose short axis is its depth), the height inside its band (in table tops, `FURNITURE_3D_HEIGHTS.bands`). ' +
        'A surface piece is held to its band only.',
    );
    if (audit.unmeasured.length) {
        lines.push('', `Not measured: ${audit.unmeasured.map(each => `\`${each.furnitureId}\` (\`${each.modelId}\`)`).join(', ')}.`);
    }
    lines.push('', '### Exceptions, by reason', '', '| reason | rows |', '|---|---|');
    for (const [reason, each] of byReason) lines.push(`| ${reason} | ${each.map(row => `\`${row.furnitureId}\``).join(', ')} |`);
    lines.push('', '### Fixed by data', '', `${fixed.length} rows carry a fit row that moves them (\`scale\`, \`heightCells\`, \`stretch\` or \`anchor\`):`, '');
    lines.push('| furniture | fit row | stands |', '|---|---|---|');
    for (const row of fixed) {
        const fit = furniture3dFitRow(row.modelId);
        const cells = [
            fit.scale !== undefined ? `scale ${fit.scale}` : '',
            fit.heightCells !== undefined ? `heightCells ${fit.heightCells}` : '',
            fit.stretch !== undefined ? `stretch ${fit.stretch}` : '',
            fit.anchor !== undefined ? `anchor ${fit.anchor}` : '',
        ].filter(Boolean).join(', ');
        lines.push(`| \`${row.furnitureId}\` | ${cells} | ${n3(row.stood.w)} × ${n3(row.stood.d)} × ${n3(row.stood.h)} (${n2(row.toLeader)} of the leader) |`);
    }
    lines.push('', '### Re-export list', '');
    const reexport = excused.filter(row => /re-export/.test(row.exception!));
    lines.push(`Exceptions that name a re-export: ${reexport.map(row => `\`${row.furnitureId}\``).join(', ') || 'none'}.`);
    lines.push(`Stretched by data more than 1.5 on one axis over the other, which a re-export would retire: ${stretched.map(row => `\`${row.furnitureId}\` (${n2(lopsided(row))})`).join(', ') || 'none'}.`);
    lines.push(`Files whose box is off their pivot (the fit centers them all the same): ${offPivot.map(row => `\`${row.modelId}\` (${pivotCell(row)})`).join(', ') || 'none'}.`);
    lines.push(
        '', '### Every row', '',
        'At rot 0 in a room, away from its walls (the yard stands a fitted model on the same plan). `pivot`: the file\'s box center off its pivot, file units. ' +
        '`fill`: the stood model over its footprint, x across and z deep. `h/pic`: its height over its 2D picture\'s; `h/L`: over the leader\'s sprite ' +
        '(`FURNITURE_3D_HEIGHTS.leaderSpriteWorld`); `tops`: in table tops. `held by`: what kept it under the footprint\'s own fit, and its stretch. ' +
        'A miss with an exception is in italics.',
        '',
        '| furniture | model | cells | pivot | fill x / z | stood w × d × h | h/pic | h/L | tops | band | held by | misses |',
        '|---|---|---|---|---|---|---|---|---|---|---|---|',
    );
    for (const row of rows) {
        const model = row.modelId === row.furnitureId ? '' : `\`${row.modelId}\``;
        const misses = row.misses.length ? (row.exception ? `*${row.misses.join(', ')}*` : `**${row.misses.join(', ')}**`) : '';
        const fill = row.layer === 'surface' ? `(surface) ${n2(row.fill.x)} / ${n2(row.fill.z)}` : `${n2(row.fill.x)} / ${n2(row.fill.z)}`;
        lines.push(`| \`${row.furnitureId}\` | ${model} | ${row.footprint.w}×${row.footprint.h} | ${pivotCell(row)} | ${fill} | ${n3(row.stood.w)} × ${n3(row.stood.d)} × ${n3(row.stood.h)} | ${n2(row.toPicture)} | ${n2(row.toLeader)} | ${n2(row.tops)} | ${bandCell(row)} | ${heldCell(row)} | ${misses} |`);
    }
    return lines.join('\n');
}

/** `doc` with its generated section replaced by `section`. */
export function spliceFurnitureFitReview(doc: string, section: string): string {
    const begin = doc.indexOf(FURNITURE_FIT_REVIEW_BEGIN);
    const end = doc.indexOf(FURNITURE_FIT_REVIEW_END);
    if (begin < 0 || end < begin) throw new Error(`the review file has no ${FURNITURE_FIT_REVIEW_BEGIN} … ${FURNITURE_FIT_REVIEW_END} section`);
    return `${doc.slice(0, begin + FURNITURE_FIT_REVIEW_BEGIN.length)}\n\n${section}\n\n${doc.slice(end)}`;
}

/** The review file's generated section as it stands, or null when it has none. */
export function furnitureFitReviewSection(doc: string): string | null {
    const begin = doc.indexOf(FURNITURE_FIT_REVIEW_BEGIN);
    const end = doc.indexOf(FURNITURE_FIT_REVIEW_END);
    if (begin < 0 || end < begin) return null;
    return doc.slice(begin + FURNITURE_FIT_REVIEW_BEGIN.length, end).trim();
}
