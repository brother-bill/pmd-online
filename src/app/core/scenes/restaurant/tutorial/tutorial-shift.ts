import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenChefSeat, KitchenSetup } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { PmdRestaurantRecord } from '../../../../shared/lib/economy/restaurant-records';

/**
 * Spinda's tutorial shift (doc 45 §5.3, D3) — the café's unlock scene.
 *
 * The gate (Charter + Tiny Woods, or Bronze rank) opens the DOOR; what opens
 * the KITCHEN is this: Spinda asks for a hand with a one-dish (the steak),
 * one-minute solo service in the Open Kitchen (the room the player walked
 * into, so the room never changes under them), under the relaxed-patience assist so nobody
 * walks out on a first shift. Whatever the result, finishing it writes the
 * café's `tutorialDone` and the feature's beat (`square.restaurant`) — the
 * shift is that beat's single writer, so the café never goes grey again.
 *
 * It is an ordinary one-day `KitchenSetup` (no `run`), so it runs the same
 * machine, the same loopback and the same results as any service — and it
 * pays, once, like one.
 */

const T = BALANCE.restaurant.tutorial;

/** Has this player still to work Spinda's first shift? */
export function needsTutorial(record: Pick<PmdRestaurantRecord, 'tutorialDone'>): boolean {
    return record.tutorialDone !== true;
}

/** The shift's setup: one chef (you), the Open Kitchen, the steak, one minute, relaxed patience. */
export function tutorialSetup(
    chef: KitchenChefSeat,
    seed: number,
    species: readonly string[],
): KitchenSetup {
    return {
        seed,
        blueprintId: T.blueprintId,
        menu: [...T.menu],
        chefs: [chef],
        assists: { patience: T.patienceAssist, speed: 0, burn: 0 },
        species,
        serviceSeconds: T.seconds,
    };
}

/** Spinda's pitch, one line per beat of her dialog. */
export const TUTORIAL_PITCH: readonly string[] = [
    'story.restaurant.tutorial.pitch.0',
    'story.restaurant.tutorial.pitch.1',
    'story.restaurant.tutorial.pitch.2',
];
