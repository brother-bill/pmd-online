import type { ProgressService } from '../../../core/services/progress/progress.service';
import type { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type { MusicService } from '../../../core/services/music/music.service';
import type { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import type { AmbienceService } from '../../../core/services/ambience/ambience.service';
import type {
    StoryLine,
    StoryTextResult,
} from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { GridPosition } from '../lib/turn-system';
import type {
    StoryScript,
    StoryScriptCast,
    StorySpeakerInfo,
} from '../../story/lib/story-script';
import { BOSS_CUTSCENE_BGM, bossOutroTrack } from '../../../shared/config/music-registry';
import type { CutsceneActor, CutsceneBody } from './floor-staging';
import type { KeeperCreditsDirection, KeeperSceneSpec } from './keeper-scene';
import { playRevealBeat, TEMPLATE_REVEAL_CUE } from './boss-reveal';
import { GUARDIAN_NOTE_SLOTS, guardianLineKey } from '../config/guardian-voices.config';
import { bossStoryRewardMoney, GUARDIAN_CHEST_EMPTY_KEY, GUARDIAN_CHEST_KEPT_KEY } from '../lib/boss-story-reward';
import type { BoundGuardianVoice, GuardianTemplateSlot } from '../config/guardian-voices.config';

/** The staged bodies' contract lives with the one staging executor (`floor-staging.ts`); re-exported for every importer here. */
export type { CutsceneActor, CutsceneBody };

export interface BossPartyChoice {
    step: string;
    promptKey: string;
    optionKeys: string[];
    /** An option key or seeded, as in PartyVoteService. */
    tieBreak: string;
    speaker?: StorySpeakerInfo;
    /** Ask it on the Vow page (`StoryChoice.vow`), the Partner watching; the verdict is recorded as any choice's. */
    vow?: true;
}

export interface BossPassOptions {
    gift?: { itemId: string; qty: number };
}

export interface BossEncounterState {
    dungeonId: string;
    firstVisit: boolean;
    step: string | null;
    openChoice: boolean;
    promptKey: string | null;
    outcome: 'fight' | 'pass' | null;
}

/** Everything the boss cutscene needs from the dungeon scene. */
export interface BossCutsceneContext {
    director: CutsceneDirector;
    music: MusicService;
    sfx: BattleSfxService;
    player: DungeonPlayer;
    /** The hero's dex number, for their speaking portrait. */
    playerDexNo: number;
    /** The guardian of this dungeon (registry BossDef). */
    boss: { species: string; dexNo: number };
    /** Registry id of the dungeon — story beats key off it (doc 15). */
    dungeonId: string;
    /** The run-start any-member first-clear rule, excluding raids and the pit. */
    firstVisit: boolean;
    partyChoice(choice: BossPartyChoice): Promise<string>;
    /** Stage a cameo without adding a combat entity. */
    spawn(species: string, pos: GridPosition): Promise<CutsceneActor | null>;
    passWithoutFight(options?: BossPassOptions): Promise<void>;
    /** Keyed line pipeline (doc 14 §3); falls back to the leader-as-cast. */
    script: StoryScript;
    /** Show dialogue boxes; resolves the choices made (doc 14 §4). */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Spawn the lone (non-combat) boss at a grid tile, facing down. */
    spawnLoneBoss(pos: GridPosition): Promise<CutsceneActor | null>;
    /** The guardian has just come into view (a trial of the Pit shouts here). Nobody waits for it. */
    bossRevealed?(lone: CutsceneActor | null): void;
    /** Place the golden treasure chest sprite at a grid tile. */
    placeGoldenChest(pos: GridPosition): Promise<{ destroy(): void } | null>;
    /**
     * The boss's story reward into the run money, if this save is still
     * owed it (`boss-story-reward.ts`); a no-op otherwise. Through
     * `payStoryReward`, which also picks the line to say.
     */
    awardMoney(amount: number): void;
    /**
     * The run's dungeon level (`DungeonRunService.dl()`): what the boss's
     * story reward is sized by (`storyRewardMoney`).
     */
    dungeonLevel: number;
    /**
     * Whether this save is still owed the boss's story reward: the first
     * clear is, every later clear is not (owner 2026-12-06). Absent (a
     * stand-in context) reads as owed; `awardMoney` is the gate either way.
     */
    storyRewardOwed?(): boolean;
    /** Walk the party allies to flank a target tile (fire-and-forget ok). */
    walkAlliesTo(center: GridPosition): Promise<void>;
    /** Grid geometry of the boss arena. */
    walkInTarget: GridPosition;
    bossTile: GridPosition;
}

/** The Poké this boss's story reward is worth on this run (`bossStoryRewardMoney`). */
export function storyRewardMoney(ctx: Pick<BossCutsceneContext, 'dungeonLevel'>, share = 1): number {
    return bossStoryRewardMoney(ctx.dungeonLevel, share);
}

/**
 * The params a reward line reads: `{{money}}`, the sum written the way the
 * active language writes numbers (`<html lang>` follows the pack).
 */
export function storyMoneyParams(amount: number): { money: string } {
    const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
    return { money: amount.toLocaleString(lang || 'en') };
}

/**
 * Pay a boss's story reward if this save is still owed it, and say which:
 * the reward line's params (`{{money}}`) when it paid, null when it did not.
 * A scene says its reward line with those params, and
 * `BOSS_REWARD_GIVEN_KEY` on null, one line for one line. The sum is
 * `storyRewardMoney` (`share` of it).
 */
export function payStoryReward(
    ctx: Pick<BossCutsceneContext, 'awardMoney' | 'storyRewardOwed' | 'dungeonLevel'>,
    share = 1,
): { money: string } | null {
    if (ctx.storyRewardOwed && !ctx.storyRewardOwed()) return null;
    const amount = storyRewardMoney(ctx, share);
    ctx.awardMoney(amount);
    return storyMoneyParams(amount);
}

/**
 * What every boss encounter (boss-encounters.config.ts) is handed: the
 * template's context plus the stage a bespoke scene may reach for — the raw
 * scene and the arena tint (Lugia's gray sea, doc 15 A1-9).
 */
/** The results' own heading for a story clear (i18n keys). */
export interface ResultsHeading {
    headingKey: string;
    subheadingKey?: string;
}

export interface BossEncounterContext extends BossCutsceneContext {
    scene: Phaser.Scene;
    /** Terrain/questions share the starter's seed; votes share the separate run identity. */
    runSeed?: number;
    runId?: string;
    progress?: Pick<ProgressService, 'whenLoaded' | 'isCleared'>;
    setEncounterStep?: (step: string) => void;
    /**
     * What the run's results say over this clear instead of "Dungeon
     * cleared!" (`KeeperSceneSpec.results`: the farewell's). Read by the
     * dungeon scene when it opens the results; forgotten at the next run.
     */
    setResultsHeading?: (results: ResultsHeading) => void;
    /** False after shutdown or a different visit reuses the scene instance. */
    isActive?: () => boolean;
    /** Hold/release the gray-sea treatment across intro → fight → outro. */
    setGraypatch(on: boolean): void;
    /** Lerp the desaturation out over ms — the heal beat. */
    healGraypatch(ms: number): Promise<void>;
    /** Reduce motion (the in-game setting); absent, the shared preference is read. */
    reducedMotion?: () => boolean;
    /**
     * The Partner's body on this floor, for a Keeper scene's directions:
     * the run's first ally, walked with the entity grid kept in step. Null
     * when there is none (a co-op run is leader-only).
     */
    partnerBody?: () => CutsceneBody | null;
    /**
     * A story guest's body on this floor (`story-guests.ts`, by the join
     * flag it sets): the live ally that walked in with the team, for a
     * Keeper scene's `guest` cast member. Null when it is not with the team.
     */
    guestBody?: (flag: string) => CutsceneBody | null;
    /** Hand the camera back to the scene's framing after a script's own pan (`{ pan }`). */
    reframe?: () => void;
    /**
     * Where the camera should aim to look at a world point: the point held
     * on the arena's map at the camera's zoom (`BossSceneCamera.clampTarget`),
     * so a script's `{ pan }` never shows past the floor. Absent: the point.
     */
    cameraTarget?: (point: { x: number; y: number }) => { x: number; y: number };
    /**
     * Declare a Keeper scene's animations before its first spawn
     * (`keeperSceneAnimations`): the staged bodies' sets on the cutscene
     * stage, the hero's and the Partner's one-shots on their own sprites.
     * Starts the loads and waits for none; never throws.
     */
    declareKeeperAnimations?: (spec: KeeperSceneSpec) => void;
    /**
     * The place's ambient bed (`AmbienceService`), for a Keeper scene's
     * `ambience`: claimed for the talk and let go after it. Absent (a
     * stand-in context): no bed.
     */
    placeSound?: Pick<AmbienceService, 'play' | 'stop'>;
    /**
     * Players who played today (else playing now), for the sky of wells'
     * online pulses (a Keeper `{ sky }`, doc 70 §9, `sky-of-wells.ts`): read
     * each frame while the sky is up. Null when it is not known (offline, api-time could not count,
     * a build with no server). Absent (a stand-in context): the authored sky.
     */
    skyPulses?(): number | null;
    /**
     * Roll the credits (a Keeper `{ credits }`, doc 71 A4-6a): read this
     * client's save, open the roll, and resolve when the player closes it.
     * Absent (a stand-in context): the runner says the lines between its
     * blocks as boxes.
     */
    rollCredits?: (credits: KeeperCreditsDirection['credits']) => Promise<void>;
    /**
     * The skip for a key scene this save witnessed early (doc 68 §3.8):
     * present only when the scene's beat is due on this save, witnessed and
     * not played, and the run is solo. A Keeper scene asks watch-or-skip
     * before it starts (`offerWitnessedSkip`) and keeps the answer here, so
     * the outro (a second context, built after the fight) reads the same
     * one. The boss floor holds it for the visit. Absent: no offer, the
     * scene plays in full (every party, every scene not witnessed).
     */
    witnessedSkip?: WitnessedSceneSkip;
    /**
     * A Hiding floor (doc 71 §15 item 7) played its peeks on the live floor
     * before this intro, so the intro does not say them again
     * (`KeeperSceneSpec.peeks`). Absent: the intro says them first.
     */
    peeksPlayed?: boolean;
}

/** A witnessed scene's skip, for one boss-floor visit (`BossEncounterContext.witnessedSkip`). */
export interface WitnessedSceneSkip {
    /** The player's answer: true to skip the lines, false to watch; null until asked. */
    skipped: boolean | null;
}

/**
 * Who a dungeon cutscene casts: the party in THIS run (`StoryCast.current`
 * — leader as the hero, slot 1 as the Partner), never the recorded quiz
 * pair, so the portrait that speaks is the body `playerDexNo` walks in. The
 * names are the story's own, whoever leads (`story-names.ts`).
 * Pre-cast saves (no recorded Partner) degrade to the leader standing in
 * for both slots — boss templates only read the hero (doc 13 §13 rule 4).
 */
export function bossCutsceneCast(
    cast: { current: StoryScriptCast } | null,
    leader: StorySpeakerInfo,
): StoryScriptCast {
    return cast?.current ?? { hero: leader, partner: leader };
}

/** The Act-1 ripple choice recorded in the Tiny Woods outro (doc 13 §8). */
export const BIDOOF_SAVINGS_CHOICE_ID = 'bidoof-savings';

const ELLIPSIS = '..............................';

/** What the template is handed: the dots per box, and the boss's own voice. */
export interface GuardianTemplateOptions {
    /** Boxes of dots each way (3, the full joke; 1, the short one). */
    dots?: number;
    /**
     * A boss that says some lines its own way (`guardian-voices.config.ts`).
     * Every line it does not list is the template's.
     */
    voice?: BoundGuardianVoice | null;
}

/** A voice's plot notes, in order; none for the plain template. */
function noteKeys(voice: BoundGuardianVoice | null | undefined): string[] {
    return GUARDIAN_NOTE_SLOTS.map(slot => guardianLineKey(slot, voice)).filter((key): key is string => key !== null);
}

/**
 * The shared boss-floor cinematic (doc 03 §1, full variant): every dungeon
 * guardian runs the same confrontation with its own portrait/sprite —
 * only the swarm size differs (registry `boss.count`; legendaries are 1).
 *
 * Template lines are keyed under `story.guardian.*` — they belong to every
 * guardian, so they do NOT live in an act namespace (doc 13 §13 rule 4:
 * boss templates stay party-agnostic). A boss with a voice (`opts.voice`,
 * guardian-voices.config.ts) says some of them its own way, under
 * `story.guardian.voice.<dungeonId>.*`, and the rest as written, plus up to
 * two plot notes before the chest. Story bosses do NOT splice into this
 * template — they replace it wholesale (mewtwo-cutscene.ts,
 * lugia-cutscene.ts), so a solemn beat is never followed by the comedy
 * skeleton. Which scene a boss floor plays — this one, or a bespoke first
 * encounter — is boss-encounters.config.ts's table.
 *
 * Intro resolves while the screen is still WHITE with the fight music
 * running — the caller swaps the lone guardian for the real spawn(s) and
 * fades back in.
 */
export async function playBossIntro(
    ctx: BossCutsceneContext,
    opts: GuardianTemplateOptions = {},
): Promise<void> {
    const dots = opts.dots ?? 3;
    const { director, music, sfx, player, script } = ctx;
    const boss = script.as({ ...ctx.boss, name: ctx.boss.species });
    const bossName = { species: ctx.boss.species };
    const line = (slot: GuardianTemplateSlot): string => guardianLineKey(slot, opts.voice);

    player.turnLocked = true;
    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });

    // The team walks into the empty boss room and stops in the middle
    await Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]);
    await director.wait(250);

    // One white flash — the music dies as it hits
    void music.stop(600);
    await director.flashWhite(1);

    // "!" — the hero senses something: look left, then right
    await director.exclaim(player.sprite);
    player.face('left');
    await director.wait(420);
    player.face('right');
    await director.wait(420);
    player.face('up');

    // Whiteout… and the guardian is there (transition stinger leads the fade)
    void sfx.play('EVT_CH01_Transition');
    await director.fadeToWhite(500);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    await director.wait(1000);
    await director.fadeFromWhite(500);
    // The reveal beat (`boss-reveal.ts`): the "!" over the guardian itself.
    await playRevealBeat(ctx, lone, TEMPLATE_REVEAL_CUE);
    ctx.bossRevealed?.(lone);

    await ctx.say([
        boss(line('intro.1'), undefined, bossName),
        boss(line('intro.2'), undefined, bossName),
        script.hero(line('intro.3'), undefined, bossName),
        script.hero(line('intro.4'), undefined, bossName),
        ...Array.from({ length: dots }, () => ({
            text: ELLIPSIS,
            speaker: { dexNo: ctx.boss.dexNo, name: ctx.boss.species },
        })),
    ]);

    // The guardian snaps — battle music in
    music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
    await ctx.say([
        boss(line('snap.1'), 'Angry', bossName),
        script.hero(line('snap.2'), undefined, bossName),
        script.hero(line('snap.3'), undefined, bossName),
    ]);

    await ctx.say([
        boss(line('snap.4'), 'Angry', bossName),
        boss(line('snap.5'), 'Angry', bossName),
    ]);
    void sfx.play('EVT_Roar');
    await ctx.say([boss(line('snap.6'), 'Angry', bossName)]);

    await director.flashWhite(1);
    await ctx.say([boss(line('snap.7'), 'Angry', bossName)]);

    // Boss transition: stripes cover the screen, then whiteout
    await director.stripeWipe(650);
    await director.fadeToWhite(450);
    director.clearStripes();
    lone?.destroy();
    // Caller: spawn the real boss(es), then fadeFromWhite()
}

/**
 * Post-battle outro: the beaten guardian comes around, joins the winning
 * side of history, and hands over its life savings. Runs inside the
 * engine's onAnnihilationVictory hook (engine already stopped); the clear
 * commits after this resolves.
 *
 * Bidoof's first battle (A1-2) passes `savingsChoice`: the life-savings
 * beat then carries the act's first ripple choice — take it or refuse it
 * (doc 13 §8 `bidoof-savings`). Returns the choices made so the scene can
 * record them. Its revisit passes `savingsAnswer`, the answer the save
 * holds, so the empty chest does not claim savings the player refused.
 */
export async function playBossOutro(
    ctx: BossCutsceneContext,
    opts: GuardianTemplateOptions & { savingsChoice?: string; savingsAnswer?: string | null } = {},
): Promise<StoryTextResult> {
    const dots = opts.dots ?? 3;
    const { director, music, sfx, player, script } = ctx;
    const boss = script.as({ ...ctx.boss, name: ctx.boss.species });
    const bossName = { species: ctx.boss.species };
    const line = (slot: GuardianTemplateSlot): string => guardianLineKey(slot, opts.voice);

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 400 });
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);

    await ctx.say([
        script.hero(line('outro.1'), 'Angry', bossName),
        ...Array.from({ length: dots }, () => ({
            text: ELLIPSIS,
            speaker: { dexNo: ctx.boss.dexNo, name: ctx.boss.species, emotion: 'Angry' },
        })),
    ]);

    // Bidoof's reconciliation, and the plain template's; a voiced guardian
    // makes up to its own track (`BOSS_OUTRO_BGM`).
    const reconciled = (opts.voice ? bossOutroTrack(opts.voice.dungeonId) : null) ?? BOSS_CUTSCENE_BGM.heartwarming;
    music.play(reconciled, { fadeInMs: 300, crossfadeMs: 300 });
    const preSavings = await ctx.say([
        boss(line('outro.2'), 'Happy', bossName),
        script.hero(line('outro.3'), undefined, bossName),
        boss(line('outro.4'), 'Cheerful', bossName),
        // A voiced boss's plot notes, before it turns into the chest.
        ...noteKeys(opts.voice).map(key => boss(key, 'Normal', bossName)),
    ]);

    // A1-2 ripple (doc 13 §8): take the life savings, or refuse them.
    // Every other guardian, and Bidoof on a revisit, keeps the classic
    // take-it flow.
    const choiceId = opts.savingsChoice;
    let picks: StoryTextResult = preSavings;
    let take = true;
    if (choiceId) {
        // The offer names the sum the chest would pay (`storyRewardMoney`).
        const offer = script.with(storyMoneyParams(storyRewardMoney(ctx)));
        picks = await ctx.say([
            offer.choice(choiceId, 'story.act1.bidoof.savings', ['take', 'refuse']),
        ]);
        take = picks[choiceId] !== 'refuse';
    }

    if (take) {
        // The guardian turns into a golden chest — sfx only, no flash: the
        // heartwarming beat shouldn't strobe (and the swap reads fine bare)
        void sfx.play('DUN_Transform');
        lone?.destroy();
        const chest = await ctx.placeGoldenChest(ctx.bossTile);

        // Walk up and claim it. The savings are paid on the first clear
        // only (owner 2026-12-06): on a later one the box is empty, said in
        // the same one line so a party's dialogue stays in step.
        await player.cinematicWalkTo(ctx.bossTile.x, ctx.bossTile.y + 1, 72);
        await director.wait(300);
        const paid = payStoryReward(ctx);
        if (paid) void sfx.play('DUN_Money');
        chest?.destroy();

        await ctx.say([
            { text: script.t(line('chest.1'), bossName) },
            paid
                ? { text: `[item]${script.t(line('chest.2'), bossName)}[/item] ${script.t(line('chest.3'), { ...bossName, ...paid })}` }
                : { text: script.t(opts.savingsAnswer === 'refuse' ? GUARDIAN_CHEST_KEPT_KEY : GUARDIAN_CHEST_EMPTY_KEY, bossName) },
            script.hero(choiceId ? 'story.act1.bidoof.outro.take.1' : line('chest.4'), undefined, bossName),
        ]);
    } else {
        // Refused: Bidoof INVESTS it. Payoffs start at dungeon 3+ boards
        // (doc 13 §8) — nothing else is authored here, the flag is the work.
        if (lone) await director.emote(lone.sprite, '…');
        await ctx.say([
            boss('story.act1.bidoof.outro.refuse.1', 'Happy'),
            boss('story.act1.bidoof.outro.refuse.2', 'Cheerful'),
        ]);
        void sfx.play('EVT_CH01_Transition');
        await director.flashWhite(1);
        lone?.destroy();
    }

    await music.stop(1200);
    return picks;
}
