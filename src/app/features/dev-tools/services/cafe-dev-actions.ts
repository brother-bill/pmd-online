import { BALANCE } from '../../../shared/config/balance.config';
import type { KitchenState } from '../../restaurant/lib/kitchen/kitchen-machine';
import { devSpawnBlocked } from '../../restaurant/lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../restaurant/lib/kitchen/kitchen-protocol';
import type { RestaurantCheckpoint } from '../../restaurant/lib/kitchen/kitchen-run';
import { UPGRADE_IDS, upgradeMax } from '../../restaurant/lib/kitchen/kitchen-run';

/**
 * Spinda's Café's Dev tools buttons (Dev tools → Café, #4264 item 13), the
 * ones that need the live café scene: start a run on any day with every
 * upgrade bought, wear any cosmetic, and, in a running service, spawn a
 * customer group or end the service now. *Unlock everything* is a save
 * write with no scene in it (`RestaurantRecordsService.devUnlockEverything`).
 *
 * The two service buttons are HOST inputs (`devSpawn`, `devClose` in
 * `kitchen-protocol.ts`): the scene hands them to the session, which puts
 * them in the next frame it closes, so every client of a party applies them
 * on the same tick. Only the host frames, so a party guest's press is refused.
 *
 * The hub reaches them the way it reaches the dungeon's
 * (`dungeon-dev-actions.ts`): the live scene, duck-typed. The method is
 * `cafeDevAction`, NOT `devAction`, so neither hub section can mistake the
 * other's scene for its own.
 */
export type CafeDevAction =
    /** A run's checkpoint on day `day` (1–10) with every upgrade bought, kept on the save and started. */
    | { kind: 'startRun'; day: number }
    /** Wear cosmetic `id` in its slot (awning, cloth or sign). */
    | { kind: 'wear'; id: string }
    /** A group of one or two walks in now, one dish per member (`''`: the kitchen's own pick). */
    | { kind: 'spawn'; order: string[] }
    /** The running service closes now, as if the room had emptied (a run's day is settled). */
    | { kind: 'close' };

/** Why a café button did nothing. */
export type CafeDevRefusal =
    | 'gate'
    | 'not-in-cafe'
    /** A service is running (or the room is not standing yet): a run starts from the lobby. */
    | 'in-service'
    /** One of the café's own dialogs is open (Spinda's board, the chef's table): close it first. */
    | 'busy'
    /** Not a day a run has. */
    | 'bad-day'
    /** The crew bot won none of the day-1 seeds the planted run is built from (`debugPlantRun`). */
    | 'no-win'
    /** No such cosmetic. */
    | 'unknown-cosmetic'
    /** The cosmetic is not owned: *Unlock everything* owns them all. */
    | 'not-owned'
    /** The save write failed (the console has it). */
    | 'failed'
    /** No service is taking customers: in the lobby, the countdown, planning, or after the doors closed. */
    | 'no-service'
    /** In a party, only the kitchen's host frames: this client is a cook or a watcher. */
    | 'not-host'
    /** Every table taken and the queue full: a scheduled group would be turned away too. */
    | 'door-full'
    /** A dish today's recipes do not cook. */
    | 'bad-dish';

/** A dev group's size: one or two, as every customer group is. */
export const CAFE_DEV_GROUP_MAX = 2;

/** The days a dev run may start on: 1 to the run's last. */
export const CAFE_DEV_DAYS: number = BALANCE.restaurant.run.days;

/** Every upgrade the till sells, each as many times as a run may own it, in the machine's order (sorted). */
export function everyUpgrade(): string[] {
    return UPGRADE_IDS.flatMap(id => Array.from({ length: upgradeMax(id) }, () => id)).sort();
}

/**
 * The dev run's checkpoint: `won` (a run's day-2 planning, as
 * `botWonCheckpoint` earned it) moved to day `day`'s planning, with every
 * upgrade bought. The days before it are the won day's row again, renumbered,
 * because a checkpoint's ledger has to hold exactly the days played
 * (`parseRestaurantCheckpoint`); the run summary will show them as played.
 * Day 1 has an empty ledger, so the run starts at a planning phase before
 * its first day: the upgrades can be laid out before the doors open.
 */
export function devRunCheckpoint(won: RestaurantCheckpoint, day: number, savedAt: number): RestaurantCheckpoint {
    const row = won.ledger[0];
    const ledger = row ? Array.from({ length: day - 1 }, (_, i) => ({ ...row, mods: [...row.mods], day: i + 1 })) : [];
    return { ...structuredClone(won), day, savedAt, upgrades: everyUpgrade(), ledger };
}

/** The slice of the café's running service (`KitchenLink`) the service buttons need. */
export interface CafeDevKitchen {
    /** This client frames the service (solo: always). */
    readonly isHost: boolean;
    readonly state: KitchenState;
    /** One host input into the next frame; false when this client does not frame. */
    host(input: KitchenHostInput): boolean;
}

/**
 * *Spawn group* / *End service*: `devSpawn` / `devClose` into the next frame
 * the host closes (`kitchen-protocol.ts`), so every client of a party applies
 * them on one tick. `kitchen` is the running service, null in the lobby.
 * Only the host frames, so a party cook or a watcher is refused, and the
 * spawn is checked by the reducer's own rule (`devSpawnBlocked`) first, so a
 * press that every client would ignore says why instead.
 */
export function sendCafeServiceAction(
    kitchen: CafeDevKitchen | null,
    action: Extract<CafeDevAction, { kind: 'spawn' | 'close' }>,
): CafeDevRefusal | null {
    if (!kitchen) return 'no-service';
    if (!kitchen.isHost) return 'not-host';
    const state = kitchen.state;
    if (action.kind === 'close') {
        if (state.phase !== 'countdown' && state.phase !== 'service' && state.phase !== 'lastOrders') return 'no-service';
        return kitchen.host({ kind: 'devClose' }) ? null : 'not-host';
    }
    const order = action.order.slice(0, CAFE_DEV_GROUP_MAX);
    const blocked = devSpawnBlocked(state, order);
    if (blocked === 'closed') return 'no-service';
    if (blocked === 'dish') return 'bad-dish';
    if (blocked === 'full') return 'door-full';
    return kitchen.host({ kind: 'devSpawn', order }) ? null : 'not-host';
}

/** The slice of the live scene a café button needs: only `RestaurantScene` has it. */
interface CafeDevScene {
    cafeDevAction(action: CafeDevAction): Promise<CafeDevRefusal | null>;
}

function isCafeDevScene(scene: unknown): scene is CafeDevScene {
    return (
        typeof scene === 'object' &&
        scene !== null &&
        typeof (scene as { cafeDevAction?: unknown }).cafeDevAction === 'function'
    );
}

/** Is the live scene the café, whose section the hub shows? */
export function isCafeScene(scene: unknown): boolean {
    return isCafeDevScene(scene);
}

/** Press a café button on whatever scene is live. */
export async function runCafeDevAction(scene: unknown, action: CafeDevAction): Promise<CafeDevRefusal | null> {
    if (!isCafeDevScene(scene)) return 'not-in-cafe';
    return scene.cafeDevAction(action);
}
