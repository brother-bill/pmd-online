/**
 * Whether the purchased art packs are on (`pack-assets.ts` says what they
 * are and where their files stand). A file of its own, with no import: the
 * item registry reads it, and pmd-contracts' list generators load the
 * registry with nothing but `shared/` and `features/` to read from.
 */
let on = false;

/** Switch the packs on for this page, where the build knows where they are; `usePacks(false)` switches them off. */
export function usePacks(use = true): void {
    on = use;
}

/** Whether the game stands in the packs' art. */
export function packsOn(): boolean {
    return on;
}
