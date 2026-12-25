import type Phaser from 'phaser';
import type { ScenePack, ScenePackAct, ScenePackCastMember, ScenePackDirection, ScenePackImageSlot, ScenePackScene } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { bounded } from '../../../core/scenes/base/camera-fade';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { stageDirection, type CutsceneStage, type StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { legendRingFrame, playLegendRings, type LegendRingLook } from '../../../shared/lib/cutscene-stage/legend-rings';
import { MemoryShades } from '../../../shared/lib/cutscene-stage/memory-shades';
import { playOneShot } from '../../../shared/lib/cutscene-stage/one-shot';
import { hideSilhouette, showSilhouette } from '../../../shared/lib/cutscene-stage/silhouette';
import { TalkStaging, stageActorTalkBody, type TalkBody } from '../../../shared/lib/cutscene-stage/talk-staging';
import { LIGHT_ASCEND } from '../../../shared/lib/cutscene-stage/light-ascend';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../shared/types/grid';
import { SCENE_PACK_DIRECTIONS } from '@singularity/pmd-contracts';
import { KEEPER_REVEAL_CUES } from '../../dungeon/scenes/boss-reveal';
import { newStagingState, playStagingDirection, type CutsceneBody, type KeeperStagingDirection, type StagingHost } from '../../dungeon/scenes/floor-staging';
import { backdropTextureKey, loadStoryBackdrop, loadStoryProp, placeStoryActor, storyPropTextureKey, type StoryBackdrop, type StoryProp } from '../../story/scenes/story-backdrops';
import { BACKDROP_UNDER_CAST_DEPTH, STORY_LIGHT_DEPTH, STORY_LIGHT_TINTS, overBlack, type HeldBlack } from '../../story/scenes/story-staging';
import type { StorySpeaker } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { scenesStaging } from '../lib/pack-assets';
import {
    PAINTED_DEFAULT_PLACE,
    PAINTED_LEAD_PLACES,
    PAINTED_STAGE_SIZE,
    paintedPoint,
    paintedTile,
    spriteScaleOn,
    tilePoint,
    toFrame,
    type PaintedPlace,
    type PaintedPoint,
} from '../lib/painted-anchors';
import type { PackStage } from './scene-pack-player';

/**
 * A pack's painted stages (doc 90 §1.4, §2; PS-5): the blank stage, one of
 * our paintings, or the player's own picture, held over whatever the
 * player stands in (`overBlack`, the story's own painted black), with the
 * cast pinned to it at its anchors (`painted-anchors.ts`).
 *
 * It composes the shared primitives and adds no executor of its own:
 * bodies come from `CutsceneStage`, effects from `CutsceneDirector`, who
 * faces whom from `TalkStaging`, the remembered shapes from `MemoryShades`
 * (moved to `shared/` for this), and the walk, emote, pose, shake, flash and
 * rings directions go through `floor-staging.ts`'s one executor, over a
 * `StagingHost` built here. Nothing here reads or writes a save.
 *
 * What a painted stage does with each direction, where it differs from a
 * boss floor (decided for PS-5):
 *
 * - **Scene-long, not block-long.** A `{ black }`, a `{ white }`, a prop or
 *   a cameo lasts until it is undone or the scene changes; a pack has no
 *   Keeper blocks to end them.
 * - **The hero and the Partner** stand on a scene's stage only when that
 *   scene stages them (a direction moves, turns, marks or poses one:
 *   `scenesStaging`), at `PAINTED_LEAD_PLACES`. Their lines need no body.
 * - **`{ pan }` does nothing:** a painting fills the view, so there is
 *   nothing to pan to. **`{ fire }` and `{ chains }` are skipped** for now,
 *   as a host that cannot draw rings skips rings: both draw in the room's
 *   world space, under a painting (a later move to `shared/` brings them).
 *   **`{ ascend }`** is the hero fading where they stand, the Reduce motion
 *   form of the light's climb, which also draws in the world.
 * - **Arrival** plays its mood's reveal sound (`KEEPER_REVEAL_CUES`) with a
 *   "!" over the `keeper` cast member when it is on stage.
 * - **A picture this device lacks** is the blank stage with the painting
 *   frame drawn on it, and the player says the picture's words (doc 90 §6).
 */

/** The look and coat of the hero or the Partner, from the reader's cast (a display read). */
export interface PaintedLead {
    readonly species: string;
    /** The coat its body is drawn in (`spriteVariantFor`); absent = the base coat. */
    readonly variant?: SpriteVariant;
}

export interface PaintedStageDeps {
    readonly scene: Phaser.Scene;
    readonly director: CutsceneDirector;
    /** Spawns the cast; its declared animations are loaded before the first scene (`packAnimationNeeds`). */
    readonly cast: Pick<CutsceneStage, 'spawn'>;
    readonly pack: ScenePack;
    readonly leads: { readonly hero: PaintedLead; readonly partner: PaintedLead };
    readonly music: {
        current(): string | null;
        play(track: string, opts?: { fadeInMs?: number; crossfadeMs?: number }): unknown;
        stop(fadeOutMs?: number): unknown;
    };
    readonly sfx: { play(key: string, opts?: { volume?: number }): unknown };
    reducedMotion(): boolean;
    /** The speaker of the line in the box now, for `TalkStaging`. */
    currentSpeaker(): StorySpeaker | null;
    /** The picture this device shows for a slot, loaded as a texture, or null when it lacks one (doc 90 §6). */
    picture(slot: ScenePackImageSlot): Promise<StagePicture | null>;
    /** False once the scene under the stage has gone. */
    isActive(): boolean;
}

/**
 * A picture loaded for a slot: its texture and its own size, which is the
 * slot's when it is the slot's own picture and may differ when this device's
 * player bound another picture to the slot (PS-11). Positions on the stage
 * are scaled to the picture actually drawn.
 */
export interface StagePicture {
    readonly key: string;
    readonly width: number;
    readonly height: number;
}

/** Over the painting and its cast: the light's tint, the wash, a missing picture's frame. */
const TINT_DEPTH = STORY_LIGHT_DEPTH + 10.8;
/** Over everything the stage holds: a glyph over a body. */
const EMOTE_DEPTH = STORY_LIGHT_DEPTH + 12;
/** The gray over a `graypatch` scene (Keeper's `wash`). */
const WASH = { color: 0x8a8a8a, alpha: 0.35 } as const;
/** The painting frame a missing picture is drawn as. */
const PLACEHOLDER_FRAME = { color: 0xd8c08a, alpha: 0.9, inset: 8, width: 2 } as const;
/** A prop with no point: the painting's middle. */
const PROP_MIDDLE: PaintedPoint = { x: 160, y: 90 };
/** A prop "by" a body stands a step in front of it, in frame px. */
const PROP_STEP_PX = 12;

/** A painted stage up: what is held, and at what size its points are read. */
interface Stage {
    readonly held: HeldBlack;
    /** The frame's size in its own pixels: 320 by 180, or a picture's. */
    readonly size: { readonly width: number; readonly height: number };
}

/** A body pinned to a stage, and where on its frame it stands now. */
interface Placed {
    readonly actor: StageActor;
    readonly who: string;
    at: PaintedPoint;
    readonly silhouette: boolean;
}

export class PaintedPackStage implements PackStage {
    private stage: Stage | null = null;
    /** A `{ black }` over the scene's stage, with its painting or memory stage, until `{ black: false }`. */
    private overlay: Stage | null = null;
    private white = false;
    private readonly placed = new Map<string, Placed>();
    private readonly cameos: StageActor[] = [];
    private readonly props: Phaser.GameObjects.Image[] = [];
    private readonly tints: Phaser.GameObjects.GameObject[] = [];
    private shades: MemoryShades<HeldBlack>;
    private readonly talk: TalkStaging;
    private readonly onFrame = () => this.talk.step();
    private readonly heroScenes: ReadonlySet<string>;
    private readonly partnerScenes: ReadonlySet<string>;
    private readonly members: ReadonlyMap<string, ScenePackCastMember>;
    /** The room's track when the stage went up, put back when it comes down. */
    private roomTrack: string | null | undefined = undefined;
    private musicChanged = false;
    private struck = false;

    constructor(private readonly deps: PaintedStageDeps) {
        this.members = new Map(deps.pack.cast.map(member => [member.id, member]));
        this.heroScenes = scenesStaging(deps.pack, 'hero');
        this.partnerScenes = scenesStaging(deps.pack, 'partner');
        this.shades = this.newShades();
        this.talk = new TalkStaging({
            bodies: () => this.talkBodies(),
            speaker: () => deps.currentSpeaker(),
        });
        deps.scene.events?.on('update', this.onFrame);
    }

    async setScene(_act: ScenePackAct, scene: ScenePackScene): Promise<{ readonly missingPicture: ScenePackImageSlot | null }> {
        const { deps } = this;
        if (this.roomTrack === undefined) this.roomTrack = deps.music.current();
        await this.clearScene();
        const before = this.stage;
        const { stage, missingPicture } = await this.raise(scene.stage, BALANCE.playerStories.paintedStageInMs);
        // The new stage is up over the old one: take the old one down.
        before?.held.destroy();
        this.stage = stage;
        if (!deps.isActive()) return { missingPicture: null };
        if (missingPicture) this.frameMissing(stage);
        this.light(scene);
        if (scene.music !== undefined) this.playMusic(scene.music);
        await this.stageCast(scene);
        if (scene.arrival) await this.arrive(scene.arrival);
        return { missingPicture };
    }

    async direct(block: Exclude<ScenePackDirection, { do: 'set' | 'prompt' }>): Promise<void> {
        if (!this.deps.isActive()) return;
        const tuning = BALANCE.playerStories;
        switch (block.do) {
            case 'enter':
                await this.enter(block.who, true);
                return;
            case 'leave':
                await this.leave(block.who);
                return;
            case 'black':
                await this.black(block);
                return;
            case 'pause':
                await bounded(this.deps.director.wait(block.ms), block.ms + BALANCE.cutsceneBeatDeadlineMs);
                return;
            case 'prop':
                await bounded(this.prop(block));
                return;
            case 'cameo':
                await bounded(this.cameo(block));
                return;
            case 'white':
                if (block.on === this.white) return;
                this.white = block.on;
                await bounded(block.on ? this.deps.director.fadeToWhite(tuning.paintedWhiteInMs) : this.deps.director.fadeFromWhite(tuning.paintedWhiteOutMs));
                return;
            case 'music':
                this.playMusic(block.track);
                return;
            case 'sfx':
                void this.deps.sfx.play(block.sound);
                return;
            case 'face':
                this.face(block.who, block.to);
                return;
            case 'walk': {
                const point = paintedPoint(block.to);
                if (point) await this.execute({ walk: block.who, to: paintedTile(point) });
                return;
            }
            case 'emote':
                await this.execute({ emote: block.who, glyph: block.glyph });
                return;
            case 'anim':
                await this.execute({ anim: block.who, name: block.name, ...(block.fallback ? { fallback: block.fallback } : {}) });
                return;
            case 'shake':
                await this.execute({ shake: block.strength });
                return;
            case 'flash':
                await this.execute({ flash: block.times });
                return;
            case 'rings':
                await this.execute({ rings: block.look as LegendRingLook, ...(block.on ? { on: block.on } : {}) });
                return;
            case 'silhouette':
                await bounded(this.shades.stand(this.top()?.held ?? null, block));
                return;
            case 'shade':
                await bounded(this.shades.act(this.top()?.held ?? null, { shade: block.id, ...(block.hop ? { hop: block.hop } : {}), ...(block.to ? { to: block.to } : {}), ...(block.ms !== undefined ? { ms: block.ms } : {}), ...(block.out ? { out: true } : {}) }));
                return;
            case 'ascend':
                await bounded(this.ascend(), LIGHT_ASCEND.stillFadeMs + BALANCE.cutsceneBeatDeadlineMs);
                return;
            case 'pan':
            case 'fire':
            case 'chains':
                // A painting fills the view (no pan), and fire and chains draw
                // in the room's world, under it: skipped, the lines play on.
                return;
        }
    }

    async strike(): Promise<void> {
        if (this.struck) return;
        this.struck = true;
        const { deps } = this;
        deps.scene.events?.off('update', this.onFrame);
        this.talk.end();
        const live = deps.isActive();
        if (this.white && live) await bounded(deps.director.fadeFromWhite(BALANCE.playerStories.paintedWhiteOutMs));
        this.white = false;
        await this.clearScene(live);
        const stage = this.stage;
        this.stage = null;
        if (stage) {
            if (live) await bounded(stage.held.lift(BALANCE.playerStories.paintedStageOutMs));
            stage.held.destroy();
        }
        if (this.musicChanged && live) {
            if (this.roomTrack) deps.music.play(this.roomTrack, { fadeInMs: BALANCE.playerStories.musicFadeMs, crossfadeMs: BALANCE.playerStories.musicFadeMs });
            else void deps.music.stop(BALANCE.playerStories.musicFadeMs);
        }
    }

    // ── stages ────────────────────────────────────────────────────────────

    /** Put one stage up over whatever is there: the blank stage, a painting (blank when it fails), or a picture (blank and framed when missing). */
    private async raise(
        ref: ScenePackScene['stage'],
        inMs: number,
    ): Promise<{ stage: Stage; missingPicture: ScenePackImageSlot | null }> {
        const { scene } = this.deps;
        if ('backdrop' in ref) {
            const name = ref.backdrop as StoryBackdrop;
            const loaded = await loadStoryBackdrop(scene, name);
            const held = await overBlack(scene, inMs, loaded ? { backdrop: backdropTextureKey(name) } : { blankStage: true });
            return { stage: { held, size: PAINTED_STAGE_SIZE }, missingPicture: null };
        }
        if ('image' in ref) {
            const slot = this.deps.pack.images.find(candidate => candidate.id === ref.image) ?? null;
            const picture = slot ? await this.deps.picture(slot).catch(() => null) : null;
            if (slot && picture) {
                const held = await overBlack(scene, inMs, { backdrop: picture.key });
                return { stage: { held, size: { width: picture.width, height: picture.height } }, missingPicture: null };
            }
            const held = await overBlack(scene, inMs, { blankStage: true });
            return { stage: { held, size: PAINTED_STAGE_SIZE }, missingPicture: slot };
        }
        // `{ blank }` (a map stage never comes here: `SwitchingPackStage` stands it on its map).
        const held = await overBlack(scene, inMs, { blankStage: true });
        return { stage: { held, size: PAINTED_STAGE_SIZE }, missingPicture: null };
    }

    /** The stage things are pinned to now: a `{ black }`'s painting or memory stage, else the scene's. */
    private top(): Stage | null {
        return this.overlay ?? this.stage;
    }

    /** Take down what the last scene added: its cast, props, cameos, shades, light, black and white. */
    private async clearScene(live = this.deps.isActive()): Promise<void> {
        const tuning = BALANCE.playerStories;
        const fading = [...this.placed.values()].map(entry => entry.actor.sprite).filter(sprite => sprite.active);
        if (live && fading.length > 0) await bounded(this.tween(fading, { alpha: 0 }, this.motionMs(tuning.paintedEnterMs)));
        for (const entry of this.placed.values()) entry.actor.destroy();
        this.placed.clear();
        for (const actor of this.cameos) actor.destroy();
        this.cameos.length = 0;
        for (const image of this.props) image.destroy();
        this.props.length = 0;
        this.shades.dismiss();
        this.shades = this.newShades();
        for (const part of this.tints) part.destroy();
        this.tints.length = 0;
        if (this.overlay) {
            this.overlay.held.destroy();
            this.overlay = null;
        }
        if (this.white && live) {
            this.white = false;
            await bounded(this.deps.director.fadeFromWhite(tuning.paintedWhiteOutMs));
        }
    }

    private newShades(): MemoryShades<HeldBlack> {
        const { deps } = this;
        return new MemoryShades<HeldBlack>(
            {
                scene: deps.scene,
                script: { cast: { hero: { species: deps.leads.hero.species }, partner: { species: deps.leads.partner.species } } },
                bossTile: { x: 0, y: 0 },
                spawn: species => deps.cast.spawn(species, { x: 0, y: 0 }, { footing: 'air' }),
                isActive: () => deps.isActive(),
            },
            deps.reducedMotion(),
            { place: (held, actor, at, opts) => placeStoryActor(held, actor, at, opts), lightDepth: BACKDROP_UNDER_CAST_DEPTH },
        );
    }

    /** `{ black }`: down to black (a painting, a picture or the memory stage in it), or back up to the scene's stage. */
    private async black(block: Extract<ScenePackDirection, { do: 'black' }>): Promise<void> {
        const tuning = BALANCE.playerStories;
        if (!block.on) {
            const overlay = this.overlay;
            if (!overlay) return;
            this.overlay = null;
            await Promise.all([bounded(this.shades.release(tuning.paintedBlackOutMs)), bounded(overlay.held.lift(tuning.paintedBlackOutMs))]);
            overlay.held.destroy();
            this.showCast(true);
            return;
        }
        if (this.overlay) return;
        const ref = block.painting ?? (block.memory ? { blank: true as const } : null);
        // A plain black hides the cast as the painted ones do, and holds nothing.
        const raised = ref
            ? await this.raise(ref, tuning.paintedBlackInMs)
            : { stage: { held: await overBlack(this.deps.scene, tuning.paintedBlackInMs), size: PAINTED_STAGE_SIZE }, missingPicture: null };
        this.overlay = raised.stage;
        if (raised.missingPicture) this.frameMissing(raised.stage);
        this.showCast(false);
    }

    /** The scene's cast hidden under a black (it is pinned above any black's own layers), or shown again. */
    private showCast(visible: boolean): void {
        for (const entry of this.placed.values()) if (entry.actor.sprite.active) entry.actor.sprite.setVisible(visible);
        for (const image of this.props) if (image.active) image.setVisible(visible);
        for (const actor of this.cameos) if (actor.sprite.active) actor.sprite.setVisible(visible);
    }

    /** A missing picture's place: the painting frame drawn on the blank stage. */
    private frameMissing(stage: Stage): void {
        const { scene } = this.deps;
        const corner = stage.held.screenPoint({ x: PLACEHOLDER_FRAME.inset, y: PLACEHOLDER_FRAME.inset });
        const far = stage.held.screenPoint({ x: PAINTED_STAGE_SIZE.width - PLACEHOLDER_FRAME.inset, y: PAINTED_STAGE_SIZE.height - PLACEHOLDER_FRAME.inset });
        if (!corner || !far || typeof scene.add?.graphics !== 'function') return;
        const frame = scene.add
            .graphics()
            .setScrollFactor(0)
            .setDepth(TINT_DEPTH)
            .lineStyle(PLACEHOLDER_FRAME.width * Math.max(1, (far.x - corner.x) / PAINTED_STAGE_SIZE.width), PLACEHOLDER_FRAME.color, PLACEHOLDER_FRAME.alpha)
            .strokeRect(corner.x, corner.y, far.x - corner.x, far.y - corner.y);
        this.tints.push(frame);
    }

    /** The scene's light and wash, as tints over the painting and its cast. */
    private light(scene: ScenePackScene): void {
        const { scene: phaser } = this.deps;
        const camera = phaser.cameras?.main;
        if (!camera || typeof phaser.add?.rectangle !== 'function') return;
        const layers = [...(scene.light && scene.light !== 'day' ? STORY_LIGHT_TINTS[scene.light] : []), ...(scene.wash ? [WASH] : [])];
        layers.forEach((layer, i) => {
            this.tints.push(
                phaser.add
                    .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, layer.color)
                    .setScrollFactor(0)
                    .setDepth(TINT_DEPTH + i * 0.01)
                    .setAlpha(layer.alpha),
            );
        });
    }

    private playMusic(track: string | null): void {
        const fade = BALANCE.playerStories.musicFadeMs;
        this.musicChanged = true;
        if (track) this.deps.music.play(track, { fadeInMs: fade, crossfadeMs: fade });
        else void this.deps.music.stop(fade);
    }

    // ── the cast ─────────────────────────────────────────────────────────

    private async stageCast(scene: ScenePackScene): Promise<void> {
        const entering: Promise<void>[] = [];
        for (const member of this.deps.pack.cast) if (member.present) entering.push(this.enter(member.id, false));
        if (this.heroScenes.has(scene.id)) entering.push(this.enter('hero', false));
        if (this.partnerScenes.has(scene.id)) entering.push(this.enter('partner', false));
        await Promise.all(entering);
    }

    /** A body steps onto the scene's stage at its place: a fade, or a shadow's fade for a silhouette. */
    private async enter(who: string, fade: boolean): Promise<void> {
        const stage = this.stage;
        if (!stage || this.placed.has(who)) return;
        const member = this.members.get(who);
        const lead = who === 'hero' || who === 'partner' ? this.deps.leads[who] : null;
        if (!lead && (!member || member.offstage)) return;
        const species = lead?.species ?? member!.species;
        const variant = lead ? lead.variant : member!.shiny === true ? { shiny: true } : undefined;
        const place: PaintedPlace = lead ? PAINTED_LEAD_PLACES[who as 'hero' | 'partner'] : (member!.place ?? PAINTED_DEFAULT_PLACE);
        const at = paintedPoint(place) ?? paintedPoint(PAINTED_DEFAULT_PLACE)!;
        const actor = await bounded(this.deps.cast.spawn(species, { x: 0, y: 0 }, { footing: 'air', ...(variant ? { variant } : {}) }).catch(() => null));
        if (!actor) return;
        if (!this.deps.isActive() || this.stage !== stage || this.placed.has(who)) {
            actor.destroy();
            return;
        }
        const silhouette = member?.silhouette === true;
        const inMs = fade && !silhouette ? this.motionMs(BALANCE.playerStories.paintedEnterMs) : 0;
        const ok = await placeStoryActor(stage.held, actor, toFrame(at, stage.size), { scale: spriteScaleOn(stage.size), inMs });
        if (!ok) {
            actor.destroy();
            return;
        }
        this.placed.set(who, { actor, who, at, silhouette });
        if (this.overlay) actor.sprite.setVisible(false);
        if (silhouette) await bounded(showSilhouette(this.deps.scene.tweens, actor.sprite, { still: this.deps.reducedMotion() || !fade }));
    }

    /** A body leaves: a fade (a shadow's own fade for a silhouette), then gone. */
    private async leave(who: string): Promise<void> {
        const entry = this.placed.get(who);
        if (!entry) return;
        this.placed.delete(who);
        const still = this.deps.reducedMotion();
        if (entry.silhouette) await bounded(hideSilhouette(this.deps.scene.tweens, entry.actor.sprite, { still }));
        else await bounded(this.tween([entry.actor.sprite], { alpha: 0 }, this.motionMs(BALANCE.playerStories.paintedEnterMs)));
        entry.actor.destroy();
    }

    private body(who: string): CutsceneBody | null {
        const entry = this.placed.get(who);
        if (!entry || !entry.actor.sprite.active) return null;
        const stage = this.stage;
        const { actor } = entry;
        const alive = () => actor.sprite.active;
        return {
            target: () => (alive() ? actor.sprite : null),
            facing: () => actor.direction,
            face: direction => actor.face(direction),
            walkTo: async (tile, { speedPxPerSec, snap }) => {
                if (!stage) return;
                const to = tilePoint(tile);
                const dx = to.x - entry.at.x;
                const dy = to.y - entry.at.y;
                const distance = Math.hypot(dx, dy);
                if (distance < 1) return;
                const direction = stageDirection(dx, dy);
                entry.at = to;
                if (snap) {
                    await stage.held.moveTo(actor.sprite, toFrame(to, stage.size), 0);
                    actor.face(direction);
                    return;
                }
                actor.driver.playWalk(direction);
                await stage.held.moveTo(actor.sprite, toFrame(to, stage.size), Math.max(1, (distance / speedPxPerSec) * 1000));
                if (alive()) actor.face(direction);
            },
            playOnce: async (name, fallback, maxMs) => {
                await playOneShot(actor.driver, { name, fallback, direction: actor.direction, maxMs }, ms => this.deps.director.wait(ms), alive);
            },
            preloadAnimations: names => actor.driver.preloadAnimations(names),
        };
    }

    /** `{ face }`: toward a facing, or toward another body on stage. */
    private face(who: string, to: string): void {
        const body = this.body(who);
        if (!body) return;
        if ((SCENE_PACK_DIRECTIONS as readonly string[]).includes(to)) {
            body.face(to as Direction8);
            return;
        }
        const from = body.target();
        const at = this.body(to)?.target();
        if (!from || !at || Math.hypot(at.x - from.x, at.y - from.y) < 1) return;
        body.face(stageDirection(at.x - from.x, at.y - from.y));
    }

    /** The hero going up as a light: on a painting, the fade where they stand (the light's climb draws in the world). */
    private async ascend(): Promise<void> {
        const entry = this.placed.get('hero');
        if (!entry?.actor.sprite.active) return;
        this.placed.delete('hero');
        await this.tween([entry.actor.sprite], { alpha: 0 }, LIGHT_ASCEND.stillFadeMs);
        entry.actor.destroy();
    }

    /** The mood's reveal: its sound, and a "!" over the Keeper when it stands there. */
    private async arrive(mood: NonNullable<ScenePackScene['arrival']>): Promise<void> {
        const cue: { sound: string; volume?: number } = KEEPER_REVEAL_CUES[mood];
        if (cue.volume === undefined) void this.deps.sfx.play(cue.sound);
        else void this.deps.sfx.play(cue.sound, { volume: cue.volume });
        if (this.placed.has('keeper')) await this.execute({ emote: 'keeper', glyph: '!' });
    }

    // ── props and cameos ─────────────────────────────────────────────────

    private async prop(block: Extract<ScenePackDirection, { do: 'prop' }>): Promise<void> {
        const stage = this.top();
        const prop = block.prop as StoryProp;
        if (!stage || !(await loadStoryProp(this.deps.scene, prop)) || !this.deps.isActive()) return;
        let at: PaintedPoint = PROP_MIDDLE;
        if (typeof block.at === 'object') at = block.at;
        else if (typeof block.at === 'string') {
            const by = this.placed.get(block.at);
            if (by) at = { x: by.at.x, y: by.at.y + PROP_STEP_PX };
        }
        const image = this.deps.scene.add.image(0, 0, storyPropTextureKey(prop)).setAngle(block.angle ?? 0);
        if (await stage.held.place(image, toFrame(at, stage.size), { scale: spriteScaleOn(stage.size) })) this.props.push(image);
    }

    private async cameo(block: Extract<ScenePackDirection, { do: 'cameo' }>): Promise<void> {
        const stage = this.top();
        if (!stage) return;
        const actor = await this.deps.cast.spawn(block.species, { x: 0, y: 0 }, { footing: 'air' }).catch(() => null);
        if (!actor) return;
        const scale = (block.scale ?? 1) * spriteScaleOn(stage.size);
        if (!this.deps.isActive() || !(await placeStoryActor(stage.held, actor, toFrame(block.at, stage.size), { scale, inMs: this.motionMs(BALANCE.playerStories.paintedEnterMs) }))) {
            actor.destroy();
            return;
        }
        this.cameos.push(actor);
        if (block.to) {
            const ms = this.deps.reducedMotion() ? 0 : (block.ms ?? BALANCE.playerStories.cameoGlideMs);
            if (ms > 0) actor.driver.playWalk(stageDirection(block.to.x - block.at.x, block.to.y - block.at.y));
            void stage.held.moveTo(actor.sprite, toFrame(block.to, stage.size), ms);
        }
    }

    // ── the shared executor ──────────────────────────────────────────────

    /** Play a direction through `floor-staging.ts`, on this stage's bodies, with no camera to move. */
    private async execute(entry: KeeperStagingDirection): Promise<void> {
        await playStagingDirection(this.host(), entry, newStagingState());
    }

    private host(): StagingHost {
        const { deps } = this;
        const camera = () => deps.scene.cameras.main;
        return {
            bodies: {
                hero: () => this.body('hero'),
                partner: () => this.body('partner'),
                actor: id => this.body(id),
            },
            // Bodies walk to tiles of the painted frame, counted from its corner.
            origin: { x: 0, y: 0 },
            director: {
                wait: ms => deps.director.wait(ms),
                flashWhite: (times, ms, gap) => deps.director.flashWhite(times, ms, gap),
                rumble: (strength, opts) => deps.director.rumble(strength, opts),
                // Over the painting, pinned with it.
                emote: (target, glyph, holdMs, color) => deps.director.emote(target, glyph, holdMs, color, { depth: EMOTE_DEPTH, scrollFactor: 0 }),
                // A painting fills the view: nothing to pan to (`direct` never asks).
                panTo: () => Promise.resolve(),
            },
            camera,
            reducedMotion: () => deps.reducedMotion(),
            reframe: () => undefined,
            legendRings: (look, at) =>
                playLegendRings(deps.scene, look, at, {
                    frame: legendRingFrame(camera(), 0),
                    depth: BACKDROP_UNDER_CAST_DEPTH,
                    scrollFactor: 0,
                    reducedMotion: deps.reducedMotion(),
                }).done,
        };
    }

    private talkBodies(): TalkBody[] {
        return [...this.placed.values()].filter(entry => entry.actor.sprite.active && entry.actor.sprite.visible).map(entry => stageActorTalkBody(entry.actor, entry.who));
    }

    // ── small helpers ────────────────────────────────────────────────────

    private motionMs(ms: number): number {
        return this.deps.reducedMotion() ? 0 : ms;
    }

    private tween(targets: object[], props: Record<string, number>, ms: number): Promise<void> {
        const { scene } = this.deps;
        if (ms <= 0 || typeof scene.tweens?.add !== 'function') {
            for (const target of targets) Object.assign(target, props);
            return Promise.resolve();
        }
        return new Promise(resolve => {
            scene.tweens.add({ targets, ...props, duration: ms, onComplete: () => resolve() });
        });
    }
}
