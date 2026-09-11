import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';

/** Everything the charter beat needs from the hub scene. */
export interface CharterContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Live position of a manned hub station's NPC (null when absent). */
    npcAt(stationKey: string): StagePoint | null;
    /** Hide/show a station's static NPC while a staged twin walks for it. */
    setStationNpcVisible(stationKey: string, visible: boolean): void;
    playSfx(key: string): void;
    restoreCamera(): void;
}

const AMPHAROS = { species: 'Ampharos', dexNo: 181 };
const KANGASKHAN = { species: 'Kangaskhan', dexNo: 115 };

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const CHARTER_DEX_NOS = [AMPHAROS.dexNo, KANGASKHAN.dexNo];

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * Ampharos is the only STAGED actor: he walks to Kangaskhan's doorstep,
 * turns, and walks back. Kangaskhan is in CHARTER_DEX_NOS for her portrait
 * and her name, and is never spawned — declaring her here would load a
 * sprite this scene never puts on screen.
 */
export function charterAnimations(): CutsceneAnimationDecl {
    return [{ species: AMPHAROS.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/** Per-fragment theater budget (cutscene deadline-hardening rule). */
const BEAT_DEADLINE_MS = 8_000;

/**
 * Await a piece of Phaser theater, but never past `ms`. Tweens and walks
 * only advance when the game loop steps — on a wedged or starved loop they
 * never resolve. The deadline is a DOM timer, which fires regardless, so
 * the beat always degrades to its dialog-only form (CDK dialogs are
 * Angular-rendered and don't need the game loop at all).
 */
function bounded<T>(work: Promise<T>, ms = BEAT_DEADLINE_MS): Promise<T | undefined> {
    return Promise.race([
        work,
        new Promise<undefined>(resolve => setTimeout(resolve, ms)),
    ]);
}

/**
 * The `square.charter` beat (doc 19; doc 20 §4 registers): Ampharos
 * finally goes and ASKS. Kangaskhan has had the guild's founding ledger —
 * the Town Charter — the whole time, and has never once been asked for
 * it. "Mm." The ledger comes home, and the Team Log's Charter page opens
 * (the caller marks the beat and opens the dialog).
 *
 * E-tier staging: the guild's static Ampharos is hidden while a staged
 * twin walks to storage and back. Every theater fragment runs under a
 * deadline; if sprites fail or the render loop wedges, the exchange
 * survives as pure dialog.
 */
export async function playCharterScene(ctx: CharterContext): Promise<void> {
    const { stage, director, script } = ctx;
    const master = script.as({ ...AMPHAROS, name: ctx.speciesName(AMPHAROS.species) });
    const keeper = script.as({
        ...KANGASKHAN,
        name: ctx.speciesName(KANGASKHAN.species),
    });

    const guild = ctx.npcAt('guild');
    const storage = ctx.npcAt('storage');

    // ─── Ampharos decides, out loud, at the guild ───
    if (guild) await bounded(director.panTo(guild, 600));
    await ctx.say([master('story.square.charter.1')]);

    // ─── The walk to storage (staged twin; static NPC hidden meanwhile) ───
    let walker: StageActor | null = null;
    if (guild && storage) {
        walker =
            (await bounded(
                stage.spawn(AMPHAROS.species, guild, { facing: 'down', depth: 40 }),
            )) ?? null;
        if (walker) {
            ctx.setStationNpcVisible('guild', false);
            const doorstep = { x: storage.x + 30, y: storage.y + 6 };
            const walk = walker.walkTo(doorstep);
            void bounded(director.panTo(doorstep, 900));
            await bounded(walk, BEAT_DEADLINE_MS + 4000);
            walker.faceToward(storage);
        }
    }

    // ─── The exchange (doc 20 §4.1: warm, absolute, "Mm.") ───
    await ctx.say([master('story.square.charter.2'), keeper('story.square.charter.3')]);
    await ctx.say([
        master('story.square.charter.4'),
        keeper('story.square.charter.5'),
    ]);

    // The ledger changes hands
    if (storage) void director.emote(storage, '!');
    ctx.playSfx('DUN_Money');
    await bounded(director.wait(500));
    await ctx.say([master('story.square.charter.6')]);

    // ─── Home again ───
    if (walker && guild) {
        const walkBack = walker.walkTo(guild);
        void bounded(director.panTo(guild, 900));
        await bounded(walkBack, BEAT_DEADLINE_MS + 4000);
    }
    stage.destroyAll();
    ctx.setStationNpcVisible('guild', true);

    // The dry-witness button: the charter lands in the Team Log
    await ctx.say([script.narrator('story.square.charter.7')]);

    ctx.restoreCamera();
}
