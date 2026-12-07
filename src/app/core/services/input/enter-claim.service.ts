import { Injectable, computed, signal } from '@angular/core';

/**
 * Whether the scene standing in front of the player wants THIS Enter press,
 * for the scenes whose registry row says `claimsEnter` (`scene-registry.ts`).
 *
 * The Stadium binds Enter to "use what is in front of you", and chat opens on
 * Enter everywhere else (owner, 2026-09-21). Until 2026-12-07 the claim was
 * the whole scene, so Enter on the dance floor did nothing away from the bar,
 * the star and the doorway, and T was the only way into chat there (player
 * report 2026-12-06, #5850). The claim is live now: the scene holds it while
 * a use target is in range and lets go when the player walks off, and the
 * chat widget opens the composer whenever it is not held.
 *
 * Keyed by the scene that holds it, for the handoff reason
 * `HubMenuService.setSceneGate` gives: a Phaser transition starts the next
 * scene before the old one shuts down, so the outgoing scene's release must
 * not clear a claim the incoming one already took.
 */
@Injectable({ providedIn: 'root' })
export class EnterClaimService {
    private readonly holder = signal<object | null>(null);

    /** True while some claiming scene has a use for Enter right now. */
    readonly held = computed(() => this.holder() !== null);

    /**
     * Take (`true`) or let go of (`false`) the claim. Cheap to call every
     * frame: an unchanged holder is an unchanged signal.
     */
    set(owner: object, claimed: boolean): void {
        if (claimed) this.holder.set(owner);
        else if (this.holder() === owner) this.holder.set(null);
    }
}
