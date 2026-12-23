import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { itemNameText } from '../../../shared/lib/items/item-name';
import { FANFARE_PATHS } from '../../../shared/config/sfx-paths.config';
import type { CutsceneAnimationDecl } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import {
    playRewardScene,
    rewardSceneAnimations,
} from '../lib/reward-scene';
import type {
    RewardSceneContext,
    RewardSceneOutcome,
    RewardSceneSkip,
    RewardSceneSpec,
    RewardSceneStaging,
} from '../lib/reward-scene';
import type { StorySceneSkip } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../lib/story-script';
import type { StorySpeakerInfo } from '../lib/story-script';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { StorySayService, type StorySayConfig } from './story-say.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { StoryStateService } from './story-state.service';

/**
 * A scene that can stage a reward scene on its own map. `DistrictScene`
 * (the square and every district) is one; the dungeon's results flow is
 * not yet, and plays the dialogue-only form.
 */
export interface RewardSceneHost {
    /**
     * Run `play` as a story scene here — input locked, portraits warmed,
     * `inCutscene` raised for the party, the cast struck and the camera
     * handed back afterwards — or return null when this scene cannot stage
     * one right now (not active, or another scene is already playing).
     */
    stageRewardScene<T>(
        script: StoryScript,
        portraitDexNos: number[],
        animations: CutsceneAnimationDecl,
        play: (staging: RewardSceneStaging) => Promise<T>,
    ): Promise<T | undefined> | null;
}

/** Duck-typed so the service never imports a scene class. */
export function isRewardSceneHost(scene: unknown): scene is RewardSceneHost {
    return (
        typeof scene === 'object' &&
        scene !== null &&
        typeof (scene as Partial<RewardSceneHost>).stageRewardScene === 'function'
    );
}

/**
 * The two sounds of the handout, both verified to serve from the CDN on
 * 2026-10-13 (the wiki lists 24 fanfare entries that 404; neither of these
 * is one). The ding is PMD's own item-get blip (0.6 s), the one the dungeon
 * already preloads as `fanfareItem`; the jingle is Blue Rescue Team's
 * "Jingle ~ Reward" (2 s). Keys are unique to the files (`playAsset`).
 */
export const REWARD_SCENE_SOUNDS = {
    ding: { key: 'fanfareItem', path: FANFARE_PATHS.item, volume: 0.5 },
    jingle: {
        key: 'fanfareRewardJingle',
        path: 'sound/fanfare/blue_rescue_team/2-8-jingle-reward.mp3',
        volume: 0.55,
    },
} as const;

/** How every story scene's box is opened (`DistrictScene.sayStory`). */
const SAY_CONFIG: StorySayConfig = {
    disableClose: true,
    backdropClass: 'cdk-overlay-transparent-backdrop',
};

/**
 * THE entry point for a reward scene (owner brief 2026-10-13): staged
 * thank-yous from one or more Pokémon, then an interactive, jingling
 * handout. Story-quest and rescue-job claims at the board use it. The
 * tutorial rescue stages its own reunion at home (`PlotScene`) and hands
 * its reward over through the same sequence's `playHandout`.
 *
 * Where the player is decides how it plays: on a map that hosts it
 * (`RewardSceneHost`) the thankers walk up and stand there; anywhere else
 * the same lines and the same handout play in the story box alone. Plays
 * run one at a time, in the order they were asked for.
 *
 * It runs per client. Nothing is sent to the party but the `inCutscene`
 * presence bit every story scene raises, so a teammate is never held up
 * by somebody else's thank-you outside combat.
 */
@Injectable({ providedIn: 'root' })
export class RewardSceneService {
    private readonly sceneService = inject(SceneService);
    private readonly storySay = inject(StorySayService);
    private readonly storyState = inject(StoryStateService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly sfx = inject(BattleSfxService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly session = inject(PartySessionService);
    private readonly portraits = inject(PortraitLoaderService);

    /** The tail of the play queue — one scene at a time. */
    private queue: Promise<unknown> = Promise.resolve();

    /** Play a reward scene once every earlier one has finished. */
    play(spec: RewardSceneSpec): Promise<RewardSceneOutcome> {
        const run = this.queue.then(() => this.playNow(spec));
        this.queue = run.catch(() => undefined);
        return run;
    }

    private async playNow(spec: RewardSceneSpec): Promise<RewardSceneOutcome> {
        // The grant is owed exactly once whatever happens to the show: a
        // scene that throws before reaching it still pays, after it never
        // pays twice.
        const grant = spec.grant ? once(spec.grant) : undefined;
        const paid: RewardSceneSpec = { ...spec, grant };
        try {
            const script = await this.script();
            if (!script) {
                // No team to thank (cannot happen from a claim) — pay, show nothing
                const granted = grant ? (await grant()) !== false : true;
                return { granted, accepted: [] };
            }
            const ctx = this.context(script, spec);
            const host = this.sceneService.getCurrentScene();
            const staged = isRewardSceneHost(host)
                ? host.stageRewardScene(
                      script,
                      this.dexNos(spec),
                      rewardSceneAnimations(spec),
                      staging => playRewardScene({ ...ctx, staging }, paid),
                  )
                : null;
            if (staged) {
                return (
                    (await staged) ?? {
                        granted: grant ? (await grant()) !== false : true,
                        accepted: [],
                    }
                );
            }
            return await this.playUnstaged(ctx, paid);
        } catch (error) {
            await grant?.();
            throw error;
        }
    }

    /** The dialogue-only form, with the same presence bit a staged one raises. */
    private async playUnstaged(
        ctx: Omit<RewardSceneContext, 'staging'>,
        paid: RewardSceneSpec,
    ): Promise<RewardSceneOutcome> {
        this.session.updateLocalStatus({ inCutscene: 1 });
        try {
            await this.portraits.preloadPortraitsFor(this.dexNos(paid));
            return await playRewardScene({ ...ctx, staging: null }, paid);
        } finally {
            this.session.updateLocalStatus({ inCutscene: 0 });
        }
    }

    private context(script: StoryScript, spec: RewardSceneSpec): Omit<RewardSceneContext, 'staging'> {
        // One config for the whole scene, so its boxes share one panel
        // (`StorySayService` reopens on a different config).
        const config: StorySayConfig = spec.skip ? { ...SAY_CONFIG, sceneSkip: this.sceneSkip(spec.skip) } : SAY_CONFIG;
        return {
            script,
            say: lines => this.storySay.say(lines, config),
            hold: work => this.storySay.hold(work),
            speaker: species => this.speaker(species),
            itemName: itemId => itemNameText(itemId, (key, params) => this.t(key, params)),
            reducedMotion: this.uiSettings.reduceMotion(),
            chime: last => this.chime(last),
        };
    }

    /** The box's Skip button for a batch's Skip (`RewardSceneSpec.skip`). */
    private sceneSkip(skip: RewardSceneSkip): StorySceneSkip {
        return {
            label: this.t('story.reward.skip.label'),
            padHint: this.t('story.reward.skip.padHint'),
            skip: () => skip.skip(),
        };
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private chime(last: boolean): void {
        const sound = last ? REWARD_SCENE_SOUNDS.jingle : REWARD_SCENE_SOUNDS.ding;
        void this.sfx.playAsset(sound.key, sound.path, { volume: sound.volume });
    }

    private speaker(species: string): StorySpeakerInfo {
        return {
            species,
            // The portrait's dex, not the sprite's: a thanker with no overworld
            // sprites still has its own portrait, never the Substitute's.
            dexNo: getPMDSpecies(species)?.num ?? 0,
            name: this.storyState.speciesName(species),
        };
    }

    private dexNos(spec: RewardSceneSpec): number[] {
        return [...new Set(spec.thankers.map(thanker => this.speaker(thanker.species).dexNo))];
    }

    /**
     * The keyed pipeline, so `{{player}}` in a thank-you is the leader's
     * name: the story cast as it stands, else the leader in both slots (a
     * Partner-less save — the thanks have no Partner lines).
     */
    private async script(): Promise<StoryScript | null> {
        const cast = await this.storyState.cast();
        if (cast) return new StoryScript(this.trans, cast.current);
        const leader = await this.save.getLeader();
        if (!leader) return null;
        const stand = {
            rosterId: leader.id,
            species: leader.species,
            dexNo: leader.dexNo,
            name: this.storyState.memberName(leader),
            shiny: leader.shiny === true,
        };
        return new StoryScript(this.trans, { hero: stand, partner: stand });
    }
}

/** `fn` on its first call; the same promise on every later one. */
function once<T>(fn: () => Promise<T>): () => Promise<T> {
    let result: Promise<T> | null = null;
    return () => (result ??= fn());
}
