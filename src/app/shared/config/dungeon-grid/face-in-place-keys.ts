/**
 * Hold to turn in place without spending a turn (the press also snaps to the
 * nearest enemy). `DungeonPlayer` binds every key here and the pad button;
 * the tutorial's facing lesson names the FIRST key, so Z stays first. C and R
 * are alternates for a WASD hand (Z sits under it).
 *
 * In a file of its own: the site pages read the controls list in plain Node,
 * which cannot load the component library `dungeon.config.ts` imports.
 */
export const FACE_IN_PLACE_KEYS = ['Z', 'C', 'R'] as const;
