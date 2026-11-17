import { BALANCE } from '../../../shared/config/balance.config';
import { FLOWER_STAGE_LADDER } from '../../../shared/config/flower-genetics';
import type { FlowerColour, FlowerStage } from '../../../shared/config/flower-genetics';
import { asCrop, asFlower, dryDays } from '../../../shared/lib/garden/garden';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { GardenEvent } from '../../../shared/types/records/garden';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * The garden as the F3 menu's Garden panel reads it (owner request
 * 2026-11-04: "dev controls … so I can see how it all progresses"). PURE:
 * the rows are worked out from a layout and a day key with the same rules
 * the day roll uses (`rollGarden`: one rung per watered day, a dry bloom
 * wilts on its `flowerWiltDays`th dry morning and dies on its
 * `flowerDeathDays`th), so the readout can never disagree with the roll.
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
    /** Watered (or rained on) on the garden's day: it climbs a rung at the next roll. */
    readonly wateredToday: boolean;
    /** Days since it last drank (`dryDays`). */
    readonly dryDays: number;
    /** Watered days to its next rung; null at bloom (a bloom stays a bloom). */
    readonly toNextStage: number | null;
    /** Watered days to bloom (ripe, for a crop); 0 at bloom. */
    readonly toBloom: number;
    /** What thirst does to it next, and in how many unwatered rolls; null when nothing can. */
    readonly thirst: { readonly kind: 'wilts' | 'dies'; readonly inDays: number } | null;
    readonly x: number;
    readonly y: number;
}

/** Every flower and crop bed in `rooms`, in room order then reading order. */
export function gardenReadout(rooms: readonly RoomLayout[], dayKey: string | null): GardenReadoutRow[] {
    const out: GardenReadoutRow[] = [];
    for (const room of rooms) {
        const placed = [...room.placed].sort((a, b) => a.y - b.y || a.x - b.x);
        for (const item of placed) {
            const row = readoutRow(room.id, item, dayKey);
            if (row) out.push(row);
        }
    }
    return out;
}

function readoutRow(roomId: string, item: PlacedItem, dayKey: string | null): GardenReadoutRow | null {
    const flower = asFlower(item);
    const crop = flower ? undefined : asCrop(item);
    const state = flower?.state ?? crop?.state;
    if (!state) return null;
    const dry = dayKey ? dryDays(state, dayKey) : 0;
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
        toNextStage: state.stage === 'bloom' ? null : 1,
        toBloom: rungsToBloom(state.stage),
        thirst: flower ? thirstAhead(state, dry) : null,
        x: item.x,
        y: item.y,
    };
}

/** Watered days from `stage` to bloom: a wilted flower comes back as a bloom on one. */
export function rungsToBloom(stage: FlowerStage): number {
    if (stage === 'wilted') return 1;
    const index = FLOWER_STAGE_LADDER.indexOf(stage);
    return index < 0 ? FLOWER_STAGE_LADDER.length - 1 : FLOWER_STAGE_LADDER.length - 1 - index;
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
 * Every flower and crop bed in `room` back to a fresh seed planted on
 * `dayKey`, unwatered — the panel's "Reset garden". Genes are KEPT: a
 * bred seedling stays the cross it was, so a reset replays growth without
 * erasing what breeding found. Weeds and every other piece are untouched,
 * a bed that is already today's dry seed is kept as the same object, and the
 * SAME room comes back when there is nothing to reset.
 */
export function resetGardenRoom(room: RoomLayout, dayKey: string): RoomLayout {
    let changed = false;
    const placed = room.placed.map(item => {
        const state = asFlower(item)?.state ?? asCrop(item)?.state;
        if (!state) return item;
        if (state.stage === 'seed' && !state.wateredDay && state.birthDay === dayKey) return item;
        changed = true;
        const next: FlowerState = { genes: state.genes, stage: 'seed', birthDay: dayKey };
        return { ...item, state: next };
    });
    return changed ? { ...room, placed } : room;
}
