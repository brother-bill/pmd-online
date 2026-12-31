import { BALANCE } from '../../config/balance.config';
import { registerOutdoorPokemon } from '../lighting/town-lighting';
import type { LightingRegistration } from '../lighting/lighting.types';
import { isDevMode } from '@angular/core';
import type { GameObjects, Scene } from 'phaser';
import { PokemonSpriteManager, isLoopingAnimation } from './pokemon-sprite-manager';
import { selectAccessories } from '../../config/accessories.config';
import { PokemonAccessoryRig, sameAccessoryFit, wornAccessoryFit } from './pokemon-accessory-rig';
import type { AccessoryReaches } from './pokemon-accessory-rig';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import type { AccessoryDefinition, OffsetData } from '../sprites/accessory-pose';
import { hasLiveAnimationFrames, hasLiveTextureFrame } from './animation-lifetime';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import {
    ANIMATION_FALLBACKS,
    DECOY_ANIMATIONS,
    DUNGEON_ACTOR_ANIMATIONS,
    SLEEP_POSE_ANIMATIONS,
} from '../../config/sprite-animation-sets';
import {
    SUBSTITUTE_SPRITE_ID,
    ensurePlaceholderTexture,
    reportSpriteFault,
    spriteFallbackUrl,
} from './sprite-fallback';
import type { SpriteFaultReason } from './sprite-fallback';
import { dungeonActorDepth, isDungeonYSorted } from './dungeon-depth';
import { drawnDirection } from './drawn-direction';
import type { DrawnDirection } from './drawn-direction';
import { atlasDraws, loadedAtlasFrames } from './sheet-directions';
import type { Direction8 } from '../../types/grid';
import { portraitCoatOf } from '../portraits/portrait-face';
import { drawsMegaArt } from '../sprites/sprite-variant';
import type { PortraitCoat } from '../portraits/portrait-face';
import { shadowSizeOf, type ShadowSize, type ShadowTone } from '../../config/entity-shadow.config';
import { drawShadowFrame, onSheetFrame } from './shadow-art';
import { seenDirection, seenFeetY, turnTo, viewTurnOf } from './view-turn';

const outdoorTints = new WeakMap<GameObjects.Sprite, LightingRegistration>();

/**
 * Semantic tint changes compose with the outdoor grade; unregistered scenes stay inert.
 * `mode` (a `Phaser.TintModes` value) sets the tint mode with it, so a filled
 * shape (a silhouette, a body turning to light) survives the town's lighting,
 * which re-applies each actor's base tint and mode every frame.
 */
export function setPokemonBaseTint(sprite: GameObjects.Sprite, tint: number, mode?: number): void {
    // The inert bridge deliberately does not mutate sprites. Apply the semantic
    // tint first so dungeon callers retain their ordinary setTint behaviour.
    sprite.setTint(tint);
    if (mode !== undefined) sprite.setTintMode(mode);
    outdoorTints.get(sprite)?.setBaseTint(tint, mode);
}

/**
 * How long an emote holds the body (`PMDAnimationDriver.playEmote`): a
 * gesture's milliseconds, or `'until-moved'` for a row that keeps the body
 * doing it, on repeat, until a walk or any other play ends it (a nap, a
 * dance; `EmoteDef.anim.loop`).
 */
export type EmoteHold = number | 'until-moved';

export interface IDungeonAnimationDriver {
    /**
     * Local visual preview only; returns the supported ids equipped in
     * distinct slots. `fit` is the look's player nudges (absent: none).
     */
    setAccessories?(ids: readonly string[], fit?: AccessoryFit): string[];
    getAccessories?(): string[];
    /** The nudges of the worn slots, as `setAccessories` was last given them. */
    getAccessoryFit?(): AccessoryFit;
    initSprites(
        startWorldX: number,
        startWorldY: number,
    ): {
        sprite: Phaser.GameObjects.Sprite;
        shadow: Phaser.GameObjects.Sprite;
    };
    ensureAnimations(): void;
    /**
     * `fast`: `true` is the dungeon run's legs (2.5×); a number is the legs'
     * own time scale, for a walker whose run is some other multiple of its
     * walk (`BALANCE.walkerRunLegsTimeScale`).
     */
    playWalk(direction: Direction8, fast?: boolean | number): void;
    /** The body's rest pose: Idle, or its sleep pose while `setAsleep(true)` holds. */
    setIdle(direction: Direction8): void;
    /**
     * Hold the sleep pose in place of Idle (the sleep family, doc 30 §1.1),
     * or stand back up. Optional because a test double does not need it.
     */
    setAsleep?(asleep: boolean): void;
    playAttack(direction: Direction8): void;
    updateAttackTint?(sprite: Phaser.GameObjects.Sprite, currentFrameIndex: number): void;
    getOffsets(animName: string): any;
    getWalkFrameCount(): number;
    onVariantChanged?(): void;
    playNamed(animName: string, direction: Direction8): void;
    /**
     * Show ONE frame of an animation and hold it there (the little dance's
     * held Walk frames, `little-dance.ts`). True when that frame is up;
     * false when the sprite cannot show it (not loaded yet: the body stands
     * as it was). `emoteHoldMs` holds it as an emote too, against the body's
     * own `setIdle` (the little dance on the emote wheel). Optional because a
     * test double does not need it.
     */
    holdFrame?(animName: string, direction: Direction8, frame: number, emoteHoldMs?: number): boolean;
    /**
     * An emote's body animation (doc 23 §11.3): `playNamed`, held against
     * `setIdle` until `endEmote` (see the class's `playEmote`). Optional
     * because a test double does not need it; `EmoteStage` falls back to
     * `playNamed` without it.
     */
    playEmote?(animName: string, direction: Direction8, hold: EmoteHold): void;
    /** End a held emote and rest; nothing when a walk or a play already ended it. */
    endEmote?(direction: Direction8): void;
    /** Is an emote still holding the body (`playEmote`, or `holdFrame` with a hold)? */
    readonly emoteHolding?: boolean;
    setDirection(direction: Direction8): void;
    getAvailableDirections(animName: string): Direction8[];
    /** Time in ms from animation start to the Attack hitFrame (when the strike connects). */
    getAttackHitDelayMs?(): number;
    /** Length in ms of one play of an animation (0 = no metadata for it). */
    getAnimDurationMs?(animName: string): number;
    /** Check if a specific animation exists and is playable for the current sprite. */
    hasAnimation?(animName: string, direction: Direction8): boolean;
    /**
     * Does the sprite's MANIFEST list this animation? (doc 23 §11.1's
     * degrade rule.) Optional because a test double is three lines and does
     * not need it; `EmoteStage` reads it as "no" when absent, which
     * degrades to the glyph bubble rather than guessing.
     */
    hasAnimationInManifest?(animName: string): boolean;
    /**
     * Fetch these animations ahead of their first play (a cutscene's
     * declared one-shots), only the ones the manifest lists. Never a full
     * load, never throws. Optional because a test double does not need it.
     */
    preloadAnimations?(names: readonly string[]): Promise<void>;
    /**
     * The joint dots (SpriteCollab's `Offsets`) of the atlas a body shows,
     * `textureKey` the displayed texture's key, so a coat mid-swap still
     * matches the frame on screen (`body-joints.ts`). Optional because a
     * test double does not need it; absent, a body reads as its center.
     */
    frameOffsets?(animName: string, textureKey: string): OffsetData | undefined;
    /**
     * Stand on a side's circle (`entity-shadow.config.ts`): `team` for the
     * leader's side, `plain` (the black shadow, the default) for everyone else.
     * Kept across `initSprites`. Optional because a test double does not
     * need it.
     */
    setShadowTone?(tone: ShadowTone): void;
    /** The 4-digit sprite id, for the portrait reaction's fetch. */
    readonly spriteId?: string;
    /** The coat the body is drawn in, as a portrait coat: the portrait reaction's face. */
    readonly portraitCoat?: PortraitCoat;
    /**
     * The Mega this body was asked to wear and its sprite sheet has no art
     * for (`PMDAnimationDriver.megaWithoutArt`), else undefined.
     */
    megaWithoutArt?(): string | undefined;
    /**
     * Resolve the best animation name for a move based on animationType and move name.
     * Returns the animation name to play, falling back to 'Attack' if the preferred anim is missing.
     */
    resolveAttackAnim?(
        animationType: string | undefined,
        moveName: string | undefined,
        direction: Direction8,
    ): string;
}

/** Opt in to drawing only the supplied manager's resolved species and coat. */
export type IntendedSpritePolicy = 'intended-only';

/** Tried in order when the requested animation was never loaded. */
const FALLBACK_ANIMS = ['Idle', 'Walk'];

/** Where a sprite stands in the fallback chain (sprite-fallback.ts). */
type FallbackState =
    /** Drawing with `manager`, or waiting for it to finish loading. */
    | 'none'
    /** The manager failed: the placeholder is up and a fallback is loading. */
    | 'recovering'
    /** Every fallback failed too: the placeholder stays. */
    | 'exhausted';

export class PMDAnimationDriver implements IDungeonAnimationDriver {
    private accessoryDefinitions: AccessoryDefinition[] = [];
    private accessoryRig?: PokemonAccessoryRig;
    /** The worn slots' player nudges (`setAccessories`'s `fit`), normalized. */
    private accessoryFit: AccessoryFit = {};
    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;
    private currentDirection: Direction8 = 'down';
    /** Rest in the sleep pose rather than Idle (`setAsleep`). */
    private asleep = false;
    /**
     * An emote's animation being held (`playEmote`): `setIdle` leaves the
     * body in it. `loops` says whether it ends only by `endEmote` (a nap) or
     * also by finishing on its own (a nod); `until` is a backstop for an
     * `endEmote` that never comes, and Infinity for an emote held until the
     * player moves, which no timer ends.
     */
    private emoteHold: { readonly loops: boolean; readonly until: number } | null = null;
    /**
     * Bumped by every play that replaces what the body shows, so a Walk
     * still standing in for a one-shot (`finishStandIn`) only reports the
     * end of the play that put it up.
     */
    private standInSerial = 0;
    /**
     * Animations this driver has already asked the manager to load on
     * demand. Play calls repeat (setIdle runs on every arrival), and the
     * answer does not change until the load lands — so the upgrade is
     * requested once per name, and the dev warning printed once per name.
     */
    private readonly upgradesRequested = new Set<string>();
    /**
     * What this driver draws with. Replaced only by the fallback chain —
     * every read goes through `live()`, never straight through this field.
     */
    private manager: PokemonSpriteManager | undefined;
    /**
     * The species this sprite IS, whatever it is drawn as meanwhile — the
     * constructor's hint, or the failed manager's id once it falls back.
     */
    private speciesId: string | undefined;
    private fallbackState: FallbackState = 'none';
    /** Fallback steps already spent, so a failing fallback moves on, never loops. */
    private readonly fallbacksTried = new Set<'base-coat' | 'substitute'>();
    /** Managers the fallback chain built — this driver's to destroy. */
    private readonly ownedManagers: PokemonSpriteManager[] = [];
    /** Hidden by the driver until a live shadow frame can be drawn. */
    private shadowHidden = false;
    private bodyReady = false;
    private writingShadowVisibility = false;
    private refreshReadinessVisibility?: () => void;
    private readonly intendedManager: PokemonSpriteManager | undefined;
    private readonly intendedFaults = new Set<SpriteFaultReason>();
    private releaseLighting?: () => void;
    /** The shadow's side color (`setShadowTone`). */
    private shadowTone: ShadowTone = 'plain';
    /** Stops this body's y-sort (`dungeon-depth.ts`); set only in a sorted scene. */
    private releaseDepthSort?: () => void;
    /** A caller placed the body at a depth of its own (`pinDepth`): the sort keeps off. */
    private depthPinned = false;

    /**
     * `manager` may be undefined — a load that came back empty — and
     * `speciesId` then names what the sprite was meant to be, for the
     * breadcrumb and the base-coat fallback. Neither ever throws later: see
     * `live()`. Nothing is read off the manager here: construction is as
     * cheap as it always was. The trailing intended-only policy keeps failures
     * hidden and never changes the supplied manager's resolved coat.
     */
    constructor(
        private readonly scene: Scene,
        manager: PokemonSpriteManager | undefined,
        speciesId?: string,
        private readonly readinessPolicy?: IntendedSpritePolicy,
    ) {
        this.manager = manager;
        this.intendedManager = manager;
        this.speciesId = speciesId?.padStart(4, '0');
    }

    /**
     * The driver of a body whose own art was asked for and did not come: the
     * placeholder at once, then the Substitute doll, never another wait on
     * the species' own files. `speciesId` is still the species, for the
     * breadcrumb and the portrait.
     */
    static standIn(scene: Scene, speciesId: string): PMDAnimationDriver {
        const driver = new PMDAnimationDriver(scene, undefined, speciesId);
        driver.fallbacksTried.add('base-coat');
        return driver;
    }

    /**
     * Does this sprite's MANIFEST list the animation? (doc 23 §11.1)
     *
     * Deliberately the manifest and not `hasAnimationLoaded`: a narrowed
     * sprite load is repaired on demand by `resolveLoadedAnim` below, so an
     * emote that degraded on "not queued yet" would permanently downgrade a
     * species that really does have the animation — the first Dance of a
     * session would be a spin and every later one a dance.
     */
    hasAnimationInManifest(animName: string): boolean {
        return this.live()?.hasAnimationInManifest(animName) ?? false;
    }

    async preloadAnimations(names: readonly string[]): Promise<void> {
        const manager = this.live();
        const wanted = names.filter(name => manager?.hasAnimationInManifest(name));
        if (!manager || wanted.length === 0) return;
        await manager.loadAnimations(wanted).catch(() => undefined);
    }

    /** The 4-digit sprite id this driver animates — for the portrait fetch. */
    get spriteId(): string {
        return this.speciesId ?? this.manager?.getPokemonId() ?? SUBSTITUTE_SPRITE_ID;
    }

    /**
     * The coat this body was asked to wear (`SpriteVariant`), as the portrait
     * coat its face speaks with: a shiny body's emote bubble is its shiny
     * face (`portraitCoatOf`; a mega forme has no say over a face).
     */
    get portraitCoat(): PortraitCoat {
        return portraitCoatOf(this.manager?.getRequestedVariant());
    }

    /**
     * The Mega suffix this body was asked to wear ('Mega', 'Mega-X') when
     * the sheet it was built from has no art of that Mega's own, so it draws
     * its base species (Mega Charizard Y, Mega Scizor: `drawsMegaArt`), else
     * undefined. Read off the manager this driver was BUILT with and its
     * manifest: a manifest that never arrived (a network fault, a fallback
     * in progress) says nothing, never "no art". The Mega glow keys on it
     * (`mega-look.ts`).
     */
    megaWithoutArt(): string | undefined {
        const manager = this.intendedManager;
        const want = manager?.getRequestedVariant();
        if (!want?.mega) return undefined;
        const manifest = manager?.getManifest();
        if (!manifest) return undefined;
        return drawsMegaArt(manifest, { mega: want.mega, shiny: want.shiny === true }) ? undefined : want.mega;
    }

    initSprites(x: number, y: number) {
        this.accessoryRig?.destroy();
        this.releaseLighting?.();
        this.releaseDepthSort?.();
        // Never render Phaser's missing texture while the atlas is loading.
        this.shadow = this.scene.add.sprite(x, y, '').setDepth(9);
        this.shadow.visible = false;
        this.shadowHidden = true;
        const shadow = this.shadow;
        onSheetFrame(shadow, () => this.drawShadow(shadow));
        this.sprite = this.scene.add.sprite(x, y, '').setDepth(10);
        if (this.readinessPolicy) this.installReadinessGate(this.sprite, this.shadow);
        // Fallback managers live exactly as long as the sprites they draw.
        this.releaseOwnedWith(this.sprite, this.shadow);
        // Registration only: the shadow's art, visibility and animation
        // remain the driver's. Dungeon scenes have no outdoor controller.
        const body = this.sprite;
        const bodyLighting = registerOutdoorPokemon(this.scene, body);
        const shadowLighting = registerOutdoorPokemon(this.scene, this.shadow);
        outdoorTints.set(body, bodyLighting);
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            bodyLighting.destroy(); shadowLighting.destroy();
            outdoorTints.delete(body);
            body.off?.('destroy', release);
        };
        this.releaseLighting = release;
        body.once?.('destroy', release);
        // Before the accessories mount: the rig's postupdate reads the body's
        // depth, so the sort has to have run first in the same frame.
        if (isDungeonYSorted(this.scene)) this.startDepthSort(body);
        this.mountAccessories();
        // A sprite with no manager at all shows the placeholder from its
        // first frame, not Phaser's missing-texture box. (A broken one is
        // found by the first play, which follows in the same frame.)
        if (this.fallbackState !== 'none') this.showPlaceholder();
        else if (!this.manager) this.live();
        return { sprite: this.sprite, shadow: this.shadow };
    }

    /** Pure query for rooms that mirror the body's actual selected frame. */
    hasIntendedFrame(): boolean {
        const manager = this.intendedManager;
        if (!this.spritesAlive() || !manager || manager.fault()) return false;
        const key = this.sprite.anims.currentAnim?.key;
        const animation = key ? this.scene.anims.get(key) : undefined;
        if (!animation || !hasLiveAnimationFrames(animation)) return false;
        const frame = this.sprite.frame;
        if (!hasLiveTextureFrame(frame) || !animation.frames.some(entry => entry.frame === frame)) return false;
        return manager.getAnimationNames().some(name => {
            const atlas = manager._getAnimAtlasKey(name);
            return !!atlas && this.scene.textures.exists(atlas) &&
                this.sprite.texture.key === atlas && frame.texture.key === atlas &&
                PMD_DIRECTIONS.some(direction => manager.getAnimationKey(name, direction) === key);
        });
    }

    /** Scene visibility remains independent of the driver's readiness mask. */
    private installReadinessGate(body: GameObjects.Sprite, shadow: GameObjects.Sprite): void {
        this.bodyReady = false;
        let bodyVisible = body.visible;
        let shadowVisible = true;
        let shadowReady = shadow.visible;
        // Phaser's inherited setter updates renderFlags. Preserve it: a getter
        // alone would hide from callers while the renderer still drew the body.
        const updates: (() => void)[] = [];
        const preserveVisibilitySetter = (sprite: GameObjects.Sprite, visible: () => boolean) => {
            let prototype: object | null = sprite;
            let descriptor: PropertyDescriptor | undefined;
            while (prototype && !descriptor) {
                descriptor = Object.getOwnPropertyDescriptor(prototype, 'visible');
                prototype = Object.getPrototypeOf(prototype) as object | null;
            }
            const update = () => descriptor?.set?.call(sprite, visible());
            updates.push(update);
            return update;
        };
        const updateBody = preserveVisibilitySetter(body, () => bodyVisible && this.bodyReady);
        const updateShadow = preserveVisibilitySetter(shadow,
            () => shadowVisible && shadowReady && body.visible && this.bodyReady);
        this.refreshReadinessVisibility = () => { for (const update of updates) update(); };
        Object.defineProperty(body, 'visible', {
            configurable: true,
            get: () => bodyVisible && this.bodyReady,
            set: (visible: boolean) => {
                bodyVisible = visible;
                updateBody();
                updateShadow();
            },
        });
        Object.defineProperty(shadow, 'visible', {
            configurable: true,
            get: () => shadowVisible && shadowReady && body.visible && this.bodyReady,
            set: (visible: boolean) => {
                if (this.writingShadowVisibility) shadowReady = visible;
                else shadowVisible = visible;
                updateShadow();
            },
        });
        this.refreshReadinessVisibility();
        const sync = () => {
            if (this.sprite === body) this.syncReadiness();
        };
        const release = () => {
            this.scene.events.off('postupdate', sync);
            body.off('destroy', release);
        };
        // Before the accessory rig: it must see the gated visibility this frame.
        this.scene.events.on('postupdate', sync);
        body.once('destroy', release);
    }

    private syncReadiness(): void {
        if (!this.readinessPolicy) return;
        this.bodyReady = this.hasIntendedFrame();
        this.refreshReadinessVisibility?.();
        if (!this.spritesAlive()) return;
        if (!this.bodyReady) {
            this.hideShadow();
            for (const image of this.accessoryImages()) image.setVisible(false);
        }
    }

    /**
     * Draw the body at `depth` and stop sorting it — for a cutscene that puts
     * an actor over or under the floor on purpose. Outside a y-sorted scene
     * this is just `setDepth`.
     */
    pinDepth(depth: number): void {
        this.depthPinned = true;
        this.sprite?.setDepth(depth);
    }

    /**
     * Keep the body at its feet's depth (`dungeonActorDepth`) for as long as
     * it lives. Every frame, not once per step: a walk is a tween, and a body
     * crossing a row has to change places with its neighbours mid-step.
     *
     * The same pass keeps the body upright under a turned camera
     * (`view-turn.ts`), before the accessory rig copies its rotation.
     */
    private startDepthSort(body: GameObjects.Sprite): void {
        const events = this.scene.events;
        let quarters = viewTurnOf(this.scene).quarters;
        let upright = 0;
        const sort = () => {
            if (!body.scene) return;
            const turn = viewTurnOf(this.scene);
            if (turn.radians || upright) {
                upright = -turn.radians || 0;
                turnTo(body, upright);
                if (this.shadow?.scene) turnTo(this.shadow, upright);
            }
            if (turn.quarters !== quarters) {
                quarters = turn.quarters;
                this.faceTurnedView();
            }
            if (this.depthPinned) return;
            const depth = dungeonActorDepth(seenFeetY(body, turn.radians));
            if (body.depth !== depth) body.setDepth(depth);
        };
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            events.off('postupdate', sort);
            body.off?.('destroy', release);
        };
        events.on('postupdate', sort);
        body.once?.('destroy', release);
        this.releaseDepthSort = release;
        sort();
    }

    /**
     * The view turned a quarter under this body: draw its rest or its walk in
     * the row it faces on the screen now. A swing, an emote or a held frame
     * keeps the row it began in; each ends in a rest, which asks again.
     */
    private faceTurnedView(): void {
        if (!this.spritesAlive() || this.emoteHeld() || this.playingOneShot()) return;
        const { currentAnim, isPlaying, timeScale } = this.sprite.anims;
        if (isPlaying && currentAnim?.key === this.walkKey) this.playWalk(this.currentDirection, timeScale);
        else this.setIdle(this.currentDirection);
    }

    getAccessories(): string[] {
        return this.accessoryDefinitions.map(def => def.id);
    }

    /**
     * The worn slots' player nudges, as `setAccessories` keeps them: a copy,
     * so a sprite rebuild can hand it to the next driver with the ids.
     */
    getAccessoryFit(): AccessoryFit {
        return { ...this.accessoryFit };
    }

    /**
     * Wear `ids` (one piece per slot, `selectAccessories`) with `fit`'s
     * nudges on them. A caller that passes ids only draws the look with no
     * nudge. A nudge for a slot nothing is worn in is dropped, as
     * `formatAccessoryLook` drops it. The same pieces with other nudges keep
     * the rig and re-seat its pieces on the frame already showing.
     */
    setAccessories(ids: readonly string[], fit?: AccessoryFit): string[] {
        const definitions = selectAccessories(ids);
        const wornFit = wornAccessoryFit(definitions, fit);
        if (definitions.length === this.accessoryDefinitions.length &&
            definitions.every((def, index) => def === this.accessoryDefinitions[index])) {
            if (!sameAccessoryFit(wornFit, this.accessoryFit)) {
                this.accessoryFit = wornFit;
                this.accessoryRig?.setFit(wornFit);
            }
            return this.getAccessories();
        }
        this.accessoryDefinitions = definitions;
        this.accessoryFit = wornFit;
        this.accessoryRig?.destroy();
        this.accessoryRig = undefined;
        this.mountAccessories();
        return this.accessoryDefinitions.map(def => def.id);
    }

    /** The live accessory images, for a room that mirrors what it draws. */
    accessoryImages(): readonly GameObjects.Image[] {
        return this.accessoryRig?.images ?? [];
    }

    /** How far each worn piece may be nudged in the facing on screen (`PokemonAccessoryRig.reaches`). */
    accessoryReaches(): AccessoryReaches {
        return this.accessoryRig?.reaches ?? {};
    }

    private mountAccessories(): void {
        if (!this.sprite?.scene || !this.accessoryDefinitions.length) return;
        this.accessoryRig = new PokemonAccessoryRig(
            this.scene, this.sprite, this.accessoryDefinitions,
            (animation, texture) => this.manager?.getFrameOffsetData(animation, texture),
            undefined,
            this.accessoryFit,
            () => this.manager?.restCell(),
        );
    }

    ensureAnimations(): void {
        // Manager handles animation creation during initialize()/loadVariant()
    }

    setDirection(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        this.currentDirection = direction;
        // Update sprite facing if idle
        if (!this.sprite.anims.isPlaying) {
            this.setIdle(direction);
        }
    }

    /** The walk loops `playWalk` last started, so a turn can carry the cycle on (`playWalkCycle`). */
    private walkKey: string | null = null;
    private walkShadowKey: string | null = null;

    playWalk(direction: Direction8, fast: boolean | number = false): void {
        // Walking off is how a player ends their own emote.
        this.emoteHold = null;
        if (!this.spritesAlive()) return;
        const manager = this.live();
        if (!manager) return;
        this.standInSerial++;
        const animName = this.resolveLoadedAnim(manager, 'Walk', direction);
        const drawn = this.resolveDrawn(manager, animName, direction);
        const d = this.drawnRow(drawn, direction);
        this.currentDirection = this.facingAfter(drawn, direction);
        const ak = manager.getAnimationKey(animName, d);
        const sk = manager.getShadowAnimationKey(animName, d);
        const timeScale = typeof fast === 'number' ? fast : fast ? 2.5 : 1;
        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            // Don't restart if already playing the same walk direction
            if (this.sprite.anims.currentAnim?.key !== ak || !this.sprite.anims.isPlaying) {
                this.playWalkCycle(this.sprite, ak, this.walkKey);
            }
            this.sprite.anims.timeScale = timeScale;
            this.walkKey = ak;
        }
        this.playShadow(sk, () => {
            if (this.shadow.anims.currentAnim?.key !== sk || !this.shadow.anims.isPlaying) {
                this.playWalkCycle(this.shadow, sk, this.walkShadowKey);
            }
            this.shadow.anims.timeScale = timeScale;
            this.walkShadowKey = sk;
        });
    }

    /**
     * Start a walk loop, and when the sprite is already walking another way,
     * carry the cycle over: same pose, same time left on it.
     *
     * A walk sheet is one cycle drawn eight times, a row a direction, so a
     * turn only changes the row. Starting the new row at its first pose
     * instead put the walker back on pose 0 at every corner, and held that
     * pose for up to twice its length when the turn came just after the
     * cycle had wrapped: a walker that hitched each time it turned (owner
     * report 2026-11-30, most visible on a partner trailing the leader round
     * a corner, on the four-pose walks: Machop, Riolu, Charmander).
     */
    private playWalkCycle(target: GameObjects.Sprite, key: string, walking: string | null): void {
        const state = target.anims;
        const fromKey = state.currentAnim?.key;
        const from = fromKey && fromKey === walking && fromKey !== key ? this.scene.anims.get(fromKey) : undefined;
        const to = this.scene.anims.get(key);
        const index = from?.frames && state.currentFrame ? from.frames.indexOf(state.currentFrame) : -1;
        const carries = state.isPlaying && index >= 0 && !!to?.frames && to.frames.length === from!.frames.length;
        if (!carries) {
            target.play({ key, repeat: -1 }, true);
            return;
        }
        const { accumulator, nextTick } = state;
        target.play({ key, repeat: -1, startFrame: index }, true);
        state.accumulator = accumulator;
        state.nextTick = nextTick;
    }

    setIdle(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        if (this.emoteHeld()) return;
        const manager = this.live();
        if (!manager) return;
        if (this.asleep && this.playSleepPose(manager, direction)) return;
        // Prefer dedicated Idle animation, fall back to Walk played slowly
        // (or, on a set that loaded neither, whatever this sprite does have)
        const animName = this.resolveLoadedAnim(manager, 'Idle', direction);
        const hasIdle = animName === 'Idle';

        // A rest the sheet does not draw this way stands still on Walk's
        // first frame in it, when no row 45° off is drawn either
        // (`drawnDirection`).
        const drawn = this.resolveDrawn(manager, animName, direction, animName !== 'Walk');
        this.currentDirection = this.facingAfter(drawn, direction);
        if (drawn.kind === 'walk-still' && this.holdWalkStill(manager, drawn.direction)) return;
        const d = this.drawnRow(drawn, direction);

        const ak = manager.getAnimationKey(animName, d);
        const sk = manager.getShadowAnimationKey(animName, d);

        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            const current = this.sprite.anims.currentAnim;
            const alreadyPlaying = current?.key === ak && this.sprite.anims.isPlaying;
            if (!alreadyPlaying) {
                this.sprite.anims.stop();
                if (hasIdle) {
                    // Idle animation has its own timing from AnimData.xml and loops naturally
                    this.sprite.play({ key: ak, repeat: -1 });
                    this.sprite.anims.timeScale = 1;
                } else {
                    // Walk fallback: slow it down with a pause between loops
                    this.sprite.play({ key: ak, repeat: -1, repeatDelay: 250 });
                    this.sprite.anims.timeScale = 0.65;
                }
            }
        }

        this.playShadow(sk, () => {
            const currentShadow = this.shadow.anims.currentAnim;
            const alreadyPlaying = currentShadow?.key === sk && this.shadow.anims.isPlaying;
            if (!alreadyPlaying) {
                this.shadow.anims.stop();
                if (hasIdle) {
                    this.shadow.play({ key: sk, repeat: -1 });
                    this.shadow.anims.timeScale = 1;
                } else {
                    this.shadow.play({ key: sk, repeat: -1, repeatDelay: 250 });
                    this.shadow.anims.timeScale = 0.65;
                }
            }
        });
    }

    /**
     * Sleep, or wake (doc 30 §1.1's sleep family — `showsSleepPose`).
     *
     * This changes what `setIdle` MEANS rather than playing anything of its
     * own, and that is the whole design: every path that ends in a body
     * standing still (a turn's wait, a walk settling, a Hurt flash ending,
     * a warp landing, the enemy phase's `returnToIdle`) already ends in
     * `setIdle`, so a sleeper lies back down after each of them without any
     * of them knowing sleep exists. Waking is `setIdle` again, in the facing
     * the body had: the sleep pose never takes the facing over, even though
     * every Sleep sheet on the CDN draws only `down`.
     *
     * Applied NOW only over a rest or a walk. A one-shot (a swing, a Hurt,
     * a Double) is left to finish, because whoever started it is waiting for
     * its `animationcomplete` — replacing the leader's swing is the stuck
     * swing lock of 2026-10-06 — and every one of them ends in `setIdle`,
     * which then reads the flag.
     */
    setAsleep(asleep: boolean): void {
        if (this.asleep === asleep) return;
        this.asleep = asleep;
        if (!this.spritesAlive() || this.playingOneShot()) return;
        this.setIdle(this.currentDirection);
    }

    /**
     * The manifest animation the body shows now (`Walk`, `Idle`, `Sleep`,
     * an emote's `Dance`, …), read off the animation the sprite last
     * played, or null with none. A one-shot that has ended still names
     * itself, since the sprite holds its last frame until something else
     * plays. A second renderer of this body (the home's and the camp's 3D
     * views, through their frames) plays the same one.
     */
    get shownAnimation(): string | null {
        if (!this.spritesAlive()) return null;
        const key = this.sprite.anims.currentAnim?.key;
        if (!key) return null;
        // `<pokemonId>_<variant>_<animName>_<direction>` (`getAnimationKey`),
        // read from the end: a variant id may carry an underscore of its own.
        const parts = key.split('_');
        return parts.length >= 4 ? parts[parts.length - 2] || null : null;
    }

    /**
     * The way the body faces now: the direction the last walk, idle or named
     * animation was drawn in (after a sheet without that direction fell back
     * to one it has). Talk staging reads it to notice a script's turn.
     */
    get facing(): Direction8 {
        return this.currentDirection;
    }

    /**
     * Is the body holding something other than its rest or its walk: the
     * sleep pose, a one-shot, a held loop (a sit, a dance)? Talk staging
     * never turns a posed body, since `setIdle` would stand it back up.
     */
    get posed(): boolean {
        if (this.asleep) return true;
        const shown = this.shownAnimation;
        return shown !== null && shown !== 'Idle' && !(ANIMATION_FALLBACKS['Idle'] ?? []).includes(shown);
    }

    /** Is the sleep pose what `setIdle` shows? */
    get isAsleep(): boolean {
        return this.asleep;
    }

    /**
     * Is the body mid one-shot — something a caller may be waiting on? A
     * stopped sprite, or one looping a rest or a walk, is not.
     */
    private playingOneShot(): boolean {
        const anims = this.sprite.anims;
        const key = anims.isPlaying ? anims.currentAnim?.key : undefined;
        if (!key) return false;
        const name = key.split('_')[2] ?? '';
        return name !== 'Walk' && !isLoopingAnimation(name);
    }

    /**
     * Lie down: the first of `SLEEP_POSE_ANIMATIONS` this sprite can play,
     * looping, at whichever of its directions is drawn (Sleep sheets are
     * `down`-only). False when it has none of them loaded — the caller
     * stands it in Idle, which is the documented last resort for the
     * species with no sleep art (records/audit/2026-10-07-sleep-animations.md).
     */
    private playSleepPose(manager: PokemonSpriteManager, direction: Direction8): boolean {
        const animName = SLEEP_POSE_ANIMATIONS.find(name =>
            this.hasPlayableAnimation(manager, name, direction),
        );
        if (!animName) {
            this.requestSleepPose(manager);
            return false;
        }
        const d = this.resolvePlayableDirection(manager, animName, direction);
        // The FACING is kept, not the drawn direction: waking stands the
        // body up the way it was looking.
        this.currentDirection = direction;
        const ak = manager.getAnimationKey(animName, d);
        const sk = manager.getShadowAnimationKey(animName, d);
        if (this.sprite.anims.currentAnim?.key !== ak || !this.sprite.anims.isPlaying) {
            this.sprite.anims.stop();
            this.sprite.play({ key: ak, repeat: -1 });
        }
        this.sprite.anims.timeScale = 1;
        this.playShadow(sk, () => {
            if (this.shadow.anims.currentAnim?.key !== sk || !this.shadow.anims.isPlaying) {
                this.shadow.anims.stop();
                this.shadow.play({ key: sk, repeat: -1 });
            }
            this.shadow.anims.timeScale = 1;
        });
        return true;
    }

    /**
     * The sprite was loaded without its sleep art (a set that did not ask
     * for it, a fallback manager): fetch the first one the manifest has,
     * once, and lie down when it lands if the body is still asleep and
     * still resting. Idle stands in meanwhile.
     */
    private requestSleepPose(manager: PokemonSpriteManager): void {
        const animName = SLEEP_POSE_ANIMATIONS.find(name => manager.hasAnimationInManifest(name));
        if (!animName || this.upgradesRequested.has(animName)) return;
        this.upgradesRequested.add(animName);
        void manager
            .loadAnimations([animName])
            .then(() => {
                if (this.asleep && this.spritesAlive() && !this.playingOneShot()) {
                    this.setIdle(this.currentDirection);
                }
            })
            .catch(() => undefined);
    }

    hasAnimation(animName: string, direction: Direction8): boolean {
        const manager = this.live();
        return !!manager && this.hasPlayableAnimation(manager, animName, direction);
    }

    /**
     * Resolve the best animation for a move.
     * Priority: move-specific name → animationType hint → Attack fallback.
     */
    resolveAttackAnim(
        animationType: string | undefined,
        moveName: string | undefined,
        direction: Direction8,
    ): string {
        const manager = this.live();
        if (!manager) return 'Attack';

        // 1. Try move-specific animation (e.g. "Withdraw" for the Withdraw move)
        if (moveName) {
            // Capitalize first letter to match animation names (e.g. "withdraw" → "Withdraw")
            const moveAnim = moveName.charAt(0).toUpperCase() + moveName.slice(1).toLowerCase();
            if (this.hasPlayableAnimation(manager, moveAnim, direction)) {
                return moveAnim;
            }
        }

        // 2. Try animationType-based animation
        const typeAnimMap: Record<string, string> = {
            projectile: 'Shoot',
            special: 'Charge',
            status: 'Charge',
        };
        const typeAnim = animationType ? typeAnimMap[animationType] : undefined;
        if (typeAnim && this.hasPlayableAnimation(manager, typeAnim, direction)) {
            return typeAnim;
        }

        // 3. Fallback to Attack
        return 'Attack';
    }

    /**
     * Check if a given animation has any playable direction registered.
     */
    private hasPlayableAnimation(
        manager: PokemonSpriteManager,
        animName: string,
        preferredDirection: Direction8,
    ): boolean {
        const atlas = manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return false;
        // Check if at least the preferred direction or any fallback has a registered animation
        const d = this.resolvePlayableDirection(manager, animName, preferredDirection);
        const ak = manager.getAnimationKey(animName, d);
        return hasLiveAnimationFrames(this.scene.anims.get(ak));
    }

    playAttack(direction: Direction8): void {
        this.playOnce('Attack', direction);
    }

    updateAttackTint(sprite: Phaser.GameObjects.Sprite, frameIndex: number): void {
        const data = this.live()?._getAnimMetadata('Attack');
        if (!data) {
            sprite.clearTint();
            return;
        }
        if (data.rushFrame !== undefined && frameIndex === data.rushFrame) sprite.setTint(0xff0000);
        else if (data.hitFrame !== undefined && frameIndex === data.hitFrame)
            sprite.setTint(0x00ff00);
        else if (data.returnFrame !== undefined && frameIndex === data.returnFrame)
            sprite.setTint(0x0000ff);
        else sprite.clearTint();
    }

    playNamed(animName: string, direction: Direction8): void {
        // Use current direction as fallback, then resolve to an animation
        // that is actually loaded, then to a playable direction of it
        this.playOnce(animName, direction || this.currentDirection);
    }

    /**
     * Show frame `frame` of `animName` (wrapped to its length) facing
     * `direction`, body and shadow, and hold it: paused, so it stays up until
     * the next walk, rest or play, each of which starts its own animation
     * over the pause. The little dance holds two Walk frames this way
     * (`little-dance.ts`, doc 71 §15 item 9); no animation the driver had
     * could stand still on a chosen frame.
     *
     * Only the named animation: when it is not loaded (a narrowed set), the
     * load is asked for as any play asks for it, and this returns false with
     * the body left as it was, so the caller can do something else with the
     * beat. Never a stand-in frame of another animation, which would read
     * as the wrong pose rather than a missing one. Any play ends a held
     * emote, and so does this.
     *
     * `emoteHoldMs` makes the held frame an emote's (`playEmote`'s hold, for
     * that long and the backstop): a town walker or a dungeon leader calls
     * `setIdle` on every frame it stands still, which would take the body
     * off the frame the moment it went up. The emote wheel's little dance
     * holds its two steps this way; a cutscene, where nothing idles the body
     * behind the director's back, does not need it. A walk or any play still
     * ends it.
     */
    holdFrame(animName: string, direction: Direction8, frame: number, emoteHoldMs?: number): boolean {
        this.emoteHold = null;
        if (!this.spritesAlive()) return false;
        const manager = this.live();
        if (!manager) return false;
        if (this.resolveLoadedAnim(manager, animName, direction) !== animName) return false;
        const drawn = this.resolveDrawn(manager, animName, direction);
        const d = this.drawnRow(drawn, direction);
        const ak = manager.getAnimationKey(animName, d);
        if (!hasLiveAnimationFrames(this.scene.anims.get(ak))) return false;
        this.standInSerial++;
        this.currentDirection = this.facingAfter(drawn, direction);
        const hold = (target: GameObjects.Sprite, key: string) => {
            const frames = this.scene.anims.get(key)?.frames;
            if (!frames?.length) return;
            const index = ((Math.trunc(frame) % frames.length) + frames.length) % frames.length;
            target.anims.timeScale = 1;
            target.play({ key, repeat: 0 }, true);
            target.anims.pause(frames[index]);
        };
        hold(this.sprite, ak);
        const sk = manager.getShadowAnimationKey(animName, d);
        this.playShadow(sk, () => hold(this.shadow, sk));
        // `loops`: a paused frame is not "playing", and a hold that ended
        // when its animation stopped would end at once.
        if (emoteHoldMs !== undefined) {
            this.emoteHold = { loops: true, until: Date.now() + emoteHoldMs + BALANCE.emoteHoldBackstopMs };
        }
        return true;
    }

    /**
     * Is an emote still holding the body (`playEmote`, or `holdFrame` with a
     * hold)? False once a walk, another play, `endEmote` or its own end let
     * it go: how the emote stage's little dance knows the player moved.
     */
    get emoteHolding(): boolean {
        return this.emoteHeld();
    }

    /**
     * Play an emote's animation (doc 23 §11.3) and HOLD it: `setIdle` leaves
     * the body in it until `endEmote`, a walk, any other play, or, for an
     * animation that does not loop, its own end.
     *
     * The hold is the fix for the owner's report of 2026-12-03 ("when I Nap
     * it just types it in the chat"). The town walker and the dungeon leader
     * both call `setIdle` on every frame they stand still, and that call
     * replaced a nap's Sleep with Idle on the frame after it started, so no
     * `anim` emote was ever seen on the player's own body. Holding it here,
     * in the driver every body shares, rather than in each walker, means a
     * body added later cannot reintroduce the bug by idling on its own.
     *
     * A number `hold` bounds the hold if `endEmote` never comes (the emote
     * stage's timer belongs to a scene that may have shut down); the stage
     * normally ends it on time. `'until-moved'` plays the animation on
     * repeat, whether or not it loops on its own (a Dance does not), and
     * holds it with no bound at all: the nap of 2026-12-06 that stood up by
     * itself. Only a walk, another play or `endEmote` ends it.
     *
     * It plays EVERY frame of the gesture (`everyFrame`), one a step at worst,
     * however slow the device. The game clock runs in wall time at any frame
     * rate (`keepGameClockRealTime`), and Phaser skips the frames a long step
     * missed, so on a device drawing a frame every 400ms a 0.35s Pose ran its
     * whole length inside one step's update. The walker's `setIdle` later in
     * that same step found it finished and stood the body up, and the Pose
     * was never drawn at all (e2e nightly run 47459928541, 2026-12-05). An
     * emote is a message, so it is drawn, slowly if it must be; the stage's
     * hold still ends it on time.
     */
    playEmote(animName: string, direction: Direction8, hold: EmoteHold): void {
        const untilMoved = hold === 'until-moved';
        this.playOnce(animName, direction || this.currentDirection, { everyFrame: true, repeat: untilMoved });
        if (!this.spritesAlive()) return;
        this.emoteHold = untilMoved
            ? { loops: true, until: Infinity }
            : { loops: isLoopingAnimation(animName), until: Date.now() + hold + BALANCE.emoteHoldBackstopMs };
    }

    /** End a held emote and rest. Nothing when a walk or another play already ended it. */
    endEmote(direction: Direction8): void {
        if (!this.emoteHold) return;
        this.emoteHold = null;
        this.setIdle(direction);
    }

    /** Is an emote still holding the body (`playEmote`)? Clears a hold that has run out. */
    private emoteHeld(): boolean {
        const hold = this.emoteHold;
        if (!hold) return false;
        // A one-shot that has finished is not a pose to keep: its last frame
        // frozen on screen would read as a stuck sprite.
        if (Date.now() >= hold.until || (!hold.loops && !this.sprite.anims.isPlaying)) {
            this.emoteHold = null;
            return false;
        }
        return true;
    }

    /**
     * Play `animName` on the body and its shadow — the shared half of
     * `playAttack` and `playNamed`.
     *
     * Whoever asked for a one-shot is usually WAITING for its end: the
     * leader's attack lock clears on `animationcomplete`, and so does the
     * turn it spends. So a one-shot always ends. A stand-in for it (Idle
     * while Attack loads) plays once instead of looping, and when nothing
     * could be played at all — the placeholder is up, the frames are gone —
     * the completion is sent anyway, a frame later. Without that, a sprite
     * with no art was a player who could never act again.
     */
    private playOnce(
        animName: string,
        direction: Direction8,
        opts: { everyFrame?: boolean; /** On repeat, whatever the animation's own looping. */ repeat?: boolean } = {},
    ): void {
        // Any other play (a swing, a Hurt, the next emote) ends a held emote.
        this.emoteHold = null;
        if (!this.spritesAlive()) return;
        const oneShot = !isLoopingAnimation(animName);
        const manager = this.live();
        if (!manager) {
            if (oneShot) this.completeUnplayed();
            return;
        }
        this.standInSerial++;
        const resolved = this.resolveLoadedAnim(manager, animName, direction);
        // A swing or a flinch the sheet does not draw this way, nor 45° off,
        // stands still on Walk's first frame facing it, for as long as the
        // swing would have run. Never for an emote (a gesture the player
        // chose, drawn in another facing sooner than not at all) or a pose.
        const stillAllowed = !opts.everyFrame && !opts.repeat && resolved !== 'Walk' &&
            !SLEEP_POSE_ANIMATIONS.includes(resolved);
        const drawn = this.resolveDrawn(manager, resolved, direction, stillAllowed);
        this.currentDirection = this.facingAfter(drawn, direction);
        if (drawn.kind === 'walk-still' && this.holdWalkStill(manager, drawn.direction)) {
            if (oneShot) this.finishStandIn(manager, resolved);
            return;
        }
        const d = this.drawnRow(drawn, direction);
        const ak = manager.getAnimationKey(resolved, d);
        const sk = manager.getShadowAnimationKey(resolved, d);
        // The stand-in takes the REQUESTED animation's looping, not its own.
        // `everyFrame` turns off Phaser's catch-up for this play only (each
        // play reads `skipMissedFrames` afresh, so the next one is back to
        // the animation's own): an emote's frames are drawn, one a step.
        // `repeat` (an emote held until the player moves) loops either way.
        const play = (key: string) => {
            const repeat = opts.repeat ? { repeat: -1 } : resolved === animName ? {} : { repeat: oneShot ? 0 : -1 };
            if (opts.everyFrame) return { key, ...repeat, skipMissedFrames: false };
            return resolved === animName && !opts.repeat ? key : { key, ...repeat };
        };

        let played = false;
        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            this.sprite.anims.timeScale = 1;
            this.sprite.play(play(ak));
            played = true;
        }

        this.playShadow(sk, () => {
            this.shadow.anims.timeScale = 1;
            this.shadow.play(play(sk));
        });
        if (!played && oneShot) this.completeUnplayed();
    }

    /** Reveal only after play assigns an atlas frame and its native bounds. */
    private playShadow(key: string, play: () => void): void {
        this.syncReadiness();
        if (this.readinessPolicy && !this.bodyReady) {
            this.hideShadow();
            return;
        }
        if (!hasLiveAnimationFrames(this.scene.anims.get(key))) {
            this.hideShadow();
            return;
        }
        play();
        if (this.readinessPolicy) {
            const animation = this.scene.anims.get(key);
            // The sheet's frame, not the oval drawn in its place.
            const frame = this.shadow.anims.currentFrame?.frame;
            if (!frame || !hasLiveTextureFrame(frame) ||
                !animation?.frames.some(entry => entry.frame === frame) ||
                !this.scene.textures.exists(frame.texture.key)) {
                this.hideShadow();
                return;
            }
        }
        if (this.shadowHidden) {
            this.shadowHidden = false;
            this.setShadowVisible(true);
        }
    }

    /**
     * The shadow's side color (`entity-shadow.config.ts`): `team` draws the
     * yellow circle of the leader's side, `plain` the black shadow. Applies
     * at once to a shadow already drawn, and to every shadow `initSprites`
     * builds after.
     */
    setShadowTone(tone: ShadowTone): void {
        if (tone === this.shadowTone) return;
        this.shadowTone = tone;
        if (this.shadow?.scene) this.drawShadow(this.shadow);
    }

    /** How big a shadow the body stands on: its species' and form's own, or the Substitute's while that is what is drawn. */
    get shadowSize(): ShadowSize {
        return this.manager ? shadowSizeOf(this.manager.getPokemonId(), this.manager.getCurrentVariantId()) : 'medium';
    }

    private drawShadow(shadow: GameObjects.Sprite): void {
        // Nothing to draw before the first play.
        if (!shadow.anims?.currentFrame) return;
        drawShadowFrame(this.scene.textures, shadow, this.shadowSize, this.shadowTone);
    }

    private setShadowVisible(visible: boolean): void {
        this.writingShadowVisibility = true;
        this.shadow.setVisible(visible);
        this.writingShadowVisibility = false;
    }

    private hideShadow(): void {
        this.shadow.anims.stop();
        if (this.readinessPolicy || this.shadow.visible) {
            this.setShadowVisible(false);
            this.shadowHidden = true;
        }
    }

    /** End a one-shot that had nothing to play (see `playOnce`). */
    private completeUnplayed(): void {
        const finish = () => {
            if (this.spritesAlive()) this.sprite.emit('animationcomplete');
        };
        const time = (this.scene as { time?: Phaser.Time.Clock }).time;
        if (time) time.delayedCall(0, finish);
        else finish();
    }

    getOffsets(animName: string): any {
        return this.live()?.getOffsetData(animName);
    }

    frameOffsets(animName: string, textureKey: string): OffsetData | undefined {
        return this.manager?.getFrameOffsetData(animName, textureKey);
    }

    getWalkFrameCount(): number {
        const meta = this.live()?._getAnimMetadata('Walk');
        return meta?.durations?.length ?? 1;
    }

    getAttackHitDelayMs(): number {
        const meta = this.live()?._getAnimMetadata('Attack');
        if (!meta?.durations || meta.hitFrame == null) return 0;
        // Sum frame durations up to hitFrame; each duration unit = 1/60s
        let ticks = 0;
        for (let i = 0; i < meta.hitFrame && i < meta.durations.length; i++) {
            ticks += meta.durations[i];
        }
        return ticks * (1000 / 60);
    }

    getAnimDurationMs(animName: string): number {
        const meta = this.live()?._getAnimMetadata(animName);
        if (!meta?.durations) return 0;
        // Same unit as the hit delay: each duration is 1/60s
        let ticks = 0;
        for (const duration of meta.durations) ticks += duration;
        return ticks * (1000 / 60);
    }

    onVariantChanged(): void {
        // Keys are derived each call from manager.currentVariant
    }

    getAvailableDirections(animName: string): Direction8[] {
        const manager = this.live();
        if (!manager || !this.scene.textures.exists(manager._getAnimAtlasKey(animName))) return [];
        return manager.getAvailableDirections(animName);
    }

    private spritesAlive(): boolean {
        return !!this.sprite?.scene && !!this.sprite.anims &&
            !!this.shadow?.scene && !!this.shadow.anims;
    }

    // ---------------------------------------------------------- the guard

    /**
     * THE guard: the manager to draw with, or undefined when there is
     * nothing to draw with right now. Every read of the manager in this
     * driver goes through here, so no play, metadata or manifest read can
     * reach through a missing, evicted or broken one.
     *
     * A manager that is still LOADING is returned as it is — it is not a
     * fault, and the reads above already treat "no atlas yet" as "nothing to
     * play". A manager that never will draw (see `PokemonSpriteManager.fault`)
     * starts the fallback chain here, once.
     */
    private live(): PokemonSpriteManager | undefined {
        if (this.readinessPolicy) {
            const fault = this.manager?.fault() ?? (!this.manager ? 'no-manager' : undefined);
            if (fault) this.degrade(fault);
            return this.manager;
        }
        if (this.fallbackState !== 'none') return undefined;
        const fault: SpriteFaultReason | undefined = this.manager
            ? this.manager.fault()
            : 'no-manager';
        if (!fault) return this.manager;
        this.degrade(fault);
        return undefined;
    }

    /**
     * Fall back: one breadcrumb, the placeholder on screen now, and the
     * next step of the chain loading behind it — the base coat of the same
     * species, then the Substitute doll (sprite-fallback.ts).
     *
     * A sprite already torn down is not degraded: the scene that drew it is
     * gone, and a report for it would be noise from an eviction that was
     * right to happen.
     */
    private degrade(reason: SpriteFaultReason): void {
        if (this.fallbackState !== 'none') return;
        if (this.sprite && !this.spritesAlive()) return;
        // An evicted manager is a scene's lifecycle, not missing art: a load
        // or a play that lands after its scene shut down is cancelled in
        // silence, and a live sprite (a slept scene woken after the next
        // scene's entry evicted its managers) reloads its own coat without
        // a breadcrumb. Launch day sent 6 of those as reports (Mudkip,
        // `destroyed-manager (0258 0000)`, 2026-12-02), none of them a fault.
        if (reason === 'destroyed-manager' && !sceneStillLive(this.scene)) return;
        if (this.readinessPolicy && this.intendedFaults.has(reason)) return;
        const failed = this.manager;
        this.speciesId ??= failed?.getPokemonId();
        if (reason !== 'destroyed-manager') {
            reportSpriteFault(this.scene, {
                species: this.speciesId ?? 'unknown',
                variant: failed
                    ? (failed.getCurrentVariant()?.name ?? failed.getCurrentVariantId())
                    : 'none',
                reason,
            });
        }
        if (this.readinessPolicy) {
            this.intendedFaults.add(reason);
            this.syncReadiness();
            return;
        }
        this.fallbackState = 'recovering';
        this.showPlaceholder();
        void this.recover(failed, reason).then(next => this.adoptFallback(next));
    }

    /** The first fallback that can actually draw, or undefined. Never rejects. */
    private async recover(
        failed: PokemonSpriteManager | undefined,
        reason: SpriteFaultReason,
    ): Promise<PokemonSpriteManager | undefined> {
        const species = this.speciesId;
        if (
            species &&
            species !== SUBSTITUTE_SPRITE_ID &&
            !this.fallbacksTried.has('base-coat') &&
            this.baseCoatCouldHelp(failed, reason)
        ) {
            this.fallbacksTried.add('base-coat');
            const baseCoat = await this.attempt(() => this.loadBaseCoat(failed, species));
            if (baseCoat) return baseCoat;
        }
        if (!this.fallbacksTried.has('substitute')) {
            this.fallbacksTried.add('substitute');
            return this.attempt(() => this.loadOwned(failed, SUBSTITUTE_SPRITE_ID, DECOY_ANIMATIONS));
        }
        return undefined;
    }

    /**
     * Would the same species' base coat draw where this failed? Not when
     * the base coat IS what failed, and not when the manifest they share is
     * what is missing.
     */
    private baseCoatCouldHelp(
        failed: PokemonSpriteManager | undefined,
        reason: SpriteFaultReason,
    ): boolean {
        if (reason === 'manifest-missing') return false;
        if (reason !== 'no-playable-animation') return true;
        return !!failed && failed.getCurrentVariantId() !== failed.getDefaultVariantId();
    }

    /**
     * The base coat: switched to in place when the failed manager is still
     * alive and knows its manifest (only its coat is wrong), loaded fresh
     * when it was evicted or never existed.
     */
    private async loadBaseCoat(
        failed: PokemonSpriteManager | undefined,
        species: string,
    ): Promise<PokemonSpriteManager | undefined> {
        const base = failed?.getDefaultVariantId();
        if (failed && base && failed.fault() !== 'destroyed-manager') {
            await failed.loadVariant(base);
            return failed;
        }
        return this.loadOwned(failed, species, undefined);
    }

    /** A fresh manager this driver builds, loads and owns. */
    private async loadOwned(
        failed: PokemonSpriteManager | undefined,
        pokemonId: string,
        animations: readonly string[] | undefined,
    ): Promise<PokemonSpriteManager> {
        const manager = failed
            ? failed.sibling(pokemonId, animations)
            : new PokemonSpriteManager(this.scene, pokemonId, {
                  resolveUrl: spriteFallbackUrl(this.scene),
                  // No failed manager to take a scope from: the wide
                  // combatant set, never a guessed narrow one.
                  animations: animations ?? DUNGEON_ACTOR_ANIMATIONS,
              });
        this.ownedManagers.push(manager);
        await manager.loadStandalone();
        return manager;
    }

    /** Run one fallback step; a throw or an undrawable result is a miss. */
    private async attempt(
        load: () => Promise<PokemonSpriteManager | undefined>,
    ): Promise<PokemonSpriteManager | undefined> {
        try {
            const manager = await load();
            if (manager && !manager.fault() && manager.isReady() &&
                manager.getAnimationNames().length > 0) {
                return manager;
            }
        } catch {
            /* the next step of the chain, or the placeholder */
        }
        return undefined;
    }

    /** A fallback landed (or none did): draw with it, or keep the placeholder. */
    private adoptFallback(next: PokemonSpriteManager | undefined): void {
        if (!next) {
            this.fallbackState = 'exhausted';
            return;
        }
        this.manager = next;
        this.upgradesRequested.clear();
        this.fallbackState = 'none';
        if (!this.spritesAlive()) {
            this.releaseOwnedManagers();
            return;
        }
        this.setIdle(this.currentDirection);
    }

    /**
     * The in-memory placeholder, in place of whatever the sprite held —
     * Phaser's green-edged missing-texture box, when it had nothing. The
     * shadow has no placeholder of its own and hides until art arrives.
     */
    private showPlaceholder(): void {
        if (!this.spritesAlive()) return;
        if (this.readinessPolicy) {
            this.sprite.anims.stop();
            this.bodyReady = false;
            this.refreshReadinessVisibility?.();
            this.hideShadow();
            return;
        }
        const key = ensurePlaceholderTexture(this.scene);
        this.sprite.anims.stop();
        if (key) this.sprite.setTexture(key);
        this.hideShadow();
    }

    /**
     * Free the managers the fallback chain built once the LAST sprite drawn
     * with them is gone: the body AND its shadow, never the body alone.
     *
     * Every walker destroys its body first and its shadow after
     * (`DungeonPlayer.destroy`, `swapVisual`), and Phaser emits a sprite's
     * `destroy` before it is off the display list. Freed on the body's
     * event, a fallback manager that was the last holder of its sheets
     * removed the shadow's atlas under the live shadow, one line before the
     * shadow went: every floor advance of a leader drawing on a fallback
     * (its cached manager evicted) reported a `Walk_Shadow_*` /
     * `Idle_Shadow_*` orphan (Sentry PMD-ONLINE-BJ, `advanceFloor` →
     * `DungeonPlayer.destroy`). A shadow left standing waits for its
     * scene's shutdown, which destroys it and frees them then.
     *
     * A pair a later `initSprites` replaced frees nothing: the managers
     * draw the new pair now, and that pair's end frees them.
     */
    private releaseOwnedWith(
        body: Phaser.GameObjects.Sprite,
        shadow: Phaser.GameObjects.Sprite,
    ): void {
        let standing = 2;
        const gone = () => {
            standing--;
            if (standing > 0 || this.sprite !== body) return;
            this.releaseOwnedManagers();
        };
        body.once?.('destroy', gone);
        shadow.once?.('destroy', gone);
    }

    private releaseOwnedManagers(): void {
        for (const owned of this.ownedManagers.splice(0)) owned.destroy();
    }

    /**
     * Resolve an animation NAME the same way `resolvePlayableDirection`
     * resolves a direction: if the requested one was never loaded (a role's
     * animation set narrowed it away, or a script asked for something this
     * species does not have), keep the sprite rendering by playing the
     * nearest thing that IS loaded — Idle, then Walk, then whatever the
     * variant holds — and ask the manager to load the real one so the next
     * play is correct.
     *
     * Returning the requested name when nothing at all is playable is
     * deliberate: the caller's `anims.exists()` guards then skip the play
     * and the sprite holds its last frame, exactly as before.
     */
    private resolveLoadedAnim(
        manager: PokemonSpriteManager,
        animName: string,
        direction: Direction8,
    ): string {
        if (this.hasPlayableAnimation(manager, animName, direction)) return animName;

        const fallback = this.firstPlayableAnim(manager, animName, direction);
        this.requestUpgrade(manager, animName, fallback, direction);
        return fallback ?? animName;
    }

    /** Idle → Walk → the first loaded animation with a playable direction. */
    private firstPlayableAnim(
        manager: PokemonSpriteManager,
        requested: string,
        direction: Direction8,
    ): string | undefined {
        const playable = (name: string) =>
            name !== requested && this.hasPlayableAnimation(manager, name, direction);
        return FALLBACK_ANIMS.find(playable) ?? manager.getAnimationNames().find(playable);
    }

    /**
     * Kick off the on-demand load for a missing animation (once per name)
     * and, in dev only, say out loud what was asked for and what is held —
     * a narrowed set that turns out to be wrong should show up while
     * someone is playing, not in a bug report. Never throws: a failed
     * upgrade leaves the fallback on screen.
     *
     * `playing` is what the caller will show meanwhile, and `undefined`
     * there is the one case worth a second request: the sprite has NOTHING
     * — no Idle, no Walk, nothing in the set that loaded — so it is blank
     * rather than merely wrong, and waiting for the name the manifest does
     * not have would keep it blank forever. Then the fallback CHAIN is
     * asked for instead, restricted to names this variant really has, and
     * `showWhenBlank` puts the first of them on screen when it lands. When
     * the variant has none of them either, there is nothing left to ask
     * this manager for, and the sprite falls back (`degrade`).
     */
    private requestUpgrade(
        manager: PokemonSpriteManager,
        animName: string,
        playing: string | undefined,
        direction: Direction8,
    ): void {
        if (this.upgradesRequested.has(animName)) return;
        this.upgradesRequested.add(animName);

        const inManifest = manager.hasAnimationInManifest(animName);
        // Read the loaded set BEFORE the upgrade widens it — the warning is
        // about what was held at the moment of the miss.
        const species = manager.getSpeciesLabel();
        const loaded = manager.getRequestedAnimationNames().join(', ') || 'none';
        const shown = playing ? `"${playing}"` : 'its last frame';

        const request = inManifest
            ? [animName]
            : playing
              ? []
              : FALLBACK_ANIMS.filter(name => manager.hasAnimationInManifest(name));
        // Stop stale playback before replacing its frames. Otherwise a repaired
        // animation with the same key looks already playing and never restarts.
        if (!playing && (manager.isReady() || request.length > 0)) this.showPlaceholder();
        if (request.length > 0) {
            void manager
                .loadAnimations(request)
                .then(() => {
                    if (request.every(name => this.hasPlayableAnimation(manager, name, direction))) {
                        this.upgradesRequested.delete(animName);
                    }
                    this.showWhenBlank(direction);
                })
                .catch(() => undefined);
        } else if (!playing && manager.isReady()) {
            this.degrade('no-playable-animation');
        }

        if (!isDevMode()) return;
        console.warn(
            inManifest
                ? `[PMD] ${species}: "${animName}" is not loaded (loaded: ${loaded}) — showing ${shown}, loading it on demand`
                : `[PMD] ${species}: no "${animName}" animation in this variant's manifest (loaded: ${loaded}) — showing ${shown}`,
        );
    }

    /**
     * An on-demand load has landed — show it if the sprite is still empty.
     *
     * The play call that triggered the upgrade has long since returned, so
     * nothing else will ask again: a sprite that had nothing to fall back
     * on stays blank until something re-plays it, and a standing NPC is
     * played exactly once. Re-running `setIdle` re-resolves through
     * `resolveLoadedAnim`, which now finds what just arrived. A sprite that
     * IS playing something is left alone — interrupting a walk or an attack
     * to idle would be a worse bug than the one this fixes.
     *
     * Still blank after the load, with nothing loaded at all? Then the
     * atlases themselves did not arrive (a 404 under a good manifest), and
     * waiting longer changes nothing: fall back.
     */
    private showWhenBlank(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        if (this.sprite.anims.isPlaying && this.sprite.anims.currentAnim &&
            hasLiveAnimationFrames(this.scene.anims.get(this.sprite.anims.currentAnim.key))) return;
        this.setIdle(direction);
        if (this.sprite.anims.isPlaying && this.sprite.anims.currentAnim &&
            hasLiveAnimationFrames(this.scene.anims.get(this.sprite.anims.currentAnim.key))) return;
        const manager = this.live();
        if (manager?.isReady() && !manager.getAnimationNames().some(
            name => this.hasPlayableAnimation(manager, name, direction),
        )) {
            this.degrade('no-playable-animation');
        }
    }

    /**
     * The row a sheet draws for `direction` (or the row that stands in for
     * it): `drawnDirection`'s rule over what this sprite really has, a row
     * being playable when its frame is in the atlas AND its animation was
     * registered (the manager registers the rows the atlas has).
     */
    private resolvePlayableDirection(
        manager: PokemonSpriteManager,
        animName: string,
        direction: Direction8,
    ): Direction8 {
        return this.drawnRow(this.resolveDrawn(manager, animName, direction), direction);
    }

    /**
     * `drawnDirection` for one of this sprite's sheets. `walkStill` lets
     * Walk's first frame in `direction` stand in when the sheet has no row
     * within 45° of it. An atlas that is not in yet has no rows to choose
     * from, so it answers `direction` itself and the caller's guards skip
     * the play, as before.
     *
     * `direction` is the way the body faces on the board; the row is the way
     * it faces on the screen, the same thing until the view turns
     * (`view-turn.ts`).
     */
    private resolveDrawn(
        manager: PokemonSpriteManager,
        animName: string,
        direction: Direction8,
        walkStill = false,
    ): DrawnDirection {
        const seen = seenDirection(direction, viewTurnOf(this.scene).quarters);
        const atlas = manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return { kind: 'sheet', direction: seen };
        return drawnDirection(seen, d => this.rowPlayable(manager, animName, d), {
            walkHas: walkStill ? d => this.rowPlayable(manager, 'Walk', d) : undefined,
        });
    }

    /** Is `animName`'s row for `d` in its atlas and registered as an animation? */
    private rowPlayable(manager: PokemonSpriteManager, animName: string, d: Direction8): boolean {
        const frames = loadedAtlasFrames(this.scene.textures, manager._getAnimAtlasKey(animName));
        return !!frames && atlasDraws(`${animName}-Anim`, frames, d) &&
            this.scene.anims.exists(manager.getAnimationKey(animName, d));
    }

    /** The sheet row to play for a resolution (`direction` itself when there is none). */
    private drawnRow(drawn: DrawnDirection, direction: Direction8): Direction8 {
        return drawn.kind === 'none' ? direction : drawn.direction;
    }

    /**
     * The facing a play leaves the body with. A row 45° off, a one-row
     * sheet or a Walk still keeps the facing asked for, so the next rest,
     * walk or turn starts from the way the body should face. Only the last
     * resort, a row facing elsewhere, turns it.
     */
    private facingAfter(drawn: DrawnDirection, direction: Direction8): Direction8 {
        return drawn.kind === 'other' ? seenDirection(drawn.direction, 4 - viewTurnOf(this.scene).quarters) : direction;
    }

    /**
     * Stand body and shadow on Walk's first frame facing `direction`, held
     * (paused), the stand-in for a sheet with no row near it. Cheap when the
     * frame is already held, since the walkers rest on every still frame.
     * False when Walk has no live frames for it, and the caller draws the
     * sheet's last resort instead.
     */
    private holdWalkStill(manager: PokemonSpriteManager, direction: Direction8): boolean {
        const ak = manager.getAnimationKey('Walk', direction);
        if (!hasLiveAnimationFrames(this.scene.anims.get(ak))) return false;
        const hold = (target: GameObjects.Sprite, key: string) => {
            const first = this.scene.anims.get(key)?.frames[0];
            if (!first) return;
            const state = target.anims;
            if (state.currentAnim?.key === key && !state.isPlaying && state.currentFrame === first) return;
            state.timeScale = 1;
            target.play({ key, repeat: 0 }, true);
            state.pause(first);
        };
        hold(this.sprite, ak);
        const sk = manager.getShadowAnimationKey('Walk', direction);
        this.playShadow(sk, () => hold(this.shadow, sk));
        return true;
    }

    /**
     * A Walk still stood in for a one-shot: whoever asked for the swing is
     * waiting for its `animationcomplete` (`playOnce`), so send it when the
     * swing would have ended. Not if something else has been played since,
     * or the still is gone: Phaser fires nothing for a replaced animation,
     * and neither does this.
     */
    private finishStandIn(manager: PokemonSpriteManager, animName: string): void {
        const serial = this.standInSerial;
        const key = this.sprite.anims.currentAnim?.key;
        const finish = () => {
            if (serial !== this.standInSerial || !this.spritesAlive()) return;
            const state = this.sprite.anims;
            if (state.currentAnim?.key !== key || state.isPlaying) return;
            this.sprite.emit('animationcomplete');
        };
        const ticks = manager._getAnimMetadata(animName)?.durations?.reduce((sum: number, t: number) => sum + t, 0) ?? 0;
        const time = (this.scene as { time?: Phaser.Time.Clock }).time;
        if (time) time.delayedCall(ticks * (1000 / 60), finish);
        else finish();
    }
}

/** `Phaser.Scenes.SHUTDOWN`: a scene at or past it has stopped (8 shut down, 9 destroyed). */
const SCENE_SHUTDOWN = 8;

/** The scene has not shut down. A scene double without `sys` counts as live. */
export function sceneStillLive(scene: Scene): boolean {
    const status = (scene as { sys?: { settings?: { status?: number } } }).sys?.settings?.status;
    return typeof status !== 'number' || status < SCENE_SHUTDOWN;
}
