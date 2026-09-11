/**
 * Named animation sets for scoping PokemonSpriteManager loads.
 *
 * A full variant load queues every animation in the manifest (~35 for a
 * mainline species, ~176 requests / ~271 KB for Pikachu) even though most
 * roles play a handful. Passing one of these sets to
 * `PokemonLoaderService.loadPokemon` / `PokemonSpriteManager.loadVariant`
 * narrows the load to the named animations plus `AnimData.xml` (always
 * loaded — `parseAnimationData` needs the full XML to resolve `CopyOf`
 * timing entries). Animations missing from the set degrade instead of
 * throwing: `getAnimationNames()` filters to textures that exist, and
 * `PMDAnimationDriver` checks playability before every play call.
 *
 * Derived 2026-09-08 by grepping every play site, not by guessing:
 * - pmd-animation-driver.ts: 'Walk' (playWalk, setIdle fallback,
 *   getWalkFrameCount), 'Idle' (setIdle), 'Attack' (playAttack,
 *   updateAttackTint, getAttackHitDelayMs, resolveAttackAnim fallback),
 *   'Shoot' / 'Charge' (resolveAttackAnim's animationType map). Its
 *   move-name lookup (step 1 of resolveAttackAnim) can name ANY animation
 *   but falls back to the type map / 'Attack' when the atlas is absent.
 * - dungeon-player.ts: 'Walk', 'Attack', 'Hurt', 'Double',
 *   resolveAttackAnim.
 * - turn-system/enemy-entity.ts: 'Hurt', 'Double', resolveAttackAnim.
 * - HubWorldPlayer.ts: playWalk, setIdle, playAttack, emotes via
 *   resolveAttackAnim.
 * - hub-world.scene.ts station NPCs (createStations): setIdle('down')
 *   only → 'Idle' plus its 'Walk' fallback.
 * - hub-world.scene.ts ghosts + cutscene-stage.ts: script data / peer
 *   emotes can play arbitrary animations, so these load FULL unless the
 *   scene DECLARES what it needs (`CutsceneStage.ensureLoaded`). The
 *   safety net under both: `PMDAnimationDriver` falls back to a loaded
 *   animation and calls `PokemonSpriteManager.loadAnimations()` for the
 *   real one, so a wrong set degrades and repairs itself rather than
 *   rendering nothing.
 * - combat-vfx.ts / particle pipeline: particles only, no sprite
 *   animation names.
 *
 * Re-run the grep above before trusting these after an animation-code
 * change.
 */

/** A list of manifest animation names to load, or undefined for all of them. */
export type SpriteAnimationSet = readonly string[] | undefined;

/** Hub station NPCs: they stand at a counter and idle (setIdle only). */
export const HUB_NPC_ANIMATIONS: SpriteAnimationSet = ['Idle', 'Walk'];

/**
 * Hub-local player: walk/idle plus move-flourish emotes
 * (resolveAttackAnim → Attack/Shoot/Charge fallbacks).
 * NOT wired yet — the hub player still loads FULL. The on-demand safety
 * net now exists, so wiring this is a decision about load cost, not a
 * risk of a sprite rendering nothing.
 */
export const HUB_PLAYER_ANIMATIONS: SpriteAnimationSet = [
    'Idle',
    'Walk',
    'Attack',
    'Shoot',
    'Charge',
];

/**
 * Dungeon combatants: everything the turn system plays by name.
 * NOT wired yet — see HUB_PLAYER_ANIMATIONS.
 */
export const DUNGEON_ACTOR_ANIMATIONS: SpriteAnimationSet = [
    'Idle',
    'Walk',
    'Attack',
    'Shoot',
    'Charge',
    'Hurt',
    'Double',
];

/**
 * Cutscene actors that only stand and walk between waypoints — the common
 * case for staged casts (`CutsceneStage` declarations). A scene that also
 * plays flourishes declares them on top of this. Typed narrower than
 * `SpriteAnimationSet` (no `undefined`) because a cutscene declaration is
 * always a concrete list.
 */
export const CUTSCENE_WALK_ANIMATIONS: readonly string[] = ['Idle', 'Walk'];

/** Everything in the manifest — undeclared cutscene casts, peer ghosts, and every caller that doesn't opt in. */
export const FULL_ANIMATIONS: SpriteAnimationSet = undefined;
