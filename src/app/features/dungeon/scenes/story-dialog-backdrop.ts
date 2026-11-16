/**
 * Story/cutscene dialogs open back-to-back (one CDK dialog per say() batch).
 * The default dark backdrop fades out+in on every batch swap, briefly
 * un-dimming the canvas — a silent full-screen white flash on bright floors.
 * A transparent backdrop still captures clicks but has nothing to flicker.
 *
 * Its own file so the dungeon scene and its boss-floor controller share one.
 */
export const STORY_DIALOG_BACKDROP = {
    backdropClass: 'cdk-overlay-transparent-backdrop',
} as const;
