import { Injectable, InjectionToken, inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import type Phaser from 'phaser';
import type { ScenePack, ScenePackBlock, ScenePackImageSlot } from '@singularity/pmd-contracts';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { MusicService } from '../../../core/services/music/music.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { isCutsceneCancelled } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { StoryScript } from '../../story/lib/story-script';
import { StorySayService } from '../../story/services/story-say.service';
import { StoryStateService, type StoryCastPair } from '../../story/services/story-state.service';
import type { StorySpeaker } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { TranslationService } from '@singularity/ngx-utils';
import { packAnimationNeeds } from '../lib/pack-assets';
import { PackSpeech } from '../lib/pack-speech';
import { SceneLedgerStageService, type MapStageRefusal, type MapStageVisit } from '../../town/services/story-stage/scene-ledger-stage.service';
import { isMapStageHost } from '../../town/scenes/district/map-stage-host';
import { MapPackStage } from '../scenes/map-pack-stage';
import { PaintedPackStage, type PaintedStageDeps, type StagePicture } from '../scenes/painted-pack-stage';
import { ScenePackPlayer, type PackPlayOptions, type PackPlayResult, type PackStage } from '../scenes/scene-pack-player';
import { SwitchingPackStage, type StandingStage } from '../scenes/switching-pack-stage';
import { PlayerImageStore } from './player-image.store';

/**
 * Plays a scene pack over whatever the player stands in (doc 90 §2, PS-5):
 * the one place that builds a `ScenePackPlayer` with the game's story box,
 * a painted stage on the live Phaser scene, and the reader's words.
 *
 * **Its only reads of the save are for display** (doc 90 §2, Q4): the
 * reader's cast as `StoryStateService.peekCast()` resolves it (never
 * `cast()`, which stamps anchors), `storyParams()` (the name the team gave
 * Nib), the species names, and the profile's team name for `{{team}}`.
 * Nothing here calls a writer of the save, story state, progress, rewards or
 * the unlock ledger: `pack-player.no-save-writes.spec.ts` plays every
 * converted scene through this service over stand-ins that throw on any
 * write, and holds this folder's source to the same rule.
 */

/**
 * How a sitting reaches its map stages (doc 90 §1.4, PS-6): the hold
 * `SceneLedgerStageService.openMapStage` opened, with the real save parked.
 */
export interface PackMapTravel {
    /** Stand on map stage `entryId`, entered in quiet; false when it never came up. */
    goTo(entryId: string): Promise<boolean>;
}

/** What the stage factory builds on: the scene, the pack, the reader's two leads, and the box's speaker. */
export interface PackStageInput {
    /** The scene the player stood in when the sitting began. */
    readonly scene: Phaser.Scene;
    /** The scene the player stands in now: a map stage travels away from `scene`. */
    currentScene(): Phaser.Scene | undefined;
    readonly pack: ScenePack;
    readonly leads: StoryCastPair;
    currentSpeaker(): StorySpeaker | null;
    /** The picture this device shows for a slot, as a texture on the scene stood in now, or null when it lacks one. */
    picture(slot: ScenePackImageSlot): Promise<StagePicture | null>;
    /** The map stages, held for this sitting; null for a pack that stands no scene on a map. */
    readonly maps: PackMapTravel | null;
}

/** A stage ready to play on, with its sprites declared, and whether its scene is still up. */
export interface PackStageBuild {
    readonly stage: PackStage;
    /** Load what the pack's bodies need before the first block (`packAnimationNeeds`). */
    prepare(): Promise<void>;
    isActive(): boolean;
}

/**
 * How the service builds its stage: painted stages on the live scene and
 * map stages on the maps the sitting travels to (`SwitchingPackStage`).
 * A seam so a spec plays a pack without Phaser (`pack-player.no-save-writes.spec.ts`).
 */
export const PACK_STAGE_FACTORY = new InjectionToken<(input: PackStageInput) => PackStageBuild>('PACK_STAGE_FACTORY', {
    providedIn: 'root',
    factory: () => {
        const loader = inject(PokemonLoaderService);
        const music = inject(MusicService);
        const sfx = inject(BattleSfxService);
        return input => switchingStageBuild(input, { loader, music, sfx });
    },
});

/** What opens the map stages for a sitting: the ledger stage's park and put back (`SceneLedgerStageService.openMapStage`). */
export interface PackMapStages {
    open(): Promise<{ readonly ok: true; readonly visit: MapStageVisit } | { readonly ok: false; readonly reason: MapStageRefusal }>;
}

/** The map stages' seam: town's ledger stage by default; a spec hands in its own. */
export const PACK_MAP_STAGES = new InjectionToken<PackMapStages>('PACK_MAP_STAGES', {
    providedIn: 'root',
    factory: () => {
        const ledgerStage = inject(SceneLedgerStageService);
        return { open: () => ledgerStage.openMapStage() };
    },
});

/**
 * How playing a pack went: played to its end (or left), or nothing could
 * play it here. `solo`: it stands a scene on a map, and other players are
 * here (doc 90 §9); `busy`: the map stages cannot be held now (a replay or
 * a preview is up, a dungeon floor, or the save could not be parked).
 */
export type ScenePackPlayOutcome =
    | { readonly ok: true; readonly result: PackPlayResult }
    | { readonly ok: false; readonly reason: 'noScene' | 'noCast' | 'solo' | 'busy' };

/** Does any scene of `pack` stand on a map? */
export function packStandsOnMaps(pack: ScenePack): boolean {
    return pack.acts.some(act => act.scenes.some(scene => 'map' in scene.stage));
}

/** How a preview went: read in the box, or the save has no Partner yet to speak. */
export type ScenePackPreviewOutcome = 'read' | 'noCast';

@Injectable({ providedIn: 'root' })
export class ScenePackPlayerService {
    private readonly scenes = inject(SceneService);
    private readonly storySay = inject(StorySayService);
    private readonly storyState = inject(StoryStateService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly images = inject(PlayerImageStore);
    private readonly announcer = inject(LiveAnnouncer, { optional: true });
    private readonly stageFactory = inject(PACK_STAGE_FACTORY);
    private readonly mapStages = inject(PACK_MAP_STAGES);

    /**
     * Play `pack` from its start on the scene the player stands in, asking
     * its premises first unless `opts` answers them. Resolves when the
     * sitting is over. The pack must already have passed the game's
     * validator (`validateScenePack`).
     *
     * A pack that stands a scene on a map holds the map stages for the
     * whole sitting (PS-6): the real save is parked before anything plays
     * and put back, byte for byte, after the stage is struck, and the
     * player walks back to where they stood. It is solo only (doc 90 §9).
     */
    async play(pack: ScenePack, opts: PackPlayOptions = { premises: 'ask' }): Promise<ScenePackPlayOutcome> {
        const scene = this.scenes.getCurrentScene();
        if (!scene) return { ok: false, reason: 'noScene' };
        const [cast, params, profile] = await Promise.all([this.storyState.peekCast(), this.storyState.storyParams(), this.save.getProfile()]);
        if (!cast) return { ok: false, reason: 'noCast' };
        let visit: MapStageVisit | null = null;
        if (packStandsOnMaps(pack)) {
            const opened = await this.mapStages.open();
            if (!opened.ok) return { ok: false, reason: opened.reason === 'company' ? 'solo' : 'busy' };
            visit = opened.visit;
        }
        try {
            return await this.sit(scene, pack, opts, { cast, params, teamName: profile.teamName }, visit);
        } finally {
            await visit?.close();
        }
    }

    private async sit(
        scene: Phaser.Scene,
        pack: ScenePack,
        opts: PackPlayOptions,
        reads: { cast: NonNullable<Awaited<ReturnType<StoryStateService['peekCast']>>>; params: Awaited<ReturnType<StoryStateService['storyParams']>>; teamName: string },
        visit: MapStageVisit | null,
    ): Promise<ScenePackPlayOutcome> {
        const { cast, params, teamName } = reads;
        const speech = new PackSpeech(pack, {
            script: new StoryScript(this.trans, cast.current, params),
            teamName,
            speciesName: species => this.storyState.speciesName(species),
        });
        const session = this.storySay.createSession();
        const currentScene = () => this.scenes.getCurrentScene() ?? undefined;
        const build = this.stageFactory({
            scene,
            currentScene,
            pack,
            leads: cast.current,
            currentSpeaker: () => session.currentSpeaker(),
            picture: slot => this.picture(currentScene() ?? scene, pack.id, slot, speech.text(slot.alt).text),
            maps: visit ? { goTo: entryId => visit.goTo(entryId) } : null,
        });
        const player = new ScenePackPlayer({
            // A guest's Stop watching rides on every line (doc 90 §9.1).
            say: lines => session.say(lines, { disableClose: true, sceneSkip: opts.party?.leave }),
            stage: build.stage,
            speech,
            // Leave on the banner ends the sitting at its next step.
            isActive: () => build.isActive() && !visit?.left(),
        });
        try {
            await build.prepare();
            return { ok: true, result: await player.play(pack, opts) };
        } catch (error) {
            // The scene under the stage shut down mid-sitting: the sitting is over.
            if (isCutsceneCancelled(error)) return { ok: true, result: { reason: 'left', blocksPlayed: 0, premises: new Map(), choices: new Map() } };
            throw error;
        } finally {
            session.retire();
        }
    }

    /**
     * Read blocks of `pack` in the story box, over whatever is open (the
     * scene editor's line preview, doc 90 §4.1): each line as the box shows
     * it, with its speaker's portrait, and a choice as its prompt and
     * options, answered nowhere. Nothing is staged, so nothing waits on the
     * canvas, and the same display reads as `play` are the only reads.
     */
    async preview(pack: ScenePack, blocks: readonly ScenePackBlock[]): Promise<ScenePackPreviewOutcome> {
        const [cast, params, profile] = await Promise.all([this.storyState.peekCast(), this.storyState.storyParams(), this.save.getProfile()]);
        if (!cast) return 'noCast';
        const speech = new PackSpeech(pack, {
            script: new StoryScript(this.trans, cast.current, params),
            teamName: profile.teamName,
            speciesName: species => this.storyState.speciesName(species),
        });
        const lines = blocks.flatMap(block => {
            if (block.kind === 'line') return [speech.line(block)];
            if (block.kind === 'choice') return [speech.choice(block)];
            if (block.kind === 'direction' && block.do === 'prompt') return [speech.prompt(block)];
            return [];
        });
        if (lines.length === 0) return 'read';
        const session = this.storySay.createSession();
        try {
            await session.say(lines);
        } finally {
            session.retire();
        }
        return 'read';
    }

    /**
     * The picture for `slot` as a texture on `scene` (doc 90 §6): the slot's
     * own picture when this device holds it, or the one this device's player
     * bound to the slot of this pack (`PlayerImageStore.forSlot`), or null,
     * which the stage draws as the empty frame with the slot's words. A
     * picture shown is announced by its words, since the canvas says nothing
     * to a screen reader (WCAG 1.1.1).
     */
    private async picture(scene: Phaser.Scene, packId: string, slot: ScenePackImageSlot, alt: string): Promise<StagePicture | null> {
        const read = await this.images.forSlot(packId, slot);
        if (!read.ok || !scene.textures) return null;
        const key = `player-story-picture-${read.image.hash}`;
        const shown = (): StagePicture => {
            void this.announcer?.announce(alt);
            return { key, width: read.image.width, height: read.image.height };
        };
        if (scene.textures.exists(key)) return shown();
        if (typeof URL.createObjectURL !== 'function') return null;
        const url = URL.createObjectURL(read.image.blob);
        try {
            const image = await bounded(
                new Promise<HTMLImageElement | null>(resolve => {
                    const element = new Image();
                    element.onload = () => resolve(element);
                    element.onerror = () => resolve(null);
                    element.src = url;
                }),
            );
            if (!image) return null;
            if (!scene.textures.exists(key)) scene.textures.addImage(key, image);
            return shown();
        } finally {
            URL.revokeObjectURL(url);
        }
    }
}

interface StageServices {
    readonly loader: PokemonLoaderService;
    readonly music: MusicService;
    readonly sfx: BattleSfxService;
}

/** The reader's two leads as a stage draws them (a display read of the cast). */
export function leadsOf(input: Pick<PackStageInput, 'leads'>): PaintedStageDeps['leads'] {
    return {
        hero: { species: input.leads.hero.species, variant: spriteVariantFor(input.leads.hero) },
        partner: { species: input.leads.partner.species, variant: spriteVariantFor(input.leads.partner) },
    };
}

/**
 * A sitting's stage: painted stages over the scene stood in, map stages on
 * the maps the sitting travels to (`SwitchingPackStage`). Each stage that
 * goes up loads what the pack's bodies need first (`packAnimationNeeds`).
 */
function switchingStageBuild(input: PackStageInput, services: StageServices): PackStageBuild {
    const leads = leadsOf(input);
    const needs = packAnimationNeeds(input.pack, { hero: leads.hero.species, partner: leads.partner.species });
    const stage = new SwitchingPackStage({
        sceneNow: () => input.currentScene(),
        painted: async () => {
            const scene = input.currentScene();
            if (!scene) return null;
            const built = paintedStage(scene, input, services);
            await bounded(built.cast.ensureLoaded(needs));
            return built.standing;
        },
        map: async entryId => {
            if (!input.maps || !(await input.maps.goTo(entryId))) return null;
            const scene = input.currentScene();
            const hold = isMapStageHost(scene) ? scene.holdForMapStage({ onFlash: () => void services.sfx.play('EVT_Battle_Flash') }) : null;
            if (!hold) return null;
            const map = new MapPackStage({
                hold,
                pack: input.pack,
                leads,
                music: services.music,
                sfx: services.sfx,
                reducedMotion: prefersReducedMotion,
                currentSpeaker: input.currentSpeaker,
                picture: input.picture,
            });
            await bounded(hold.stage.ensureLoaded(needs));
            return { stage: map, isActive: () => map.isActive() };
        },
    });
    return { stage, prepare: () => Promise.resolve(), isActive: () => stage.isActive() };
}

/** The painted stage on `scene`, with its own director and cast stage. */
function paintedStage(scene: Phaser.Scene, input: PackStageInput, services: StageServices): { standing: StandingStage; cast: CutsceneStage } {
    const director = new CutsceneDirector(scene, { onFlash: () => void services.sfx.play('EVT_Battle_Flash') });
    const cast = new CutsceneStage(scene, services.loader);
    const stage = new PaintedPackStage({
        scene,
        director,
        cast,
        pack: input.pack,
        leads: leadsOf(input),
        music: services.music,
        sfx: services.sfx,
        reducedMotion: prefersReducedMotion,
        currentSpeaker: input.currentSpeaker,
        picture: input.picture,
        isActive: () => !director.cancelled,
    });
    return {
        cast,
        standing: {
            stage: {
                setScene: (act, sceneSpec) => stage.setScene(act, sceneSpec),
                direct: block => stage.direct(block),
                strike: async () => {
                    try {
                        await stage.strike();
                    } finally {
                        cast.destroyAll();
                    }
                },
            },
            isActive: () => !director.cancelled,
        },
    };
}
