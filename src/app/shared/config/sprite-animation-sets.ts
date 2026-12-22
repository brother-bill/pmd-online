/**
 * Named animation sets for scoping PokemonSpriteManager loads.
 *
 * A full variant load queues every animation in the manifest (~35 for a
 * mainline species — 177 requests and 318 KB on the wire for Pikachu, of
 * which the two a counter NPC plays are 12 requests and 23 KB) even though
 * most roles play a handful. Passing one of these sets to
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
 *   'Sleep' / 'EventSleep' / 'Laying' (setIdle while setAsleep holds —
 *   `SLEEP_POSE_ANIMATIONS`).
 * - dungeon-player.ts: 'Walk', 'Attack', 'Hurt', 'Double',
 *   resolveAttackAnim.
 * - turn-system/enemy-entity.ts: 'Hurt', 'Double', resolveAttackAnim.
 * - faint-spin.ts: 'Rotate', in no set on purpose. It plays once, as a body
 *   faints, so it is fetched when that body is first hit; until it lands the
 *   spin steps through the facings of 'Idle'.
 * - HubWorldPlayer.ts: playWalk, setIdle, playAttack, emotes via
 *   resolveAttackAnim.
 * - district.scene.ts station NPCs (createStation): setIdle('down')
 *   only → 'Idle', and 'Walk' ONLY on a variant whose manifest has no
 *   'Idle' (`ANIMATION_FALLBACKS`, resolved in `loadVariant`). Every
 *   outdoor map's keepers come through it, the square's included, as do
 *   the Landing's and the Grounds' ambient townsfolk and the yard's wares
 *   keeper — none of them has a walk path.
 * - hub-world.scene.ts ghosts + cutscene-stage.ts: script data / peer
 *   emotes can play arbitrary animations. Ghosts take the WIDE set for
 *   their role (a peer's moveset is not ours to read); cutscenes DECLARE
 *   what they need (`CutsceneStage.ensureLoaded`). The safety net under
 *   both: `PMDAnimationDriver` falls back to a loaded animation and calls
 *   `PokemonSpriteManager.loadAnimations()` for the real one, so a wrong
 *   set degrades and repairs itself rather than rendering nothing.
 * - combat-vfx.ts / particle pipeline: particles only, no sprite
 *   animation names.
 *
 * Re-run the grep above before trusting these after an animation-code
 * change, and re-run the NUMBERS with
 * `pnpm run measure:sprite-load` (offline, against the live CDN) or
 * `__pmdTestApi.spriteLoadStats()` (in a real scene entry, behind ?debug).
 */

/**
 * What to load INSTEAD when a variant's manifest does not list a name the
 * set asked for — read by `PokemonSpriteManager.loadVariant`, first entry
 * the variant actually has wins.
 *
 * This is the load-time half of `PMDAnimationDriver`'s `FALLBACK_ANIMS`,
 * and it exists so the two halves cost ONE atlas rather than two. `setIdle`
 * has always fallen back to a slowed Walk on a species whose dump has no
 * `Idle` (a fair number of them: the PMDO dumps are per-sprite volunteer
 * work), and the old way to make that safe was to put 'Walk' in every set
 * that had 'Idle' in it — so every standing keeper in town fetched an
 * eight-direction Walk atlas on the chance that it might be the one that
 * needed it. Declared here instead, the substitution happens against the
 * manifest, once the manager knows which case it is in.
 *
 * Keep the two spellings in step: a fallback the driver would not reach
 * for is art nobody plays, and a driver fallback missing here is a blank
 * sprite until the on-demand repair lands.
 */
export const ANIMATION_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
    Idle: ['Walk'],
    // A café customer eats (doc 45 §4.3); a sheet with no Eat sits there idle.
    Eat: ['Idle'],
    // A sleeper lies down (`SLEEP_POSE_ANIMATIONS`). No sheet on the CDN that
    // lacks Sleep has either of these today (2026-10-07 audit), so for now
    // this costs nothing and fixes nothing; it is here so the day one does,
    // the load and the driver already agree on it.
    Sleep: ['EventSleep', 'Laying'],
};

/**
 * The sleep pose, in order of preference (`PMDAnimationDriver.setAsleep`):
 * the dungeon `Sleep`, then a cutscene's `EventSleep`, then `Laying`. A
 * sprite with none of them rests in its ordinary Idle — the documented last
 * resort. Which species that is, and why, is
 * `records/audit/2026-10-07-sleep-animations.md` (`pnpm run audit:sleep-anims`).
 */
export const SLEEP_POSE_ANIMATIONS: readonly string[] = ['Sleep', ...ANIMATION_FALLBACKS['Sleep']];

/**
 * Anything that stands still: station keepers, ambient townsfolk, the
 * gallery's target dummy. They are created, `setIdle`'d once, and never
 * play anything else — `district.scene.ts` re-idles a keeper to face an
 * aside and that is the whole repertoire.
 *
 * One animation, and `ANIMATION_FALLBACKS` covers the species that has no
 * `Idle`: it loads Walk INSTEAD, never both. A standing NPC that turns out
 * to need more (a cutscene that stages the real keeper rather than a twin)
 * repairs itself through `PMDAnimationDriver` → `loadAnimations()`.
 */
export const HUB_STATION_ANIMATIONS: readonly string[] = ['Idle'];

/**
 * Spinda's Café customers (doc 45 §4.3): they walk in, stand or sit, and eat
 * — three animations, and never a move flourish, because a customer has no
 * moveset and nothing in the kitchen asks one to fight. `Eat` falls back to
 * `Idle` (`ANIMATION_FALLBACKS`) for the sheets that have none. At most six
 * species a service (`BALANCE.restaurant.maxSpeciesPerService`), preloaded
 * during the countdown.
 */
export const CUSTOMER_ANIMATIONS: readonly string[] = ['Idle', 'Walk', 'Eat'];

/**
 * A Pokémon drawn in the DOM, standing facing the player: the evolution
 * scene's two forms (`loadSpriteStill`). One sheet, `Idle` (else `Walk`,
 * `ANIMATION_FALLBACKS`), its first row only.
 */
export const SPRITE_STILL_ANIMATIONS: readonly string[] = ['Idle'];

/**
 * Hub bodies that MOVE without a moveset to read: peer ghosts walking the
 * square, the house residents a room's mood sends wandering. Idle and Walk
 * both, because both get played.
 *
 * Not for a body that only stands — that is `HUB_STATION_ANIMATIONS`, and
 * the difference is one eight-direction atlas group per species per room.
 */
export const HUB_NPC_ANIMATIONS: readonly string[] = ['Idle', 'Walk'];

/**
 * Hub-local player and peer ghosts: walk/idle plus the move-flourish
 * emotes (doc 08), which land on resolveAttackAnim's Attack/Shoot/Charge
 * fallbacks. A flourish whose move NAMES an animation (see
 * `animationsForMoves`) is added on top when the roster is known, and
 * repaired on demand when it isn't.
 */
export const HUB_PLAYER_ANIMATIONS: readonly string[] = [
    'Idle',
    'Walk',
    'Attack',
    'Shoot',
    'Charge',
];

/**
 * Dungeon combatants: everything the turn system plays by NAME regardless
 * of moveset — traversal (Walk/Idle), the attack flourishes every
 * resolveAttackAnim path can fall back to (Attack/Shoot/Charge), the
 * teammate one-shot cues (Throw/Special0), and the three states any entity
 * can be put in by someone else's turn (Hurt on damage, Double on a stat
 * drop, Sleep from a Sleep Trap, a Sleep Seed or Hypnosis).
 *
 * Sleep is in the floor rather than fetched when it lands because the pose
 * has to show on the turn the status does: an on-demand load stood a
 * sleeper up for the length of a CDN round trip, on every species's first
 * nap. It is the cheapest sheet a species has (one direction, two frames;
 * Pikachu's five files are 1.4 KB), and a variant without one costs nothing.
 *
 * This is the floor, not the whole set: a combatant also loads whatever
 * its own move pool can name — `animationsForMoves`.
 */
export const DUNGEON_ACTOR_ANIMATIONS: readonly string[] = [
    'Idle',
    'Walk',
    'Attack',
    'Shoot',
    'Charge',
    'Throw',
    'Special0',
    'Hurt',
    'Double',
    'Sleep',
];

/**
 * The animation name a move can resolve to by NAME — step 1 of
 * `PMDAnimationDriver.resolveAttackAnim`, spelled the same way so the two
 * cannot drift: capitalise the first letter, lowercase the rest.
 *
 * Most move names come out as something no manifest has ("Quick Attack" →
 * "Quick attack") and are simply filtered away by `loadVariant`, which
 * only queues names the variant actually lists. The ones that land are the
 * single-word moves PMD also has art for — Bite, Withdraw, Scratch,
 * Charge, Stomp — and those are exactly the animations a narrowed
 * combatant would otherwise miss on its first attack.
 */
export function moveAnimationName(moveName: string): string {
    return moveName.charAt(0).toUpperCase() + moveName.slice(1).toLowerCase();
}

/**
 * What a combatant with this move pool can play: the shared
 * traversal/reaction floor plus one candidate animation per move.
 *
 * Pass the moves an actor will actually carry into battle — the resolved
 * moveset, not the species' whole learnset. Sorted and deduped because the
 * result is part of `PokemonLoaderService.loadPokemon`'s cache key: two
 * spawns of one species with the same pool must land on the same manager
 * instead of two.
 *
 * When the pool is NOT knowable at load time (a peer's ghost, a script
 * that can emote anything) pass no moves and take the base set — it is the
 * wider, safer answer, and `PMDAnimationDriver` repairs the rest on
 * demand.
 */
export function animationsForMoves(
    moves: readonly string[] | undefined,
    base: readonly string[] = DUNGEON_ACTOR_ANIMATIONS,
): readonly string[] {
    const names = new Set(base);
    for (const move of moves ?? []) {
        if (move) names.add(moveAnimationName(move));
    }
    return [...names].sort();
}

/**
 * Cutscene actors that only stand and walk between waypoints — the common
 * case for staged casts (`CutsceneStage` declarations). A scene that also
 * plays flourishes declares them on top of this. Never `undefined` (a full
 * load) because a cutscene declaration is always a concrete list.
 *
 * Every hub cutscene currently declares exactly this: checked script by
 * script, all of them only `walkTo`/`face`/`faceToward`, and the flash,
 * the '!' and the spit are director effects, not sprite animations.
 */
export const CUTSCENE_WALK_ANIMATIONS: readonly string[] = ['Idle', 'Walk'];

/**
 * The little dance (doc 71 §15 item 9, `little-dance.ts`): two Walk frames
 * held as a wiggle, then one Hop. Both are in every sprite in the dump
 * (`UNIVERSAL_ANIMATIONS`), which is what lets any species do it. A
 * cutscene that stages it declares this on top of its walk set.
 */
export const LITTLE_DANCE_ANIMATIONS: readonly string[] = ['Walk', 'Hop'];

/**
 * The Decoy body (doc 30 §1.1, G4b): it stands there and it gets hit. It
 * never walks, never swings and never takes a turn, so the set is the idle
 * plus the two reactions somebody else's turn can play on it. 'Walk' is in
 * only because `setIdle` falls back to it when a variant has no 'Idle'.
 */
export const DECOY_ANIMATIONS: readonly string[] = ['Idle', 'Walk', 'Hurt'];

/**
 * The Lakeside 3D leader (doc 44 §5.4): it stands on the jetty (`Idle`) and
 * casts once (`Throw`) when the single bite strike lands.
 * Never a full variant, and not through `PokemonSpriteManager`: the 3D view
 * fetches its own copy of these atlases (D8) with `PmdSpriteSheets`
 * (`shared/lib/three/`), which resolves the set against the manifest the same
 * way `loadVariant` does — `ANIMATION_FALLBACKS` first, then
 * `FISHING_ANIMATION_FALLBACKS`.
 */
export const FISHING_ANIMATIONS: readonly string[] = ['Idle', 'Throw'];

/** Distant lake birds share one approved SpriteCollab Hover atlas (doc 44). */
export const LAKE_FLYER_ANIMATIONS: readonly string[] = ['Hover'];

/**
 * The catch, leaping from the bobber to the jetty (doc 44 §2.5): `Hop`, and
 * `Idle` for the moment it lands. Loaded by the same 3D loader as the leader.
 */
export const FISHING_CATCH_ANIMATIONS: readonly string[] = ['Idle', 'Hop'];

/**
 * The 3D view's own substitutions: a sheet with no `Throw` casts with
 * `Attack`, and no `Hop` leaps with `Jump` (else stands). Kept apart from
 * `ANIMATION_FALLBACKS`, which belongs to the Phaser sprite manager.
 */
export const FISHING_ANIMATION_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
    Throw: ['Attack'],
    Hop: ['Jump', 'Idle'],
};
