import { bounded } from '../../../core/scenes/base/camera-fade';
import type { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';

/**
 * The reveal beat (owner R11, 2026-11-28): "for a lot of legendary reveals,
 * the reveal sound/exclamation mark on the pokemon when the legendary
 * appears doesn't happen". Every boss and legendary arrival now plays this
 * one beat at the moment the arrival is first seen: a "!" over the ARRIVING
 * Pokémon, popped through `director.exclaim` (so the director's
 * `onExclaim` plays `EVT_Emote_Exclaim_Surprised`), with the arrival's own
 * reveal sound under it.
 *
 * Each arrival keeps its pacing (the white fade, the dash, the shimmer);
 * only the cue differs. A solemn arrival is quieter, never silent.
 *
 * The sounds are `sound/battle` keys measured on the CDN on 2026-11-28:
 * `EVT_Roar` (2.0 s, loud from the first frame), `EVT_Emote_Shock` (0.6 s,
 * a sharp hit that decays) and `EVT_Fade_White` (2.6 s, a swell that
 * peaks at 0.6 s and fades).
 */
export interface RevealCue {
    /**
     * Played as the "!" pops. Null where the scene already leads its reveal
     * with a stinger of its own (the template's `EVT_CH01_Transition`, on the
     * whiteout the guardian appears behind).
     */
    readonly sound: string | null;
    /** Its volume; absent, `BattleSfxService`'s own level (0.4). */
    readonly volume?: number;
}

/**
 * A Keeper scene's cue, by how the Keeper arrives (`KeeperMood`). Keyed by
 * the mood's name rather than typed by it, so this file imports no scene
 * (the scenes import it); `arrive` indexes it with a `KeeperMood`, so a new
 * mood without a cue fails to compile there.
 */
export const KEEPER_REVEAL_CUES = {
    // The thunderclap's roar, as before; only the "!" moved onto the Keeper.
    loud: { sound: 'EVT_Roar' },
    // A dash in: one sharp hit.
    swift: { sound: 'EVT_Emote_Shock' },
    // The music has died: the swell, held low.
    solemn: { sound: 'EVT_Fade_White', volume: 0.2 },
    // Simply waiting: the swell, a little louder than solemn.
    calm: { sound: 'EVT_Fade_White', volume: 0.28 },
    // Pops in: the swell, the loudest of the four, then its own ♪.
    playful: { sound: 'EVT_Fade_White', volume: 0.36 },
    // Was there all along: the swell as the shimmer finishes.
    unseen: { sound: 'EVT_Fade_White', volume: 0.24 },
} as const satisfies Readonly<Record<string, RevealCue>>;

/** The guardian template (Bidoof, and every guardian with no scene): its stinger leads the whiteout. */
export const TEMPLATE_REVEAL_CUE: RevealCue = { sound: null };

/** What the beat needs from a boss scene's context (`BossCutsceneContext` has all three). */
export interface RevealContext {
    director: Pick<CutsceneDirector, 'exclaim'>;
    sfx: Pick<BattleSfxService, 'play'>;
    player: { sprite: { x: number; y: number; displayHeight?: number } };
}

/**
 * Play the reveal beat over `arrived`. A Keeper with no body (no sprite on
 * the CDN, or one a slow link never delivered: `spawnLoneBoss` gave null)
 * still gets the beat: the sound plays and the "!" pops over the hero, who
 * has noticed something they cannot see. Resolves when the "!" has faded,
 * on a deadline.
 */
export async function playRevealBeat(
    ctx: RevealContext,
    arrived: { sprite: { x: number; y: number; displayHeight?: number } } | null,
    cue: RevealCue,
): Promise<void> {
    if (cue.sound) {
        if (cue.volume === undefined) void ctx.sfx.play(cue.sound);
        else void ctx.sfx.play(cue.sound, { volume: cue.volume });
    }
    await bounded(ctx.director.exclaim(arrived?.sprite ?? ctx.player.sprite));
}
