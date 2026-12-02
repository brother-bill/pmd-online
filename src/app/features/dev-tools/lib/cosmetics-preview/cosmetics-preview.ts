import { ACCESSORIES, selectAccessories } from '../../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS } from '../../../../shared/lib/sprites/accessory-pose';
import type {
    AccessoryDefinition,
    AccessoryFrameRule,
    AccessoryPlacement,
    AccessorySlot,
    SnapPoint,
} from '../../../../shared/lib/sprites/accessory-pose';
import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
import { isRecord } from '../../../../shared/lib/util/is-record';
import type { Direction8 } from '../../../../shared/types/grid';
import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';

/**
 * Dev tools → Pokémon → Cosmetics preview (owner, 2026-12-02: "a way to test
 * cosmetics on pokemon in dev tools/panel so i can see how different
 * combinations look"). The pure half: which pieces each slot has, the grid
 * of cells the stage draws, the owner's nudges and their Export.
 *
 * The drawing is the game's own `PokemonAccessoryRig` on a
 * `PMDAnimationDriver` body (`cosmetics-preview-stage.ts`). A nudge never
 * reaches the rig as a special case: it is folded into a copy of the
 * piece's definition (`nudgedDefinition`), the same per-facing `directions`
 * override the catalogue already writes, so the rig places it by the code a
 * player's hat goes through.
 */

/** The eight facings, in SpriteCollab's sheet-row order (down first, clockwise). */
export const COSMETIC_FACINGS: readonly Direction8[] = PMD_DIRECTIONS;

/** The animations a row can show. Idle and Walk are on when the page opens. */
export const COSMETIC_ANIMATIONS = ['Idle', 'Walk', 'Attack', 'Sleep', 'Hurt'] as const;
export type CosmeticAnimation = (typeof COSMETIC_ANIMATIONS)[number];
export const DEFAULT_COSMETIC_ANIMATIONS: readonly CosmeticAnimation[] = ['Idle', 'Walk'];

/** The two grounds every figure is checked on: a sunny path and a night floor. */
export type CosmeticGround = 'light' | 'dark';
export const COSMETIC_GROUNDS: readonly CosmeticGround[] = ['light', 'dark'];
export const COSMETIC_GROUND_COLORS: Readonly<Record<CosmeticGround, number>> = {
    light: 0xe8e0c4,
    dark: 0x1b2130,
};
/** Label text on each ground, high contrast against it. */
export const COSMETIC_LABEL_COLORS: Readonly<Record<CosmeticGround, string>> = {
    light: '#2b2418',
    dark: '#e8eefc',
};

/** Every slot the game has (`ACCESSORY_SLOTS`), with its pieces in catalogue order. */
export function cosmeticsBySlot(
    catalogue: readonly AccessoryDefinition[] = ACCESSORIES,
): Readonly<Record<AccessorySlot, readonly AccessoryDefinition[]>> {
    const out = {} as Record<AccessorySlot, AccessoryDefinition[]>;
    for (const slot of ACCESSORY_SLOTS) out[slot] = catalogue.filter(def => def.slot === slot);
    return out;
}

/** What is worn: one piece id per slot, or nothing in it. */
export type CosmeticPick = Readonly<Partial<Record<AccessorySlot, string>>>;

/** The page opens on the owner's example: glasses and a hat. */
export const DEFAULT_COSMETIC_PICK: CosmeticPick = { hat: 'top-hat', face: 'sunglasses' };

/** The worn pieces, one per slot, through the game's own selector (unknown ids dropped). */
export function pickedDefinitions(pick: CosmeticPick): AccessoryDefinition[] {
    return selectAccessories(ACCESSORY_SLOTS.map(slot => pick[slot]).filter((id): id is string => !!id));
}

/** The piece `step` places after (or before) `current` in its slot, through "none" at the ends. */
export function stepPick(slot: AccessorySlot, current: string | undefined, step: 1 | -1): string | undefined {
    const ids = [undefined, ...cosmeticsBySlot()[slot].map(def => def.id)];
    const at = Math.max(0, ids.indexOf(current));
    return ids[(at + step + ids.length) % ids.length];
}

// ── Placement ───────────────────────────────────────────────────────────────

/** A piece's placement in one facing: its base, then that facing's override (`resolveAccessoryPose`'s merge). */
export function facingPlacement(def: AccessoryDefinition, facing: Direction8): AccessoryPlacement {
    return { ...def.placement, ...def.directions?.[facing] };
}

/** One nudge: art pixels added to the piece's offset in one facing. */
export interface CosmeticNudge {
    readonly dx: number;
    readonly dy: number;
    /** The piece worn in the slot when it was last nudged, for the Export's before / after. */
    readonly seenWith?: string;
}

export type CosmeticFacingNudges = Readonly<Partial<Record<Direction8, CosmeticNudge>>>;

/** Every nudge, by species key (`nudgeSpeciesKey`), slot and facing. */
export type CosmeticNudges = Readonly<Record<string, Readonly<Partial<Record<AccessorySlot, CosmeticFacingNudges>>>>>;

/**
 * A copy of `def` whose offset in each nudged facing is moved by that
 * nudge, written as the same per-facing `directions` override the
 * catalogue uses. The nudge is added to the facing's EFFECTIVE offset (base,
 * then the facing's own), and to any frame rule's offset for that facing, so
 * a rule can never put the piece back. `def` itself when nothing is nudged.
 */
export function nudgedDefinition(def: AccessoryDefinition, nudges: CosmeticFacingNudges | undefined): AccessoryDefinition {
    const facings = COSMETIC_FACINGS.filter(facing => {
        const nudge = nudges?.[facing];
        return !!nudge && (nudge.dx !== 0 || nudge.dy !== 0);
    });
    if (!nudges || facings.length === 0) return def;
    const directions: Partial<Record<Direction8, Partial<AccessoryPlacement>>> = { ...def.directions };
    for (const facing of facings) {
        const { dx, dy } = nudges[facing]!;
        const offset = facingPlacement(def, facing).offset;
        directions[facing] = { ...def.directions?.[facing], offset: { x: offset.x + dx, y: offset.y + dy } };
    }
    const frameRules = def.frameRules?.flatMap((rule): AccessoryFrameRule[] => {
        const offset = rule.placement.offset;
        if (!offset) return [rule];
        // A rule for every facing that sets an offset: one rule per facing, so each takes its own nudge.
        const targets = rule.direction ? [rule.direction] : COSMETIC_FACINGS;
        return targets.map(direction => {
            const nudge = facings.includes(direction) ? nudges[direction]! : { dx: 0, dy: 0 };
            return { ...rule, direction, placement: { ...rule.placement, offset: { x: offset.x + nudge.dx, y: offset.y + nudge.dy } } };
        });
    });
    return { ...def, directions, ...(frameRules ? { frameRules } : {}) };
}

/** One manifest variant, as far as the nudge key cares. */
export interface NudgeVariant {
    readonly id: string;
    readonly isDefault: boolean;
    readonly traits: { readonly shiny: boolean; readonly mega: boolean; readonly female: boolean; readonly otherForm: boolean };
}

/**
 * Who a nudge belongs to: the padded sprite id, and a form's manifest key
 * after it when the form draws a body of its own (`0025:0000/0001`). A
 * shiny coat is the same body, so the base's nudges are its nudges.
 */
export function nudgeSpeciesKey(spriteId: string, variant: NudgeVariant | null): string {
    if (!variant || variant.isDefault) return spriteId;
    const { shiny, mega, female, otherForm } = variant.traits;
    if (shiny && !mega && !female && !otherForm) return spriteId;
    return `${spriteId}:${variant.id}`;
}

/** The arrow keys' nudges, one art pixel each. */
export const NUDGE_KEYS: Readonly<Record<string, { dx: number; dy: number }>> = {
    ArrowLeft: { dx: -1, dy: 0 },
    ArrowRight: { dx: 1, dy: 0 },
    ArrowUp: { dx: 0, dy: -1 },
    ArrowDown: { dx: 0, dy: 1 },
};

/** The store with `delta` added to one facing's nudge; a nudge back to 0, 0 is removed. */
export function withNudge(
    store: CosmeticNudges,
    species: string,
    slot: AccessorySlot,
    facing: Direction8,
    delta: { dx: number; dy: number },
    seenWith?: string,
): CosmeticNudges {
    const was = store[species]?.[slot]?.[facing];
    const dx = (was?.dx ?? 0) + delta.dx;
    const dy = (was?.dy ?? 0) + delta.dy;
    return setNudge(store, species, slot, facing, dx === 0 && dy === 0 ? null : { dx, dy, ...(seenWith ? { seenWith } : {}) });
}

/** The store with one facing's nudge removed. */
export function withoutNudge(store: CosmeticNudges, species: string, slot: AccessorySlot, facing: Direction8): CosmeticNudges {
    return setNudge(store, species, slot, facing, null);
}

function setNudge(
    store: CosmeticNudges,
    species: string,
    slot: AccessorySlot,
    facing: Direction8,
    nudge: CosmeticNudge | null,
): CosmeticNudges {
    const facings: Partial<Record<Direction8, CosmeticNudge>> = { ...store[species]?.[slot] };
    if (nudge) facings[facing] = nudge;
    else delete facings[facing];
    const slots: Partial<Record<AccessorySlot, CosmeticFacingNudges>> = { ...store[species] };
    if (Object.keys(facings).length > 0) slots[slot] = facings;
    else delete slots[slot];
    const next: Record<string, Partial<Record<AccessorySlot, CosmeticFacingNudges>>> = { ...store };
    if (Object.keys(slots).length > 0) next[species] = slots;
    else delete next[species];
    return next;
}

/** How many facings carry a nudge, over the whole store. */
export function nudgeCount(store: CosmeticNudges): number {
    let count = 0;
    for (const slots of Object.values(store)) for (const facings of Object.values(slots)) count += Object.keys(facings ?? {}).length;
    return count;
}

const NUDGE_LIMIT = 64;

function isNudgeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= NUDGE_LIMIT;
}

/** The store as it was saved, or as much of it as reads cleanly. Never throws. */
export function parseCosmeticNudges(value: unknown): CosmeticNudges {
    let store: CosmeticNudges = {};
    if (!isRecord(value)) return store;
    for (const [species, slots] of Object.entries(value)) {
        if (!/^\d{4}(:[\w/]+)?$/.test(species) || !isRecord(slots)) continue;
        for (const slot of ACCESSORY_SLOTS) {
            const facings = slots[slot];
            if (!isRecord(facings)) continue;
            for (const facing of COSMETIC_FACINGS) {
                const nudge = facings[facing];
                if (!isRecord(nudge) || !isNudgeNumber(nudge['dx']) || !isNudgeNumber(nudge['dy'])) continue;
                const seenWith = typeof nudge['seenWith'] === 'string' && ACCESSORIES.some(def => def.id === nudge['seenWith'])
                    ? nudge['seenWith']
                    : undefined;
                store = withNudge(store, species, slot, facing, { dx: nudge['dx'], dy: nudge['dy'] }, seenWith);
            }
        }
    }
    return store;
}

/** One Export row: a facing's nudge, and what it does to the piece it was tried on. */
export interface CosmeticNudgeExportRow {
    /** `0393`, or `0025:0000/0001` for a form (`nudgeSpeciesKey`). */
    readonly species: string;
    readonly name: string | null;
    readonly slot: AccessorySlot;
    readonly facing: Direction8;
    readonly dx: number;
    readonly dy: number;
    /** The piece it was tried on, and that piece's offset in the facing before and after. */
    readonly piece?: string;
    readonly offsetWas?: SnapPoint;
    readonly offsetNow?: SnapPoint;
}

export interface CosmeticNudgeExport {
    readonly kind: 'pmd-cosmetic-nudges';
    readonly version: 1;
    readonly exportedAt: string;
    /** In art pixels of the body frame, added to the anchor dot's offset (`AccessoryPlacement.offset`). */
    readonly unit: 'art-px';
    readonly rows: readonly CosmeticNudgeExportRow[];
}

/** Every nudge, flat, species then slot then facing in sheet order. */
export function exportCosmeticNudges(
    store: CosmeticNudges,
    nameOf: (spriteId: string) => string | null,
    now = new Date(),
): CosmeticNudgeExport {
    const rows: CosmeticNudgeExportRow[] = [];
    for (const species of Object.keys(store).sort()) {
        for (const slot of ACCESSORY_SLOTS) {
            const facings = store[species]?.[slot];
            if (!facings) continue;
            for (const facing of COSMETIC_FACINGS) {
                const nudge = facings[facing];
                if (!nudge) continue;
                const def = nudge.seenWith ? ACCESSORIES.find(d => d.id === nudge.seenWith) : undefined;
                const was = def ? facingPlacement(def, facing).offset : undefined;
                rows.push({
                    species,
                    name: nameOf(species.slice(0, 4)),
                    slot,
                    facing,
                    dx: nudge.dx,
                    dy: nudge.dy,
                    ...(def && was ? {
                        piece: def.id,
                        offsetWas: { x: was.x, y: was.y },
                        offsetNow: { x: was.x + nudge.dx, y: was.y + nudge.dy },
                    } : {}),
                });
            }
        }
    }
    return { kind: 'pmd-cosmetic-nudges', version: 1, exportedAt: now.toISOString(), unit: 'art-px', rows };
}

// ── The grid the stage draws ────────────────────────────────────────────────

/** One column of the grid: a facing of one species, or one sweep entry. */
export interface CosmeticColumn {
    readonly key: string;
    /** The padded sprite id. */
    readonly species: string;
    /** A manifest variant key, or null for the manifest's default. */
    readonly variantId: string | null;
    readonly direction: Direction8;
    /** Already nudged (`nudgedDefinition`). */
    readonly cosmetics: readonly AccessoryDefinition[];
    /** Drawn on the column's first zoomed cell, or nothing. */
    readonly label: string | null;
    /** Outlined: the facing the arrows nudge, or the sweep entry in focus. */
    readonly selected: boolean;
}

/** One figure in one box of the canvas. */
export interface CosmeticStageCell extends Omit<CosmeticColumn, 'key' | 'label'> {
    readonly key: string;
    /** The column it belongs to, for the readout. */
    readonly column: string;
    readonly animation: string;
    readonly ground: CosmeticGround;
    /** `one`: at the game's 1x. `fit`: the largest whole zoom the animation's frame fits the box at. */
    readonly zoom: 'one' | 'fit';
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Top-left: the band (`Idle · light`); bottom-left: the column. */
    readonly rowLabel: string | null;
    readonly columnLabel: string | null;
}

export interface CosmeticStageLayout {
    readonly width: number;
    readonly height: number;
    readonly cells: readonly CosmeticStageCell[];
}

export interface CosmeticLayoutOptions {
    readonly animations: readonly string[];
    readonly grounds: readonly CosmeticGround[];
    /** Columns per block before the grid wraps. */
    readonly perRow: number;
}

/** Canvas px: a column's width, a zoomed band's height, and the 1x band's. */
export const COSMETIC_CELL = { width: 96, zoomHeight: 136, oneHeight: 72, gap: 4 } as const;

/**
 * The canvas, block by block: `perRow` columns, and under them, per
 * animation, one zoomed band per ground and one 1x band whose box is split
 * light | dark. Pure, so the spec pins it without Phaser.
 */
export function cosmeticLayout(columns: readonly CosmeticColumn[], options: CosmeticLayoutOptions): CosmeticStageLayout {
    const { width: cw, zoomHeight, oneHeight, gap } = COSMETIC_CELL;
    const perRow = Math.max(1, Math.floor(options.perRow));
    const grounds = options.grounds.length ? options.grounds : COSMETIC_GROUNDS;
    const cells: CosmeticStageCell[] = [];
    let y = 0;
    for (let start = 0; start < columns.length; start += perRow) {
        const block = columns.slice(start, start + perRow);
        let firstBand = true;
        for (const animation of options.animations) {
            for (const ground of grounds) {
                block.forEach((column, i) => {
                    cells.push(cellOf(column, animation, ground, 'fit', i * cw, y, cw, zoomHeight,
                        i === 0 ? `${animation} · ${ground}` : null, firstBand ? column.label : null));
                });
                firstBand = false;
                y += zoomHeight;
            }
            block.forEach((column, i) => {
                const half = cw / 2;
                for (const [n, ground] of COSMETIC_GROUNDS.entries()) {
                    cells.push(cellOf(column, animation, ground, 'one', i * cw + n * half, y, half, oneHeight,
                        i === 0 && n === 0 ? `${animation} · 1x` : null, null));
                }
            });
            y += oneHeight;
        }
        y += gap;
    }
    const width = Math.min(columns.length, perRow) * cw;
    return { width: Math.max(cw, width), height: Math.max(zoomHeight, y - (columns.length ? gap : 0)), cells };
}

function cellOf(
    column: CosmeticColumn,
    animation: string,
    ground: CosmeticGround,
    zoom: 'one' | 'fit',
    x: number,
    y: number,
    width: number,
    height: number,
    rowLabel: string | null,
    columnLabel: string | null,
): CosmeticStageCell {
    const { key, label: _label, ...rest } = column;
    return {
        ...rest,
        key: `${key}|${animation}|${ground}|${zoom}`,
        column: key,
        animation,
        ground,
        zoom,
        x,
        y,
        width,
        height,
        rowLabel,
        columnLabel,
    };
}

/** The whole zoom an animation's `frame` fits a box at: at least 1, at most 6. */
export function fitZoom(frame: readonly [number, number] | null, box: { width: number; height: number }): number {
    if (!frame) return 1;
    const [w, h] = frame;
    // Room for the labels at the top and bottom of the box.
    const fit = Math.min((box.width - 4) / Math.max(1, w), (box.height - 20) / Math.max(1, h));
    return Math.max(1, Math.min(6, Math.floor(fit)));
}

// ── Sweep ───────────────────────────────────────────────────────────────────

/** One look per sweep page: a grid of species in one outfit, or one species in every piece. */
export type CosmeticSweepMode = 'species' | 'pieces';

/** Entries on one sweep page (two blocks of six). */
export const COSMETIC_SWEEP_PAGE = 12;
export const COSMETIC_SWEEP_PER_ROW = 6;

/** How many pages `count` entries make, at least one. */
export function sweepPages(count: number): number {
    return Math.max(1, Math.ceil(count / COSMETIC_SWEEP_PAGE));
}

/** One page of `entries`, the page clamped (and wrapped) into range. */
export function sweepPage<T>(entries: readonly T[], page: number): { page: number; rows: readonly T[] } {
    const pages = sweepPages(entries.length);
    const at = ((page % pages) + pages) % pages;
    return { page: at, rows: entries.slice(at * COSMETIC_SWEEP_PAGE, (at + 1) * COSMETIC_SWEEP_PAGE) };
}

// ── What the stage reports ──────────────────────────────────────────────────

/** One worn piece in one cell, in the body frame's own pixels. */
export interface CosmeticPieceReport {
    readonly id: string;
    readonly slot: AccessorySlot;
    /** The rig drew it this frame (a facing rule can hide it: glasses from behind). */
    readonly visible: boolean;
    /** The SpriteCollab dot it rides (`anchorPoint`), or null when the frame has none. */
    readonly anchor: SnapPoint | null;
    /** Where its pivot lands: the dot plus the facing's offset (`resolveAccessoryPose`). */
    readonly at: SnapPoint | null;
}

export interface CosmeticCellReport {
    readonly key: string;
    readonly column: string;
    readonly direction: Direction8;
    readonly animation: string;
    readonly zoom: 'one' | 'fit';
    /** The body has a frame of its own sheet on screen. */
    readonly rendered: boolean;
    /** The whole zoom it is drawn at. */
    readonly scale: number;
    readonly pieces: readonly CosmeticPieceReport[];
}

/** A species the stage could not draw, by its sprite id. */
export interface CosmeticStageMissing {
    readonly species: string;
    readonly reason: string;
}

/**
 * The Phaser half (`cosmetics-preview-stage.ts`). Every call is safe before
 * a load has landed and after `destroy`.
 */
export interface CosmeticsPreviewStage {
    /** A species' manifest (its variants), loading it through `PokemonSpriteManager`; null when it 404s. */
    manifest(species: string): Promise<PokemonManifest | null>;
    /** Draw `layout`, loading every species and animation it names first. Resolves once it is up. */
    render(layout: CosmeticStageLayout): Promise<readonly CosmeticStageMissing[]>;
    /** Draw each worn piece's dot and where its pivot lands. */
    setAnchors(on: boolean): void;
    /** Animate (true) or hold every body on its current frame. */
    setPlaying(on: boolean): void;
    destroy(): void;
}

export interface CosmeticsPreviewStageOptions {
    readonly parent: HTMLElement;
    /** Asset path to URL (`AssetService.getAssetUrl`), the CDN every sprite load uses. */
    readonly resolveUrl: (rel: string) => string;
    /** What is on screen, at most a few times a second. */
    readonly onReport: (cells: readonly CosmeticCellReport[]) => void;
}

export type CosmeticsPreviewStageFactory = (options: CosmeticsPreviewStageOptions) => Promise<CosmeticsPreviewStage>;
