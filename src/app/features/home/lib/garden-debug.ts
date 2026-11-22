import { BALANCE } from '../../../shared/config/balance.config';
import type { FlowerColour, FlowerStage } from '../../../shared/config/flower-genetics';
import { asCrop, asFlower, dryDays } from '../../../shared/lib/garden/garden';
import { HOUR_MS, bloomedAtMs, growMsFor, isGrowingStage, nextStageAtMs } from '../../../shared/lib/garden/garden-growth';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { GardenEvent } from '../../../shared/types/records/garden';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * The garden as the F3 menu's Garden panel reads it (owner request
 * 2026-11-04: "dev controls … so I can see how it all progresses"). PURE:
 * the rows are worked out from a layout, a day key and an instant with the
 * same rules the garden uses (#4607: growth on the server clock,
 * `garden-growth.ts`; a dry bloom wilts on its `flowerWiltDays`th dry
 * morning and dies on its `flowerDeathDays`th), so the readout can never
 * disagree with the garden.
 */

/** One plant on the plot, as the panel lists it. */
export interface GardenReadoutRow {
    readonly roomId: string;
    readonly instanceId: string;
    readonly furnitureId: string;
    readonly kind: 'flower' | 'crop';
    /** The flower species, or the crop's id. */
    readonly species: string;
    /** A flower's colour; null for a crop. */
    readonly colour: FlowerColour | null;
    /** A flower's genotype (`rYW`); null for a crop. */
    readonly genes: string | null;
    readonly stage: FlowerStage;
    /** Watered (or rained on) on the garden's day: a growing bed has had its boost. */
    readonly wateredToday: boolean;
    /** Days since it last drank (`dryDays`). */
    readonly dryDays: number;
    /** Hours of server time to its next rung; null at bloom or wilt, or before it is planted on a trusted clock. */
    readonly toNextStageHours: number | null;
    /** Hours to bloom (ripe, for a crop); 0 at bloom, null before it is planted on a trusted clock. */
    readonly toBloomHours: number | null;
    /** When it was planted on the server clock (epoch ms), or null while it waits for a trusted one. */
    readonly plantedAt: number | null;
    /** What thirst does to it next, and in how many unwatered rolls; null when nothing can. */
    readonly thirst: { readonly kind: 'wilts' | 'dies'; readonly inDays: number } | null;
    readonly x: number;
    readonly y: number;
}

/** Every flower and crop bed in `rooms` at `nowMs`, in room order then reading order. */
export function gardenReadout(rooms: readonly RoomLayout[], dayKey: string | null, nowMs: number): GardenReadoutRow[] {
    const out: GardenReadoutRow[] = [];
    for (const room of rooms) {
        const placed = [...room.placed].sort((a, b) => a.y - b.y || a.x - b.x);
        for (const item of placed) {
            const row = readoutRow(room.id, item, dayKey, nowMs);
            if (row) out.push(row);
        }
    }
    return out;
}

function readoutRow(roomId: string, item: PlacedItem, dayKey: string | null, nowMs: number): GardenReadoutRow | null {
    const flower = asFlower(item);
    const crop = flower ? undefined : asCrop(item);
    const state = flower?.state ?? crop?.state;
    if (!state) return null;
    const growMs = growMsFor(item.furnitureId);
    const dry = dayKey ? dryDays(state, dayKey, growMs) : 0;
    const next = nextStageAtMs(state, growMs);
    const bloomAt = bloomedAtMs(state, growMs);
    return {
        roomId,
        instanceId: item.instanceId,
        furnitureId: item.furnitureId,
        kind: flower ? 'flower' : 'crop',
        species: flower?.species ?? crop!.crop,
        colour: flower?.colour ?? null,
        genes: flower ? state.genes : null,
        stage: state.stage,
        wateredToday: !!dayKey && state.wateredDay === dayKey,
        dryDays: dry,
        toNextStageHours: next === null ? null : hoursUntil(next, nowMs),
        toBloomHours: !isGrowingStage(state.stage) ? 0 : bloomAt === null ? null : hoursUntil(bloomAt, nowMs),
        plantedAt: state.plantedAt ?? null,
        thirst: flower ? thirstAhead(state, dry) : null,
        x: item.x,
        y: item.y,
    };
}

/** Hours from `nowMs` to `atMs`, to a tenth, never negative (a past threshold settles at once). */
function hoursUntil(atMs: number, nowMs: number): number {
    return Math.max(0, Math.round(((atMs - nowMs) / HOUR_MS) * 10) / 10);
}

/**
 * What the next unwatered rolls do to a flower: a bloom wilts, a wilt
 * dies to weeds. Only those two stages are ever touched by thirst; a seed,
 * sprout or bud simply waits. `inDays` is at least one: a roll is the
 * only thing that can wilt anything.
 */
function thirstAhead(state: FlowerState, dry: number): GardenReadoutRow['thirst'] {
    if (state.stage === 'bloom') return { kind: 'wilts', inDays: Math.max(1, BALANCE.flowerWiltDays - dry) };
    if (state.stage === 'wilted') return { kind: 'dies', inDays: Math.max(1, BALANCE.flowerDeathDays - dry) };
    return null;
}

/** A roll's report, in the shape the panel needs (`GardenRollReport`'s fields). */
export interface GardenRollSummaryInput {
    readonly dayKey: string;
    readonly events: readonly GardenEvent[];
    readonly firstBlooms?: readonly { readonly species: string; readonly colour: string }[];
    readonly rained?: boolean;
}

/**
 * One line per thing a roll did, oldest first, for the panel's "last roll"
 * list. A colour entering the Ledger for the first time says so: that is
 * the breeding payoff a tester is waiting to see.
 */
export function gardenRollLines(report: GardenRollSummaryInput): string[] {
    const fresh = new Set((report.firstBlooms ?? []).map(entry => `${entry.species}:${entry.colour}`));
    const lines: string[] = [];
    if (report.rained) lines.push(`${report.dayKey}: it rained (every plant drank)`);
    for (const event of report.events) {
        const day = event.dayKey ?? report.dayKey;
        const what = `${event.colour ? `${event.colour} ` : ''}${event.species}`;
        switch (event.kind) {
            case 'grew':
                lines.push(`${day}: ${what} grew to ${event.stage ?? '?'}`);
                break;
            case 'bloomed': {
                const isNew = event.colour && fresh.has(`${event.species}:${event.colour}`);
                lines.push(`${day}: ${what} bloomed${isNew ? ' (NEW color for the Ledger)' : ''}`);
                break;
            }
            case 'seeded': {
                const at = event.cell ? ` at ${event.cell.x},${event.cell.y}` : '';
                lines.push(`${day}: bred a ${what} seedling${at}`);
                break;
            }
            case 'wilted':
                lines.push(`${day}: ${what} wilted (water it today to save it)`);
                break;
            case 'died':
                lines.push(`${day}: ${what} died to weeds`);
                break;
        }
    }
    return lines;
}

/**
 * Every flower and crop bed in `room` back to a fresh mound born on `dayKey`
 * and planted at `plantedAtMs` (#4607; undefined on an untrusted clock, and
 * then the first trusted settle plants it), unwatered — the panel's "Reset
 * garden". Genes are KEPT: a bred seedling stays the cross it was, so a reset
 * replays growth without erasing what breeding found. Weeds and every other
 * piece are untouched, a bed that is already exactly that mound is kept as
 * the same object, and the SAME room comes back when there is nothing to
 * reset.
 */
export function resetGardenRoom(room: RoomLayout, dayKey: string, plantedAtMs?: number): RoomLayout {
    let changed = false;
    const planted = plantedAtMs === undefined || !Number.isFinite(plantedAtMs) ? undefined : Math.max(0, Math.round(plantedAtMs));
    const placed = room.placed.map(item => {
        const state = asFlower(item)?.state ?? asCrop(item)?.state;
        if (!state) return item;
        if (
            state.stage === 'seed' && !state.wateredDay && state.birthDay === dayKey &&
            !state.boostMs && state.plantedAt === planted
        ) return item;
        changed = true;
        const next: FlowerState = { genes: state.genes, stage: 'seed', birthDay: dayKey };
        if (planted !== undefined) next.plantedAt = planted;
        return { ...item, state: next };
    });
    return changed ? { ...room, placed } : room;
}
