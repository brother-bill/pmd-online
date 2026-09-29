import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { EMOTE_BUBBLE_MS, EmoteStage } from '../chat/emote-stage';
import type { EmoteDriverLike } from '../chat/emote-stage';
import { loadEmotePortrait } from './emote-portrait';
import type { PortraitSource } from './emote-portrait';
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
        ): Promise<{ whenComplete: Promise<unknown> }>;
    };
    reducedMotion?: boolean;
}

export function createSceneEmoteStage(deps: SceneEmoteSpeakerDeps): EmoteStage {
    const { scene, bubbles } = deps;
    return new EmoteStage({
        driver: id => deps.speaker(id).driver,
        hasAnimation: (id, animName) => deps.speaker(id).hasAnimation(animName),
        bubble: (id, text, iconTextureKey) => {
            // A glyph that waited out a particle can land after the scene
            // shut down; a bubble built then would belong to nothing.
            if (scene.sys?.isActive?.() === false) return;
            // A fixed lifetime, not the per-character reading time: an emote
            // is seen, not read, and a one-glyph bubble on a sentence
            // formula would blink out before anyone looked up.
            bubbles.show(id, text, { iconKey: iconTextureKey, lifetimeMs: EMOTE_BUBBLE_MS });
        },
        bubbleRevision: id => bubbles.revision(id),
        loadPortrait: deps.portraits
            ? async (id, emotion) => {
                  const spriteId = deps.speaker(id).spriteId;
                  if (!spriteId) return null;
                  return loadEmotePortrait(scene, deps.portraits!, spriteId, emotion);
              }
            : undefined,
        playParticle: deps.particles
            ? (id, sheetKey) => {
                  const head = deps.speaker(id).head;
                  if (!head) return null;
                  // On the head — unless the speaker is still wearing a chat
                  // bubble there, in which case over the top of it (owner
                  // 2026-09-29). The glyph bubble that follows replaces that
                  // one once the particle is done, so the two never overlap.
                  const bubbleTop = bubbles.topOf(id);
                  const y =
                      bubbleTop === null
                          ? head.y
                          : Math.min(head.y, bubbleTop - BALANCE.emoteParticleOverBubblePx);
                  // A sheet that 404s resolves at once (the loader's no-op
                  // instance), so its glyph is not held back for nothing.
                  return deps.particles!.playOnceAt(scene, sheetKey, head.x, y).then(
                      particle => particle.whenComplete,
                  );
              }
            : undefined,
        delay: (ms, cb) => void scene.time.delayedCall(ms, cb),
        reducedMotion: deps.reducedMotion,
    });
}

/** Alias kept for readability at the call sites. */
export type SceneEmoteSpeakerDeps = SceneEmoteStageDeps;
