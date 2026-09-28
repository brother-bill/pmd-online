import type { KitchenSoundKey } from '../../shared/config/kitchen-sfx.config';
import type { KitchenGrid, StationDef } from '../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import { BALANCE } from '../../shared/config/balance.config';
import { kitchenFxCues, VESSEL_SIGNALS } from '../../core/scenes/restaurant/fx/fx-cues';
import { customerEvents } from '../../core/scenes/restaurant/customers/customer-cues';
import { stationNameKey } from '../../core/scenes/restaurant/stations/stations-view';
import { stationTag, stationTagKey } from '../../core/scenes/restaurant/stations/station-tags';
import { stationPrompt } from '../../core/scenes/restaurant/stations/prompts/prompt-model';
import type { WorkMode } from '../../core/scenes/restaurant/input/work/work-mode';
import { getItemDef } from '../../shared/config/item-registry';
import { UI_SFX_VOLUME } from '../../shared/config/ui-sfx.config';

export interface Cafe3dStationLabel {
    readonly nameKey: string;
    readonly params?: Readonly<Record<string, string>>;
}

export interface Cafe3dTargetCue {
    readonly cell: number;
    readonly station: Cafe3dStationLabel | null;
    readonly prompt: {
        readonly verb: 'interact' | 'work' | null;
        readonly mark: '↑↓' | '✓' | '!' | null;
        readonly word: string | null;
        readonly notches?: { readonly done: number; readonly need: number };
    } | null;
    readonly customer: KitchenState['customers'][number]['phase'] | null;
}

export type Cafe3dSoundSource =
    | { readonly kind: 'cell'; readonly cell: number }
    | { readonly kind: 'units'; readonly x: number; readonly y: number };

export interface Cafe3dSoundCue {
    readonly key: KitchenSoundKey;
    readonly volume: number;
    readonly source: Cafe3dSoundSource;
}

/**
 * The one description of what the 3D chef is facing. The canvas and its DOM
 * target label use this same result, so a visible marker cannot disagree with
 * the cell an `ia` intent will receive.
 */
export function cafe3dTargetCue(
    state: KitchenState,
    grid: KitchenGrid,
    target: number,
    mode: WorkMode = 'alternate',
): Cafe3dTargetCue | null {
    if (target < 0 || target >= grid.kinds.length) return null;
    const stationIndex = grid.stationAt[target] ?? -1;
    const station = stationIndex >= 0 ? grid.stations[stationIndex] : undefined;
    const group = stationIndex >= 0
        ? state.customers.find(candidate => candidate.table === stationIndex && candidate.phase !== 'leaving')
        : undefined;
    const prompt = stationPrompt(state, grid, target, 0, mode, state.chefs[0]?.work === target);
    return {
        cell: target,
        station: station ? stationLabel(state, station, stationIndex) : null,
        prompt: prompt
            ? { verb: prompt.verb, mark: prompt.mark, word: prompt.word, ...(prompt.notches ? { notches: prompt.notches } : {}) }
            : null,
        customer: group?.phase ?? null,
    };
}

/** The exact adjacent cell used by both the 3D target marker and its `ia` intent. */
export function cafe3dFacingCell(state: KitchenState, grid: KitchenGrid, chefIndex = 0): number {
    const chef = state.chefs[chefIndex];
    if (!chef) return -1;
    const xHere = Math.floor(chef.x / BALANCE.restaurant.cellUnits);
    const yHere = Math.floor(chef.y / BALANCE.restaurant.cellUnits);
    if (xHere < 0 || yHere < 0 || xHere >= grid.w || yHere >= grid.h) return -1;
    const [dx, dy] = ({
        1: [0, -1], 2: [1, -1], 3: [1, 0], 4: [1, 1],
        5: [0, 1], 6: [-1, 1], 7: [-1, 0], 8: [-1, -1],
    } as Readonly<Record<number, readonly [number, number]>>)[chef.face] ?? [0, 1];
    const x = xHere + dx;
    const y = yHere + dy;
    return x < 0 || y < 0 || x >= grid.w || y >= grid.h ? -1 : y * grid.w + x;
}

/** State transitions the 3D renderer can make audible without a second mixer. */
export function cafe3dSoundCues(
    grid: Pick<KitchenGrid, 'stations' | 'tables'>,
    previous: KitchenState,
    state: KitchenState,
): Cafe3dSoundCue[] {
    const cues: Cafe3dSoundCue[] = [];
    for (const cue of kitchenFxCues(grid, previous, state)) {
        if (cue.kind !== 'stove') continue;
        const signal = VESSEL_SIGNALS[cue.stage];
        if (!signal.sfx) continue;
        cues.push({
            key: signal.sfx,
            volume: cue.stage === 'done' ? UI_SFX_VOLUME.textConfirm : UI_SFX_VOLUME.menuNav,
            source: { kind: 'cell', cell: grid.stations[cue.station].c },
        });
    }

    const before = new Map(previous.customers.map(group => [group.id, group]));
    for (const group of state.customers) {
        const was = before.get(group.id);
        const member = group.members[0];
        if (!member) continue;
        if (group.phase === 'waiting' && was?.phase !== 'waiting') {
            cues.push({ key: 'menuSelect', volume: UI_SFX_VOLUME.menuNav, source: { kind: 'units', x: member.x, y: member.y } });
        } else if (group.angry && !was?.angry) {
            cues.push({ key: 'menuCancel', volume: UI_SFX_VOLUME.menuNav, source: { kind: 'units', x: member.x, y: member.y } });
        }
    }
    for (const served of customerEvents(grid, previous, state).served) {
        const table = grid.stations[served.table];
        if (table) cues.push({ key: 'menuConfirm', volume: UI_SFX_VOLUME.textConfirm, source: { kind: 'cell', cell: table.c } });
    }

    previous.chefs.forEach((chef, index) => {
        const next = state.chefs[index];
        if (!next || next.held === chef.held) return;
        cues.push({
            key: next.held >= 0 ? 'menuConfirm' : 'menuCancel',
            volume: UI_SFX_VOLUME.textConfirm,
            source: { kind: 'units', x: next.x, y: next.y },
        });
    });
    return cues;
}

/**
 * Stereo pan for a source in world space. Three.js owns the camera pose, but
 * the café's short cues only need a stable left/right image; distance remains
 * a visual concern and the global SFX setting remains the volume authority.
 */
export function cafe3dPanFor(
    source: { readonly x: number; readonly z: number },
    listener: {
        readonly x: number;
        readonly z: number;
        readonly rightX?: number;
        readonly rightZ?: number;
    },
): number {
    const dx = source.x - listener.x;
    const dz = source.z - listener.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.0001) return 0;
    const rightX = listener.rightX ?? 1;
    const rightZ = listener.rightZ ?? 0;
    return Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / distance));
}

function stationLabel(state: KitchenState, station: StationDef, stationIndex: number): Cafe3dStationLabel {
    if (station.kind === 'stove') {
        const tag = stationTag(state, station, stationIndex);
        return { nameKey: 'story.restaurant.station.stoveOf', params: { vessel: stationTagKey(tag ?? 'stove') } };
    }
    if (station.kind === 'crate') {
        return {
            nameKey: 'story.restaurant.station.crateOf',
            params: { item: getItemDef(station.crate)?.name ?? (station.crate || 'ingredient') },
        };
    }
    return { nameKey: stationNameKey(station.kind) };
}
