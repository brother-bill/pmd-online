import type { KitchenSfx } from '../../../../shared/config/kitchen-sfx.config';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { patienceStage, vesselBand, vesselStage } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { CustomerState, KitchenItem, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';

/** A group whose patience is running (`customer-cues.ts`' set). */
const PATIENT_PHASES: ReadonlySet<CustomerState['phase']> = new Set(['queue', 'waiting', 'ordered']);

/**
 * Which of the kitchen's ten sounds (`KITCHEN_SFX`, doc 45 §5.4) the room
 * made between two states — pure and Phaser-free, like `kitchenFxCues`, and
 * for the same reason a DIFF: the machine keeps no event list, and `prev`
 * may be several ticks back, so everything compares ids, counts and stages.
 *
 * Every chef's work is heard, not just this client's — a friend chopping on
 * the next board is part of the room. The one exception is this client's
 * OWN knife strokes: those play at the stroke edge, on the press itself
 * (`FxLayer.submitted`, §3.5 "sound on the press"), so the state's echo of
 * them a round trip later is not played a second time.
 *
 * Each sound is listed once however many things made it (two orders taken
 * in one tick are one bell); the layer's throttle does the rest.
 */
export function kitchenSoundCues(
    grid: Pick<KitchenGrid, 'stations'>,
    prev: KitchenState,
    state: KitchenState,
    self: number,
): KitchenSfx[] {
    const cues = new Set<KitchenSfx>();
    // A new grid (a planning buy, a layout commit) re-indexes the cells: no station diff across it.
    if (prev.cells.length === state.cells.length && state.cells.length === grid.stations.length) {
        stationCues(grid, prev, state, self, cues);
    }
    newItemCues(prev, state, cues);
    customerCues(prev, state, cues);
    return [...cues];
}

function stationCues(
    grid: Pick<KitchenGrid, 'stations'>,
    prev: KitchenState,
    state: KitchenState,
    self: number,
    cues: Set<KitchenSfx>,
): void {
    grid.stations.forEach((station, at) => {
        const now = state.cells[at];
        const was = prev.cells[at];
        switch (station.kind) {
            case 'board': {
                // The knife: the ingredient's chop work went up. Hold-to-chop
                // rises every tick; the layer's throttle makes that a rhythm.
                const item = state.items[now.holds[0]];
                const before = prev.items[now.holds[0]];
                if (item?.kind !== 'ing' || !before || item.progress <= before.progress) return;
                const byOwnStrokes = now.worker === self && state.chefs[self]?.stroke !== undefined;
                if (!byOwnStrokes) cues.add('chop');
                return;
            }
            case 'sink':
                // Hands in the water, and each plate that comes out clean.
                if ((now.worker >= 0 && was.worker < 0) || now.count < was.count) cues.add('wash');
                // A stack of dirty plates set down in it.
                if (now.count > was.count) cues.add('plateClink');
                return;
            case 'rack':
                if (now.count !== was.count) cues.add('plateClink');
                return;
            case 'table':
                // Dirty plates bussed off it.
                if (now.count < was.count) cues.add('plateClink');
                return;
            case 'bell':
                // Rung: its cooldown was set again.
                if (now.progress > was.progress) cues.add('orderBell');
                return;
            case 'stove': {
                const vessel = state.items[now.holds[0]];
                if (!isPotOrPan(vessel)) return;
                // A timed dish ticks as it crosses into each band, so a cook
                // across the room hears "rare… medium… well done".
                const band = vesselBand(state, vessel);
                const before = prev.items[vessel.id];
                if (band !== null && band >= 0 && before && prev.cells[at].holds[0] === vessel.id) {
                    const was = vesselBand(prev, before);
                    if (was !== null && band > was) cues.add('doneness');
                }
                if (vesselStage(state, vessel) !== 'cooking') return;
                // It started cooking HERE: just set on the stove, or its first ingredient just went in.
                const wasHere = prev.cells[at].holds[0] === vessel.id;
                if (wasHere && before && vesselStage(prev, before) !== 'empty') return;
                cues.add(vessel.kind === 'pan' ? 'sizzle' : 'boilBubble');
                return;
            }
            default:
                return;
        }
    });
}

/** A stew or fry poured onto a plate (a new `mix`), or a bottle off the juice press. */
function newItemCues(prev: KitchenState, state: KitchenState, cues: Set<KitchenSfx>): void {
    for (const item of Object.values(state.items)) {
        if (!prev.items[item.id] && (item.kind === 'mix' || item.kind === 'bottle')) cues.add('pour');
    }
}

function customerCues(prev: KitchenState, state: KitchenState, cues: Set<KitchenSfx>): void {
    const ordersBefore = new Map(prev.orders.map(order => [order.id, order]));
    for (const order of state.orders) {
        const was = ordersBefore.get(order.id);
        // An order taken: the ticket goes up to the kitchen.
        if (!was) cues.add('orderBell');
        else if (order.served && !was.served) cues.add('customerHappy');
    }
    const before = new Map(prev.customers.map(group => [group.id, group]));
    for (const group of state.customers) {
        const was = before.get(group.id);
        if (group.angry && !was?.angry) cues.add('customerCross');
        // Gone cross (the red face) while still waiting — `customerEvents`' rule for the spoken line.
        if (
            was &&
            !group.angry &&
            group.phase === was.phase &&
            PATIENT_PHASES.has(group.phase) &&
            patienceStage(group) === 2 &&
            patienceStage(was) < 2
        ) {
            cues.add('customerCross');
        }
    }
    // Turned away at a full door.
    if (state.score.lost > prev.score.lost) cues.add('customerCross');
}

function isPotOrPan(item: KitchenItem | undefined): item is KitchenItem & { kind: 'pot' | 'pan' } {
    return item?.kind === 'pot' || item?.kind === 'pan';
}
