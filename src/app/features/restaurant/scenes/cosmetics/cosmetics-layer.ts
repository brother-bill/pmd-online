import { formatAccessoryLook, type AccessoryLook } from '../../../../shared/config/accessories.config';
import type { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import type { KitchenLayer } from '../kitchen-layers';
import { GOLDEN_TOQUE, chefLook, hatMilestonesReached } from './chef-looks';

/** What the scene lends the cosmetics layer: the chefs' bodies, their wardrobes, and the owned set. */
export interface CosmeticsDeps {
    /** The local chef's roster index. */
    self: number;
    /** A chef's animation driver, or null while their sheet loads (or if it never does). */
    chefDriver(index: number): PMDAnimationDriver | null;
    /**
     * What a chef wears in the wardrobe, with its slot nudges: the local
     * wardrobe for `self`, a peer's presence otherwise.
     */
    chefWears(index: number): AccessoryLook;
    /** The LOCAL player's owned set: read for the golden toque, granted to at `ended`. */
    ownership: Pick<WardrobeOwnershipService, 'load' | 'owned' | 'grantMilestone'>;
}

/**
 * The chefs' half of the COSMETICS slot (doc 45 §16.7): the toque from the
 * countdown, the wardrobe back at `ended`, and the reward hats a closed day
 * earns the LOCAL chef. Customers are dressed once, at spawn, by
 * `applyLooks` — a customer's look never changes mid-service, a chef's does.
 *
 * A peer's golden toque is read off what they wear: whether a peer OWNS one
 * is not on the wire, so a peer who owns it but wears something else serves
 * in the white toque on this screen. Presence carries only what is worn.
 */
export class CosmeticsLayer implements KitchenLayer {
    /** Per chef: the driver last dressed and the look it was given, so an unchanged frame costs a compare. */
    private readonly dressed = new Map<number, { driver: PMDAnimationDriver; look: string }>();
    /** The closed days already granted from (`runId:day`) — `ended` holds for many frames. */
    private readonly granted = new Set<string>();

    constructor(private readonly deps: CosmeticsDeps) {
        // Until it lands the local chef serves in the white toque — a frame's
        // worth of the wrong hat, never a missing one.
        void deps.ownership.load().catch(() => undefined);
    }

    render(state: KitchenState): void {
        state.chefs.forEach((_chef, index) => this.dress(state, index));
        this.grant(state);
    }

    destroy(): void {
        this.dressed.clear();
    }

    private dress(state: KitchenState, index: number): void {
        const driver = this.deps.chefDriver(index);
        if (!driver) return;
        const worn = this.deps.chefWears(index);
        const golden = index === this.deps.self
            ? this.deps.ownership.owned().has(GOLDEN_TOQUE)
            : worn.ids.includes(GOLDEN_TOQUE);
        const next = chefLook(state.phase, worn, golden);
        const look = formatAccessoryLook(next.ids, next.fit);
        const last = this.dressed.get(index);
        if (last?.driver === driver && last.look === look) return;
        driver.setAccessories(next.ids, next.fit);
        this.dressed.set(index, { driver, look });
    }

    private grant(state: KitchenState): void {
        const run = state.run;
        if (!run || state.phase !== 'ended') return;
        const key = `${run.id}:${run.day}`;
        if (this.granted.has(key)) return;
        this.granted.add(key);
        for (const milestone of hatMilestonesReached(state)) {
            // A failed save loses nothing for good: the next day that reaches
            // the milestone grants it again.
            void this.deps.ownership.grantMilestone(milestone).catch(() => undefined);
        }
    }
}
