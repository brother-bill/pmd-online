import type Phaser from 'phaser';
import { emotePortraitIcon } from '../emote/emote-portrait';
import { getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { createSceneEmoteStage } from '../emote/scene-emote-stage';
import type { SceneEmoteStageDeps } from '../emote/scene-emote-stage';
import { chatBubbleAnchor } from './bubble-anchor';
import type { BubbleAnchorSprite } from './bubble-anchor';
import { ChatBubbleManager } from './chat-bubbles';
import type { BubbleLike } from './chat-bubbles';
import type { EmoteDriverLike, EmoteStage } from './emote-stage';
import { overheadStackFor } from './overhead-stack';

/**
 * Chat bubbles over everyone standing in a room (doc 23 §2, §11.3) — one
 * layer every walking scene mounts.
 *
 * The square and the dungeon each wired their own `ChatBubbleManager`, and
 * every other room had none: a line said at home, on the Guild Grounds, at
 * the Landing or in the Stadium went to the log and nowhere else (owner
 * 2026-10-21: "the chat bubbles dont appear above my sprite when not in the
 * hub world plaza"). What differs between rooms is only how a speaker key
 * ('self' or a peer id) becomes a body, the camera zoom the text is rastered
 * for, and the room's world-px text size. Everything else — the CHAT_BUBBLE
 * handler, the head anchor, the overhead stack, the emote performance, the
 * postupdate glue and the teardown — is written once, here.
 */

/** A speaker's body in this room, or nothing when they are not standing here. */
export interface SceneChatBody {
    sprite?: (BubbleAnchorSprite & { visible: boolean }) | null;
    driver?:
        | (EmoteDriverLike & {
              spriteId?: string | null;
              hasAnimationInManifest?(name: string): boolean;
          })
        | null;
}

/** The CHAT_BUBBLE bus payload (`EventMap[AppEvents.CHAT_BUBBLE]`). */
export interface SceneChatLine {
    speakerId: string;
    text: string;
    emoteId?: string;
    /** What a screen reader hears when this scene performs the emote. */
    announce?: string;
}

export interface SceneChatLayerDeps {
    scene: Phaser.Scene;
    /** 'self' → the local walker; anything else → that peer's ghost, if here. */
    body(key: string): SceneChatBody | null | undefined;
    /** Requested world-px text size: 8 under a zoomed town camera, 24 in the zoom-1 Stadium. */
    textSizeWorldPx?: number;
    /** Wrap width in world px (speech-bubble's default otherwise). */
    maxWidthPx?: number;
    depth?: number;
    reducedMotion?: boolean;
    portraits?: SceneEmoteStageDeps['portraits'];
    particles?: SceneEmoteStageDeps['particles'];
    /** Told of each emote particle played (`SceneEmoteStageDeps.onParticle`). */
    onParticle?: SceneEmoteStageDeps['onParticle'];
    /** A sound that rings once as a speaker's emote starts (`SceneEmoteStageDeps.accentSfx`). */
    accentSfx?: SceneEmoteStageDeps['accentSfx'];
    /** Plays what `accentSfx` names. */
    playSfx?: SceneEmoteStageDeps['playSfx'];
    /**
     * How long one line's bubble stays up, ms; `undefined` (or no function)
     * keeps `chatBubbleLifetimeMs`'s reading time. Emotes keep their own.
     */
    lifetimeMs?: (text: string) => number | undefined;
    /** Bubble factory — a spec stub; `createSpeechBubble` in the game. */
    createBubble?: (text: string, iconKey?: string) => BubbleLike;
    /**
     * Say an emote this room performs to a screen reader, politely (the
     * scene's `LiveAnnouncer`). An emote is no chat line (owner 2026-12-03),
     * so this is how a player who cannot see the sprite hears it, for their
     * own emotes and for whoever is standing here.
     */
    announce?: (text: string) => void;
}

export class SceneChatLayer {
    readonly bubbles: ChatBubbleManager;
    readonly emotes: EmoteStage;

    constructor(private readonly deps: SceneChatLayerDeps) {
        const { scene } = deps;
        const create =
            deps.createBubble ??
            ((text: string, iconKey?: string) =>
                createSpeechBubble(scene, text, {
                    // Read from the CAMERA at create time: the dev zoom keys,
                    // the plot's viewport fit and the dungeon pinch all move
                    // it, and a bubble rastered for a zoom the camera is not
                    // at is precisely the blur worldTextRaster removes.
                    zoom: scene.cameras?.main?.zoom ?? 1,
                    textSizeWorldPx: deps.textSizeWorldPx ?? 8,
                    ...(deps.maxWidthPx ? { maxWidthPx: deps.maxWidthPx } : {}),
                    depth: deps.depth ?? 61,
                    reducedMotion: deps.reducedMotion,
                    // Portrait reactions (doc 23 §11.1). A key the scene has
                    // not loaded simply falls back to the text.
                    ...(iconKey
                        ? { icon: emotePortraitIcon(iconKey) }
                        : {}),
                }));
        this.bubbles = new ChatBubbleManager(scene, create, key => {
            const sprite = this.sprite(key);
            return sprite ? overheadStackFor(sprite) : null;
        });
        this.emotes = createSceneEmoteStage({
            scene,
            bubbles: this.bubbles,
            portraits: deps.portraits,
            particles: deps.particles,
            reducedMotion: deps.reducedMotion,
            ...(deps.onParticle ? { onParticle: deps.onParticle } : {}),
            ...(deps.accentSfx ? { accentSfx: deps.accentSfx } : {}),
            ...(deps.playSfx ? { playSfx: deps.playSfx } : {}),
            speaker: key => {
                // 'self' is the local walker; anything else is a ghost. A
                // peer's emote can only ever reach THEIR ghost — MP-1 and
                // §11.5's 2.2.2 in the same line.
                const driver = this.safeBody(key)?.driver ?? null;
                return {
                    driver,
                    head: this.anchor(key),
                    spriteId: driver?.spriteId ?? null,
                    // The MANIFEST, not what has loaded — see the accessor's
                    // own comment in pmd-animation-driver.ts.
                    hasAnimation: name => driver?.hasAnimationInManifest?.(name) ?? false,
                };
            },
        });
    }

    /**
     * Just over the speaker's own drawn head, whatever its species (see
     * bubble-anchor.ts for why not a fixed offset); null when they have no
     * visible body in this room.
     */
    anchor(key: string): { x: number; y: number } | null {
        const sprite = this.sprite(key);
        return sprite ? chatBubbleAnchor(sprite) : null;
    }

    /**
     * One CHAT_BUBBLE. False when the speaker is not standing here (for a
     * line, the log line is the whole of it then; an emote is nothing, as it
     * would be to anyone looking). An emote is PERFORMED (doc 23 §11.3) and
     * announced; everything else bubbles, and a newer line replaces the
     * speaker's last.
     */
    receive({ speakerId, text, emoteId, announce }: SceneChatLine): boolean {
        if (!text || !this.anchor(speakerId)) return false;
        const def = emoteId ? getEmoteDef(emoteId) : undefined;
        if (def) {
            this.emotes.perform(speakerId, def, text);
            if (announce) this.deps.announce?.(announce);
        } else {
            const lifetimeMs = this.deps.lifetimeMs?.(text);
            this.bubbles.show(speakerId, text, lifetimeMs !== undefined ? { lifetimeMs } : undefined);
        }
        this.follow();
        return true;
    }

    /** Glue every bubble to its (moving) speaker — call on postupdate. */
    follow(): void {
        this.bubbles.updatePositions(key => this.anchor(key));
    }

    count(): number {
        return this.bubbles.count();
    }

    describe(): ReturnType<ChatBubbleManager['describe']> {
        return this.bubbles.describe();
    }

    /** Bubbles must never leak across scene visits (doc 23 §2). */
    destroy(): void {
        this.bubbles.destroyAll();
    }

    private sprite(key: string): (BubbleAnchorSprite & { visible: boolean }) | null {
        const sprite = this.safeBody(key)?.sprite;
        return sprite?.visible ? sprite : null;
    }

    /** A stale speaker lookup must never break the per-frame follow. */
    private safeBody(key: string): SceneChatBody | null {
        try {
            return this.deps.body(key) ?? null;
        } catch {
            return null;
        }
    }
}

/**
 * Mount a room's chat layer for one visit: listen for CHAT_BUBBLE (through the
 * scene's own `onBus`, so the subscription dies with the visit), glue on
 * postupdate, and tear down on shutdown. Scene instances are reused across
 * visits, so the postupdate listener is removed rather than left to stack.
 */
export function mountSceneChat(
    deps: SceneChatLayerDeps & {
        /** The scene's `onBus(AppEvents.CHAT_BUBBLE, …)`. */
        listen(handler: (line: SceneChatLine) => void): void;
        /** Is the scene still the live one? A late bus event is ignored. */
        isActive(): boolean;
    },
): SceneChatLayer {
    const layer = new SceneChatLayer(deps);
    const { scene } = deps;
    deps.listen(line => {
        if (!deps.isActive()) return;
        layer.receive(line);
    });
    const follow = () => layer.follow();
    scene.events.on('postupdate', follow);
    scene.events.once('shutdown', () => {
        scene.events.off('postupdate', follow);
        layer.destroy();
    });
    return layer;
}
