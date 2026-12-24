// stage-audit: features/player-stories/scenes/map-pack-stage.spec.ts
import type Phaser from 'phaser';
import type { ScenePack, ScenePackAct, ScenePackCastMember, ScenePackDirection, ScenePackImageSlot, ScenePackScene } from '@singularity/pmd-contracts';
import { SCENE_PACK_DIRECTIONS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { stageDirection, type StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { legendRingFrame, playLegendRings, type LegendRingLook } from '../../../shared/lib/cutscene-stage/legend-rings';
import { MemoryShades } from '../../../shared/lib/cutscene-stage/memory-shades';
import { playOneShot } from '../../../shared/lib/cutscene-stage/one-shot';
import { hideSilhouette, showSilhouette } from '../../../shared/lib/cutscene-stage/silhouette';
import { TalkStaging, stageActorTalkBody, type TalkBody } from '../../../shared/lib/cutscene-stage/talk-staging';
import { LIGHT_ASCEND } from '../../../shared/lib/cutscene-stage/light-ascend';
import type { Direction8 } from '../../../shared/types/grid';
import { KEEPER_REVEAL_CUES } from '../../dungeon/scenes/boss-reveal';
import { endStaging, newStagingState, playStagingDirection, returnFromStaging, type CutsceneBody, type KeeperStagingDirection, type StagingHost } from '../../dungeon/scenes/floor-staging';
import { backdropTextureKey, loadStoryBackdrop, loadStoryProp, placeStoryActor, storyPropTextureKey, type StoryBackdrop, type StoryProp } from '../../story/scenes/story-backdrops';
import { BACKDROP_UNDER_CAST_DEPTH, STORY_LIGHT_DEPTH, STORY_LIGHT_TINTS, overBlack, type HeldBlack } from '../../story/scenes/story-staging';
import type { StorySpeaker } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { MapStageHold } from '../../town/scenes/district/map-stage-host';
import { scenesStaging } from '../lib/pack-assets';
import { mapPlacePoint, paintedArtOnMap, type MapStagePoint } from '../lib/map-anchors';
import { PAINTED_DEFAULT_PLACE, PAINTED_LEAD_PLACES, type PaintedPlace } from '../lib/painted-anchors';
import type { PaintedLead, StagePicture } from './painted-pack-stage';
import type { PackStage } from './scene-pack-player';

/**
 * A pack's map stage (doc 90 §1.4, PS-6): one of the town's outdoor maps,
 * lent by its scene (`DistrictScene.holdForMapStage`) with the walker held
 * and hidden, and the pack's cast standing on it in world space.
 *
 * Where a painted stage pins its cast to a 320 by 180 frame, this one
 * stands it on the map's own ground: a place is one of the map's anchors
 * (`map-anchors.ts`: its points, `spawn`, and the painted names laid out
 * around `spawn`) plus a step in whole map tiles, and the cast stage
 * (`CutsceneStage`, built on the map's `StageGround`) keeps every spot and
 * walk on standable ground joined to where the player arrived. So a body
 * sent "two tiles left of the board" walks round the counter to get there.
 *
 * It composes the same shared primitives the painted stage does, and the
 * same executor for emotes, poses, shakes, flashes, rings and pans
 * (`floor-staging.ts`), over a world-space `StagingHost`. Where it differs
 * from the painted stage (decided for PS-6):
 *
 * - **`{ walk }`** routes on the map's ground (`StageActor.walkTo`); under
 *   Reduce motion the body is set down there.
 * - **`{ pan }`** eases the camera onto a body, and the next scene, and the
 *   end, ease it back to where the player arrived.
 * - **A cameo or a prop** placed by painting pixels stands at that point
 *   laid out around `spawn`, as the painted names are.
 * - **`{ black }`** holds the story's black over the map (with its painting,
 *   picture or memory stage), and silhouettes and shades play only on a
 *   painting or memory stage held that way: the map has no painting.
 * - **`{ fire }` and `{ chains }`** are skipped, as on a painted stage.
 *
 * Nothing here reads or writes a save. The map was entered with the real
 * save parked (`SceneLedgerStageService.openMapStage`), so whatever the map
 * itself writes lands on a copy that is put back.
 */

export interface MapStageDeps {
    readonly hold: MapStageHold;
    readonly pack: ScenePack;
    readonly leads: { readonly hero: PaintedLead; readonly partner: PaintedLead };
    readonly music: {
        current(): string | null;
        play(track: string, opts?: { fadeInMs?: number; crossfadeMs?: number }): unknown;
        stop(fadeOutMs?: number): unknown;
    };
    readonly sfx: { play(key: string, opts?: { volume?: number }): unknown };
    reducedMotion(): boolean;
    currentSpeaker(): StorySpeaker | null;
    /** The picture this device shows for a slot, loaded as a texture, or null when it lacks one (doc 90 §6). */
    picture(slot: ScenePackImageSlot): Promise<StagePicture | null>;
}

/** Over the map and its cast: the light's tint and the wash. */
const TINT_DEPTH = STORY_LIGHT_DEPTH + 9;
/** The gray over a `graypatch` scene (Keeper's `wash`). */
const WASH = { color: 0x8a8a8a, alpha: 0.35 } as const;
/** A prop "by" a body stands this far in front of it, world px. */
const PROP_STEP_PX = 12;
/** A legend's rings sit just under the cast's rows (`monDepth` sorts bodies by their feet). */
const RINGS_DEPTH = -0.5;

interface Placed {
    readonly actor: StageActor;
    readonly who: string;
    readonly silhouette: boolean;
}

export class MapPackStage implements PackStage {
    private readonly placed = new Map<string, Placed>();
    private readonly cameos: StageActor[] = [];
    private readonly props: Phaser.GameObjects.Image[] = [];
    private readonly tints: Phaser.GameObjects.GameObject[] = [];
    private overlay: HeldBlack | null = null;
    private shades: MemoryShades<HeldBlack>;
    private white = false;
    private readonly talk: TalkStaging;
    private readonly onFrame = () => this.talk.step();
    private readonly staging = newStagingState();
    private readonly heroScenes: ReadonlySet<string>;
    private readonly partnerScenes: ReadonlySet<string>;
    private readonly members: ReadonlyMap<string, ScenePackCastMember>;
    private roomTrack: string | null | undefined = undefined;
    private musicChanged = false;
    private struck = false;

    constructor(private readonly deps: MapStageDeps) {
        this.members = new Map(deps.pack.cast.map(member => [member.id, member]));
        this.heroScenes = scenesStaging(deps.pack, 'hero');
        this.partnerScenes = scenesStaging(deps.pack, 'partner');
        this.shades = this.newShades();
        this.talk = new TalkStaging({ bodies: () => this.talkBodies(), speaker: () => deps.currentSpeaker() });
        deps.hold.scene.events?.on('update', this.onFrame);
    }

    /** False once the map's visit ended under the stage, or it was struck. */
    isActive(): boolean {
        return !this.struck && this.deps.hold.isLive();
    }

    async setScene(_act: ScenePackAct, scene: ScenePackScene): Promise<{ readonly missingPicture: ScenePackImageSlot | null }> {
        const { deps } = this;
        if (this.roomTrack === undefined) this.roomTrack = deps.music.current();
        await this.clearScene();
        if (!this.isActive()) return { missingPicture: null };
        this.light(scene);
        if (scene.music !== undefined) this.playMusic(scene.music);
        await this.stageCast(scene);
        if (scene.arrival && this.isActive()) await this.arrive(scene.arrival);
        return { missingPicture: null };
    }

    async direct(block: Exclude<ScenePackDirection, { do: 'set' | 'prompt' }>): Promise<void> {
        if (!this.isActive()) return;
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
                await bounded(this.deps.hold.director.wait(block.ms), block.ms + BALANCE.cutsceneBeatDeadlineMs);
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
                await bounded(block.on ? this.deps.hold.director.fadeToWhite(tuning.paintedWhiteInMs) : this.deps.hold.director.fadeFromWhite(tuning.paintedWhiteOutMs));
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
            case 'walk':
                await this.walk(block.who, block.to);
                return;
            case 'emote':
                await this.execute({ emote: block.who, glyph: block.glyph });
                return;
            case 'anim':
                await this.execute({ anim: block.who, name: block.name, ...(block.fallback ? { fallback: block.fallback } : {}) });
                return;
            case 'pan':
                await this.execute({ pan: block.who });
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
                // Only on a painting or memory stage a `{ black }` holds: the map has no painting to stand a shape on.
                if (this.overlay) await bounded(this.shades.stand(this.overlay, block));
                return;
            case 'shade':
                if (this.overlay) await bounded(this.shades.act(this.overlay, { shade: block.id, ...(block.hop ? { hop: block.hop } : {}), ...(block.to ? { to: block.to } : {}), ...(block.ms !== undefined ? { ms: block.ms } : {}), ...(block.out ? { out: true } : {}) }));
                return;
            case 'ascend':
                await bounded(this.ascend(), LIGHT_ASCEND.stillFadeMs + BALANCE.cutsceneBeatDeadlineMs);
                return;
            case 'fire':
            case 'chains':
                // As on a painted stage: skipped until they move to `shared/`, and the lines play on.
                return;
        }
    }

    async strike(): Promise<void> {
        if (this.struck) return;
        const { deps } = this;
        const live = this.isActive();
        this.struck = true;
        deps.hold.scene.events?.off('update', this.onFrame);
        this.talk.end();
        try {
            if (this.white && live) await bounded(deps.hold.director.fadeFromWhite(BALANCE.playerStories.paintedWhiteOutMs));
            this.white = false;
            await this.clearScene(live);
            if (live) endStaging(this.host(), this.staging);
            if (this.musicChanged && live) {
                if (this.roomTrack) deps.music.play(this.roomTrack, { fadeInMs: BALANCE.playerStories.musicFadeMs, crossfadeMs: BALANCE.playerStories.musicFadeMs });
                else void deps.music.stop(BALANCE.playerStories.musicFadeMs);
            }
        } finally {
            deps.hold.release();
        }
    }

    // ── the scene ────────────────────────────────────────────────────────

    /** Take down what the last scene added: its cast, props, cameos, shades, light, black, white and pan. */
    private async clearScene(live = this.isActive()): Promise<void> {
        const tuning = BALANCE.playerStories;
        const fading = [...this.placed.values(), ...this.cameos.map(actor => ({ actor }))].map(entry => entry.actor.sprite).filter(sprite => sprite.active);
        if (live && fading.length > 0) await bounded(this.tween(fading, { alpha: 0 }, this.motionMs(tuning.mapEnterMs)));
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
            const overlay = this.overlay;
            this.overlay = null;
            if (live) await bounded(overlay.lift(tuning.paintedBlackOutMs));
            overlay.destroy();
        }
        if (this.white && live) {
            this.white = false;
            await bounded(this.deps.hold.director.fadeFromWhite(tuning.paintedWhiteOutMs));
        }
        if (live && this.staging.panned) await returnFromStaging(this.host(), this.staging, () => this.isActive());
    }

    private newShades(): MemoryShades<HeldBlack> {
        const { deps } = this;
        return new MemoryShades<HeldBlack>(
            {
                scene: deps.hold.scene,
                script: { cast: { hero: { species: deps.leads.hero.species }, partner: { species: deps.leads.partner.species } } },
                bossTile: { x: 0, y: 0 },
                spawn: species => deps.hold.stage.spawn(species, { x: 0, y: 0 }, { footing: 'air' }),
                isActive: () => this.isActive(),
            },
            deps.reducedMotion(),
            { place: (held, actor, at, opts) => placeStoryActor(held, actor, at, opts), lightDepth: BACKDROP_UNDER_CAST_DEPTH },
        );
    }

    /** `{ black }`: the story's black over the map (its painting, picture or memory stage in it), or the map back. */
    private async black(block: Extract<ScenePackDirection, { do: 'black' }>): Promise<void> {
        const tuning = BALANCE.playerStories;
        const { scene } = this.deps.hold;
        if (!block.on) {
            const overlay = this.overlay;
            if (!overlay) return;
            this.overlay = null;
            await Promise.all([bounded(this.shades.release(tuning.paintedBlackOutMs)), bounded(overlay.lift(tuning.paintedBlackOutMs))]);
            overlay.destroy();
            this.showCast(true);
            return;
        }
        if (this.overlay) return;
        let opts: { backdrop?: string; blankStage?: boolean } = block.memory ? { blankStage: true } : {};
        const painting = block.painting;
        if (painting && 'backdrop' in painting) {
            const name = painting.backdrop as StoryBackdrop;
            opts = (await loadStoryBackdrop(scene, name)) ? { backdrop: backdropTextureKey(name) } : { blankStage: true };
        } else if (painting) {
            const slot = this.deps.pack.images.find(candidate => candidate.id === painting.image) ?? null;
            const picture = slot ? await this.deps.picture(slot).catch(() => null) : null;
            opts = picture ? { backdrop: picture.key } : { blankStage: true };
        }
        if (!this.isActive()) return;
        this.overlay = await overBlack(scene, tuning.paintedBlackInMs, opts);
        this.showCast(false);
    }

    /** The map's cast hidden under a black, or shown again. */
    private showCast(visible: boolean): void {
        for (const entry of this.placed.values()) if (entry.actor.sprite.active) setBodyVisible(entry.actor, visible);
        for (const actor of this.cameos) if (actor.sprite.active) setBodyVisible(actor, visible);
        for (const image of this.props) if (image.active) image.setVisible(visible);
    }

    /** The scene's light and wash, as tints over the map and its cast. */
    private light(scene: ScenePackScene): void {
        const phaser = this.deps.hold.scene;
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

    /** Where a place is on this map, raw (the cast stage keeps it on the ground). */
    private point(place: PaintedPlace): MapStagePoint {
        return mapPlacePoint(this.deps.hold, place);
    }

    private async stageCast(scene: ScenePackScene): Promise<void> {
        const entering: Promise<void>[] = [];
        for (const member of this.deps.pack.cast) if (member.present) entering.push(this.enter(member.id, false));
        if (this.heroScenes.has(scene.id)) entering.push(this.enter('hero', false));
        if (this.partnerScenes.has(scene.id)) entering.push(this.enter('partner', false));
        await Promise.all(entering);
    }

    /** A body steps onto the map at its place: a fade, or a shadow's fade for a silhouette. */
    private async enter(who: string, fade: boolean): Promise<void> {
        if (this.placed.has(who)) return;
        const member = this.members.get(who);
        const lead = who === 'hero' || who === 'partner' ? this.deps.leads[who] : null;
        if (!lead && (!member || member.offstage)) return;
        const species = lead?.species ?? member!.species;
        const variant = lead ? lead.variant : member!.shiny === true ? { shiny: true } : undefined;
        const place: PaintedPlace = lead ? PAINTED_LEAD_PLACES[who as 'hero' | 'partner'] : (member!.place ?? PAINTED_DEFAULT_PLACE);
        const actor = await bounded(this.deps.hold.stage.spawn(species, this.point(place), variant ? { variant } : {}).catch(() => null));
        if (!actor) return;
        if (!this.isActive() || this.placed.has(who)) {
            actor.destroy();
            return;
        }
        const silhouette = member?.silhouette === true;
        this.placed.set(who, { actor, who, silhouette });
        if (this.overlay) setBodyVisible(actor, false);
        if (silhouette) {
            await bounded(showSilhouette(this.deps.hold.scene.tweens, actor.sprite, { still: this.deps.reducedMotion() || !fade }));
            return;
        }
        const inMs = fade ? this.motionMs(BALANCE.playerStories.mapEnterMs) : 0;
        if (inMs > 0) {
            actor.sprite.setAlpha(0);
            await bounded(this.tween([actor.sprite], { alpha: 1 }, inMs));
        }
    }

    private async leave(who: string): Promise<void> {
        const entry = this.placed.get(who);
        if (!entry) return;
        this.placed.delete(who);
        const still = this.deps.reducedMotion();
        if (entry.silhouette) await bounded(hideSilhouette(this.deps.hold.scene.tweens, entry.actor.sprite, { still }));
        else await bounded(this.tween([entry.actor.sprite], { alpha: 0 }, this.motionMs(BALANCE.playerStories.mapEnterMs)));
        entry.actor.destroy();
    }

    /** `{ walk }`: round whatever is solid to the place, or (Reduce motion) set down there facing the way it would have gone. */
    private async walk(who: string, to: PaintedPlace): Promise<void> {
        const entry = this.placed.get(who);
        if (!entry?.actor.sprite.active) return;
        const { actor } = entry;
        const target = this.point(to);
        if (this.deps.reducedMotion()) {
            const from = { x: actor.sprite.x, y: actor.sprite.y };
            this.deps.hold.stage.place(actor, target);
            const dx = actor.sprite.x - from.x;
            const dy = actor.sprite.y - from.y;
            if (Math.hypot(dx, dy) >= 1) actor.face(stageDirection(dx, dy));
            return;
        }
        await bounded(actor.walkTo(target, BALANCE.keeperDirections.walkPxPerSec), BALANCE.playerStories.mapWalkDeadlineMs);
    }

    private body(who: string): CutsceneBody | null {
        const entry = this.placed.get(who);
        if (!entry || !entry.actor.sprite.active) return null;
        const { actor } = entry;
        const alive = () => actor.sprite.active;
        return {
            target: () => (alive() ? actor.sprite : null),
            facing: () => actor.direction,
            face: direction => actor.face(direction),
            // The executor never walks a body here: `{ walk }` routes on the map itself (`walk`).
            walkTo: async () => undefined,
            playOnce: async (name, fallback, maxMs) => {
                await playOneShot(actor.driver, { name, fallback, direction: actor.direction, maxMs }, ms => this.deps.hold.director.wait(ms), alive);
            },
            preloadAnimations: names => actor.driver.preloadAnimations(names),
        };
    }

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

    /** The hero going up as a light: the fade where they stand (the Reduce motion form of the climb). */
    private async ascend(): Promise<void> {
        const entry = this.placed.get('hero');
        if (!entry?.actor.sprite.active) return;
        this.placed.delete('hero');
        await this.tween([entry.actor.sprite], { alpha: 0 }, LIGHT_ASCEND.stillFadeMs);
        entry.actor.destroy();
    }

    private async arrive(mood: NonNullable<ScenePackScene['arrival']>): Promise<void> {
        const cue: { sound: string; volume?: number } = KEEPER_REVEAL_CUES[mood];
        if (cue.volume === undefined) void this.deps.sfx.play(cue.sound);
        else void this.deps.sfx.play(cue.sound, { volume: cue.volume });
        if (this.placed.has('keeper')) await this.execute({ emote: 'keeper', glyph: '!' });
    }

    // ── props and cameos ─────────────────────────────────────────────────

    private async prop(block: Extract<ScenePackDirection, { do: 'prop' }>): Promise<void> {
        const { scene, spawn } = this.deps.hold;
        const prop = block.prop as StoryProp;
        if (!(await loadStoryProp(scene, prop)) || !this.isActive()) return;
        let at: MapStagePoint = spawn;
        if (typeof block.at === 'object') at = paintedArtOnMap(block.at, spawn);
        else if (typeof block.at === 'string') {
            const by = this.placed.get(block.at)?.actor.sprite;
            if (by?.active) at = { x: by.x, y: by.y + PROP_STEP_PX };
        }
        const image = scene.add.image(at.x, at.y, storyPropTextureKey(prop)).setAngle(block.angle ?? 0).setOrigin(0.5, 1).setDepth(at.y);
        if (this.overlay) image.setVisible(false);
        this.props.push(image);
    }

    private async cameo(block: Extract<ScenePackDirection, { do: 'cameo' }>): Promise<void> {
        const { spawn, stage } = this.deps.hold;
        const actor = await stage.spawn(block.species, paintedArtOnMap(block.at, spawn), { footing: 'air' }).catch(() => null);
        if (!actor) return;
        if (!this.isActive()) {
            actor.destroy();
            return;
        }
        if (block.scale !== undefined) actor.sprite.setScale(actor.sprite.scaleX * block.scale, actor.sprite.scaleY * block.scale);
        this.cameos.push(actor);
        if (this.overlay) setBodyVisible(actor, false);
        if (block.to) {
            const ms = this.deps.reducedMotion() ? 0 : (block.ms ?? BALANCE.playerStories.cameoGlideMs);
            const to = paintedArtOnMap(block.to, spawn);
            if (ms > 0) actor.driver.playWalk(stageDirection(block.to.x - block.at.x, block.to.y - block.at.y));
            void this.tween([actor.sprite, actor.shadow], { x: to.x, y: to.y }, ms);
        }
    }

    // ── the shared executor ──────────────────────────────────────────────

    private async execute(entry: KeeperStagingDirection): Promise<void> {
        await playStagingDirection(this.host(), entry, this.staging);
    }

    private host(): StagingHost {
        const { deps } = this;
        const { scene, director, spawn } = deps.hold;
        const camera = () => scene.cameras.main;
        return {
            bodies: {
                hero: () => this.body('hero'),
                partner: () => this.body('partner'),
                actor: id => this.body(id),
            },
            origin: { x: 0, y: 0 },
            director,
            camera,
            reducedMotion: () => deps.reducedMotion(),
            // After a pan the view goes back to where the player arrived;
            // the walker's own follow comes back when the map is released.
            followCenter: () => ({ x: spawn.x, y: spawn.y }),
            reframe: () => {
                const main = scene.cameras?.main;
                main?.centerOn(spawn.x, spawn.y);
            },
            legendRings: (look, at) =>
                playLegendRings(scene, look, at, {
                    frame: legendRingFrame(camera(), 1),
                    depth: at.y + RINGS_DEPTH,
                    scrollFactor: 1,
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
        const { scene } = this.deps.hold;
        if (ms <= 0 || typeof scene.tweens?.add !== 'function') {
            for (const target of targets) Object.assign(target, props);
            return Promise.resolve();
        }
        return new Promise(resolve => {
            scene.tweens.add({ targets, ...props, duration: ms, onComplete: () => resolve() });
        });
    }
}

/** A body and its shadow, shown or hidden together. */
function setBodyVisible(actor: StageActor, visible: boolean): void {
    actor.sprite.setVisible(visible);
    if (actor.shadow.active) actor.shadow.setVisible(visible);
}
