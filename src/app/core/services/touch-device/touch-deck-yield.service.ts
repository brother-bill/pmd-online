import { Injectable, computed, signal, type WritableSignal } from '@angular/core';

/** A box drawn over the deck, in client px. */
export interface DeckCover {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

const EDGES = ['left', 'top', 'right', 'bottom'] as const satisfies readonly (keyof DeckCover)[];

/**
 * Who is holding parts of the landscape deck out of the way, by name.
 *
 * On a phone held sideways the virtual deck floats over the game, stacked
 * over the HUD overlay, so a button painted on a panel eats the panel's
 * taps. While a holder is registered for a part, that part steps aside
 * (hidden, so it takes no touch and is not read), and comes back the moment
 * the last holder lets go. What holds it carries every action it needs on
 * its own buttons, and a keyboard or a real pad still reaches the game.
 *
 * - **The end cluster** (`holdEnd`): R over the A/B/X/Y diamond, on the
 *   right edge. Held for a sheet docked there (the 2D decorate browser's
 *   side sheet, the landscape pass of 2026-11-30) and by the Colosseum.
 * - **The START pair** (`holdStart`): START and the ! beside it, at the
 *   middle of the bottom edge. Held by the Colosseum, whose starter picker
 *   and scoreboard run under both (doc 64 polish, finding 2).
 * - **The stick and L** (`holdStick`): the stick, or the D-pad in its place,
 *   and L over it, on the left edge. Held by the Colosseum, whose scoreboard
 *   and prompts run under both. While it is held the stick takes no touch on
 *   the bare canvas either, so the game under it gets the tap.
 *
 * With the sides swapped (Settings, Controls) the stick stands under R and the
 * diamond under L. A hold is of an EDGE, so `holdEnd` then hides R and the
 * stick, and `holdStick` L and the diamond.
 *
 * A surface whose size changes while it is up says where it is instead
 * (`cover`), and the deck works out which of its controls that box reaches
 * (`coveredControls`, touch-deck-band.ts). The chat's composer on a floor does:
 * L and R stood on its bottom row, and the on-screen keyboard makes it tall
 * enough to reach the rest.
 *
 * A seam in `core/`, so a feature (home, colosseum) can ask without
 * importing the deck's feature (dungeon); the deck reads `endYielded`,
 * `startYielded`, `stickYielded` and `covers`.
 */
@Injectable({ providedIn: 'root' })
export class TouchDeckYieldService {
    private readonly endHolders = signal<ReadonlySet<string>>(new Set());
    private readonly startHolders = signal<ReadonlySet<string>>(new Set());
    private readonly stickHolders = signal<ReadonlySet<string>>(new Set());

    /** Some surface covers the deck's end cluster: R and the face buttons (swapped, the stick) step aside. */
    readonly endYielded = computed(() => this.endHolders().size > 0);

    /** Some surface covers the foot of the screen: START and ! step aside. */
    readonly startYielded = computed(() => this.startHolders().size > 0);

    /** Some surface covers the left of the screen: L and the stick (swapped, the face buttons) step aside. */
    readonly stickYielded = computed(() => this.stickHolders().size > 0);

    /** Hold the end cluster aside as `holder` (true) or let go (false). Idempotent per holder. */
    holdEnd(holder: string, held: boolean): void {
        this.hold(this.endHolders, holder, held);
    }

    /** Hold START and ! aside as `holder` (true) or let go (false). Idempotent per holder. */
    holdStart(holder: string, held: boolean): void {
        this.hold(this.startHolders, holder, held);
    }

    /** Hold the stick and L aside as `holder` (true) or let go (false). Idempotent per holder. */
    holdStick(holder: string, held: boolean): void {
        this.hold(this.stickHolders, holder, held);
    }

    private readonly coverBoxes = signal<ReadonlyMap<string, DeckCover>>(new Map());

    /** The boxes drawn over the deck: a control one of them reaches steps aside. */
    readonly covers = computed((): readonly DeckCover[] => [...this.coverBoxes().values()]);

    /** `holder` is drawn over `box`, or (null) no longer over anything. */
    cover(holder: string, box: DeckCover | null): void {
        const now = this.coverBoxes();
        const was = now.get(holder);
        if (!box && !was) return;
        if (box && was && EDGES.every(edge => box[edge] === was[edge])) return;
        const next = new Map(now);
        if (box) next.set(holder, box);
        else next.delete(holder);
        this.coverBoxes.set(next);
    }

    private hold(holders: WritableSignal<ReadonlySet<string>>, holder: string, held: boolean): void {
        const now = holders();
        if (now.has(holder) === held) return;
        const next = new Set(now);
        if (held) next.add(holder);
        else next.delete(holder);
        holders.set(next);
    }
}
