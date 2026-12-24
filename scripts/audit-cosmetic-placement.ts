/**
 * The cosmetics placement audit (owner, 2026-12-02: "a lot of the limb spots
 * for pokemon dont work for certain cosmetics, some work better than others
 * depending on the direction youre facing"), and the generator of the seats
 * that fix it.
 *
 * For every body the game can show (each species' default sprite, the
 * Substitute a sprite-less species stands as, and every form or female body
 * with a sheet of its own; a shiny coat is the same body), all eight facings
 * and every frame of Idle and Walk, it finds the crown and the eyes off the
 * frame's pixels (`cosmetic-fit-analysis.ts`) and measures how far a hat's
 * brim and a pair of glasses land from them, by the game's own
 * `resolveAccessoryPose`:
 *
 * - `default`: the slot's default seat, an offset from the head dot that is
 *   the same for every species (what every body got before this audit, and
 *   what a body the table does not list still gets);
 * - `fitted`: the body's own seats, written to `cosmetic-fit.generated.ts`.
 *
 * A neck piece is measured too, against the neck point `body-joints.ts`
 * chains bind to (40% of the way from the head dot to the body dot), and
 * left on the body dot: there is no part of a silhouette it sits on.
 *
 *   pnpm run audit:cosmetics                       # the ranked report (stdout)
 *   pnpm run audit:cosmetics -- --write            # rewrite cosmetic-fit.generated.ts
 *   pnpm run audit:cosmetics -- --sheets [dir]     # before/after contact sheets (PNG)
 *   pnpm run audit:cosmetics -- --json <file>      # every case's numbers
 *   pnpm run audit:cosmetics -- --sheets --before <checkout>
 *       # the sheets' before column drawn by an older checkout's catalogue,
 *       # placement and (when it has one) seat table (`git archive <rev>
 *       # src/app/shared | tar -x -C <checkout>`, inside the app so its imports
 *       # resolve; tmp/ is ignored)
 *   pnpm run audit:cosmetics -- --only 0025,0007 --eyewear [--look <id>]
 *       # each lens's box against the eye it covers, per body and facing
 *       # (default piece: the sunglasses); `--only` fetches only those species
 *   pnpm run audit:cosmetics -- --gallery <keys> [--before-row] [--look <ids>] [--look-rows] [--out <png>]
 *
 * Reads the CDN through a disk cache (`PMD_COSMETIC_AUDIT_CACHE`, default
 * `~/.cache/pmd-online-cosmetic-audit`), so a second run reads no network.
 * The sheets go to the records folder by default (`scripts/lib/records-dir.cjs`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pngjs from 'pngjs';
import { assetBase } from './assets/asset-base.ts';
import { HAT_SINK_PX, isBackFacing, quarterEyePair, quarterEyes, readBody, seatsOf } from './cosmetic-fit-analysis.ts';
import type { FacingSeats, FitFrame, FrameParts, Point } from './cosmetic-fit-analysis.ts';
import { ACCESSORIES, ACCESSORY_PALETTE } from '../src/app/shared/config/accessories.config.ts';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';
import { PARTNER_CANDIDATES } from '../src/app/features/story/config/partner-registry.ts';
import { accessoryFrame, DEFAULT_SLOT_SEATS, resolveAccessoryPose } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import type { AccessoryDefinition, AccessoryPose, AccessorySlot, CosmeticBodyFit, OffsetData } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import { accessoryArt, lensCut } from '../src/app/shared/lib/sprites/eyewear-lenses.ts';
import type { AccessoryArt, LensColumns } from '../src/app/shared/lib/sprites/eyewear-lenses.ts';
import { encodeBodyFit, FIT_SLOTS } from '../src/app/shared/lib/sprites/cosmetic-fit.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';
import { NECK_SHARE } from '../src/app/shared/lib/sprites/body-joints.ts';
import { PMD_DIRECTIONS } from '../src/app/shared/lib/grid/grid-util.ts';

const { PNG } = pngjs;
const { recordsDir } = createRequire(import.meta.url)('./lib/records-dir.cjs') as typeof import('./lib/records-dir.cjs');
const HERE = dirname(fileURLToPath(import.meta.url));
export const FIT_FILE = join(HERE, '../src/app/shared/config/cosmetic-fit.generated.ts');
const MAX_DEX = 1025;
const CONCURRENCY = 16;
const ANIMATIONS = ['Idle', 'Walk'] as const;
/** A piece more than this far (art px) from its part reads as off it. */
export const OFF_PX = 2;
/** The canonical piece of each slot, whose own offset is zero: what the error is measured with. */
const PROBE: Readonly<Record<AccessorySlot, string>> = { hat: 'top-hat', face: 'sunglasses', neck: 'bow-tie' };

// ── Assets ──────────────────────────────────────────────────────────────────

interface ManifestVariant {
    metadata?: { path?: string; is_shiny?: boolean; is_female?: boolean; is_mega?: boolean };
    animations?: Record<string, { files?: { Anim?: { image?: string; json?: string }; offset_data?: string } }>;
}
interface Manifest { name?: string; default_variant?: string; variants?: Record<string, ManifestVariant> }
interface Atlas { frames: Record<string, { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }> }

class AssetCache {
    constructor(private readonly base: string, private readonly dir: string) {}

    private path(rel: string): string {
        return join(this.dir, rel);
    }

    async bytes(rel: string): Promise<Buffer | null> {
        const file = this.path(rel);
        if (existsSync(file)) return readFileSync(file);
        if (existsSync(file + '.404')) return null;
        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                const res = await fetch(`${this.base}/${rel}`);
                if (res.status === 404) {
                    mkdirSync(dirname(file), { recursive: true });
                    writeFileSync(file + '.404', '');
                    return null;
                }
                if (res.ok) {
                    const body = Buffer.from(await res.arrayBuffer());
                    mkdirSync(dirname(file), { recursive: true });
                    writeFileSync(file, body);
                    return body;
                }
            } catch {
                /* a hiccup: retry */
            }
            await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
        }
        return null;
    }

    async json<T>(rel: string): Promise<T | null> {
        const body = await this.bytes(rel);
        return body ? JSON.parse(body.toString('utf8')) as T : null;
    }
}

/** One body: a sprite id and a manifest variant, with its key in the table. */
export interface BodyRef { id: string; variantId: string; path: string; key: string; name: string; variant: ManifestVariant }

/** The table key of a body: the id for the species' own default, `id:variant` otherwise (`cosmeticFitKeys`). */
export function bodyKey(id: string, variantId: string, isDefault: boolean): string {
    return isDefault ? id : `${id}:${variantId}`;
}

async function bodiesOf(cache: AssetCache, dexNo: number): Promise<BodyRef[]> {
    const id = String(dexNo).padStart(4, '0');
    const manifest = await cache.json<Manifest>(`sprites/${id}/manifest.json`);
    if (!manifest?.variants) return [];
    const ids = Object.keys(manifest.variants);
    // `default_variant` is not always one of the keys: the game's pick falls back to the first.
    // The Substitute's default is the doll, as `baseVariantId` picks it.
    const def = substituteVariantOf({ id, variants: manifest.variants })
        ?? (manifest.default_variant && manifest.variants[manifest.default_variant] ? manifest.default_variant : ids[0]);
    const out: BodyRef[] = [];
    for (const variantId of ids) {
        const variant = manifest.variants[variantId];
        const isDefault = variantId === def;
        if (!isDefault && variant.metadata?.is_shiny) continue;
        out.push({
            id, variantId, variant, path: variant.metadata?.path ?? variantId,
            key: bodyKey(id, variantId, isDefault), name: manifest.name ?? id,
        });
    }
    return out;
}

/** A frame as the game sees it: the atlas cell put back into its untrimmed box, with its dots. */
export interface AuditFrame extends FitFrame { animation: string; facing: number; index: number }

async function framesOf(cache: AssetCache, body: BodyRef): Promise<{ frames: AuditFrame[]; offsets: Map<string, OffsetData> }> {
    const frames: AuditFrame[] = [];
    const offsets = new Map<string, OffsetData>();
    for (const animation of ANIMATIONS) {
        const files = body.variant.animations?.[animation]?.files;
        if (!files?.offset_data) continue;
        const root = `sprites/${body.id}/${body.path}`;
        const [image, atlas, data] = await Promise.all([
            cache.bytes(`${root}/${files.Anim?.image ?? `${animation}-Anim.png`}`),
            cache.json<Atlas>(`${root}/${files.Anim?.json ?? `${animation}-Anim.json`}`),
            cache.json<OffsetData>(`${root}/${files.offset_data}`),
        ]);
        if (!image || !atlas || !Array.isArray(data)) continue;
        let png: { width: number; data: Buffer };
        try {
            png = PNG.sync.read(image);
        } catch (err) {
            console.error(`[audit-cosmetic-placement] ${root}/${animation}: unreadable sheet (${(err as Error).message}); skipped`);
            continue;
        }
        offsets.set(animation, data);
        for (const [name, cell] of Object.entries(atlas.frames)) {
            const frame = accessoryFrame(name);
            if (!frame || frame.animation !== animation) continue;
            const { w: width, h: height } = cell.sourceSize;
            const rgba = new Uint8Array(width * height * 4);
            for (let y = 0; y < cell.frame.h; y++) {
                for (let x = 0; x < cell.frame.w; x++) {
                    const from = ((cell.frame.y + y) * png.width + cell.frame.x + x) * 4;
                    const to = ((cell.spriteSourceSize.y + y) * width + cell.spriteSourceSize.x + x) * 4;
                    if (to < 0 || to + 3 >= rgba.length) continue;
                    rgba.set(png.data.subarray(from, from + 4), to);
                }
            }
            const dots = data.find(row => row.direction === frame.directionIndex)?.frames[frame.index];
            frames.push({ width, height, rgba, dots, animation, facing: frame.directionIndex, index: frame.index });
        }
    }
    return { frames, offsets };
}

// ── Measuring ───────────────────────────────────────────────────────────────

const DEFS = new Map(ACCESSORIES.map(def => [def.id, def]));
function probe(slot: AccessorySlot): AccessoryDefinition {
    return DEFS.get(PROBE[slot])!;
}

/** A catalogue and the placement that reads it: today's, or an older checkout's (`--before`). */
export interface Placer {
    defs: ReadonlyMap<string, AccessoryDefinition>;
    resolve: typeof resolveAccessoryPose;
    /** Whether this placer reads a body's measured seats. */
    fitted: boolean;
    /**
     * Its own seats, read from its own table (an older checkout that has
     * one): a body's seats as that checkout placed them. Absent: the seats
     * measured now.
     */
    fitOf?: (key: string) => CosmeticBodyFit | undefined;
}
export const CURRENT: Placer = { defs: DEFS, resolve: resolveAccessoryPose, fitted: true };
/** Today's catalogue on a body with no seats: what an unlisted body gets. */
export const UNFITTED: Placer = { ...CURRENT, fitted: false };

async function placerFrom(dir: string): Promise<Placer> {
    const at = (rel: string) => pathToFileURL(resolve(dir, rel)).href;
    const config = await import(at('src/app/shared/config/accessories.config.ts')) as { ACCESSORIES: readonly AccessoryDefinition[] };
    const pose = await import(at('src/app/shared/lib/sprites/accessory-pose.ts')) as { resolveAccessoryPose: typeof resolveAccessoryPose };
    const defs = new Map(config.ACCESSORIES.map(def => [def.id, def]));
    // A checkout from after the placement audit carries its own seats; one from before has none.
    const table = existsSync(resolve(dir, 'src/app/shared/config/cosmetic-fit.generated.ts'))
        ? await Promise.all([
            import(at('src/app/shared/config/cosmetic-fit.generated.ts')) as Promise<{ COSMETIC_FIT: Readonly<Record<string, string>> }>,
            import(at('src/app/shared/lib/sprites/cosmetic-fit.ts')) as Promise<{ decodeBodyFit: (code: string) => CosmeticBodyFit | null }>,
        ])
        : null;
    if (!table) return { defs, resolve: pose.resolveAccessoryPose, fitted: false };
    const [{ COSMETIC_FIT }, { decodeBodyFit }] = table;
    return {
        defs, resolve: pose.resolveAccessoryPose, fitted: true,
        fitOf: key => (COSMETIC_FIT[key] === undefined ? undefined : decodeBodyFit(COSMETIC_FIT[key]) ?? undefined),
    };
}
let BEFORE: Placer = UNFITTED;

/** Where each slot's piece belongs on a frame (its pivot's target), or null where it has no part to sit on. */
export function targets(frame: AuditFrame, parts: FrameParts | null): Record<AccessorySlot, Point | null> {
    const head = parts?.head ?? null;
    const greens = frame.dots?.green;
    const body = greens?.length ? { x: greens.reduce((a, p) => a + p.x, 0) / greens.length, y: greens.reduce((a, p) => a + p.y, 0) / greens.length } : null;
    return {
        hat: parts ? { x: parts.hx, y: parts.crown + HAT_SINK_PX } : null,
        // A three-quarter view seats no eye of its own: it is measured against a pair read for the audit alone.
        face: parts?.eye ?? quarterEyes(frame, frame.facing),
        neck: head && body ? { x: head.x + (body.x - head.x) * NECK_SHARE, y: head.y + (body.y - head.y) * NECK_SHARE } : null,
    };
}

/**
 * How far a piece's pivot misses its part. A face piece is off by its height
 * against the eye line, and across only by how far the eye falls outside the
 * drawing this facing shows (`accessoryArt`: in profile the one lens on the
 * one eye that shows).
 */
export function missOf(slot: AccessorySlot, at: Point & Pick<AccessoryPose, 'lenses'>, target: Point): Point {
    if (slot !== 'face') return { x: at.x - target.x, y: at.y - target.y };
    const art = accessoryArt(probe('face'), at.lenses);
    const left = at.x - art.pivot.x;
    const right = left + art.pixels[0].length;
    const x = target.x < left ? left - target.x : target.x > right ? right - target.x : 0;
    return { x, y: at.y - target.y };
}

export interface Case {
    key: string;
    name: string;
    facing: number;
    slot: AccessorySlot;
    frames: number;
    /** Frames the piece is not drawn on at all (no head dot, or hidden), out of `frames`. */
    hiddenFrames: number;
    /** Median error vectors (piece − part), art px, over the frames with a target. */
    before: Point | null;
    after: Point | null;
    /** The worst single frame's distance, after. */
    afterMax: number;
    cause: string;
    headWidth: number;
}

const median = (values: number[]) => {
    if (!values.length) return NaN;
    const s = [...values].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const dist = (p: Point | null) => (p ? Math.hypot(p.x, p.y) : 0);

/** Why a default seat misses, from which facing it is and which way it is off. */
export function causeOf(slot: AccessorySlot, facing: number, error: Point, frameSpread: number): string {
    if (dist(error) <= OFF_PX) return frameSpread > OFF_PX + 1 ? 'per-frame drift (the head moves off the dot)' : 'ok';
    const back = isBackFacing(facing);
    const side = facing !== 0 && facing !== 4;
    const vertical = Math.abs(error.y) >= Math.abs(error.x);
    if (slot === 'hat') {
        if (back) return error.y < 0 ? 'back: the dot is mid-skull, so the hat floats' : 'back: the dot is high on the skull, the hat sinks';
        if (side && !vertical) return 'profile: the head’s middle is further behind the snout';
        if (side) return error.y < 0 ? 'profile: the snout sits high, the hat floats' : 'profile: the snout sits low, the hat sinks';
        return error.y < 0 ? 'front: a short head, the hat floats' : 'front: a tall head, the hat sinks in';
    }
    if (slot === 'face') {
        if (side && vertical && error.y < 0) return 'profile: the snout is at eye height, glasses ride above the eyes';
        if (side && vertical) return 'profile: the snout is below the eyes, glasses sit low';
        if (side) return 'profile: the eye is further back (or forward) than the snout offset';
        return error.y < 0 ? 'front: the eyes sit low, glasses ride above them' : 'front: the eyes sit high, glasses sit low';
    }
    return 'neck: off the 40% neck point (left on the body dot)';
}

export interface BodyResult { body: BodyRef; seats: FacingSeats[]; fit: CosmeticBodyFit; cases: Case[]; frames: AuditFrame[]; offsets: Map<string, OffsetData> }

export function fitOf(seats: readonly FacingSeats[]): CosmeticBodyFit {
    return { hat: seats.map(s => s.hat), face: seats.map(s => s.face) };
}

function frameName(frame: AuditFrame): string {
    return `${frame.animation}-Anim_${String(frame.facing).padStart(3, '0')}_${String(frame.index).padStart(3, '0')}.png`;
}

function poseAt(placer: Placer, id: string, frame: AuditFrame, offsets: Map<string, OffsetData>, fit: CosmeticBodyFit) {
    const def = placer.defs.get(id);
    return def ? placer.resolve(def, accessoryFrame(frameName(frame))!, offsets.get(frame.animation), placer.fitted ? fit : undefined) : null;
}

/**
 * How far forward of the head dot a face seat may go in a turned facing. In
 * profile a pair of glasses draws one lens, centered on its seat
 * (`eyewear-lenses.ts`): the seat goes on the eye, but no further forward
 * than puts the lens's front rim on the snout's tip (the dot's own pixel,
 * `[0, 1)` from the dot), measured on the probe's cut. Elsewhere the default
 * seat, as before.
 */
export function frontmostFaceX(facing: number): number {
    const direction = PMD_DIRECTIONS[facing];
    const art = accessoryArt(probe('face'), lensCut('profile', direction));
    if ((facing !== 2 && facing !== 6) || !art.near) return DEFAULT_SLOT_SEATS.face[direction].x;
    return facing === 2
        ? Math.floor(1 - (art.near.x + art.near.width - art.pivot.x))
        : Math.ceil(art.pivot.x - art.near.x);
}

/**
 * Seats set by eye where the reading is wrong, per body, slot and sheet row: Exeggutor's middle
 * face is read as its crown and its leaves as its eyes, and Pidgeot's breast as its eye in profile.
 */
const EXEGGUTOR: HandSeats = {
    hat: { 0: { x: 0, y: -14 }, 1: { x: -4, y: -12 }, 2: { x: -5, y: -13 }, 6: { x: 5, y: -13 }, 7: { x: 4, y: -12 } },
    face: { 2: { x: -4, y: -2 }, 6: { x: 4, y: -2 } },
};
type HandSeats = Readonly<Partial<Record<AccessorySlot, Readonly<Record<number, Point>>>>>;
export const HAND_SEATS: Readonly<Record<string, HandSeats>> = {
    '0018': { face: { 0: { x: 0, y: -5 }, 2: { x: -3, y: 0 }, 6: { x: 3, y: 0 } } },
    '0103': EXEGGUTOR,
    '0103:0002': EXEGGUTOR,
};

export function withHandSeats(key: string, fit: CosmeticBodyFit): CosmeticBodyFit {
    const hand = HAND_SEATS[key];
    if (!hand) return fit;
    return Object.fromEntries(FIT_SLOTS.map(slot => [slot, Array.from({ length: 8 }, (_, facing) => hand[slot]?.[facing] ?? fit[slot]?.[facing] ?? null)]));
}

export function measureBody(body: BodyRef, frames: AuditFrame[], offsets: Map<string, OffsetData>): BodyResult {
    const byFacing = Array.from({ length: 8 }, (_, facing) => frames.filter(f => f.facing === facing));
    const reading = readBody(byFacing);
    const seats = seatsOf(reading, facing => DEFAULT_SLOT_SEATS.face[PMD_DIRECTIONS[facing]].x, frontmostFaceX);
    const fit = withHandSeats(body.key, fitOf(seats));
    const cases: Case[] = [];
    for (let facing = 0; facing < 8; facing++) {
        const list = byFacing[facing];
        const parts = reading.parts[facing];
        for (const slot of ['hat', 'face', 'neck'] as const) {
            // Facing away, a face piece is drawn behind the head: nothing to miss.
            if (slot === 'face' && isBackFacing(facing)) continue;
            const id = probe(slot).id;
            const errs: { before: Point; after: Point }[] = [];
            let hiddenFrames = 0;
            list.forEach((frame, i) => {
                // Positions come from the default seats either way (a back facing's
                // pieces may be hidden in the old catalogue): the miss is the seat's.
                const before = poseAt(UNFITTED, id, frame, offsets, fit);
                const after = poseAt(FIT_SLOTS.includes(slot) ? CURRENT : UNFITTED, id, frame, offsets, fit);
                if (!after) hiddenFrames++;
                const target = targets(frame, parts[i])[slot];
                if (!target || !before || !after) return;
                errs.push({ before: missOf(slot, before, target), after: missOf(slot, after, target) });
            });
            const before = errs.length ? { x: median(errs.map(e => e.before.x)), y: median(errs.map(e => e.before.y)) } : null;
            const after = errs.length ? { x: median(errs.map(e => e.after.x)), y: median(errs.map(e => e.after.y)) } : null;
            const spread = errs.length ? Math.max(...errs.map(e => dist({ x: e.before.x - before!.x, y: e.before.y - before!.y }))) : 0;
            const widths = parts.filter((p): p is FrameParts => !!p).map(p => p.headWidth);
            cases.push({
                key: body.key, name: body.name, facing, slot, frames: list.length, hiddenFrames, before, after,
                afterMax: errs.length ? Math.max(...errs.map(e => dist(e.after))) : 0,
                cause: before ? causeOf(slot, facing, before, spread) : list.length ? 'no part read' : 'no frames',
                headWidth: median(widths),
            });
        }
    }
    return { body, seats, fit, cases, frames, offsets };
}

// ── Contact sheets ──────────────────────────────────────────────────────────

const PALETTE = ACCESSORY_PALETTE as Record<string, string>;
const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** A worn look on one frame: the body and its pieces, each placed by `resolveAccessoryPose`. */
interface SheetCell { frame: AuditFrame; offsets: Map<string, OffsetData>; fit: CosmeticBodyFit; placer: Placer; ids: readonly string[] }

/** Rows of cells drawn at `scale`, each centered on its head dot; a gutter between `split` columns. */
export function contactSheet(rows: readonly (readonly (SheetCell | null)[])[], opts: { scale?: number; cell?: number; split?: number; anchorY?: number } = {}): Buffer {
    const scale = opts.scale ?? 3;
    const size = opts.cell ?? 44;
    const gutter = 4;
    const cols = Math.max(...rows.map(r => r.length));
    const width = cols * size * scale + (opts.split ? gutter * scale : 0);
    const height = rows.length * size * scale;
    const png = new PNG({ width, height });
    const put = (x: number, y: number, c: readonly number[], a = 255) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = (y * width + x) * 4;
        const t = a / 255;
        for (let k = 0; k < 3; k++) png.data[i + k] = Math.round(png.data[i + k] * (1 - t) + c[k] * t);
        png.data[i + 3] = 255;
    };
    rows.forEach((row, r) => row.forEach((cell, c) => {
        const x0 = c * size * scale + (opts.split && c >= opts.split ? gutter * scale : 0);
        const y0 = r * size * scale;
        const ground = (r + c) % 2 ? [226, 218, 190] : [236, 229, 204];
        for (let y = 0; y < size * scale; y++) for (let x = 0; x < size * scale; x++) put(x0 + x, y0 + y, ground);
        if (!cell) return;
        const { frame } = cell;
        const head = frame.dots?.black?.[0] ?? { x: frame.width / 2, y: frame.height / 2 };
        const ox = Math.round(size / 2 - head.x);
        // The head dot this far down the cell: a giant's hat goes a long way up.
        const oy = Math.round(size * (opts.anchorY ?? 0.55) - head.y);
        const dot = (fx: number, fy: number, color: readonly number[], a = 255) => {
            const cx = ox + fx;
            const cy = oy + fy;
            if (cx < 0 || cy < 0 || cx >= size || cy >= size) return;
            for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(x0 + cx * scale + dx, y0 + cy * scale + dy, color, a);
        };
        const pieces = cell.ids.map(id => cell.placer.defs.get(id)).filter((def): def is AccessoryDefinition => !!def)
            .map(def => ({ def, pose: poseAt(cell.placer, def.id, frame, cell.offsets, cell.fit) }));
        const drawPiece = ({ def, pose }: (typeof pieces)[number]) => {
            if (!pose) return;
            // The drawing this facing shows: as authored, or its lens cut.
            const art = accessoryArt(def, pose.lenses);
            art.pixels.forEach((line, py) => {
                for (let px = 0; px < line.length; px++) {
                    const color = PALETTE[line[px]];
                    if (color) dot(Math.round(pose.x - art.pivot.x + px), Math.round(pose.y - art.pivot.y + py), rgb(color));
                }
            });
        };
        for (const piece of pieces) if (piece.pose?.layer === 'behind') drawPiece(piece);
        for (let y = 0; y < frame.height; y++) {
            for (let x = 0; x < frame.width; x++) {
                const i = (y * frame.width + x) * 4;
                if (frame.rgba[i + 3]) dot(x, y, [frame.rgba[i], frame.rgba[i + 1], frame.rgba[i + 2]], frame.rgba[i + 3]);
            }
        }
        for (const piece of pieces) if (piece.pose && piece.pose.layer !== 'behind') drawPiece(piece);
    }));
    if (opts.split) for (let y = 0; y < height; y++) for (let x = 0; x < gutter * scale; x++) put(opts.split * size * scale + x, y, [60, 52, 40]);
    return PNG.sync.write(png);
}

// ── Report ──────────────────────────────────────────────────────────────────

const FACING = (i: number) => PMD_DIRECTIONS[i];
const fmt = (p: Point | null) => (p ? `${dist(p).toFixed(1)} (${p.x >= 0 ? '+' : ''}${p.x.toFixed(1)}, ${p.y >= 0 ? '+' : ''}${p.y.toFixed(1)})` : '–');

export function report(results: readonly BodyResult[]): string {
    const cases = results.flatMap(r => r.cases);
    const lines: string[] = [];
    const bodies = results.length;
    const measured = cases.filter(c => c.before);
    const off = (c: Case, which: 'before' | 'after') => dist(c[which]) > OFF_PX;
    lines.push(`Bodies: ${bodies} (${results.filter(r => !r.body.key.includes(':')).length} species defaults incl. the Substitute, ${results.filter(r => r.body.key.includes(':')).length} forms and female bodies).`);
    lines.push(`Cases (body × facing × slot): ${cases.length}; measured: ${measured.length}. A case is OFF when its median miss over the frames of Idle and Walk is more than ${OFF_PX} art px.`, '');
    lines.push('| slot | measured | off before | off after | median miss before | median miss after |', '|---|---|---|---|---|---|');
    for (const slot of ['hat', 'face', 'neck'] as const) {
        const list = measured.filter(c => c.slot === slot);
        lines.push(`| ${slot} | ${list.length} | ${list.filter(c => off(c, 'before')).length} | ${list.filter(c => off(c, 'after')).length} | ${median(list.map(c => dist(c.before))).toFixed(1)} | ${median(list.map(c => dist(c.after))).toFixed(1)} |`);
    }
    lines.push('', '### By facing (hat and face, off before → after)', '', '| facing | hat | face |', '|---|---|---|');
    for (let facing = 0; facing < 8; facing++) {
        const cell = (slot: AccessorySlot) => {
            const list = measured.filter(c => c.slot === slot && c.facing === facing);
            return list.length ? `${list.filter(c => off(c, 'before')).length} → ${list.filter(c => off(c, 'after')).length} of ${list.length}` : '– (behind the head)';
        };
        lines.push(`| ${FACING(facing)} | ${cell('hat')} | ${cell('face')} |`);
    }
    lines.push('', '### Counts by cause (cases off before the fit)', '', '| cause | hat | face | neck | off after |', '|---|---|---|---|---|');
    const causes = new Map<string, Case[]>();
    for (const c of measured.filter(c => off(c, 'before') || c.cause.startsWith('per-frame'))) causes.set(c.cause, [...(causes.get(c.cause) ?? []), c]);
    for (const [cause, list] of [...causes].sort((a, b) => b[1].length - a[1].length)) {
        const n = (slot: AccessorySlot) => list.filter(c => c.slot === slot).length;
        lines.push(`| ${cause} | ${n('hat')} | ${n('face')} | ${n('neck')} | ${list.filter(c => off(c, 'after')).length} |`);
    }
    const hiddenSome = cases.filter(c => c.hiddenFrames > 0 && c.hiddenFrames < c.frames && c.slot !== 'face');
    const noDot = results.filter(r => r.frames.length > 0 && r.frames.every(f => !f.dots?.black?.length));
    lines.push('', `Bodies with no head dot on any frame (every piece hidden): ${noDot.length}${noDot.length ? ` (${noDot.map(r => r.body.key).join(', ')})` : ''}.`);
    lines.push(`Body × facing × slot cases where a piece blinks out on some frames (no dot on that frame): ${hiddenSome.length}.`);
    const mirror = mirrorReport(results);
    lines.push(`Mirroring: the default seats are mirrored left/right exactly; ${mirror.asymmetric} of ${mirror.pairs} body × slot × side pairs miss differently on the two sides by more than ${OFF_PX} px (a sheet whose left row is not a mirror of its right), and the fit seats each side from its own row.`);
    const hatWidth = probe('hat').pixels[0].length;
    const widths = results.map(r => median(r.cases.filter(c => c.slot === 'hat' && c.facing === 0).map(c => c.headWidth))).filter(Number.isFinite);
    lines.push(`Scale: a piece is drawn at its wearer's display scale (\`PokemonAccessoryRig\`), never at the head's size. Against the ${hatWidth}px top hat, ${widths.filter(w => w < hatWidth * 0.6).length} bodies have a head under 60% of its width from the front and ${widths.filter(w => w > hatWidth * 2.5).length} over 2.5×.`);
    lines.push('', '### Worst cases before the fit (median miss over Idle and Walk frames, art px)', '', '| # | body | facing | slot | before | after | worst frame after | cause |', '|---|---|---|---|---|---|---|---|');
    worst(results, 40).forEach((c, i) => {
        lines.push(`| ${i + 1} | ${c.name} (${c.key}) | ${FACING(c.facing)} | ${c.slot} | ${fmt(c.before)} | ${fmt(c.after)} | ${c.afterMax.toFixed(1)} | ${c.cause} |`);
    });
    lines.push('', '### Worst cases after the fit', '', '| # | body | facing | slot | after | worst frame | why it is left |', '|---|---|---|---|---|---|---|');
    [...measured].filter(c => c.slot !== 'neck').sort((a, b) => dist(b.after) - dist(a.after)).slice(0, 20).forEach((c, i) => {
        lines.push(`| ${i + 1} | ${c.name} (${c.key}) | ${FACING(c.facing)} | ${c.slot} | ${fmt(c.after)} | ${c.afterMax.toFixed(1)} | ${c.slot === 'face' ? 'eye read on some frames only' : 'crown moves frame to frame'} |`);
    });
    return lines.join('\n');
}

function mirrorReport(results: readonly BodyResult[]): { pairs: number; asymmetric: number } {
    let pairs = 0;
    let asymmetric = 0;
    for (const r of results) {
        for (const slot of ['hat', 'face'] as const) {
            for (const [right, left] of [[1, 7], [2, 6], [3, 5]] as const) {
                const a = r.cases.find(c => c.slot === slot && c.facing === right)?.before;
                const b = r.cases.find(c => c.slot === slot && c.facing === left)?.before;
                if (!a || !b) continue;
                pairs++;
                if (Math.hypot(a.x + b.x, a.y - b.y) > OFF_PX) asymmetric++;
            }
        }
    }
    return { pairs, asymmetric };
}

/** The hat and face cases furthest off before the fit. */
export function worst(results: readonly BodyResult[], count: number): Case[] {
    return results.flatMap(r => r.cases).filter(c => c.before && c.slot !== 'neck')
        .sort((a, b) => dist(b.before) - dist(a.before)).slice(0, count);
}

// ── The table ───────────────────────────────────────────────────────────────

export function tableSource(results: readonly BodyResult[]): string {
    const codes = new Map<string, string>();
    for (const r of results) codes.set(r.body.key, encodeBodyFit(r.fit));
    const entries: string[] = [];
    for (const [key, code] of [...codes].sort((a, b) => a[0].localeCompare(b[0]))) {
        // A form seated exactly like its species is left to the species' row (`cosmeticFitKeys`).
        const species = key.split(':')[0];
        if (key.includes(':') && codes.get(species) === code) continue;
        if (/^\.+$/.test(code)) continue;
        entries.push(`    '${key}': '${code}',`);
    }
    return [
        '// Generated by `pnpm run audit:cosmetics -- --write` (scripts/audit-cosmetic-placement.ts). Do not edit:',
        '// re-run it. Each body\'s hat and face seats, facing by facing, relative to the head dot',
        '// (`cosmetic-fit.ts` reads them; doc 45 §16.7).',
        '// The type is spelled here, not imported: `cosmetic-fit.ts` imports this file (lazily).',
        'export const COSMETIC_FIT: Readonly<Record<string, string>> = {',
        ...entries,
        '};',
        '',
    ].join('\n');
}

// ── Run ─────────────────────────────────────────────────────────────────────

// ── Eyewear: each lens against the eye it covers ────────────────────────────

/** A lens's box in frame pixels, `[x0, x1) × [y0, y1)`: its columns, and the rows it draws in them. */
export interface LensRect { x0: number; x1: number; y0: number; y1: number }

export function lensRect(pose: Point, art: AccessoryArt, lens: LensColumns): LensRect {
    let top = Infinity;
    let bottom = -Infinity;
    art.pixels.forEach((line, row) => {
        for (let c = lens.x; c < lens.x + lens.width; c++) {
            if (line[c] !== '.') {
                top = Math.min(top, row);
                bottom = Math.max(bottom, row);
            }
        }
    });
    const x0 = pose.x - art.pivot.x + lens.x;
    const y0 = pose.y - art.pivot.y;
    return { x0, x1: x0 + lens.width, y0: y0 + top, y1: y0 + bottom + 1 };
}

/** How far an eye (a pixel's index; its middle is +0.5) falls outside a lens box, across and down. 0 inside. */
export function eyeMiss(eye: Point, rect: LensRect): Point {
    const outside = (v: number, a: number, b: number) => (v < a ? v - a : v > b ? v - b : 0);
    return { x: outside(eye.x + 0.5, rect.x0, rect.x1), y: outside(eye.y + 0.5, rect.y0, rect.y1) };
}

/**
 * Per body and facing, a worn eyewear piece's lenses against the eyes they
 * cover (`--eyewear`, owner 2026-12-02): which drawing the facing shows, the
 * near and far lens boxes and the eyes relative to the head dot, and how far
 * each eye falls outside its lens. Medians over every Idle and Walk frame
 * whose eyes read; "in" counts the frames with the eye inside its lens. From
 * the front the near lens is the left one. A three-quarter view's near eye is
 * the one on the near lens's side; a profile's one eye is the near one, and
 * it has no far lens.
 */
export function eyewearReport(results: readonly BodyResult[], id: string): string {
    const def = CURRENT.defs.get(id);
    if (!def) return `no piece ${id}`;
    const lines = [`## Eyewear: ${id}, lenses against the eyes (frame px from the head dot; medians)`, ''];
    const box = (r: LensRect | null) => (r ? `x ${r.x0.toFixed(1)}..${r.x1.toFixed(1)}, y ${r.y0.toFixed(1)}..${r.y1.toFixed(1)}` : '–');
    const pt = (p: Point | null) => (p ? `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})` : '–');
    for (const r of results) {
        lines.push(`### ${r.body.name} (${r.body.key})`, '', '| facing | drawn | near lens | near eye | miss | in | far lens | far eye | miss | in |', '|---|---|---|---|---|---|---|---|---|---|');
        // The same frames in the same order as `measureBody` read them, so parts[facing][i] is frame i.
        const reading = readBody(Array.from({ length: 8 }, (_, f) => r.frames.filter(x => x.facing === f)));
        for (let facing = 0; facing < 8; facing++) {
            const rows: { drawn: string; near: LensRect; far: LensRect | null; nearEye: Point | null; farEye: Point | null }[] = [];
            const byFacing = r.frames.filter(f => f.facing === facing);
            byFacing.forEach((frame, i) => {
                const pose = poseAt(CURRENT, id, frame, r.offsets, r.fit);
                const dot = frame.dots?.black?.length ? {
                    x: frame.dots.black.reduce((a, p) => a + p.x, 0) / frame.dots.black.length,
                    y: frame.dots.black.reduce((a, p) => a + p.y, 0) / frame.dots.black.length,
                } : null;
                if (!pose || !dot) return;
                const art = accessoryArt(def, pose.lenses);
                if (!art.near) return;
                const rel = (rect: LensRect): LensRect => ({ x0: rect.x0 - dot.x, x1: rect.x1 - dot.x, y0: rect.y0 - dot.y, y1: rect.y1 - dot.y });
                const relEye = (p: Point | null | undefined) => (p ? { x: p.x - dot.x, y: p.y - dot.y } : null);
                const parts = reading.parts[facing][i];
                let nearEye: Point | null = null;
                let farEye: Point | null = null;
                if (facing === 0 && parts?.eyes) [nearEye, farEye] = parts.eyes;
                else if (facing === 2 || facing === 6) nearEye = parts?.eye ?? null;
                else if (facing === 1 || facing === 7) {
                    const pair = quarterEyePair(frame, facing);
                    if (pair) [nearEye, farEye] = pose.lenses?.near === 'right' ? [pair[1], pair[0]] : pair;
                }
                rows.push({
                    drawn: pose.lenses ? `${pose.lenses.view}, near ${pose.lenses.near}` : 'as authored',
                    near: rel(lensRect(pose, art, art.near)),
                    far: art.far ? rel(lensRect(pose, art, art.far)) : null,
                    nearEye: relEye(nearEye),
                    farEye: relEye(farEye),
                });
            });
            if (!rows.length) {
                lines.push(`| ${FACING(facing)} | not drawn | | | | | | | | |`);
                continue;
            }
            const med = (values: number[]) => median(values);
            const medRect = (list: LensRect[]): LensRect | null => (list.length ? {
                x0: med(list.map(x => x.x0)), x1: med(list.map(x => x.x1)), y0: med(list.map(x => x.y0)), y1: med(list.map(x => x.y1)),
            } : null);
            const medPt = (list: Point[]): Point | null => (list.length ? { x: med(list.map(p => p.x)), y: med(list.map(p => p.y)) } : null);
            const near = medRect(rows.map(x => x.near));
            const far = medRect(rows.flatMap(x => (x.far ? [x.far] : [])));
            const side = (pick: 'near' | 'far') => {
                const pairs = rows.flatMap(x => {
                    const eye = pick === 'near' ? x.nearEye : x.farEye;
                    const lens = pick === 'near' ? x.near : x.far;
                    return eye && lens ? [{ eye, miss: eyeMiss(eye, lens) }] : [];
                });
                const inside = pairs.filter(p => p.miss.x === 0 && p.miss.y === 0).length;
                return {
                    eye: medPt(pairs.map(p => p.eye)),
                    miss: pairs.length ? fmt(medPt(pairs.map(p => p.miss))) : '–',
                    in: pairs.length ? `${inside}/${pairs.length}` : '–',
                };
            };
            const n = side('near');
            const f = side('far');
            lines.push(`| ${FACING(facing)} | ${rows[0].drawn} | ${box(near)} | ${pt(n.eye)} | ${n.miss} | ${n.in} | ${box(far)} | ${pt(f.eye)} | ${f.miss} | ${f.in} |`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

function argValue(flag: string): string | undefined {
    const at = process.argv.indexOf(flag);
    if (at < 0) return undefined;
    const next = process.argv[at + 1];
    return next && !next.startsWith('--') ? next : '';
}

async function main(): Promise<void> {
    const base = assetBase({ script: 'audit-cosmetic-placement' });
    const cacheDir = process.env['PMD_COSMETIC_AUDIT_CACHE'] || join(homedir(), '.cache/pmd-online-cosmetic-audit');
    const cache = new AssetCache(base, cacheDir);
    const only = argValue('--only');
    // `--only` reads only those species' manifests: a handful of bodies need not fetch a thousand.
    const onlyDex = only ? new Set(only.split(',').map(key => Number(key.split(':')[0]))) : null;
    const dexNos = [0, ...Array.from({ length: MAX_DEX }, (_, i) => i + 1).filter(n => !MISSING_SPRITE_DEX_NOS.has(n))]
        .filter(n => !onlyDex || onlyDex.has(n));
    const bodies: BodyRef[] = [];
    for (let i = 0; i < dexNos.length; i += CONCURRENCY) {
        const batch = await Promise.all(dexNos.slice(i, i + CONCURRENCY).map(n => bodiesOf(cache, n)));
        bodies.push(...batch.flat());
    }
    const wanted = only ? bodies.filter(b => only.split(',').includes(b.id) || only.split(',').includes(b.key)) : bodies;
    const results: BodyResult[] = [];
    for (let i = 0; i < wanted.length; i += CONCURRENCY) {
        const batch = await Promise.all(wanted.slice(i, i + CONCURRENCY).map(async body => {
            const { frames, offsets } = await framesOf(cache, body);
            return measureBody(body, frames, offsets);
        }));
        results.push(...batch);
        if ((i / CONCURRENCY) % 10 === 0) console.error(`[audit-cosmetic-placement] ${results.length}/${wanted.length} bodies`);
    }
    console.log(process.argv.includes('--eyewear') ? eyewearReport(results, argValue('--look') || 'sunglasses') : report(results));
    const json = argValue('--json');
    if (json) writeFileSync(json, JSON.stringify(results.flatMap(r => r.cases), null, 1));
    if (process.argv.includes('--write')) {
        writeFileSync(FIT_FILE, tableSource(results));
        console.error(`[audit-cosmetic-placement] wrote ${FIT_FILE}`);
    }
    const before = argValue('--before');
    if (before) BEFORE = await placerFrom(before);
    const sheets = argValue('--sheets');
    if (sheets !== undefined) writeSheets(results, sheets || recordsDir('captures', 'cosmetic-placement'));
    const gallery = argValue('--gallery');
    if (gallery) {
        // Bodies one row each, all eight facings, as fitted (`--before-row` puts the before row
        // over it), wearing `--look` (default: the top hat and the sunglasses); `--look-rows`
        // gives each piece of the look its own row instead.
        const look = argValue('--look')?.split(',') ?? LOOK;
        const looks = process.argv.includes('--look-rows') ? look.map(id => [id]) : [look];
        const rows = gallery.split(',').map(key => results.find(x => x.body.key === key)).filter((r): r is BodyResult => !!r)
            .flatMap(r => looks.flatMap(ids => [...(process.argv.includes('--before-row') ? [false] : []), true].map(after => Array.from({ length: 8 }, (_, facing) => {
                const frame = r.frames.find(f => f.animation === 'Idle' && f.facing === facing && f.index === 0) ?? r.frames.find(f => f.facing === facing);
                const placer = after ? CURRENT : BEFORE;
                return frame ? { frame, offsets: r.offsets, fit: placer.fitOf?.(r.body.key) ?? r.fit, placer, ids } : null;
            }))));
        writeFileSync(argValue('--out') || '/tmp/gallery.png', contactSheet(rows, { scale: 3, cell: 44 }));
    }
    const inspect = argValue('--inspect');
    if (inspect) {
        // One body up close: before over after, facings 0-3 then 4-7.
        const r = results.find(x => x.body.key === inspect);
        if (r) {
            const ids = (argValue('--look') || LOOK.join(',')).split(',');
            const row = (after: boolean, from: number) => [0, 1, 2, 3].map(i => {
                const frame = r.frames.find(f => f.animation === 'Idle' && f.facing === from + i && f.index === 0);
                const placer = after ? CURRENT : BEFORE;
                return frame ? { frame, offsets: r.offsets, fit: placer.fitOf?.(r.body.key) ?? r.fit, placer, ids } : null;
            });
            writeFileSync(argValue('--out') || `/tmp/inspect-${inspect.replace(/[:/]/g, '_')}.png`,
                contactSheet([row(false, 0), row(true, 0), row(false, 4), row(true, 4)], { scale: 5, cell: 44 }));
        }
    }
}

const LOOK = ['top-hat', 'sunglasses'] as const;

function writeSheets(results: readonly BodyResult[], dir: string): void {
    mkdirSync(dir, { recursive: true });
    const byKey = new Map(results.map(r => [r.body.key, r]));
    const cell = (r: BodyResult, facing: number, after: boolean, ids: readonly string[] = LOOK): SheetCell | null => {
        const frame = r.frames.find(f => f.animation === 'Idle' && f.facing === facing && f.index === 0)
            ?? r.frames.find(f => f.facing === facing);
        const placer = after ? CURRENT : BEFORE;
        return frame ? { frame, offsets: r.offsets, fit: placer.fitOf?.(r.body.key) ?? r.fit, placer, ids } : null;
    };
    // The twenty worst: each case's body in its facing, before | after, with the piece of that slot.
    const seen = new Set<string>();
    const top = worst(results, 200).filter(c => {
        // One case per species: its forms and facings miss alike, and twenty rows of Zygarde review nothing.
        const id = c.key.split(':')[0];
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    }).slice(0, 20);
    const rows = top.map(c => {
        const r = byKey.get(c.key)!;
        return [cell(r, c.facing, false), cell(r, c.facing, true)];
    });
    // Two columns of ten, before | after each.
    const paired = rows.slice(0, 10).map((row, i) => [...row, ...(rows[i + 10] ?? [null, null])]);
    writeFileSync(join(dir, 'worst-20.png'), contactSheet(paired, { scale: 2, cell: 96, split: 2, anchorY: 0.7 }));
    writeFileSync(join(dir, 'worst-20.txt'), top.map((c, i) => `${i < 10 ? `left ${i + 1}` : `right ${i - 9}`}: ${c.name} (${c.key}) ${FACING(c.facing)} — ${c.slot} ${fmt(c.before)} → ${fmt(c.after)}`).join('\n') + '\n');
    // Every starter, all eight facings: before above after.
    const byName = new Map(results.filter(r => !r.body.key.includes(':')).map(r => [r.body.name, r.body.key]));
    const starters = PARTNER_CANDIDATES.map(name => byName.get(name)).filter((id): id is string => !!id);
    const half = Math.ceil(starters.length / 2);
    for (const [part, ids] of [['a', starters.slice(0, half)], ['b', starters.slice(half)]] as const) {
        const before = ids.map(id => byKey.get(id)).filter((r): r is BodyResult => !!r)
            .map(r => Array.from({ length: 8 }, (_, f) => cell(r, f, false)));
        const after = ids.map(id => byKey.get(id)).filter((r): r is BodyResult => !!r)
            .map(r => Array.from({ length: 8 }, (_, f) => cell(r, f, true)));
        writeFileSync(join(dir, `starters-${part}.png`), contactSheet(before.map((row, i) => [...row, ...after[i]]), { scale: 2, cell: 44, split: 8 }));
    }
    writeFileSync(join(dir, 'starters.txt'), starters.map(id => `${id} ${byKey.get(id)?.body.name ?? '?'}`).join('\n') + '\n');
    console.error(`[audit-cosmetic-placement] sheets in ${dir}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(err => {
        console.error(err);
        process.exit(1);
    });
}
