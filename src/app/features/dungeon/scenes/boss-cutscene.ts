import type { ProgressService } from '../../../core/services/progress/progress.service';
import type { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import type { MusicService } from '../../../core/services/music/music.service';
import type { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import type {
    StoryLine,
    StoryTextResult,
} from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { GridPosition } from '../lib/turn-system';
import type { Direction8 } from '../../../shared/types/grid';
import type {
    StoryScript,
    StoryScriptCast,
    StorySpeakerInfo,
} from '../../story/lib/story-script';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';
import type { OneShotDriver } from '../../../shared/lib/cutscene-stage/one-shot';
import type { KeeperSceneSpec } from './keeper-scene';

/** A cutscene-only NPC sprite (no turn-system entity behind it). */
export interface CutsceneActor {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    /**
     * Animation driver, when the actor needs to walk/face during staging.
     * The one-shot half (`OneShotDriver`) is what a Keeper scene's `{ anim }`
     * plays through; a stand-in without it only walks and stands.
     */
    driver?: OneShotDriver & {
        playWalk(direction: Direction8): void;
        setIdle(direction: Direction8): void;
        preloadAnimations?(names: readonly string[]): Promise<void>;
    };
    destroy(): void;
}

/**
 * A body a Keeper scene's staging directions move (`keeper-scene.ts`,
 * `KeeperStagingDirection`): the Keeper, a cast member, the hero or the
 * Partner, each behind the same five verbs. Presentation only; a party
 * body's grid is kept in step by whoever builds it.
 */
export interface CutsceneBody {
    /** The body as an emote or a pan points at it, read live; null once it is gone. */
    target(): { readonly x: number; readonly y: number; readonly displayHeight?: number } | null;
    facing(): Direction8;
    face(direction: Direction8): void;
    /** Walk straight to a tile, or (`snap`, Reduce motion) stand there at once facing the way it would have walked. */
    walkTo(tile: GridPosition, opts: { speedPxPerSec: number; snap: boolean }): Promise<void>;
    /** One animation once (`fallback` when the manifest lacks `name`), then at rest; at most `maxMs`. */
    playOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void>;
    /** Fetch a scene's one-shots ahead of their first play: manifest names only, never a full load. */
    preloadAnimations(names: readonly string[]): Promise<void>;
}

export interface BossPartyChoice {
    step: string;
    promptKey: string;
    optionKeys: string[];
    /** An option key or seeded, as in PartyVoteService. */
    tieBreak: string;
    speaker?: StorySpeakerInfo;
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
    /** Place the golden treasure chest sprite at a grid tile. */
    placeGoldenChest(pos: GridPosition): Promise<{ destroy(): void } | null>;
    awardMoney(amount: number): void;
    /** Walk the party allies to flank a target tile (fire-and-forget ok). */
    walkAlliesTo(center: GridPosition): Promise<void>;
    /** Grid geometry of the boss arena. */
    walkInTarget: GridPosition;
    bossTile: GridPosition;
}

/**
 * What every boss encounter (boss-encounters.config.ts) is handed: the
 * template's context plus the stage a bespoke scene may reach for — the raw
 * scene and the arena tint (Lugia's gray sea, doc 15 A1-9).
 */
export interface BossEncounterContext extends BossCutsceneContext {
    scene: Phaser.Scene;
    /** Terrain/questions share the starter's seed; votes share the separate run identity. */
    runSeed?: number;
    runId?: string;
    progress?: Pick<ProgressService, 'whenLoaded' | 'isCleared'>;
    setEncounterStep?: (step: string) => void;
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
    /** Hand the camera back to the scene's framing after a script's own pan (`{ pan }`). */
    reframe?: () => void;
    /**
     * Declare a Keeper scene's animations before its first spawn
     * (`keeperSceneAnimations`): the staged bodies' sets on the cutscene
     * stage, the hero's and the Partner's one-shots on their own sprites.
     * Starts the loads and waits for none; never throws.
     */
    declareKeeperAnimations?: (spec: KeeperSceneSpec) => void;
}

/**
 * Who a dungeon cutscene casts: the party in THIS run (`StoryCast.current`
 * — leader as the hero, slot 1 as the Partner), never the recorded quiz
 * pair, so the portrait that speaks is the body `playerDexNo` walks in.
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

/**
 * The shared boss-floor cinematic (doc 03 §1, full variant): every dungeon
 * guardian runs the same confrontation with its own portrait/sprite —
 * only the swarm size differs (registry `boss.count`; legendaries are 1).
 *
 * Template lines are keyed under `story.guardian.*` — they belong to every
 * guardian, so they do NOT live in an act namespace (doc 13 §13 rule 4:
 * boss templates stay party-agnostic). Story bosses do NOT splice into this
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
    opts: { dots?: number } = {},
): Promise<void> {
    const dots = opts.dots ?? 3;
    const { director, music, sfx, player, script } = ctx;
    const boss = script.as({ ...ctx.boss, name: ctx.boss.species });
    const bossName = { species: ctx.boss.species };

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

    // "!" — look left, then right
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
    await director.exclaim(player.sprite);

    await ctx.say([
        boss('story.guardian.intro.1'),
        boss('story.guardian.intro.2', undefined, bossName),
        script.hero('story.guardian.intro.3'),
        script.hero('story.guardian.intro.4'),
        ...Array.from({ length: dots }, () => ({
            text: ELLIPSIS,
            speaker: { dexNo: ctx.boss.dexNo, name: ctx.boss.species },
        })),
    ]);

    // The guardian snaps — battle music in
    music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
    await ctx.say([
        boss('story.guardian.snap.1', 'Angry'),
        script.hero('story.guardian.snap.2'),
        script.hero('story.guardian.snap.3'),
    ]);

    await ctx.say([
        boss('story.guardian.snap.4', 'Angry'),
        boss('story.guardian.snap.5', 'Angry'),
    ]);
    void sfx.play('EVT_Roar');
    await ctx.say([boss('story.guardian.snap.6', 'Angry')]);

    await director.flashWhite(1);
    await ctx.say([boss('story.guardian.snap.7', 'Angry')]);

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
 * record them.
 */
export async function playBossOutro(
    ctx: BossCutsceneContext,
    opts: { savingsChoice?: string; dots?: number } = {},
): Promise<StoryTextResult> {
    const dots = opts.dots ?? 3;
    const { director, music, sfx, player, script } = ctx;
    const boss = script.as({ ...ctx.boss, name: ctx.boss.species });
    const bossName = { species: ctx.boss.species };

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 400 });
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);

    await ctx.say([
        script.hero('story.guardian.outro.1', 'Angry'),
        ...Array.from({ length: dots }, () => ({
            text: ELLIPSIS,
            speaker: { dexNo: ctx.boss.dexNo, name: ctx.boss.species, emotion: 'Angry' },
        })),
    ]);

    music.play(BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 300, crossfadeMs: 300 });
    const preSavings = await ctx.say([
        boss('story.guardian.outro.2', 'Happy'),
        script.hero('story.guardian.outro.3'),
        boss('story.guardian.outro.4', 'Cheerful'),
    ]);

    // A1-2 ripple (doc 13 §8): take the life savings, or refuse them.
    // Every other guardian, and Bidoof on a revisit, keeps the classic
    // take-it flow.
    const choiceId = opts.savingsChoice;
    let picks: StoryTextResult = preSavings;
    let take = true;
    if (choiceId) {
        picks = await ctx.say([
            script.choice(choiceId, 'story.act1.bidoof.savings', ['take', 'refuse']),
        ]);
        take = picks[choiceId] !== 'refuse';
    }

    if (take) {
        // The guardian turns into a golden chest — sfx only, no flash: the
        // heartwarming beat shouldn't strobe (and the swap reads fine bare)
        void sfx.play('DUN_Transform');
        lone?.destroy();
        const chest = await ctx.placeGoldenChest(ctx.bossTile);

        // Walk up and claim it
        await player.cinematicWalkTo(ctx.bossTile.x, ctx.bossTile.y + 1, 72);
        await director.wait(300);
        void sfx.play('DUN_Money');
        chest?.destroy();
        ctx.awardMoney(1000);

        await ctx.say([
            script.narrator('story.guardian.chest.1'),
            {
                text: `[item]${script.t('story.guardian.chest.2', bossName)}[/item] ${script.t('story.guardian.chest.3')}`,
            },
            script.hero(choiceId ? 'story.act1.bidoof.outro.take.1' : 'story.guardian.chest.4'),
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
