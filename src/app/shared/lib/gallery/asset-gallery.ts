import { BEAM_LAYERS, beamLayerPresent } from '../../../features/dungeon/lib/sheets/sheet-manifest';
import type { BeamEntry, SheetCategory } from '../../../features/dungeon/lib/sheets/sheet-manifest';

/**
 * The hub asset gallery's data layer (design doc 30 §4, ticket A4).
 *
 * Everything here is pure: rows are built from whatever a manifest happens to
 * say, and the owner's verdict on a key is a string in localStorage. Neither
 * half touches Angular or Phaser, which is the point — the gallery's list is
 * the one part of it that can be asserted without a canvas, and the verdicts
 * are the part an LLM pass downstream actually consumes.
 *
 * **No frame counts, sizes or rates are written down here.** They all come
 * off the manifests at runtime (doc 30 §3: the dump carries no timing, and
 * the geometry lives on the CDN). A number typed into this file would be a
 * claim about art nobody re-checks — the mistake `animated-objects.config`'s
 * spec exists to catch — so the gallery only ever *formats* what it was told.
 */

/**
 * The gallery's tabs, in the order the panel shows them.
 *
 * `placeholders` is the odd one and comes last (doc 31 §7, ticket W4): every
 * other tab lists art that EXISTS and is here to be judged, and that one
 * lists the art that does not — the furniture rows still drawing a primitive
 * and the `objects/` keys the app names that the manifest lacks. It is in
 * this panel rather than a report of its own because "what is missing" is the
 * same question as "what did I just look at", asked from the other side, and
 * the verdict marks are already here.
 */
export const GALLERY_KINDS = [
    'particles',
    'items',
    'objects',
    'icons',
    'beams',
    'bg',
    'placeholders',
] as const;
export type GalleryKind = (typeof GALLERY_KINDS)[number];

/**
 * The `SheetLoaderService` category a kind reads, for the three kinds that
 * are plain flat sheets. `beams` is a sheet category too but its manifest is
 * shaped differently (layers, not sheets), and `particles`/`items` come from
 * registries that predate `sheet/` entirely — all three are built by their
 * own function below.
 */
export const GALLERY_SHEET_CATEGORY: Partial<Record<GalleryKind, SheetCategory>> = {
    icons: 'icon',
    objects: 'objects',
    bg: 'bg',
};

/** One row of a gallery tab. */
export interface GalleryRow {
    kind: GalleryKind;
    /** What `play(kind, key)` takes — a manifest key, or an item texture. */
    key: string;
    /** Display name; the key itself when the manifest has nothing better. */
    label: string;
    /** One-line frame geometry, e.g. `32×32 · 10f · 1 row`. */
    geometry: string;
    frames: number;
    rows: number;
    frameWidth: number;
    frameHeight: number;
    /** More than one frame to watch — the tabs sort these first. */
    animated: boolean;
    /** Per-kind detail: an item's category, a beam's layer split. */
    note: string;
}

/** The shape every flat manifest entry shares (`SheetEntry`, `ParticleSheet`). */
export interface GallerySheetLike {
    key: string;
    name?: string;
    rows: number;
    frames_per_row: number;
    frame_width: number;
    frame_height: number;
    row_directions?: string[];
}

/** What the items tab needs off `ITEM_REGISTRY` — nothing more. */
export interface GalleryItemLike {
    id: string;
    name: string;
    category: string;
    texture: string;
}

/**
 * `32×32 · 10f · 4 rows`. Square frames are still written out in full: a
 * `32²` shorthand reads well until the one sheet that is 32×48 goes unnoticed
 * next to it, and this list exists to make exactly that visible.
 */
export function formatGeometry(
    frameWidth: number,
    frameHeight: number,
    frames: number,
    rows: number,
): string {
    const rowPart = rows === 1 ? '1 row' : `${rows} rows`;
    return `${frameWidth}×${frameHeight} · ${frames}f · ${rowPart}`;
}

/** Rows for `icon/`, `objects/`, `bg/` and `particle/` — one flat sheet each. */
export function sheetGalleryRows(
    kind: GalleryKind,
    sheets: readonly GallerySheetLike[],
): GalleryRow[] {
    return sheets.map(sheet => {
        const rows = Math.max(1, sheet.rows);
        const frames = Math.max(1, sheet.frames_per_row);
        const directions = sheet.row_directions ?? [];
        return {
            kind,
            key: sheet.key,
            label: sheet.name ?? sheet.key,
            geometry: formatGeometry(sheet.frame_width, sheet.frame_height, frames, rows),
            frames,
            rows,
            frameWidth: sheet.frame_width,
            frameHeight: sheet.frame_height,
            animated: frames > 1,
            // Only worth saying when there is more than one row: a one-row
            // strip always reports ["down"], which tells the owner nothing.
            note: rows > 1 ? directions.join(', ') : '',
        };
    });
}

/**
 * Rows for `beam/`. A beam is three sheets, and which of the three it HAS is
 * the thing the owner is judging (`Column_*` has no tail, `Lightning_RSE` no
 * head), so the layer split is the note and the absent layers are named.
 *
 * Frame geometry comes from the first PRESENT layer in Tail → Body → Head
 * order, matching the order the renderer composes them in; frames come from
 * the beam's own `total_frames`, which is the clock all three share.
 */
export function beamGalleryRows(beams: readonly BeamEntry[]): GalleryRow[] {
    return beams.map(beam => {
        const present = BEAM_LAYERS.filter(name => beamLayerPresent(beam.layers[name]));
        const first = present.length > 0 ? beam.layers[present[0]] : undefined;
        const frames = Math.max(1, beam.total_frames);
        const split = BEAM_LAYERS.map(name => {
            const layer = beam.layers[name];
            if (!beamLayerPresent(layer)) return `${name} —`;
            const stretch = layer.stretch ? ' stretch' : '';
            return `${name} ${layer.frame_width}×${layer.frame_height}${stretch}`;
        }).join(' · ');
        return {
            kind: 'beams',
            key: beam.key,
            label: beam.name || beam.key,
            geometry: formatGeometry(first?.frame_width ?? 0, first?.frame_height ?? 0, frames, 1),
            frames,
            rows: 1,
            frameWidth: first?.frame_width ?? 0,
            frameHeight: first?.frame_height ?? 0,
            animated: frames > 1,
            note: split,
        };
    });
}

/**
 * Rows for `item/`. Items are single PNGs rather than atlases — there is no
 * geometry to read and nothing to animate — so the row says so rather than
 * inventing a frame count, and the note carries the registry id + category
 * the owner needs to find it again.
 */
export function itemGalleryRows(items: readonly GalleryItemLike[]): GalleryRow[] {
    return items.map(item => ({
        kind: 'items' as const,
        key: item.texture,
        label: item.name,
        geometry: 'still',
        frames: 1,
        rows: 1,
        frameWidth: 0,
        frameHeight: 0,
        animated: false,
        note: `${item.id} · ${item.category}`,
    }));
}

/**
 * Substring filter over key, label and note, case- and space-insensitive.
 *
 * Substring rather than prefix because the families the owner searches for
 * are in the MIDDLE of the key: `Arrow_Up_Red`, `Skull_Purple`,
 * `Flowers_Town_3.Flip`. Typing "purple" has to find every purple thing.
 */
export function filterGalleryRows(rows: readonly GalleryRow[], query: string): GalleryRow[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...rows];
    return rows.filter(row =>
        `${row.key} ${row.label} ${row.note}`.toLowerCase().includes(needle),
    );
}

// ─── verdicts ───

/**
 * The owner's call on one asset. Exactly the three doc 30 §4 asks for:
 * `good` (use it), `wrong-split` (the dump cut the sheet badly — the frames
 * are there but the rows/columns are not what the art meant), `unused`
 * (nothing in the game should reach for it).
 */
export const GALLERY_VERDICTS = ['good', 'wrong-split', 'unused'] as const;
export type GalleryVerdict = (typeof GALLERY_VERDICTS)[number];

export const GALLERY_VERDICT_LABELS: Record<GalleryVerdict, string> = {
    good: 'good',
    'wrong-split': 'wrong split',
    unused: 'unused',
};

/** Same idiom (and same survive-a-reload promise) as the music moods. */
export const GALLERY_VERDICT_STORAGE_KEY = 'pmd-debug-asset-verdicts';

/** Verdicts are stored per KIND: `Sleep.None` is an icon and never an object. */
export function galleryVerdictKey(kind: GalleryKind, key: string): string {
    return `${kind}/${key}`;
}

/** The two Storage methods the store uses — so a spec can pass a fake. */
export interface GalleryVerdictStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** `window.localStorage`, or null where storage is disabled/absent. */
export function browserVerdictStorage(): GalleryVerdictStorage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/**
 * Per-key verdicts, persisted to localStorage (doc 30 §4 item 3).
 *
 * Reads are VALIDATED against `GALLERY_VERDICTS` rather than trusted. The
 * whole point of this store is to be exported and fed to an LLM pass, and
 * this value is hand-editable in devtools — one typo'd verdict sailing
 * through would end up in the export as fact.
 */
export class GalleryVerdictStore {
    private verdicts: Record<string, GalleryVerdict>;

    constructor(private readonly storage: GalleryVerdictStorage | null = browserVerdictStorage()) {
        this.verdicts = this.read();
    }

    all(): Readonly<Record<string, GalleryVerdict>> {
        return this.verdicts;
    }

    get(kind: GalleryKind, key: string): GalleryVerdict | null {
        return this.verdicts[galleryVerdictKey(kind, key)] ?? null;
    }

    /** Set a verdict, or clear it with null. Returns the whole new map. */
    set(
        kind: GalleryKind,
        key: string,
        verdict: GalleryVerdict | null,
    ): Readonly<Record<string, GalleryVerdict>> {
        const next = { ...this.verdicts };
        if (verdict) next[galleryVerdictKey(kind, key)] = verdict;
        else delete next[galleryVerdictKey(kind, key)];
        this.verdicts = next;
        try {
            this.storage?.setItem(GALLERY_VERDICT_STORAGE_KEY, JSON.stringify(next));
        } catch {
            /* storage full or disabled — the session's verdicts still stand */
        }
        return next;
    }

    private read(): Record<string, GalleryVerdict> {
        let raw: unknown;
        try {
            raw = JSON.parse(this.storage?.getItem(GALLERY_VERDICT_STORAGE_KEY) ?? '{}');
        } catch {
            return {};
        }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        const out: Record<string, GalleryVerdict> = {};
        for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
            if ((GALLERY_VERDICTS as readonly unknown[]).includes(value)) {
                out[key] = value as GalleryVerdict;
            }
        }
        return out;
    }
}
