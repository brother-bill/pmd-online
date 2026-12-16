import { Injectable, InjectionToken, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { ScenePack } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { StoryStateService } from './story-state.service';
import { StorySayService } from './story-say.service';
import { migrateStoryRecord } from '../lib/story-record';
import { storyCampaigns } from '../lib/campaign-registry';
import { StoryScript } from '../lib/story-script';
import { hasSeenBeat, ledgerReplayLines, sceneLedgerActs, sceneLedgerGroups } from '../lib/scene-ledger';
import type { LedgerMemory, LedgerSpeaker, SceneLedgerAct, SceneLedgerGroup, SceneLedgerScripts } from '../lib/scene-ledger';
// Side-effecting import: registers the campaigns that ship with the game.
import '../lib/campaigns';

/**
 * Where the ledger's scripts come from (R86). The screenplay sits in
 * `town` (`story-script-catalog.ts`), which `story` may not import, so
 * `town` fills this with `provideSceneLedgerScripts()`, a lazy chunk.
 * The default is a ledger with nothing in it: safe, and what a spec or a
 * build without `town` gets.
 */
export const SCENE_LEDGER_SCRIPTS = new InjectionToken<() => Promise<SceneLedgerScripts>>('SCENE_LEDGER_SCRIPTS', {
    providedIn: 'root',
    factory: () => () => Promise.resolve(new Map()),
});

/** A scene's lines in the game language (`SceneLedgerService.lineReader`). */
export interface SceneLineReader {
    /** The line's words, its holes filled for this save, marks kept. */
    text(key: string): string;
    /** Who says it; null for narration. */
    speaker(who: LedgerSpeaker): string | null;
}

/** The hero's and the Partner's names on a save with no team yet (never reached from the hub, but never blank). */
export const SCENE_LINE_FALLBACK_NAMES = {
    hero: 'story.ledger.lines.who.hero',
    partner: 'story.ledger.lines.who.partner',
} as const;

/** Why a replay cannot stage its scene right now, so it is read in the story box instead. */
export type SceneStageBlock =
    /** No stage in this build (a spec, a build without `town`). */
    | 'unavailable'
    /** In a party or in Zosma: the stage would walk this player away from the others. */
    | 'company'
    /** On a dungeon floor: a replay stages from town and comes back there. */
    | 'dungeon'
    /** A replay, the story browser's slot or a map preview is already up, or no walker stands yet. */
    | 'busy';

/** How a staged replay ended. The real save is back and the player where they were, every time. */
export type SceneStageOutcome =
    /** The scene played to its end. */
    | 'replayed'
    /** The player left it (Leave replay). */
    | 'left'
    /** The scene has no place on the story line to stage it from. */
    | 'no-stage'
    /** The real save could not be parked (storage full or blocked): nothing was staged. */
    | 'backup'
    /** The scene's map, floor or arena did not come up in time, or the scene never began there. */
    | 'travel'
    /** Something threw on the way; reported. */
    | 'failed';

/**
 * The stage a ledger replay plays on (owner playtest 2026-11-29: a replay
 * should "replay the entire cutscene the same way the dev scene editor panel
 * does it"). `town` provides it (`SceneLedgerStageService`, the story
 * browser's write and travel on a throwaway save); `story` may not import
 * `town`, hence the token.
 */
export interface SceneLedgerStage {
    /** Why no replay can stage right now, or null. */
    blocker(): SceneStageBlock | null;
    /** Can this beat be staged at all (it has a place on the story line)? */
    canStage(beatId: string): boolean;
    /** Stage `beatId`'s scene and play it; resolves once the real save is back and the player where they were. */
    replay(beatId: string, titleKey: string): Promise<SceneStageOutcome>;
}

/** No stage: every replay is read in the story box. */
export const NO_SCENE_STAGE: SceneLedgerStage = {
    blocker: () => 'unavailable',
    canStage: () => false,
    replay: () => Promise.resolve('no-stage'),
};

export const SCENE_LEDGER_STAGE = new InjectionToken<SceneLedgerStage>('SCENE_LEDGER_STAGE', {
    providedIn: 'root',
    factory: () => NO_SCENE_STAGE,
});

/** One of the player's own stories, as the ledger's "Your stories" tab lists it (doc 90 §3). */
export interface PlayerStoryShelfEntry {
    /** The pack's id, kept across every edit: what Play and Edit name. */
    readonly id: string;
    /** The pack's title: one of our keys, or the player's own words (doc 90 §1.3). */
    readonly title: ScenePack['title'];
    /** Its scenes, every act's together. */
    readonly scenes: number;
    /** When this device last saved it (`Date.now()`). */
    readonly savedAt: number;
    /** It stands a scene on a map, so it plays only alone and is never shown to a party (doc 90 §9). */
    readonly solo: boolean;
}

/** The player's stories on this device, newest first, and how many could not be read. */
export interface PlayerStoryShelfListing {
    readonly entries: readonly PlayerStoryShelfEntry[];
    /** Stored packs that were skipped (damaged, or from a newer build); kept, never shown as a row. */
    readonly unreadable: number;
}

/** How playing one of the player's stories ended. */
export type PlayerStoryPlayOutcome =
    /** It played to its end, or the player left it. */
    | 'played'
    /** No pack by that id on this device (deleted in another tab, say). */
    | 'missing'
    /** It is stored but cannot be read or does not pass the game's checks. */
    | 'unreadable'
    /** It stands a scene on a map, which plays only alone (doc 90 §9), and other players are here. */
    | 'solo'
    /** Shown to the party (doc 90 §9): nobody in it chose to watch, so nothing played. */
    | 'nobody'
    /** Shown to the party: nobody else is in it now. */
    | 'alone'
    /** Nothing can play a pack in this build, or right now. */
    | 'unavailable';

/**
 * A template the shelf offers this save (doc 90 §5): a pack the game ships,
 * opened as a copy of the player's own. One from the story is listed only
 * once the save has seen its scene.
 */
export interface PlayerStoryTemplateEntry {
    /** Stable across builds: what `fromTemplate` names. */
    readonly id: string;
    /** Its title, one of our keys. */
    readonly title: ScenePack['title'];
    /** What it shows a player how to do, one of our keys. */
    readonly about: string;
    /** One of "Lines from the story" (a scene's words unstaged), listed apart from the rest. */
    readonly lines: boolean;
}

/** How starting from a template went: the editor opened on a copy (and has closed), or this save is not offered that template. */
export type PlayerStoryTemplateOutcome = 'opened' | 'missing';

/** How importing a story file went (doc 90 §7): kept, by its title; or nothing kept (the player closed the importer). */
export type PlayerStoryImportOutcome = { readonly imported: ScenePack['title'] } | null;

/**
 * What the scene ledger's second tab, "Your stories" (doc 90 §3, Q9),
 * reads: the player's own scene packs, and Play and Edit. They live in
 * `features/player-stories/`, which comes after `story` and so cannot be
 * imported here; that feature fills this with `providePlayerStoryShelf()`.
 * The default is an empty shelf on a device that keeps none, as
 * `SCENE_LEDGER_SCRIPTS` defaults to an empty ledger: safe, and what a spec
 * or a build without the feature gets.
 *
 * Whatever is behind it never writes the real save (doc 90 §2).
 */
export interface PlayerStoryShelf {
    /** Whether this device can keep stories at all (no IndexedDB: no). */
    available(): boolean;
    list(): Promise<PlayerStoryShelfListing>;
    /** Play the pack `id` from its start. Resolves when it is over. */
    play(id: string): Promise<PlayerStoryPlayOutcome>;
    /**
     * Show the pack `id` to the party (doc 90 §9): each member is asked
     * whether to watch, and it plays here and for each who said Watch.
     * Resolves when it is over.
     */
    show(id: string): Promise<PlayerStoryPlayOutcome>;
    /** Open the scene editor on the pack `id`, or on a new one with null. Resolves when the editor closes. */
    edit(id: string | null): Promise<void>;
    /** The templates this save is offered, hand-written ones first, then the story's in story order (doc 90 §5). */
    templates(): Promise<readonly PlayerStoryTemplateEntry[]>;
    /** Open the scene editor on a new story copied from the template `id`. Resolves when the editor closes. */
    fromTemplate(id: string): Promise<PlayerStoryTemplateOutcome>;
    /** Open the importer for a story file or a pasted story. Resolves when it closes. */
    importStory(): Promise<PlayerStoryImportOutcome>;
}

/** No stories: nothing kept, nothing to play, nothing to open. */
export const NO_PLAYER_STORY_SHELF: PlayerStoryShelf = {
    available: () => false,
    list: () => Promise.resolve({ entries: [], unreadable: 0 }),
    play: () => Promise.resolve('unavailable'),
    show: () => Promise.resolve('unavailable'),
    edit: () => Promise.resolve(),
    templates: () => Promise.resolve([]),
    fromTemplate: () => Promise.resolve('missing'),
    importStory: () => Promise.resolve(null),
};

export const PLAYER_STORY_SHELF = new InjectionToken<PlayerStoryShelf>('PLAYER_STORY_SHELF', {
    providedIn: 'root',
    factory: () => NO_PLAYER_STORY_SHELF,
});

/** What one replay did: staged in the world, or read in the story box (and why). */
export type LedgerReplayResult =
    | { mode: 'stage'; outcome: SceneStageOutcome }
    | { mode: 'lines'; played: boolean; block: SceneStageBlock | null };

/**
 * The scene ledger's reads and its replay (R86; the pure half is
 * `lib/scene-ledger.ts`).
 *
 * **A replay stages the scene** where the stage can (`SCENE_LEDGER_STAGE`):
 * its map or arena, its actors, camera, effects, weather and music, played by
 * the real scene code on a throwaway save the stage parks the real one for
 * and puts back whole. Where it cannot (a party, a dungeon floor, a beat with
 * no place on the line), the lines are read in the story box, as below.
 *
 * **The lines-only replay is read-only by construction.** Every call here READS the save, once, and
 * the replay goes to the story box through a session of its own: no
 * `markBeat`, `markWitnessed`, `setChoice`, `setStoryFlag`, `played`, grant
 * or cast backfill (`peekCast`, not `cast`). A choice is shown as a line,
 * never asked, so the box has nothing to record either. That is also what
 * makes it party-safe: nothing here crosses the party room, and a guest's
 * replay is a dialog on their own screen.
 */
@Injectable({ providedIn: 'root' })
export class SceneLedgerService {
    private readonly scripts = inject(SCENE_LEDGER_SCRIPTS);
    private readonly stage = inject(SCENE_LEDGER_STAGE);
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly storyState = inject(StoryStateService);
    private readonly storySay = inject(StorySayService);
    private readonly trans = inject(TranslationService);

    /** The ledger's rows: the scenes this save has seen, by campaign, in story order. */
    async groups(): Promise<SceneLedgerGroup[]> {
        const [scripts, memory] = await Promise.all([this.scripts(), this.memory()]);
        return sceneLedgerGroups(storyCampaigns(), scripts, memory);
    }

    /**
     * The whole list by act and chapter, locked scenes included (without
     * their titles). Unreleased campaigns are left out unless this save has
     * seen something of one (the story browser's slot can play them).
     */
    async acts(): Promise<SceneLedgerAct[]> {
        const [scripts, memory] = await Promise.all([this.scripts(), this.memory()]);
        const campaigns = storyCampaigns().filter(
            campaign => campaign.released !== false || campaign.beats.some(beat => hasSeenBeat(beat.id, memory)),
        );
        return sceneLedgerActs(campaigns, scripts, memory);
    }

    /**
     * Replay one scene this save has seen: staged when the stage can, read in
     * the story box otherwise. Nothing is shown for a scene this save has not
     * seen. A staged replay closes every dialog first (the caller reopens
     * the ledger after it).
     */
    async replay(beatId: string, titleKey: string): Promise<LedgerReplayResult> {
        const block = this.stage.blocker();
        if (block === null && this.stage.canStage(beatId) && hasSeenBeat(beatId, await this.memory())) {
            return { mode: 'stage', outcome: await this.stage.replay(beatId, titleKey) };
        }
        return { mode: 'lines', played: await this.replayLines(beatId), block };
    }

    /** Why a replay would be read rather than staged right now, or null when it stages. */
    stageBlock(): SceneStageBlock | null {
        return this.stage.blocker();
    }

    /**
     * Replay one scene in the story box; resolves when the player has read
     * it to the end (or closed it). False, and nothing shown, for a scene
     * this save has not seen or that has no script.
     */
    async replayLines(beatId: string): Promise<boolean> {
        const [scripts, memory, cast, params] = await Promise.all([
            this.scripts(),
            this.memory(),
            this.storyState.peekCast(),
            this.storyState.storyParams(),
        ]);
        const entries = scripts.get(beatId);
        if (!entries?.length || !hasSeenBeat(beatId, memory) || !cast) return false;
        const lines = ledgerReplayLines(entries, {
            script: new StoryScript(this.trans, cast.current, params),
            memory,
            speciesName: species => this.storyState.speciesName(species),
        });
        if (!lines.length) return false;
        const session = this.storySay.createSession();
        try {
            await session.say(lines);
        } finally {
            session.retire();
        }
        return true;
    }

    /**
     * How a scene's lines read in the game language for this save, for the
     * Lines list (#6273): the words with `{{player}}`, `{{partner}}` and
     * `{{nib}}` filled in as the story box fills them, and who says each.
     * Always the BASE key's words, never the Partner's species variant: the
     * base key is the line a suggestion names. Reads the save, never writes.
     */
    async lineReader(): Promise<SceneLineReader> {
        const [cast, params] = await Promise.all([this.storyState.peekCast(), this.storyState.storyParams()]);
        const t = (key: string): string => {
            const value: unknown = this.trans.instant(key, params);
            return typeof value === 'string' ? value : key;
        };
        const script = cast ? new StoryScript(this.trans, cast.current, params) : null;
        return {
            text: key => (script ? script.t(key) : t(key)),
            speaker: who => {
                if (who === 'narrator') return null;
                if (who === 'hero') return cast?.current.hero.name ?? t(SCENE_LINE_FALLBACK_NAMES.hero);
                if (who === 'partner') return cast?.current.partner.name ?? t(SCENE_LINE_FALLBACK_NAMES.partner);
                if ('voice' in who) return t(who.voice);
                // A chorus (StoryLine.chorus) is named as the story box names it.
                if ('chorus' in who) return t('story.box.chorus');
                return who.name ?? this.storyState.speciesName(who.species);
            },
        };
    }

    /** What the save remembers, read once from local RxDB (never the network). */
    /**
     * What the save remembers, read once and never written: the ledger's
     * own rows, and the template shelf's spoiler gate (doc 90 §5), which
     * offers a template from the story only once its scene is seen.
     */
    async memory(): Promise<LedgerMemory> {
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        const story = migrateStoryRecord(profile.story);
        const strip = (key: string): string => (key.startsWith('spine.') ? key.slice('spine.'.length) : key);
        const trueKeys = (map: Readonly<Record<string, unknown>> | undefined): Set<string> =>
            new Set(
                Object.entries(map ?? {})
                    .filter(([, value]) => value === true)
                    .map(([key]) => strip(key)),
            );
        const choices: Record<string, string> = {};
        for (const [key, value] of Object.entries(story.choices ?? {})) {
            if (typeof value === 'string') choices[strip(key)] = value;
        }
        return {
            beats: trueKeys(story.beats),
            witnessed: trueKeys(story.witnessed),
            choices,
            flags: trueKeys(profile.storyFlags),
            cleared: new Set(DUNGEON_REGISTRY.filter(dungeon => this.progress.isCleared(dungeon.id)).map(dungeon => dungeon.id)),
        };
    }
}
