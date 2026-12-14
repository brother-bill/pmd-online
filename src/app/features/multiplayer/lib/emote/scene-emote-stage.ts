import type Phaser from 'phaser';
import { EMOTE_BUBBLE_MS, EmoteStage } from '../chat/emote-stage';
import type { EmoteDriverLike } from '../chat/emote-stage';
import { loadEmotePortrait } from './emote-portrait';
import { placeEmoteParticle } from './emote-particle-placement';
import type { WorldEdges } from './emote-particle-placement';
import type { PortraitSource } from './emote-portrait';
import type { PortraitCoat } from '../../../../shared/lib/portraits/portrait-face';
import type { ChatBubbleManager } from '../chat/chat-bubbles';

/**
 * One `EmoteStage` for a Phaser scene (doc 23 §11.3).
 *
 * This is the "if you are about to write a second one of those, you are
 * writing a third" file. The hub and the dungeon differ in exactly four
 * facts — how a speaker id becomes a driver, a sprite position, a sprite id
 * and a manifest test — so those four are the arguments, and the timer, the
 * bubble hand-off, the portrait fetch and the particle call are written once.
 */

/** Everything about a speaker one scene knows and another spells differently. */
export interface SceneEmoteSpeaker {
    /** The animation driver, or null when this scene has no sprite for them. */
    driver: EmoteDriverLike | null;
    /** Where a particle should pop — the sprite's head, in world px. */
    head: { x: number; y: number } | null;
    /** 4-digit sprite/dex id, for the portrait fetch. */
    spriteId: string | null;
    /**
     * The coat the speaker's sprite is drawn in (`PMDAnimationDriver.portraitCoat`),
     * so a portrait reaction shows the speaker's own face: a shiny's shiny one.
     */
    coat?: PortraitCoat;
    /** Does the speaker's sprite MANIFEST list this animation? */
    hasAnimation(animName: string): boolean;
}

export interface SceneEmoteStageDeps {
    scene: Phaser.Scene;
    bubbles: ChatBubbleManager;
    /** Resolve a speaker key ('self' or a peer id) against this scene. */
    speaker(speakerId: string): SceneEmoteSpeaker;
    /** Angular's portrait service; omit to disable portrait reactions. */
    portraits?: PortraitSource;
    /** Particle loader; omit on a surface with no particle layer. */
    particles?: {
        playOnceAt(
            scene: Phaser.Scene,
            key: string,
            x: number,
            y: number,
            dir?: string,
        ): Promise<unknown>;
    };
    reducedMotion?: boolean;
    /**
     * Told each time a particle plays over a speaker, with the sheet and
     * where it plays (`at`, world px) beside the speaker's head: a renderer
     * other than Phaser (the home's and the camp's 3D views) plays the same
     * sheet over the same body. Best-effort, as the particle itself is.
     */
    onParticle?(speakerId: string, sheetKey: string, at: { x: number; y: number }, head: { x: number; y: number }): void;
    /** A sound that rings once as this speaker's emote starts (`EmoteStageHooks.accentSfx`). */
    accentSfx?(speakerId: string): string | null;
    /** Plays what `accentSfx` names; omit and no emote makes a sound. */
    playSfx?(key: string): void;
}

export function createSceneEmoteStage(deps: SceneEmoteSpeakerDeps): EmoteStage {
    const { scene, bubbles } = deps;
    return new EmoteStage({
        driver: id => deps.speaker(id).driver,
        hasAnimation: (id, animName) => deps.speaker(id).hasAnimation(animName),
        bubble: (id, text, iconTextureKey) =>
            // A fixed lifetime, not the per-character reading time: an emote
            // is seen, not read, and a one-glyph bubble on a sentence
            // formula would blink out before anyone looked up.
            bubbles.show(id, text, { iconKey: iconTextureKey, lifetimeMs: EMOTE_BUBBLE_MS }),
        loadPortrait: deps.portraits
            ? async (id, emotion) => {
                  const { spriteId, coat } = deps.speaker(id);
                  if (!spriteId) return null;
                  return loadEmotePortrait(scene, deps.portraits!, spriteId, emotion, coat);
              }
            : undefined,
        playParticle: deps.particles
            ? (id, sheetKey) => {
                  const head = deps.speaker(id).head;
                  if (!head) return;
                  // The glyph bubble went up a moment ago: draw the particle
                  // clear of it — above, or beside it at the screen's top.
                  const at = placeEmoteParticle(head, bubbles.extentOf(id), cameraEdges(scene));
                  deps.onParticle?.(id, sheetKey, at, head);
                  // Best-effort and deliberately un-awaited: the glyph bubble
                  // is already up, so a sheet that 404s costs nothing.
                  void deps.particles!.playOnceAt(scene, sheetKey, at.x, at.y).catch(
                      () => undefined,
                  );
              }
            : undefined,
        delay: (ms, cb) => void scene.time.delayedCall(ms, cb),
        reducedMotion: deps.reducedMotion,
        ...(deps.accentSfx ? { accentSfx: (id: string) => deps.accentSfx!(id) } : {}),
        ...(deps.playSfx ? { playSfx: (key: string) => deps.playSfx!(key) } : {}),
    });
}

/** The main camera's view in world px, or null on a scene with none. */
function cameraEdges(scene: Phaser.Scene): WorldEdges | null {
    const view = scene.cameras?.main?.worldView;
    if (!view) return null;
    return { top: view.y, right: view.x + view.width };
}

/** Alias kept for readability at the call sites. */
export type SceneEmoteSpeakerDeps = SceneEmoteStageDeps;
