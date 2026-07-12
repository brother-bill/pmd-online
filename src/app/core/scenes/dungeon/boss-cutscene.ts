import type { DungeonPlayer } from '../../../shared/lib/dungeon/dungeon-player/dungeon-player';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { MusicService } from '../../services/music/music.service';
import type { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';

/** A cutscene-only NPC sprite (no turn-system entity behind it). */
export interface CutsceneActor {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    /** Animation driver, when the actor needs to walk/face during staging. */
    driver?: {
        playWalk(direction: Direction8): void;
        setIdle(direction: Direction8): void;
    };
    destroy(): void;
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
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<void>;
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

const ELLIPSIS = '..............................';

/**
 * The shared boss-floor cinematic (doc 03 §1, full variant): every dungeon
 * guardian runs the same confrontation with its own portrait/sprite —
 * only the swarm size differs (registry `boss.count`; legendaries are 1).
 *
 * Intro resolves while the screen is still WHITE with the fight music
 * running — the caller swaps the lone guardian for the real spawn(s) and
 * fades back in.
 */
export async function playBossIntro(ctx: BossCutsceneContext): Promise<void> {
    const { director, music, sfx, player } = ctx;
    const boss = speakerFor(ctx.boss);
    const hero = speakerFor({ species: 'You', dexNo: ctx.playerDexNo });

    player.turnLocked = true;
    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });

    // The team walks into the empty boss room and stops in the middle
    void ctx.walkAlliesTo(ctx.walkInTarget);
    await player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72);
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
        boss('Who are you. Why are you here!'),
        boss(`I am ${ctx.boss.species}! The guardian of this place`),
        hero('Greetings, sir. I have come here to explore this place'),
        hero('I do not wish to harm you'),
        boss(ELLIPSIS),
        boss(ELLIPSIS),
        boss(ELLIPSIS),
    ]);

    // The guardian snaps — battle music in
    music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
    await ctx.say([
        boss("NO! I don't believe you! You have come here to destroy me!", 'Angry'),
        hero('I think you got the wrong idea'),
        hero("I don't want to fight you"),
    ]);

    await ctx.say([
        boss('SILENCE! YOU DARE TRESPASS HERE!', 'Angry'),
        boss('YOU WILL PAY FOR YOUR INSOLENCE', 'Angry'),
    ]);
    void sfx.play('EVT_Roar');
    await ctx.say([boss('GRRRR-OOOOOO...OOOOOOH!', 'Angry')]);

    await director.flashWhite(1);
    await ctx.say([boss('PREPARE TO DIE', 'Angry')]);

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
 */
export async function playBossOutro(ctx: BossCutsceneContext): Promise<void> {
    const { director, music, sfx, player } = ctx;
    const boss = speakerFor(ctx.boss);
    const hero = speakerFor({ species: 'You', dexNo: ctx.playerDexNo });

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 400 });
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);

    await ctx.say([
        hero('Will you finally listen to me!', 'Angry'),
        boss(ELLIPSIS, 'Angry'),
        boss(ELLIPSIS, 'Angry'),
        boss(ELLIPSIS, 'Angry'),
    ]);

    music.play(BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 300, crossfadeMs: 300 });
    await ctx.say([
        boss("Alright let's be friends! Can I join your team?!", 'Happy'),
        hero('What? You tried killing me just now...'),
        boss("That's in the past buddy! Here, have my life savings", 'Cheerful'),
    ]);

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
        'The treasure box contained...',
        `[item]${ctx.boss.species}'s life savings![/item] (1,000 Poké)`,
        hero('Well alrighty then...'),
    ]);

    await music.stop(1200);
}

function speakerFor(who: { species: string; dexNo: number }) {
    return (text: string, emotion = 'Normal'): StoryLine => ({
        text,
        speaker: { dexNo: who.dexNo, name: who.species, emotion },
    });
}
