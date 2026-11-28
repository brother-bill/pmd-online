/**
 * The art Ho-Oh's fire is drawn with (`keeper-fire.ts`), once it exists.
 *
 * Owner R15: "Hooh talks about a fire, we should have an animated campfire
 * or something that represents what they are talking about. Fiery,
 * passionate, and glows." The objects dump has no animated fire: its
 * `Campfire.Flip` is one 32×32 frame of a stone ring with no flame in it
 * (`animated-objects.config.ts` says so). Until the row below is `shipped`
 * nothing is requested for it, and the fire stands in with that ring
 * (`STORY_PROPS.campfire`) and flames, a glow and embers drawn over it in
 * code. Flip the row to `shipped` only once its file is on the CDN at
 * `file`; the drawn flames then give way to the strip, and the glow and the
 * embers stay.
 *
 * What the file has to be (the operator's generation brief):
 *
 *  - **Subject**: the last fire of a burned tower, burning on a ring of
 *    blackened stones and charred beams in the ash of Mt. Faraway's summit.
 *    Sacred, not cosy: tall, lively flames that lick upward and lean, a
 *    white-gold core, rainbow-tinged tips at the very top on one or two
 *    frames (Ho-Oh's fire), a few sparks leaving it.
 *  - **Sheet**: one horizontal strip of `frames` frames, each
 *    `frameSize` (32×48), the ring's bottom edge on the frame's bottom row
 *    and its center on the frame's center column in every frame, so the
 *    stones never move; only the flames do. The strip loops seamlessly
 *    (frame 8 leads into frame 1) at `fps`.
 *  - **Look**: PMD's objects style, 3/4 top-down, the same pixel scale as
 *    `Campfire.Flip` (one art pixel to one world pixel, no scaling), a 1px
 *    dark outline on the stones only (flames have none), transparent
 *    background, no baked glow or shadow on the ground (the game draws the
 *    light).
 *  - **Palette**: stones `#3a3036` / `#5b4a4f` / `#80707a`, ash `#9a8f8c`,
 *    embers in the ring `#b8361d`, flame outer `#d8361a`, mid `#ff8a22`,
 *    inner `#ffd65a`, core `#fff6c8`, the rainbow tips `#7ee08a` and
 *    `#7ab8ff` used sparingly. These are `BALANCE.keeperFire.flame.colors`,
 *    so the drawn stand-in and the art agree.
 *  - **CDN key**: `file` below, PNG, with a sha256 recorded beside the
 *    other story art when it is uploaded.
 */
export interface KeeperFireArtRow {
    /** CDN-relative path. */
    readonly file: string;
    /** On the CDN: requested and drawn. Not yet: never requested. */
    readonly shipped: boolean;
    /** Frames across the strip, left to right. */
    readonly frames: number;
    /** One frame's size in px. */
    readonly frameSize: { readonly w: number; readonly h: number };
    /** The loop's rate. */
    readonly fps: number;
}

export const KEEPER_FIRE_ART: { readonly animated: KeeperFireArtRow } = {
    animated: { file: 'feature/story/sacred-fire.png', shipped: false, frames: 8, frameSize: { w: 32, h: 48 }, fps: 10 },
};

/** The texture and animation keys the strip loads under, once shipped. */
export const KEEPER_FIRE_TEXTURES = {
    animated: 'keeper-fire:animated',
    loop: 'keeper-fire:loop',
} as const;
