import type { FurnitureMaterialGrade } from '../../../../shared/config/furniture-material-grades.config';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import {
    MODEL_REGISTRY,
    ROOM_MODEL_FURNITURE,
    type ModelRow,
    type ModelTier,
} from '../../../../shared/config/model-registry';
import { MODEL_TIER_ORDER, type ModelManifest } from '../../../../shared/lib/graphics/model-tiers';
import { MODEL_VIEWER } from '../../config/model-viewer.config';

/**
 * Dev tools → Home and garden → Model viewer (owner ask 2026-11-20): every
 * id in `MODEL_REGISTRY` by name, grouped by kind, and ONE model at a time
 * on a stage. This file is the names half: pure and free of three.js, so
 * the dialog that lists ~330 rows fetches nothing for them. The stage
 * (`model-viewer-stage.ts`, three.js and `PmdModelLibrary`) is a dynamic
 * import the dialog makes when a row is first chosen
 * (`model-viewer-chunk.spec.ts`).
 */

/** The groups the list is split into, in the order the filter shows them. */
export const MODEL_VIEWER_KINDS = [
    'furniture-yard',
    'furniture-room',
    'house',
    'crop',
    'flower',
    'sign',
    'pickup',
    'scenery',
    'lake',
] as const;

export type ModelViewerKind = (typeof MODEL_VIEWER_KINDS)[number];

/** Each kind's words; literal keys, so the i18n spec finds every one. */
export const MODEL_VIEWER_KIND_KEYS: Readonly<Record<ModelViewerKind, string>> = {
    'furniture-yard': 'devTools.modelViewer.kind.furnitureYard',
    'furniture-room': 'devTools.modelViewer.kind.furnitureRoom',
    house: 'devTools.modelViewer.kind.house',
    crop: 'devTools.modelViewer.kind.crop',
    flower: 'devTools.modelViewer.kind.flower',
    sign: 'devTools.modelViewer.kind.sign',
    pickup: 'devTools.modelViewer.kind.pickup',
    scenery: 'devTools.modelViewer.kind.scenery',
    lake: 'devTools.modelViewer.kind.lake',
};

/** One row of the list: a registry id, its kind, its row, and its furniture row when it is one. */
export interface ModelViewerEntry {
    readonly id: string;
    readonly kind: ModelViewerKind;
    readonly row: ModelRow;
    /** The furniture row of the same id (a yard or room piece), or null. */
    readonly furniture: FurnitureDef | null;
}

/** The camp's own set dressing before it had a family prefix (`forest-tree`, `camp-fire`). */
const LEGACY_SCENERY: ReadonlySet<string> = new Set(['forest-tree', 'forest-stump', 'forest-rock', 'camp-fire']);

/** A furniture row that is a sign or a board: lettering a model has to keep readable. */
function isSign(id: string): boolean {
    return id === 'sign' || id.startsWith('sign_') || id.endsWith('_board');
}

/**
 * Which group an id goes in. The family prefixes the registry's own helpers
 * build (`houseModelId`, `flowerModelId`, `cropModelId`, `pickupModelId`,
 * `sceneryModelId`) first, then a furniture row by where its model stands.
 */
export function modelViewerKind(id: string, furniture: Readonly<Record<string, FurnitureDef>> = FURNITURE_REGISTRY): ModelViewerKind {
    if (id.startsWith('house_')) return 'house';
    if (id.startsWith('flower_')) return 'flower';
    if (id.startsWith('crop_')) return 'crop';
    if (id.startsWith('pickup_')) return 'pickup';
    // Whiscash Pond's own (`LAKE_MODEL_IDS`), sized in lake units, not the camp's.
    if (id.startsWith('lake_')) return 'lake';
    if (id.startsWith('scenery_') || LEGACY_SCENERY.has(id)) return 'scenery';
    if (Object.prototype.hasOwnProperty.call(furniture, id)) {
        if (isSign(id)) return 'sign';
        return ROOM_MODEL_FURNITURE.includes(id) ? 'furniture-room' : 'furniture-yard';
    }
    return 'scenery';
}

/**
 * Every registry id, once, in kind order and the registry's own order
 * within a kind. Reads two tables and makes no request: this is what the
 * dialog renders on open.
 */
export function modelViewerEntries(
    registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
    furniture: Readonly<Record<string, FurnitureDef>> = FURNITURE_REGISTRY,
): ModelViewerEntry[] {
    const entries = Object.entries(registry).map(([id, row]): ModelViewerEntry => ({
        id,
        kind: modelViewerKind(id, furniture),
        row,
        furniture: Object.prototype.hasOwnProperty.call(furniture, id) ? furniture[id] : null,
    }));
    return MODEL_VIEWER_KINDS.flatMap(kind => entries.filter(entry => entry.kind === kind));
}

/**
 * The rows a filter leaves: one kind (or all of them) and every word of
 * `query` somewhere in the id or the name (`name`, the row's display name),
 * case folded. An empty query keeps every row of the kind.
 */
export function filterModelViewerEntries(
    entries: readonly ModelViewerEntry[],
    kind: ModelViewerKind | 'all',
    query: string,
    name: (entry: ModelViewerEntry) => string = entry => entry.furniture?.label ?? '',
): ModelViewerEntry[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter(entry => {
        if (kind !== 'all' && entry.kind !== kind) return false;
        if (!words.length) return true;
        const text = `${entry.id} ${name(entry)}`.toLowerCase();
        return words.every(word => text.includes(word));
    });
}

/** The registry row's numbers as the viewer states them: the size, the base it was measured with, the lift. */
export function modelRowNumbers(row: ModelRow): { readonly size: number; readonly base: number; readonly lift: number } {
    // `shipped(id, size, base)` stores `scale = size`, `yOffset = base × size`.
    const base = row.scale > 0 ? Math.round((row.yOffset / row.scale) * 1000) / 1000 : 0;
    return { size: row.scale, base, lift: row.yOffset };
}

/** A tier's file size from the manifest, or null where it does not list one (or the row is untiered). */
export function manifestTierBytes(manifest: ModelManifest | null, id: string, tier: ModelTier): number | null {
    return manifest?.models[id]?.[tier] ?? null;
}

/**
 * What a tier button says of one tiered model's file. The manifest's size
 * when it lists the model; else what a HEAD of the file answered (a stale
 * manifest at the CDN edge lists nothing for a model uploaded after it was
 * cached, 2026-11-20): `bytes` from Content-Length (null when the answer
 * gave none), `missing` on a non-2xx, `unchecked` on a network error or a
 * HEAD that ran past its bound, `checking` until it answers.
 */
export type ModelTierProbe =
    | { readonly kind: 'checking' }
    | { readonly kind: 'present'; readonly bytes: number | null }
    | { readonly kind: 'missing' }
    | { readonly kind: 'unchecked' };

/**
 * HEAD one file under `limitMs`, for its size. Never a GET: the viewer
 * downloads only the tier on the stage. A timeout is handed to `onTimeout`
 * (the connection banner's), never counted as a miss.
 */
export async function probeModelFile(
    url: string,
    limitMs: number,
    fetcher: typeof fetch,
    onTimeout?: (elapsedMs: number) => void,
): Promise<Exclude<ModelTierProbe, { kind: 'checking' }>> {
    const controller = new AbortController();
    const startedAt = performance.now();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, limitMs);
    try {
        const response = await fetcher(url, { method: 'HEAD', signal: controller.signal });
        if (!response.ok) return { kind: 'missing' };
        const length = Number(response.headers.get('content-length') ?? NaN);
        return { kind: 'present', bytes: Number.isInteger(length) && length > 0 ? length : null };
    } catch {
        if (timedOut) onTimeout?.(performance.now() - startedAt);
        return { kind: 'unchecked' };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Should the viewer HEAD a model's tier files? Only for a tiered, shipped
 * row the manifest does not list (or with no manifest at all): a listed
 * model's sizes are the manifest's, and an untiered or placeholder row has
 * no tier files to ask for.
 */
export function needsTierProbe(manifest: ModelManifest | null, id: string, row: ModelRow): boolean {
    return !!row.tiered && row.status === 'shipped' && !manifest?.models[id];
}

/** Every tier, in `MODEL_TIER_ORDER`, as `checking`: what the buttons say while the HEADs are out. */
export function checkingTierProbes(): Record<ModelTier, ModelTierProbe> {
    return Object.fromEntries(MODEL_TIER_ORDER.map(tier => [tier, { kind: 'checking' }])) as Record<ModelTier, ModelTierProbe>;
}

/** Bytes as a short reading: `812 B`, `14.2 KB`, `1.48 MB`. */
export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** What the model viewer may open on: one registry id, chosen at once (the Furniture in 3D panel's "View model"). */
export interface ModelViewerDialogData {
    readonly id?: string;
}

// ─── framing ───

/**
 * One shown model as the camera must keep it in frame: its turntable's
 * axis on the x axis (every turntable stands on z = 0), the farthest its
 * box reaches from that axis on the ground, and its height span. A turn
 * sweeps the box round the axis, so this cylinder holds it at every turn.
 */
export interface ModelViewerFootprint {
    readonly x: number;
    readonly reach: number;
    readonly minY: number;
    readonly maxY: number;
}

/** Where the camera looks and how far back it stands to hold every footprint in frame. */
export interface ModelViewerFrame {
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    /** The radius of the sphere that holds every footprint, world units. */
    readonly radius: number;
    /** The distance from `target` at which that sphere, times `margin`, fits the narrower field of view. */
    readonly distance: number;
}

/**
 * Frame the shown models, any size from a pickup to a house (model viewer,
 * 2026-11-20: the first view cut the dome's roof off). The footprints'
 * cylinders go in one sphere round their middle, and the camera stands
 * where that sphere fits the narrower of the two fields of view, from any
 * direction: the fixed pitch, any turn of the turntable, any aspect.
 * `fovDeg` is the camera's vertical field of view.
 */
export function modelViewerFrame(
    footprints: readonly ModelViewerFootprint[],
    fovDeg: number,
    aspect: number,
    margin: number = MODEL_VIEWER.fitMargin,
): ModelViewerFrame {
    if (!footprints.length) {
        const radius = MODEL_VIEWER.cellWorld / 2;
        return { target: { x: 0, y: radius, z: 0 }, radius, distance: fitDistance(radius, fovDeg, aspect, margin) };
    }
    const left = Math.min(...footprints.map(f => f.x - f.reach));
    const right = Math.max(...footprints.map(f => f.x + f.reach));
    const bottom = Math.min(...footprints.map(f => f.minY));
    const top = Math.max(...footprints.map(f => f.maxY));
    const x = (left + right) / 2;
    const y = (bottom + top) / 2;
    const half = (top - bottom) / 2;
    const reach = Math.max(...footprints.map(f => Math.abs(f.x - x) + f.reach));
    const radius = Math.max(Math.hypot(reach, half), MODEL_VIEWER.minFitRadius);
    return { target: { x, y, z: 0 }, radius, distance: fitDistance(radius, fovDeg, aspect, margin) };
}

/** How far a sphere of `radius` stands to fill the narrower half-angle of the view, `margin` times over. */
function fitDistance(radius: number, fovDeg: number, aspect: number, margin: number): number {
    const halfV = (fovDeg * Math.PI) / 360;
    const halfH = Math.atan(Math.tan(halfV) * (aspect > 0 && Number.isFinite(aspect) ? aspect : 1));
    return (radius * margin) / Math.sin(Math.min(halfV, halfH));
}

// ─── the stage's contract, three-free so the dialog can type it ───

/** The light the stage is lit by: the camp look's three rows (`CAMP_3D.look.times`). */
export type ModelViewerTime = 'day' | 'golden' | 'night';

export const MODEL_VIEWER_TIMES: readonly ModelViewerTime[] = ['day', 'golden', 'night'];

/** What the stage is asked to show. */
export interface ModelViewerRequest {
    readonly id: string;
    readonly tier: ModelTier;
    /**
     * A furniture id's "as placed" pair: the yard copy at its registry size
     * beside the room's fit to its footprint (`home3dStandModel`). False,
     * the one model at its registry size.
     */
    readonly placed: boolean;
}

/** What one shown model measures. */
export interface ModelViewerFacts {
    /** The file that loaded (the tier asked for, or one below it). */
    readonly url: string;
    /** That file's tier; null for an untiered row. */
    readonly tier: ModelTier | null;
    /** Its size from the manifest, or null where the manifest did not say. */
    readonly bytes: number | null;
    readonly triangles: number;
    readonly meshes: number;
    /** Each texture's size, px, once per texture. */
    readonly textures: readonly { readonly width: number; readonly height: number }[];
    /** The model's box at its registry scale, world units (a yard cell is 0.5). */
    readonly size: { readonly x: number; readonly y: number; readonly z: number };
    /**
     * The room's fit of it (`home3dStandModel`): its box, world units, and
     * the footprint and picture height it was fitted to. Null when the
     * request was not "as placed", or the id stands in no room.
     */
    readonly room: {
        readonly size: { readonly x: number; readonly y: number; readonly z: number };
        readonly footprint: { readonly w: number; readonly d: number };
        readonly pictureHeight: number;
    } | null;
}

export type ModelViewerShown =
    /** It loaded and stands on the stage. */
    | { readonly kind: 'loaded'; readonly facts: ModelViewerFacts }
    /** The registry row is a placeholder: there is no file, and nothing was asked. */
    | { readonly kind: 'placeholder' }
    /**
     * No file loaded: each URL tried answered a miss (HEAD or GET not 2xx,
     * a network error, or a file that would not parse). An empty list is a
     * manifest that lists no file at this tier or below.
     */
    | { readonly kind: 'missing'; readonly urls: readonly string[] }
    /** A request ran past its bound (`BALANCE.modelHeadTimeoutMs` / `modelFileTimeoutMs`). */
    | { readonly kind: 'timeout'; readonly url: string }
    /** A later request, or the stage's disposal, overtook this one. */
    | { readonly kind: 'stale' };

/** What the dialog hands the stage. Spec seams (a headless renderer, a fake CDN) are the stage file's own. */
export interface ModelViewerStageDeps {
    readonly canvas: HTMLCanvasElement;
    readonly resolveUrl: (relative: string) => string;
    /** The CDN's tier manifest (`ModelPrefetchService.manifest`). */
    readonly manifest: () => Promise<ModelManifest | null>;
    /** The registry the library reads; absent, `MODEL_REGISTRY`. */
    readonly registry?: Readonly<Record<string, ModelRow>>;
    /**
     * The color grades the library applies (`PmdModelLibrary`'s `grades`);
     * absent, the shipped table. The material audit's "before" capture
     * passes none.
     */
    readonly grades?: Readonly<Record<string, FurnitureMaterialGrade>>;
    readonly reducedMotion: boolean;
    readonly onTimeout?: (url: string, elapsedMs: number) => void;
    /** A frame threw; the loop has stopped. */
    readonly onFrameError: (error: unknown) => void;
    readonly onContextLost: () => void;
}

/** The stage the dialog drives. */
export interface ModelViewerStage {
    /** Show one model, disposing whatever stood before once it lands. */
    show(request: ModelViewerRequest): Promise<ModelViewerShown>;
    setTime(time: ModelViewerTime): void;
    /** An eighth of a turn of the turntable, `-1` left or `+1` right; it goes all the way round. */
    turn(direction: -1 | 1): void;
    /** One zoom press, `-1` in or `+1` out. */
    zoom(direction: -1 | 1): void;
    /** Wheel pixels, down = out. */
    wheel(deltaPx: number): void;
    /** Front on, at the fitted distance: the whole model in frame, as on load. */
    reset(): void;
    /** Device px and the ratio they were read at. */
    resize(width: number, height: number, dpr: number): void;
    dispose(): void;
}

export type ModelViewerStageFactory = (deps: ModelViewerStageDeps) => ModelViewerStage;
