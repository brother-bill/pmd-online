import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';

/** Everything the plot-grant beat needs from the hub scene. */
export interface PlotGrantContext {
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Live position of a manned hub station's NPC (null when absent). */
    npcAt(stationKey: string): StagePoint | null;
    playerSprite: { x: number; y: number };
    playSfx(key: string): void;
    restoreCamera(): void;
}

/** The banker himself (doc 08 bank station). */
const PERSIAN = { species: 'Persian', dexNo: 53 };

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const PLOT_GRANT_DEX_NOS = [PERSIAN.dexNo];

/** Per-beat theater budget — same posture as awakening-cutscene. */
const BEAT_DEADLINE_MS = 8_000;

/**
 * Await a piece of Phaser theater, but never past `ms`. Tweens/delayedCalls
 * only advance when the game loop steps; the deadline is a DOM timer that
 * fires regardless, so a wedged render loop degrades the staging while the
 * Angular-rendered dialog carries the scene (awakening-cutscene precedent).
 */
function bounded<T>(work: Promise<T>, ms = BEAT_DEADLINE_MS): Promise<T | undefined> {
    return Promise.race([
        work,
        new Promise<undefined>(resolve => setTimeout(resolve, ms)),
    ]);
}

/**
 * Doc 22 §2 `square.plot` — Persian grants the west-road plot. The guild
 * bunks are full, the bank holds a deed to ground nobody remembers, and a
 * tent comes free because charging for canvas would embarrass the bank.
 * Pure walk-up theater at the bank counter: pan, one exchange, pan back —
 * no staged actors, so there is no sprite load to fail. The caller marks
 * the beat and stamps home tier 0.
 */
export async function playPlotGrant(ctx: PlotGrantContext): Promise<void> {
    const { director, script } = ctx;
    const persian = script.as({
        ...PERSIAN,
        name: ctx.speciesName(PERSIAN.species),
    });

    const bank = ctx.npcAt('bank') ?? { x: 653, y: 259 };
    await bounded(director.panTo(bank, 600));
    await bounded(director.emote(bank, '!'));

    await ctx.say([
        persian('story.home.persian.tier0.1'),
        persian('story.home.persian.tier0.2'),
        script.partner('story.home.persian.tier0.3', 'Worried'),
        persian('story.home.persian.tier0.4'),
        persian('story.home.persian.tier0.5'),
        script.partner('story.home.persian.tier0.6', 'Happy'),
    ]);

    // The deed changes hands
    ctx.playSfx('DUN_Money');
    await ctx.say([persian('story.home.persian.tier0.7')]);

    await bounded(director.emote(ctx.playerSprite, '…'));
    ctx.restoreCamera();
}
