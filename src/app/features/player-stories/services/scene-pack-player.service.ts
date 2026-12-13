import { Injectable, InjectionToken, inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import type Phaser from 'phaser';
import type { ScenePack, ScenePackImageSlot } from '@singularity/pmd-contracts';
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
import { StoryScript } from '../../story/lib/story-script';
import { StorySayService } from '../../story/services/story-say.service';
import { StoryStateService, type StoryCastPair } from '../../story/services/story-state.service';
import type { StorySpeaker } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { TranslationService } from '@singularity/ngx-utils';
import { packAnimationNeeds } from '../lib/pack-assets';
import { PackSpeech } from '../lib/pack-speech';
import { PaintedPackStage } from '../scenes/painted-pack-stage';
import { ScenePackPlayer, type PackPlayOptions, type PackPlayResult, type PackStage } from '../scenes/scene-pack-player';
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

/** What the stage factory builds on: the scene, the pack, the reader's two leads, and the box's speaker. */
export interface PackStageInput {
    readonly scene: Phaser.Scene;
    readonly pack: ScenePack;
    readonly leads: StoryCastPair;
    currentSpeaker(): StorySpeaker | null;
    picture(slot: ScenePackImageSlot): Promise<string | null>;
}

/** A stage ready to play on, with its sprites declared, and whether its scene is still up. */
export interface PackStageBuild {
    readonly stage: PackStage;
    /** Load what the pack's bodies need before the first block (`packAnimationNeeds`). */
    prepare(): Promise<void>;
    isActive(): boolean;
}

/**
 * How the service builds its stage: the painted stage on the live scene.
 * A seam so a spec plays a pack without Phaser (`pack-player.no-save-writes.spec.ts`).
 */
export const PACK_STAGE_FACTORY = new InjectionToken<(input: PackStageInput) => PackStageBuild>('PACK_STAGE_FACTORY', {
    providedIn: 'root',
    factory: () => {
        const loader = inject(PokemonLoaderService);
        const music = inject(MusicService);
        const sfx = inject(BattleSfxService);
        return input => paintedStageBuild(input, { loader, music, sfx });
    },
});

/** How playing a pack went: played to its end (or left), or nothing could play it here. */
export type ScenePackPlayOutcome = { readonly ok: true; readonly result: PackPlayResult } | { readonly ok: false; readonly reason: 'noScene' | 'noCast' };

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

    /**
     * Play `pack` from its start on the scene the player stands in, asking
     * its premises first unless `opts` answers them. Resolves when the
     * sitting is over. The pack must already have passed the game's
     * validator (`validateScenePack`).
     */
    async play(pack: ScenePack, opts: PackPlayOptions = { premises: 'ask' }): Promise<ScenePackPlayOutcome> {
        const scene = this.scenes.getCurrentScene();
        if (!scene) return { ok: false, reason: 'noScene' };
        const [cast, params, profile] = await Promise.all([this.storyState.peekCast(), this.storyState.storyParams(), this.save.getProfile()]);
        if (!cast) return { ok: false, reason: 'noCast' };
        const speech = new PackSpeech(pack, {
            script: new StoryScript(this.trans, cast.current, params),
            teamName: profile.teamName,
            speciesName: species => this.storyState.speciesName(species),
        });
        const session = this.storySay.createSession();
        const build = this.stageFactory({
            scene,
            pack,
            leads: cast.current,
            currentSpeaker: () => session.currentSpeaker(),
            picture: slot => this.picture(scene, slot, speech.text(slot.alt).text),
        });
        const player = new ScenePackPlayer({
            say: lines => session.say(lines, { disableClose: true }),
            stage: build.stage,
            speech,
            isActive: () => build.isActive(),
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
     * The player's own picture for `slot` as a texture on `scene`, read from
     * this device's picture store by its hash (doc 90 §6), or null when the
     * device does not hold it. A picture shown is announced by its words,
     * since the canvas says nothing to a screen reader (WCAG 1.1.1).
     */
    private async picture(scene: Phaser.Scene, slot: ScenePackImageSlot, alt: string): Promise<string | null> {
        const key = `player-story-picture-${slot.hash}`;
        const shown = (): string => {
            void this.announcer?.announce(alt);
            return key;
        };
        if (scene.textures?.exists(key)) return shown();
        const read = await this.images.get(slot.hash);
        if (!read.ok || typeof URL.createObjectURL !== 'function' || !scene.textures) return null;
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

/** The painted stage on the live scene, with its own director and cast stage. */
function paintedStageBuild(
    input: PackStageInput,
    services: { loader: PokemonLoaderService; music: MusicService; sfx: BattleSfxService },
): PackStageBuild {
    const director = new CutsceneDirector(input.scene, { onFlash: () => void services.sfx.play('EVT_Battle_Flash') });
    const cast = new CutsceneStage(input.scene, services.loader);
    const leads = {
        hero: { species: input.leads.hero.species, shiny: input.leads.hero.shiny },
        partner: { species: input.leads.partner.species, shiny: input.leads.partner.shiny },
    };
    const stage = new PaintedPackStage({
        scene: input.scene,
        director,
        cast,
        pack: input.pack,
        leads,
        music: services.music,
        sfx: services.sfx,
        reducedMotion: prefersReducedMotion,
        currentSpeaker: input.currentSpeaker,
        picture: input.picture,
        isActive: () => !director.cancelled,
    });
    return {
        stage: {
            setScene: (act, scene) => stage.setScene(act, scene),
            direct: block => stage.direct(block),
            strike: async () => {
                try {
                    await stage.strike();
                } finally {
                    cast.destroyAll();
                }
            },
        },
        prepare: async () => {
            await bounded(cast.ensureLoaded(packAnimationNeeds(input.pack, { hero: leads.hero.species, partner: leads.partner.species })));
        },
        isActive: () => !director.cancelled,
    };
}
