import { CAMP_MODEL_BOUNDS } from '../app/features/home/config/camp-model-bounds.generated';
import { CAMP_SCENERY, SCENERY_FOOTPRINT } from '../app/features/home/config/camp-scenery.config';
import { PLOT_SIGN_ART } from '../app/features/home/config/friend-plots';
import { FURNITURE_MODEL_BOUNDS, type FurnitureModelBounds } from '../app/features/home/config/furniture-model-bounds.generated';
import { furniture3dFitRow } from '../app/features/home/config/furniture-3d-fit.config';
import { FURNITURE_3D_HEIGHTS, furniture3dHeightBand } from '../app/features/home/config/furniture-3d-heights.config';
import {
    FURNITURE_TENT_ID,
    LEADER_WORLD,
    MODEL_SCALE_CLASSES,
    MODEL_SCALE_EXCEPTIONS,
    MODEL_SCALE_FURNITURE_CLASS,
    MODEL_SCALE_SCENERY_CLASS,
    modelScaleBandWorld,
    type ModelScaleClass,
} from '../app/features/home/config/model-scale.config';
import { CAMP_3D_LOT_SIGN_MODEL, WARES_STALL_MODEL } from '../app/features/home/lib/camp-model-ids';
import { sceneryPanels } from '../app/features/home/view-3d/camp/camp-3d-scenery';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../app/shared/config/furniture-registry';
import { HOME_3D } from '../app/shared/config/home-3d.config';
import { hasYardModel, MODEL_REGISTRY, sceneryModelId, type ModelRow } from '../app/shared/config/model-registry';
import { furnitureFitAudit, type FurnitureFitAuditRow } from './furniture-3d-fit-audit';

/**
 * The scale audit of every 3D model the camp and the room draw (part of
 * #4859; the standard is `docs/design/80-3d-scale-standard.md`, its numbers
 * `model-scale.config.ts`). With no three.js, each model's drawn height and
 * footprint in each view it stands in, from its measured box
 * (`FURNITURE_MODEL_BOUNDS`, `CAMP_MODEL_BOUNDS`) and the view's own stand:
 *
 * - a furniture model, by the one fit rule (`furnitureFitAudit`, rot 0),
 *   which the room and the yard share; the yard's copy is the same row, so
 *   `model-scale.spec.ts` stands both views' real models side by side to
 *   prove it;
 * - a landscape piece, each authored one (`CAMP_SCENERY`), at its slot's
 *   size times its own (`sceneryPanels`: a run's panel at its class's
 *   height);
 * - a structure (`house_<id>`), the signposts, Sudowoodo's stand, the
 *   pickups and the flower and crop stages at their row's size, the signs
 *   at their card's height.
 *
 * `model-scale.spec.ts` fails a row outside its class's band without an
 * entry in `MODEL_SCALE_EXCEPTIONS`, and an exception on a row inside it;
 * `pnpm run audit:model-scale -- --write` writes the review
 * (`docs/implementation/3d-look/model-scale.md`) and the sheet's input.
 */

/** Which view a row's numbers are drawn in. */
export type ModelScaleView = 'room' | 'yard' | 'camp';

/** What kind of thing a row is, for the review's grouping. */
export type ModelScaleFamily = 'furniture' | 'scenery' | 'structure' | 'sign' | 'stall' | 'pickup' | 'garden';

export interface ModelScaleRow {
    /** Unique: the furniture id, `scenery:<camp>/<piece>`, or the model id. */
    readonly key: string;
    readonly modelId: string;
    readonly family: ModelScaleFamily;
    /** Where it stands: a furniture model in the room, the yard or both; the rest in the camp. */
    readonly views: readonly ModelScaleView[];
    readonly cls: ModelScaleClass;
    /** The band it is held to, world units: its class's, or a furniture piece's own fit band (its top caps a table). */
    readonly band: { readonly target: number; readonly min: number; readonly max: number };
    /** As it stands, world units: across (x), deep (z) and high, from the ground to its top. */
    readonly drawn: { readonly w: number; readonly d: number; readonly h: number };
    /** Its drawn height over the leader's (`LEADER_WORLD`). */
    readonly toLeader: number;
    /** Its drawn height over its class's target. */
    readonly toTarget: number;
    /** `low` under its band, `high` over it; empty inside. */
    readonly misses: readonly ('low' | 'high')[];
    /** Its `MODEL_SCALE_EXCEPTIONS` reason, when it has one. */
    readonly exception?: string;
    /**
     * How the sheet stands the file: turned by `yaw` (its fit row's), then
     * scaled on each WORLD axis by these, which makes it `drawn`.
     */
    readonly sheet: { readonly sx: number; readonly sy: number; readonly sz: number; readonly yaw: number };
}

export interface ModelScaleAudit {
    readonly rows: readonly ModelScaleRow[];
    /** Shipped camp or room models with no measured box (a missing table row). */
    readonly unmeasured: readonly string[];
}

const EPS = 1e-9;

function sizeOf(bounds: FurnitureModelBounds): { x: number; y: number; z: number } {
    return { x: bounds.max[0] - bounds.min[0], y: bounds.max[1] - bounds.min[1], z: bounds.max[2] - bounds.min[2] };
}

function missesOf(h: number, band: { readonly min: number; readonly max: number }): ('low' | 'high')[] {
    const out: ('low' | 'high')[] = [];
    if (h < band.min - EPS) out.push('low');
    if (h > band.max + EPS) out.push('high');
    return out;
}

function row(
    fields: Omit<ModelScaleRow, 'toLeader' | 'toTarget' | 'misses' | 'exception'>,
): ModelScaleRow {
    const exception = MODEL_SCALE_EXCEPTIONS[fields.key];
    return {
        ...fields,
        toLeader: fields.drawn.h / LEADER_WORLD,
        toTarget: fields.band.target > 0 ? fields.drawn.h / fields.band.target : 0,
        misses: missesOf(fields.drawn.h, fields.band),
        ...(exception !== undefined ? { exception } : {}),
    };
}

/**
 * A furniture model's class: its own (`MODEL_SCALE_FURNITURE_CLASS`, a
 * starter's tent), else its fit band's (`furniture3dHeightBand`): a `top`
 * is a `table`, or a `counter` when its top stands over a table's.
 */
export function furnitureScaleClass(def: FurnitureDef, modelId: string): ModelScaleClass {
    const own = MODEL_SCALE_FURNITURE_CLASS[modelId];
    if (own) return own;
    if (FURNITURE_TENT_ID.test(modelId)) return 'tent';
    const band = furniture3dHeightBand(def);
    switch (band.band) {
        case 'top': return (band.max ?? 0) > FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld + EPS ? 'counter' : 'table';
        case 'picture': return 'large';
        default: return band.band;
    }
}

/**
 * A furniture model's band, world units: its class's when the class is its
 * own; its fit band's when the class comes from that band (a table's own top
 * caps it), so the scale audit and the fit audit can never disagree on a
 * piece.
 */
export function furnitureScaleBand(def: FurnitureDef, modelId: string): { readonly target: number; readonly min: number; readonly max: number } {
    const cls = furnitureScaleClass(def, modelId);
    const world = modelScaleBandWorld(cls);
    if (MODEL_SCALE_FURNITURE_CLASS[modelId] || FURNITURE_TENT_ID.test(modelId) || cls === 'large') return world;
    const band = furniture3dHeightBand(def);
    return { target: Math.min(world.target, band.max ?? world.target), min: band.min, max: band.max ?? world.max };
}

function furnitureRows(fit: readonly FurnitureFitAuditRow[]): ModelScaleRow[] {
    return fit.map(each => {
        const def = FURNITURE_REGISTRY[each.furnitureId];
        const views: ModelScaleView[] = [];
        if (!def.yardOnly) views.push('room');
        if (hasYardModel(def) || (def.layer === 'surface' && def.outdoors === true)) views.push('yard');
        return row({
            key: each.furnitureId,
            modelId: each.modelId,
            family: 'furniture',
            views,
            cls: furnitureScaleClass(def, each.modelId),
            band: furnitureScaleBand(def, each.modelId),
            drawn: { w: each.stood.w, d: each.stood.d, h: each.stood.h },
            sheet: {
                sx: each.stood.w / each.fileSize.x,
                sy: each.stood.h / each.fileSize.y,
                sz: each.stood.d / each.fileSize.z,
                yaw: furnitureYaw(each.modelId),
            },
        });
    });
}

function furnitureYaw(modelId: string): number {
    // The fit row's yaw (a Tripo room piece faces +x): the sheet turns it as the views do.
    return furniture3dFitRow(modelId).yaw ?? 0;
}

function sceneryRows(): ModelScaleRow[] {
    const out: ModelScaleRow[] = [];
    for (const [camp, pieces] of Object.entries(CAMP_SCENERY)) {
        for (const piece of pieces ?? []) {
            const modelId = sceneryModelId(piece.kind);
            const reg = MODEL_REGISTRY[modelId];
            const bounds = CAMP_MODEL_BOUNDS[modelId];
            if (!bounds || reg.status !== 'shipped') continue;
            const file = sizeOf(bounds);
            const panels = sceneryPanels(piece);
            const first = panels[0];
            const along = (first.axes?.x ?? first.scale) * panels.length;
            const foot = SCENERY_FOOTPRINT[piece.kind];
            const cls = MODEL_SCALE_SCENERY_CLASS[piece.kind];
            out.push(row({
                key: `scenery:${camp}/${piece.id}`,
                modelId,
                family: 'scenery',
                views: ['camp'],
                cls,
                band: modelScaleBandWorld(cls),
                drawn: {
                    w: 2 * foot.hx * reg.scale * along,
                    d: 2 * foot.hz * reg.scale * first.scale,
                    h: file.y * reg.scale * first.scale,
                },
                // One panel on the sheet: a run is that panel laid end to end.
                sheet: { sx: reg.scale * (first.axes?.x ?? first.scale), sy: reg.scale * first.scale, sz: reg.scale * first.scale, yaw: 0 },
            }));
        }
    }
    return out;
}

/** A camp row stood at its registry size, ground to top. */
function ownSizeRow(key: string, modelId: string, family: ModelScaleFamily, cls: ModelScaleClass): ModelScaleRow | null {
    const reg = (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[modelId];
    const bounds = CAMP_MODEL_BOUNDS[modelId] ?? FURNITURE_MODEL_BOUNDS[modelId];
    if (!reg || reg.status !== 'shipped' || !bounds) return null;
    const file = sizeOf(bounds);
    return row({
        key,
        modelId,
        family,
        views: ['camp'],
        cls,
        band: modelScaleBandWorld(cls),
        drawn: { w: file.x * reg.scale, d: file.z * reg.scale, h: file.y * reg.scale },
        sheet: { sx: reg.scale, sy: reg.scale, sz: reg.scale, yaw: 0 },
    });
}

function campRows(): ModelScaleRow[] {
    const out: (ModelScaleRow | null)[] = [];
    const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
    for (const id of Object.keys(registry)) {
        // A furniture model (the Little House, `house_normal`) is a furniture row, stood by the fit.
        if (id in FURNITURE_MODEL_BOUNDS) continue;
        if (id.startsWith('house_')) out.push(ownSizeRow(id, id, 'structure', id.startsWith('house_tent') ? 'tent' : 'structure'));
        else if (id.startsWith('pickup_')) out.push(ownSizeRow(id, id, 'pickup', 'pickup'));
        else if (id.startsWith('flower_') || id.startsWith('crop_')) out.push(ownSizeRow(id, id, 'garden', 'flower'));
    }
    out.push(ownSizeRow(WARES_STALL_MODEL, WARES_STALL_MODEL, 'stall', 'stall'));
    // Every signpost on the camp: the crossroads model scaled whole to its card's height (`camp3dStandLotSignModel`).
    const bounds = FURNITURE_MODEL_BOUNDS[CAMP_3D_LOT_SIGN_MODEL];
    if (bounds) {
        const file = sizeOf(bounds);
        const h = PLOT_SIGN_ART.feetRow * HOME_3D.worldPerTexel;
        const k = h / file.y;
        out.push(row({
            key: 'camp-signpost',
            modelId: CAMP_3D_LOT_SIGN_MODEL,
            family: 'sign',
            views: ['camp'],
            cls: 'sign',
            band: modelScaleBandWorld('sign'),
            drawn: { w: file.x * k, d: file.z * k, h },
            sheet: { sx: k, sy: k, sz: k, yaw: 0 },
        }));
    }
    return out.filter((each): each is ModelScaleRow => each !== null);
}

/** The model ids every row covers, and the shipped camp and room ids with no box. */
function unmeasuredIds(rows: readonly ModelScaleRow[]): string[] {
    const covered = new Set(rows.map(each => each.modelId));
    const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
    return Object.keys(registry).filter(id =>
        registry[id].status === 'shipped' && !id.startsWith('lake_') && !covered.has(id)
        && !(id in FURNITURE_MODEL_BOUNDS) && !(id in CAMP_MODEL_BOUNDS));
}

/**
 * Every camp and room model's scale row: the furniture (room and yard),
 * the landscape by authored piece, the structures, the signposts, the
 * stall, the pickups and the garden. Outliers first
 * (`modelScaleOutlierOrder`).
 */
export function modelScaleAudit(): ModelScaleAudit {
    const rows = [...furnitureRows(furnitureFitAudit().rows), ...sceneryRows(), ...campRows()];
    return { rows: [...rows].sort(modelScaleOutlierOrder), unmeasured: unmeasuredIds(rows) };
}

/**
 * How far a row is from its class, as the review sorts it: a miss first
 * (unexcused before excused), then by how far its height is off its
 * target, either way (log ratio), then by key.
 */
export function modelScaleOutlierOrder(a: ModelScaleRow, b: ModelScaleRow): number {
    const rank = (r: ModelScaleRow): number => (r.misses.length === 0 ? 2 : r.exception ? 1 : 0);
    const off = (r: ModelScaleRow): number => (r.toTarget > 0 ? Math.abs(Math.log(r.toTarget)) : 0);
    return rank(a) - rank(b) || off(b) - off(a) || a.key.localeCompare(b.key);
}

// ---------------------------------------------------------------------------
// The review file's generated section (`docs/implementation/3d-look/model-scale.md`)
// ---------------------------------------------------------------------------

export const MODEL_SCALE_REVIEW_BEGIN = '<!-- audit:model-scale:begin -->';
export const MODEL_SCALE_REVIEW_END = '<!-- audit:model-scale:end -->';

const n2 = (value: number): string => value.toFixed(2);
const n3 = (value: number): string => value.toFixed(3);
const inL = (world: number): string => n2(world / LEADER_WORLD);

/**
 * The generated section: the census, the classes and their bands, the
 * exceptions, and every row, outliers first. Deterministic, so the spec can
 * hold the file to it.
 */
export function renderModelScaleReview(audit: ModelScaleAudit, measured: { readonly furniture: string; readonly camp: string }): string {
    const { rows } = audit;
    const missing = rows.filter(each => each.misses.length && !each.exception);
    const excused = rows.filter(each => each.exception !== undefined);
    const lines: string[] = [];
    lines.push(
        `Generated by \`pnpm run audit:model-scale -- --write\` from \`FURNITURE_MODEL_BOUNDS\` (measured ${measured.furniture}), ` +
        `\`CAMP_MODEL_BOUNDS\` (measured ${measured.camp}) and each view's stand; do not edit this section by hand. ` +
        `${rows.length} rows: ${rows.length - excused.length - missing.length} inside their class's band, ${excused.length} excused, ${missing.length} out of band without an exception. ` +
        `The leader is ${n3(LEADER_WORLD)} world units (1 L); heights below are in L unless they say world.`,
    );
    if (audit.unmeasured.length) lines.push('', `Shipped models with no measured box: ${audit.unmeasured.map(id => `\`${id}\``).join(', ')}.`);
    lines.push('', '### Classes', '', '| class | target | band | rows | what |', '|---|---|---|---|---|');
    for (const [cls, def] of Object.entries(MODEL_SCALE_CLASSES) as [ModelScaleClass, (typeof MODEL_SCALE_CLASSES)[ModelScaleClass]][]) {
        const count = rows.filter(each => each.cls === cls).length;
        lines.push(`| \`${cls}\` | ${n2(def.target)} | ${n2(def.min)}–${n2(def.max)} | ${count} | ${def.what} |`);
    }
    lines.push('', '### Exceptions', '');
    if (!excused.length) lines.push('None.');
    else {
        lines.push('| row | class | h (L) | reason |', '|---|---|---|---|');
        for (const each of excused) lines.push(`| \`${each.key}\` | \`${each.cls}\` | ${inL(each.drawn.h)} | ${each.exception} |`);
    }
    lines.push(
        '', '### Every row, outliers first', '',
        '`views`: where it stands (`room`, `yard`, `camp`). `drawn`: across × deep × high in world units, as the view stands it. ' +
        '`h/L`: over the leader; `h/target`: over its class\'s target; `band`: in L. A miss with an exception is in italics.',
        '',
        '| row | model | views | class | drawn w × d × h | h/L | h/target | band (L) | misses |',
        '|---|---|---|---|---|---|---|---|---|',
    );
    for (const each of rows) {
        const model = each.modelId === each.key ? '' : `\`${each.modelId}\``;
        const misses = each.misses.length ? (each.exception ? `*${each.misses.join(', ')}*` : `**${each.misses.join(', ')}**`) : '';
        lines.push(`| \`${each.key}\` | ${model} | ${each.views.join(', ')} | \`${each.cls}\` | ${n3(each.drawn.w)} × ${n3(each.drawn.d)} × ${n3(each.drawn.h)} | ${n2(each.toLeader)} | ${n2(each.toTarget)} | ${inL(each.band.min)}–${inL(each.band.max)} | ${misses} |`);
    }
    return lines.join('\n');
}

/** `doc` with its generated section replaced by `section`. */
export function spliceModelScaleReview(doc: string, section: string): string {
    const begin = doc.indexOf(MODEL_SCALE_REVIEW_BEGIN);
    const end = doc.indexOf(MODEL_SCALE_REVIEW_END);
    if (begin < 0 || end < begin) throw new Error(`the review file has no ${MODEL_SCALE_REVIEW_BEGIN} … ${MODEL_SCALE_REVIEW_END} section`);
    return `${doc.slice(0, begin + MODEL_SCALE_REVIEW_BEGIN.length)}\n\n${section}\n\n${doc.slice(end)}`;
}

/** The review file's generated section as it stands, or null when it has none. */
export function modelScaleReviewSection(doc: string): string | null {
    const begin = doc.indexOf(MODEL_SCALE_REVIEW_BEGIN);
    const end = doc.indexOf(MODEL_SCALE_REVIEW_END);
    if (begin < 0 || end < begin) return null;
    return doc.slice(begin + MODEL_SCALE_REVIEW_BEGIN.length, end).trim();
}
