import { Injectable, InjectionToken, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { StoryStateService } from './story-state.service';
import { StorySayService } from './story-say.service';
import { migrateStoryRecord } from '../lib/story-record';
import { storyCampaigns } from '../lib/campaign-registry';
import { StoryScript } from '../lib/story-script';
import { hasSeenBeat, ledgerReplayLines, sceneLedgerGroups } from '../lib/scene-ledger';
import type { LedgerMemory, SceneLedgerGroup, SceneLedgerScripts } from '../lib/scene-ledger';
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

/**
 * The scene ledger's reads and its replay (R86; the pure half is
 * `lib/scene-ledger.ts`).
 *
 * **Read-only by construction.** Every call here READS the save, once, and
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
     * Replay one scene in the story box; resolves when the player has read
     * it to the end (or closed it). False, and nothing shown, for a scene
     * this save has not seen or that has no script.
     */
    async replay(beatId: string): Promise<boolean> {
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

    /** What the save remembers, read once from local RxDB (never the network). */
    private async memory(): Promise<LedgerMemory> {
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
