import { Injectable, computed, signal } from '@angular/core';

/**
 * Who is holding the landscape deck's END cluster (R and the face buttons)
 * out of the way, by name.
 *
 * On a phone held sideways the virtual deck's right-hand corner (R over the
 * A/B/X/Y diamond) floats over the screen's right edge, and a sheet that
 * docks to that edge (the 2D decorate browser's side sheet, the landscape
 * pass of 2026-11-30) would sit under it: the deck is stacked over the HUD
 * overlay the sheet lives in, so the buttons painted over its tiles and ate
 * their taps. While a holder is registered the cluster steps aside (hidden,
 * so it takes no touch and is not read), and comes back the moment the
 * last holder lets go. The sheet carries every action it needs on its own
 * buttons, and a keyboard or a real pad still reaches the game.
 *
 * A seam in `core/`, so a feature (home) can ask without importing the
 * deck's feature (dungeon); the deck reads `endYielded`.
 */
@Injectable({ providedIn: 'root' })
export class TouchDeckYieldService {
    private readonly holders = signal<ReadonlySet<string>>(new Set());

    /** Some surface covers the deck's end cluster: R and the face buttons step aside. */
    readonly endYielded = computed(() => this.holders().size > 0);

    /** Hold the end cluster aside as `holder` (true) or let go (false). Idempotent per holder. */
    holdEnd(holder: string, held: boolean): void {
        const now = this.holders();
        if (now.has(holder) === held) return;
        const next = new Set(now);
        if (held) next.add(holder);
        else next.delete(holder);
        this.holders.set(next);
    }
}
