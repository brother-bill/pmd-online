/**
 * The color of a Pokémon's shadow on a dungeon floor (Discord 2026-12-12,
 * owner 2026-12-19): the player's own side stands on a yellow shadow and a
 * wild Pokémon on a black one, as in the PMD games, so friend reads from foe
 * at a glance without the minimap or the HP bars.
 *
 * - `team`: the leader, every Pokémon fighting on the leader's side (party
 *   partners, an escort or guest walking with the team) and a co-op
 *   teammate's ghost.
 * - `plain`: everything else, wild Pokémon, shopkeepers, bosses and outlaws
 *   included, and every Pokémon outside a dungeon.
 *
 * The shadow sheets are RGB size masks (blue, red, green and a white center
 * pixel nested inside each other), so the team color is a FILL tint: a
 * multiply would leave the blue ring black and the red and green rings their
 * own colors. Black is the same either way and stays the multiply it always
 * was. Yellow on black also differs in lightness, not only in hue, so the
 * cue survives every kind of color blindness (WCAG 1.4.1); it is never the
 * only mark either, since the minimap and the HP bars still tell the sides
 * apart.
 *
 * The team's yellow is a saturated gold, not a pale one: Tiny Woods' sand
 * is `#efd75f`, and a first try at `#f8d030` all but vanished into it on the
 * first floor a player sees (e2e build, 2026-12-20). `#ffb800` stands out
 * there and on Mt. Steel's orange rock alike, and still reads as yellow.
 */
export type ShadowTone = 'plain' | 'team';

export const ENTITY_SHADOW_TINT: Readonly<Record<ShadowTone, number>> = {
    plain: 0x000000,
    team: 0xffb800,
};
