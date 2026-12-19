/**
 * What every sprite manifest on the CDN offers, as a spec can ask about it.
 *
 * The data is `fixtures/sprite-sets.json`, frozen off the CDN by
 * `pnpm run emit:sprite-sets` (`scripts/emit-sprite-sets.ts`). The question
 * asked of it is `src/app/sprite-sets.spec.ts`'s: does every species a
 * player can meet or own draw a complete sprite?
 *
 * Kept free of app imports beyond the animation-set config: the emitter
 * loads this file under plain node.
 */

import { SLEEP_POSE_ANIMATIONS } from '../app/shared/config/sprite-animation-sets';
import { missingDirections } from '../app/shared/lib/pokemon-sprite/drawn-direction';

/**
 * The animations a sprite needs to be COMPLETE, each with the names that
 * satisfy it. These are what every body is asked to play whatever its
 * moveset (`DUNGEON_ACTOR_ANIMATIONS`'s floor, less the flourishes that
 * already fall back to Attack): stand, walk, attack, flinch and sleep. The
 * sleep pose takes any of `SLEEP_POSE_ANIMATIONS`, as the driver does.
 */
export const CORE_SPRITE_ANIMATIONS: Readonly<Record<string, readonly string[]>> = {
    Idle: ['Idle'],
    Walk: ['Walk'],
    Attack: ['Attack'],
    Hurt: ['Hurt'],
    Sleep: SLEEP_POSE_ANIMATIONS,
};

/** The core animations (by `CORE_SPRITE_ANIMATIONS` key) a manifest variant lacks. */
export function coreGaps(animationNames: Iterable<string>): string[] {
    const names = new Set(animationNames);
    return Object.entries(CORE_SPRITE_ANIMATIONS)
        .filter(([, accepts]) => !accepts.some(name => names.has(name)))
        .map(([core]) => core);
}

/**
 * The core animations (by manifest name: `Idle`, `Walk`, `Sleep`…) whose
 * sheet lacks a direction, each with the directions it lacks. A sheet drawn
 * in one direction only lacks nothing (every Sleep sheet is `down`-only);
 * the driver draws such a gap through `drawnDirection`.
 */
export function coreDirectionGaps(
    animations: Readonly<Record<string, { available_directions?: readonly string[] } | undefined>>,
): Record<string, string[]> {
    const gaps: Record<string, string[]> = {};
    for (const name of new Set(Object.values(CORE_SPRITE_ANIMATIONS).flat())) {
        const entry = animations[name];
        if (!entry) continue;
        const lacks = missingDirections(entry.available_directions);
        if (lacks.length > 0) gaps[name] = lacks;
    }
    return gaps;
}

/** One manifest, summarized. */
export interface SpriteSetEntry {
    /** The manifest's `default_variant`, which it may not carry. */
    default: string;
    /** Manifest key → the variant's name ('0000', 'Shiny', 'Roaming'…). */
    variants: Record<string, string>;
    /** Manifest key → the core animations it lacks; absent when none does. */
    gaps?: Record<string, string[]>;
    /**
     * Manifest key → core animation → the directions its sheet lacks
     * (`coreDirectionGaps`); absent when no variant lacks one. Farigiraf's
     * Idle has no `left` or `right` (player report 2026-12-13).
     */
    directionGaps?: Record<string, Record<string, string[]>>;
}

export interface SpriteSets {
    source: string;
    /** The `CORE_SPRITE_ANIMATIONS` keys the gaps were measured against. */
    animations: string[];
    /** By padded dex id, '0001'..'1025'. */
    sprites: Record<string, SpriteSetEntry>;
    /** Dex ids with no manifest on the CDN. */
    missing: string[];
}
