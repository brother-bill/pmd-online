import type { GameObjects, Scene } from 'phaser';

/** The Substitute doll's sprite id on the CDN (`DecoyEntity.SPRITE_ID`); its variant is picked with it. */
export { SUBSTITUTE_SPRITE_ID } from '../sprites/substitute-doll';

/**
 * What a Pokémon sprite falls back to when its own art cannot be drawn —
 * the half of the owner's "never softlock on a sprite" rule (2026-09-30)
 * that is not `PMDAnimationDriver`'s guard itself.
 *
 * The chain, in order: the base coat of the same species, then the
 * Substitute doll (substitute-doll.ts, the same doll a Substitute decoy
 * stands in), then a small placeholder minted in memory so it can
 * never 404. A sprite that reaches the end of the chain is still a sprite:
 * input and turns never wait on its art.
 */

/** The in-memory last resort, minted once per texture registry. */
export const SPRITE_PLACEHOLDER_TEXTURE = '__pmd_sprite_placeholder';

/** Why a sprite fell back — the `reason` a breadcrumb carries. */
export type SpriteFaultReason =
    /** The driver was handed no manager at all (a load that returned nothing). */
    | 'no-manager'
    /**
     * The manager was evicted while a sprite was still drawn with it. Never
     * reported (2026-12-02): the driver reloads a live sprite's coat in
     * silence, and cancels outright on a scene that has shut down.
     */
    | 'destroyed-manager'
    /** The manager's manifest never arrived (a 404, a dead CDN). */
    | 'manifest-missing'
    /** The manager points at a variant its manifest does not have. */
    | 'missing-variant'
    /** Everything resolved, and still not one animation can be played. */
    | 'no-playable-animation';

export interface SpriteFault {
    /** 4-digit sprite id, or `unknown` when not even that was known. */
    species: string;
    /** The coat that failed: a manifest variant name or id, `none` if unknown. */
    variant: string;
    reason: SpriteFaultReason;
}

/** Where the game host files a sprite fallback's report in Sentry. */
export const SPRITE_FALLBACK_WHERE = 'sprite-fallback';

/** The report's message: the reason first, then the species and coat. */
export const spriteFallbackMessage = (fault: SpriteFault): string =>
    `sprite fallback: ${fault.reason} (${fault.species} ${fault.variant})`;

export interface SpriteFallbackConfig {
    /** Asset path → URL, for a fallback load nobody else set up (`AssetService`). */
    resolveUrl(rel: string): string;
    /** Called once per distinct fault per game. Must not throw. */
    report(fault: SpriteFault): void;
}

const DEFAULT_CONFIG: SpriteFallbackConfig = {
    resolveUrl: rel => rel,
    report: fault =>
        console.warn(
            `[PMD] sprite fallback: ${fault.species} (${fault.variant}) — ${fault.reason}`,
        ),
};

/**
 * Per GAME, not per process: the reporter and URL joiner are the Angular
 * app's, handed to the one `Phaser.Game` it builds. A spec's fake scene has
 * no game and gets the console default — never another spec's reporter.
 */
const BY_GAME = new WeakMap<object, SpriteFallbackConfig>();
/** Faults already reported, per texture registry (see `registryOf`). */
const REPORTED = new WeakMap<object, Set<string>>();

/** Wire a game's fallback loads and breadcrumbs (phaser-game.component). */
export function provideSpriteFallback(game: object, config: SpriteFallbackConfig): void {
    BY_GAME.set(game, config);
}

function configFor(scene: Scene): SpriteFallbackConfig {
    const game = (scene as { game?: object }).game;
    return (game && BY_GAME.get(game)) || DEFAULT_CONFIG;
}

/** The registry a scene loads into — one per game, as the sprite refcounts key it. */
function registryOf(scene: Scene): object {
    return (scene as { textures?: object }).textures ?? scene;
}

/** The URL joiner a fallback load uses when no failed manager can lend its own. */
export function spriteFallbackUrl(scene: Scene): (rel: string) => string {
    return configFor(scene).resolveUrl;
}

/**
 * Leave one breadcrumb for a fault — species, variant, reason — and never
 * throw. A whole floor of one broken species is ONE report, not one per
 * sprite per frame.
 */
export function reportSpriteFault(scene: Scene, fault: SpriteFault): void {
    const registry = registryOf(scene);
    let seen = REPORTED.get(registry);
    if (!seen) {
        seen = new Set();
        REPORTED.set(registry, seen);
    }
    const key = `${fault.species}|${fault.variant}|${fault.reason}`;
    if (seen.has(key)) return;
    seen.add(key);
    try {
        configFor(scene).report(fault);
    } catch {
        /* a breadcrumb must never be the thing that breaks the frame */
    }
}

/**
 * The last-resort texture: a small grey doll shape, drawn once into this
 * game's texture registry. Returns its key, or undefined where the scene
 * cannot draw (a torn-down scene, a spec double without `add.graphics`).
 */
export function ensurePlaceholderTexture(scene: Scene): string | undefined {
    try {
        if (scene.textures.exists(SPRITE_PLACEHOLDER_TEXTURE)) return SPRITE_PLACEHOLDER_TEXTURE;
        const add = (scene as { add?: { graphics?: () => GameObjects.Graphics } }).add;
        if (typeof add?.graphics !== 'function') return undefined;
        const g = add.graphics().setVisible(false);
        // A 24×24 body with a darker rim and a lighter crown — reads as
        // "a Pokémon stands here" at dungeon zoom, and as nothing specific.
        g.fillStyle(0x4a4a58, 1).fillEllipse(12, 14, 20, 18);
        g.fillStyle(0xb8b8c8, 1).fillEllipse(12, 13, 16, 14);
        g.fillStyle(0xe8e8f0, 1).fillEllipse(12, 9, 8, 5);
        g.generateTexture(SPRITE_PLACEHOLDER_TEXTURE, 24, 24);
        g.destroy();
        return scene.textures.exists(SPRITE_PLACEHOLDER_TEXTURE)
            ? SPRITE_PLACEHOLDER_TEXTURE
            : undefined;
    } catch {
        return undefined;
    }
}
