import type Phaser from 'phaser';
import type { OverheadStack } from '../../../multiplayer/lib/chat/overhead-stack';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ChatBubbleManager, resolveBubbleAnchor } from '../../../multiplayer/lib/chat/chat-bubbles';
import type { BubbleLike } from '../../../multiplayer/lib/chat/chat-bubbles';
import { HUB_CAST } from '../../../../shared/config/town/hub-chatter';
import type { HubCastId } from '../../../../shared/config/town/hub-chatter';
import type { ChatterPlay, HubChatterService } from '../../../story/services/hub-chatter.service';

/**
 * The ambient-chatter layer of an outdoor map (doc 20 §5, moved here by
 * doc 32 §6 H2).
 *
 * The town talking without being asked used to be ~120 lines inside
 * `hub-world.scene.ts`: a second bubble manager, a cooldown clock, a
 * speaking flag, the one pending line timer, the earshot scan and the
 * anchor. The Guild Grounds needs every one of them — doc 32 §3 moves
 * Chansey, Wobbuffet, Marowak and the mega-stone Kecleon onto that map, and
 * a cast member who stops having opinions because they changed streets is a
 * regression — so all of it lives here and both scenes mount one.
 *
 * The CONTENT does not move with them. `HUB_CHATTER` is keyed by cast id
 * (which is the station key), not by map, and `chatterMatches` already drops
 * any entry whose speakers are not present. So an exchange between two
 * neighbours who now live on different maps simply stops being eligible on
 * both, exactly the way a gated station's lines already behave — no content
 * needs a `map:` field and none is duplicated.
 *
 * Deliberately `import type Phaser`: nothing here reaches a Phaser runtime
 * symbol, so a spec can drive it against a scene double.
 */

/** What the layer needs to know about the map it is standing on. */
export interface ChatterHost {
    /** Where this cast member's bubble hangs, or null if they aren't here. */
    speakerAt(castId: string): { x: number; y: number } | null;
    /** Cast standing within earshot of the player right now. */
    castInEarshot(): Set<HubCastId>;
    stackFor?(castId: string): OverheadStack | null;
    /** True while a dialog / cutscene / menu owns the map. */
    busy(): boolean;
    /** False once the scene has been shut down. */
    alive(): boolean;
}

/** Every cast id a map knows how to stage a line for. */
export const CHATTER_CAST_IDS: ReadonlySet<string> = new Set(HUB_CAST.map(member => member.id));

/**
 * How long one ambient line holds a map's single chatter bubble: long enough
 * to read, capped so a four-line argument doesn't outlast the walk past it.
 * Same per-character rate as chat, so the two read at one speed.
 */
export function chatterLineDelay(text: string): number {
    return Math.min(
        BALANCE.hubChatterLineMaxMs,
        BALANCE.hubChatterLineGapMs + text.length * BALANCE.chatBubblePerCharMs,
    );
}

/**
 * Cast members whose sprite is standing within earshot — the shared half of
 * every host's `castInEarshot()`. `sprites` is the map's station-NPC table;
 * anything on it that is not cast, or is hidden for a cutscene, is skipped.
 */
export function castWithinEarshot(
    listener: { x: number; y: number } | null | undefined,
    sprites: Iterable<[string, { sprite: { x: number; y: number; visible: boolean } }]>,
): Set<HubCastId> {
    const present = new Set<HubCastId>();
    if (!listener) return present;
    for (const [key, npc] of sprites) {
        if (!CHATTER_CAST_IDS.has(key) || !npc.sprite.visible) continue;
        const distance = Math.hypot(npc.sprite.x - listener.x, npc.sprite.y - listener.y);
        if (distance <= BALANCE.hubChatterRadiusPx) present.add(key as HubCastId);
    }
    return present;
}

export class DistrictChatter {
    private readonly bubbles: ChatBubbleManager;
    /** Wall-clock ms before which the map stays quiet (cooldown + entry grace). */
    private quietUntil = 0;
    /** An exchange is mid-flight — nothing else may start. */
    private speaking = false;
    /** The one pending next-line timer (exchanges never overlap). */
    private timer?: Phaser.Time.TimerEvent;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly chatter: HubChatterService,
        private readonly host: ChatterHost,
        createBubble: (text: string) => BubbleLike,
        /**
         * The clock, injectable so a spec can drive the cooldown without
         * sleeping. ONE clock for the whole layer: the end-of-exchange
         * cooldown is set from a `delayedCall`, minutes after the `update()`
         * that started it, so a layer that read `Date.now()` in one place and
         * a caller-supplied `now` in the other would set a quiet window in a
         * different epoch and go silent for the rest of the visit.
         */
        private readonly clock: () => number = () => Date.now(),
    ) {
        this.bubbles = new ChatBubbleManager(scene, createBubble, key => host.stackFor?.(key) ?? null);
    }

    /** Hold the map quiet for one cooldown — what arriving on it costs. */
    quietForOneCooldown(now = this.clock()): void {
        this.quietUntil = now + BALANCE.hubChatterCooldownMs;
    }

    /**
     * Glue the bubbles to their (movable) speakers. Call from `postupdate`,
     * the same hook the interact prompt uses — `update()` lags a physics step
     * and the text visibly shakes against the smooth sprite.
     */
    follow(): void {
        this.bubbles.updatePositions(key => this.host.alive() ? this.host.speakerAt(key) : null);
    }

    /**
     * The ambient poll. Chatter is SCENERY: it yields to every other surface,
     * never opens a dialog, never touches input, and stays quiet rather than
     * repeating itself (the service returns null when everything eligible was
     * said too recently).
     */
    update(now = this.clock()): void {
        if (this.speaking || now < this.quietUntil) return;

        // Somebody else owns the map — reset the clock and try later.
        if (this.host.busy()) {
            this.quietUntil = now + BALANCE.hubChatterCooldownMs;
            return;
        }
        if (!this.chatter.ready()) return;

        const present = this.host.castInEarshot();
        // Nothing in earshot is not a cooldown — walk up to a counter and the
        // shopkeeper should have something to say without a 14s penalty.
        if (present.size === 0) return;

        this.quietUntil = now + BALANCE.hubChatterCooldownMs;
        const play = this.chatter.pick(present, now);
        if (play) this.play(play);
    }

    /**
     * Stage one entry: bubbles in turn over their speakers, each replacing
     * the last so only one ambient line is ever on screen. Input is never
     * captured and nothing is awaited — the player can walk off mid-argument
     * and the argument finishes behind them, which is what a town does.
     */
    play(play: ChatterPlay): void {
        this.speaking = true;
        const showLine = (index: number): void => {
            const line = play.lines[index];
            // A cutscene or a dialog opening mid-exchange takes the map (and
            // so does a hush): drop the rest, and the log keeps only what was
            // actually shown.
            if (!line || !this.host.alive() || this.host.busy() || this.chatter.hushed()) {
                this.speaking = false;
                return;
            }
            if (!resolveBubbleAnchor(() => this.host.speakerAt(line.speaker))) {
                this.speaking = false;
                return;
            }
            this.bubbles.destroyAll();
            this.bubbles.show(line.speaker, line.text);
            this.follow();
            this.chatter.noteHeard(line);

            if (index + 1 >= play.lines.length) {
                this.speaking = false;
                this.quietForOneCooldown();
                return;
            }
            this.timer = this.scene.time.delayedCall(chatterLineDelay(line.text), () =>
                showLine(index + 1),
            );
        };
        showLine(0);
    }

    /** Bubbles must never leak across scene visits (doc 23 §2). */
    destroy(): void {
        this.timer?.destroy();
        this.timer = undefined;
        this.speaking = false;
        this.bubbles.destroyAll();
    }
}
