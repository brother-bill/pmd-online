/**
 * Which body joint dots each species' sprite sheets carry (SpriteCollab's
 * `Offsets`: red the left hand, blue the right, black the head, green the
 * body), as of the 2026-11-30 sweep of the default coat's Idle, Walk, Hurt
 * sheets. Dex 0 is the Substitute, which every species in
 * `MISSING_SPRITE_DEX_NOS` stands as.
 *
 * GENERATED FILE, do not hand-edit the sets: `pnpm run sync:sprite-joints`
 * rewrites it from the live CDN. Pecharunt's chains (`keeper-chains.ts`)
 * read the live dots every frame; this is the record of who falls back,
 * which `body-joints.spec.ts` lists by name.
 */
/** No hand dot on any frame: a chain binds to the body point. */
export const NO_HAND_POINT_DEX_NOS: ReadonlySet<number> = new Set([]);

/** Hand dots on some frames only: the others fall back to the body point. */
export const SOME_HAND_POINT_DEX_NOS: ReadonlySet<number> = new Set([
    50, 51, 769, 791, 803, 960,
]);

/** No body dot on any frame either: a chain binds to the frame center. */
export const NO_BODY_POINT_DEX_NOS: ReadonlySet<number> = new Set([]);

/** Some frames carry neither a hand nor a body dot: those bind to the frame center. */
export const SOME_BARE_FRAME_DEX_NOS: ReadonlySet<number> = new Set([
    50, 51, 769, 791, 960,
]);

/** No head dot on any frame: a neck chain binds to the body point. */
export const NO_HEAD_POINT_DEX_NOS: ReadonlySet<number> = new Set([]);
