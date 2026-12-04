/**
 * Pokémon sprites render at depth 10, shadows at 9 (PMDAnimationDriver).
 * Effects anchored on a tile (hits, bursts, status) draw over the entity;
 * projectiles spawn under the caster and flip to over once clear of its
 * tile, so they leave from behind the caster and land on top of the target.
 *
 * Its own file, free of Angular and Phaser, so a flight that is not a
 * particle sheet (a thrown item, `item-throw-animation.ts`) keeps the same
 * convention without importing the loader service.
 */
export const EFFECT_DEPTH_UNDER = 9.5;
export const EFFECT_DEPTH_OVER = 10.5;
