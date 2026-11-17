import Phaser from 'phaser';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { SLEEP_POSE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { addWorldText } from '../../../../shared/lib/canvas-text/canvas-text';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import type { SpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { DISTRICT_DEPTHS, sortMonByFeet } from '../../../../core/scenes/district-kit/district-plumbing';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { HUB_DESCRIPTOR } from './square-stations';
import type { SquareSleeperDef } from './square-v4-contract';

/**
 * A Pokémon asleep under a tree (owner 2026-10-22, square v4: "maybe add a
 * sleeping pokemon under a tree for aesthetics (interacting with them just
 * shows the sleep emoji zzZ ...)").
 *
 * Pure scenery with a prompt: it plays its PMDCollab `Sleep` pose, a small
 * "z z Z" drifts up over it on a loop, and `[E]` answers with one speech
 * bubble, "zzZ…". No dialogue, no state, nothing on the wire.
 */

/** Its interactable key: an npc, so the prompt names it like a neighbour. */
export const SQUARE_SLEEPER_KEY = interactableKey('npc', HUB_DESCRIPTOR.key, 'sleeper');
/** Used when the contract's species has no sleep pose on the CDN: Snorlax has `Sleep`. */
export const SLEEPER_FALLBACK_SPECIES = '0143';
/** The bubble's line and the prompt's label (`story.square.sleeper.*`). */
export const SLEEPER_LINE_KEY = 'story.square.sleeper.zzz';
export const SLEEPER_LABEL_KEY = 'story.square.sleeper.label';
/** How long the answer's bubble stays up. */
export const SLEEPER_BUBBLE_MS = 2200;

/** The three floating letters, their size in world px, and one loop's length. */
const LETTERS = [
    { text: 'z', size: 6 },
    { text: 'z', size: 7 },
    { text: 'Z', size: 9 },
] as const;
export const SLEEPER_FLOAT_LOOP_MS = 2400;

/**
 * Where letter `index` floats at `timeMs`, from the sleeper's head: each
 * rises 14 px and drifts right, fading in then out, a third of a loop after
 * the one before. Reduced motion: still, all three showing, stepped up and
 * right like a printed "zzZ".
 */
export function sleeperLetter(index: number, timeMs: number, reducedMotion: boolean): { dx: number; dy: number; alpha: number } {
    if (reducedMotion) return { dx: index * 5, dy: -index * 5, alpha: 1 };
    const t = (((timeMs / SLEEPER_FLOAT_LOOP_MS + index / LETTERS.length) % 1) + 1) % 1;
    const alpha = t < 0.2 ? t / 0.2 : t > 0.75 ? Math.max(0, (1 - t) / 0.25) : 1;
    return { dx: Math.round(t * 8 + Math.sin(t * Math.PI * 2) * 2), dy: -Math.round(t * 14), alpha };
}

/**
 * The sleeper's drawn height, or null when its atlas is gone.
 *
 * The square's sprite managers are evicted on the NEXT scene's entry
 * (`PokemonLoaderService.unloadAllExcept`, from the dungeon's build and the
 * square's own `onLeaderResolved`), and a Phaser transition keeps the
 * outgoing square updating until it shuts down. In that window the sleeper's
 * atlas is already removed: its frame is destroyed (`texture` and `data` null) and
 * `sprite.displayHeight` throws, once a frame, which is an unhandled error
 * in the game loop and stalled the dungeon's first floor (turn-pacing-probe,
 * 2026-10-23).
 */
export function liveDisplayHeight(sprite: { readonly frame?: { readonly texture?: unknown } | null; readonly displayHeight: number }): number | null {
    return sprite.frame?.texture ? sprite.displayHeight : null;
}

/** The species' English name for a dex id ('0143' → 'Snorlax'), or null. */
export function speciesForDexId(dexId: string): { name: string; dexNo: number } | null {
    const dexNo = Number(dexId);
    if (!Number.isInteger(dexNo) || dexNo <= 0) return null;
    for (const species of pmdGenerations.get(9).species) {
        if (species.num === dexNo && !species.forme) return { name: species.name, dexNo };
    }
    return null;
}

/**
 * Who a sleeper is to the prompt: its interactable key, the label and the
 * bubble's line. The tree's sleeper by default; Jirachi on the crossroads
 * stone between the Week's scenes (doc 68 §2.6) is another one.
 */
export interface SleeperIdentity {
    readonly key: string;
    readonly labelKey: string;
    readonly lineKey: string;
}

export const TREE_SLEEPER: SleeperIdentity = { key: SQUARE_SLEEPER_KEY, labelKey: SLEEPER_LABEL_KEY, lineKey: SLEEPER_LINE_KEY };

/** The sleeper as the interactable the scene registers. */
export function sleeperInteractable(def: SquareSleeperDef, speciesName: string, identity: SleeperIdentity = TREE_SLEEPER): DistrictInteractable {
    return {
        key: identity.key,
        x: def.x,
        y: def.y,
        label: { key: identity.labelKey, speciesParams: { name: speciesName } },
        // The registry's own answer if the scene's never ran: the 💤 glyph.
        response: { kind: 'emote', emoteId: 'zzz' },
    };
}

export interface SquareSleeperDeps {
    load(spriteId: string, speciesName: string, animations: readonly string[]): Promise<PokemonSpriteManager | undefined>;
    /** Is the visit that asked still the live one? */
    current(): boolean;
    reducedMotion(): boolean;
    zoom(): number;
    translate(key: string): string;
    /**
     * The Z letters' depth: over the walkers by default. A map with a light
     * map puts them over it too (v5), so the letters stay unlit like the
     * world's other text.
     */
    readonly letterDepth?: number;
    /** Who it is to the prompt; the tree's sleeper when absent. */
    readonly identity?: SleeperIdentity;
    /**
     * Snorlax stands in when the species has no sleep pose (the tree's
     * sleeper is scenery). False: the species itself, lying down if its
     * sheet can and standing in Idle if not (a story character must be
     * itself, doc 68 §2.6's Jirachi).
     */
    readonly fallback?: boolean;
}

/** What a probe reads back (`__pmdTestApi.squareV4`). */
export interface SquareSleeperReport {
    readonly species: string;
    readonly x: number;
    readonly y: number;
    readonly animation: string | null;
    readonly asleep: boolean;
    readonly letters: number;
    readonly bubble: string | null;
}

export class SquareSleeper {
    private readonly letters: Phaser.GameObjects.Text[] = [];
    private bubble?: SpeechBubble;
    private bubbleText: string | null = null;
    private bubbleTimer?: Phaser.Time.TimerEvent;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    /**
     * Stand the sleeper up. The contract's species if its sprite has a sleep
     * pose (`Sleep`, `EventSleep`, `Laying`), else Snorlax. Null when nothing
     * loaded, or the visit moved on.
     */
    static async mount(scene: Phaser.Scene, def: SquareSleeperDef, deps: SquareSleeperDeps): Promise<SquareSleeper | null> {
        const fallback = deps.fallback !== false;
        const candidates = fallback ? [...new Set([def.species, SLEEPER_FALLBACK_SPECIES])] : [def.species];
        for (const dexId of candidates) {
            const species = speciesForDexId(dexId);
            if (!species) continue;
            const manager = await deps.load(dexId, species.name, SLEEP_POSE_ANIMATIONS);
            if (!deps.current()) return null;
            if (!manager) continue;
            const driver = new PMDAnimationDriver(scene, manager);
            if (fallback && !SLEEP_POSE_ANIMATIONS.some(name => driver.hasAnimationInManifest(name))) continue;
            return new SquareSleeper(scene, def, deps, driver, species);
        }
        return null;
    }

    readonly sprite: Phaser.GameObjects.Sprite;
    readonly shadow: Phaser.GameObjects.Sprite;

    private constructor(
        private readonly scene: Phaser.Scene,
        readonly def: SquareSleeperDef,
        private readonly deps: SquareSleeperDeps,
        readonly driver: PMDAnimationDriver,
        readonly species: { name: string; dexNo: number },
    ) {
        const sprites = driver.initSprites(def.x, def.y);
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;
        driver.ensureAnimations();
        driver.setAsleep(true);
        driver.setIdle(def.facing);
        sortMonByFeet(this.sprite, this.shadow);
        for (const letter of LETTERS) {
            this.letters.push(
                addWorldText(scene, deps.zoom(), def.x, def.y, letter.text, letter.size, { color: '#e8ecff' })
                    .setOrigin(0.5, 1)
                    .setDepth(deps.letterDepth ?? DISTRICT_DEPTHS.above + 1),
            );
        }
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    /** The interactable, named by the species actually standing there. */
    interactable(): DistrictInteractable {
        return sleeperInteractable(this.def, this.species.name, this.deps.identity);
    }

    /** `[E]`: a speech bubble, "zzZ…", over the sleeper for a moment. */
    answer(): void {
        if (this.dead) return;
        this.closeBubble();
        const text = this.deps.translate((this.deps.identity ?? TREE_SLEEPER).lineKey);
        this.bubble = createSpeechBubble(this.scene, text, {
            zoom: this.deps.zoom(),
            textSizeWorldPx: 8,
            depth: 62,
            maxWidthPx: 80,
            reducedMotion: this.deps.reducedMotion(),
        });
        this.bubbleText = text;
        this.bubble.setPosition(this.def.x, (this.head() ?? this.def.y - 16) - 6);
        this.bubbleTimer = this.scene.time.delayedCall(SLEEPER_BUBBLE_MS, () => this.closeBubble());
    }

    /** Hide or show with the other sitters (a story scene stages its own cast). */
    setVisible(visible: boolean): void {
        this.sprite.setVisible(visible);
        this.shadow.setVisible(visible);
        for (const letter of this.letters) letter.setVisible(visible);
    }

    report(): SquareSleeperReport {
        return {
            species: this.species.name,
            x: this.sprite.x,
            y: this.sprite.y,
            animation: this.sprite.anims?.currentAnim?.key ?? null,
            asleep: SLEEP_POSE_ANIMATIONS.some(name => (this.sprite.anims?.currentAnim?.key ?? '').includes(name)),
            letters: this.letters.filter(letter => letter.visible && letter.alpha > 0).length,
            bubble: this.bubble && !this.bubble.destroyed ? this.bubbleText : null,
        };
    }

    /** Over the sleeper's head; null once its atlas was evicted (`liveDisplayHeight`). */
    private head(): number | null {
        const height = liveDisplayHeight(this.sprite);
        return height === null ? null : Math.round(this.def.y - Math.max(16, height * 0.5));
    }

    private update(time: number): void {
        if (this.dead) return;
        const top = this.head();
        // The square is on its way out (its atlas already evicted): leave the
        // letters where they are until its shutdown destroys them.
        if (top === null) return;
        const reduced = this.deps.reducedMotion();
        for (const [index, letter] of this.letters.entries()) {
            const at = sleeperLetter(index, time, reduced);
            letter.setPosition(Math.round(this.def.x + 6 + at.dx), top + at.dy).setAlpha(this.sprite.visible ? at.alpha : 0);
        }
    }

    private closeBubble(): void {
        this.bubbleTimer?.remove(false);
        this.bubbleTimer = undefined;
        this.bubble?.destroy();
        this.bubble = undefined;
        this.bubbleText = null;
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.closeBubble();
        for (const letter of this.letters) letter.destroy();
        this.letters.length = 0;
        this.sprite.destroy();
        this.shadow.destroy();
    };
}
