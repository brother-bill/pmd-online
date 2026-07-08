import type { DungeonPlayer } from '../../../shared/lib/dungeon/dungeon-player/dungeon-player';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { MusicService } from '../../services/music/music.service';
import type { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system';
import { BIDOOF_CUTSCENE_BGM } from '../../../shared/config/music-registry';

/** A cutscene-only NPC sprite (no turn-system entity behind it). */
export interface CutsceneActor {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    destroy(): void;
}

/** Everything the Tiny Woods boss cutscene needs from the dungeon scene. */
export interface BidoofCutsceneContext {
    director: CutsceneDirector;
    music: MusicService;
    sfx: BattleSfxService;
    player: DungeonPlayer;
    /** The hero's dex number, for their speaking portrait. */
    playerDexNo: number;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<void>;
    /** Spawn the lone (non-combat) Bidoof at a grid tile, facing down. */
    spawnLoneBidoof(pos: GridPosition): Promise<CutsceneActor | null>;
    /** Place the golden treasure chest sprite at a grid tile. */
    placeGoldenChest(pos: GridPosition): Promise<{ destroy(): void } | null>;
    awardMoney(amount: number): void;
    /** Grid geometry of the boss arena. */
    walkInTarget: GridPosition;
    bidoofTile: GridPosition;
}

const BIDOOF = 399;
const ELLIPSIS = '..............................';

const bidoof = (text: string, emotion = 'Normal'): StoryLine => ({
    text,
    speaker: { dexNo: BIDOOF, name: 'Bidoof', emotion },
});

/**
 * Tiny Woods boss-floor intro (doc 03 §1 scripted interaction, full
 * cinematic variant): empty arena walk-in, the guardian reveals itself,
 * negotiation fails, battle transition. Resolves while the screen is
 * still WHITE with the fight music running — the caller swaps the lone
 * Bidoof for the real boss swarm and fades back in.
 */
export async function playBidoofIntro(ctx: BidoofCutsceneContext): Promise<void> {
    const { director, music, sfx, player } = ctx;
    const hero = (text: string, emotion = 'Normal'): StoryLine => ({
        text,
        speaker: { dexNo: ctx.playerDexNo, name: 'You', emotion },
    });

    player.turnLocked = true;
    music.play(BIDOOF_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });

    // Walk into the empty boss room and stop in the middle
    await player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72);
    await director.wait(250);

    // Two white flashes — the music dies with them
    await director.flashWhite(2);
    void music.stop(900);

    // "!" — look left, then right
    await director.exclaim(player.sprite);
    player.face('left');
    await director.wait(420);
    player.face('right');
    await director.wait(420);
    player.face('up');

    // Whiteout… and the guardian is there
    await director.fadeToWhite(700);
    const lone = await ctx.spawnLoneBidoof(ctx.bidoofTile);
    await director.wait(2000);
    await director.fadeFromWhite(700);
    await director.exclaim(player.sprite);

    await ctx.say([
        bidoof('I am Bidoof! The guarding of this place'),
        hero('Greetings, sir. I have come here to explore this place'),
        hero('I mean no harm'),
        bidoof(ELLIPSIS),
        bidoof(ELLIPSIS),
        bidoof(ELLIPSIS),
    ]);

    // Bidoof snaps — battle music in
    music.play(BIDOOF_CUTSCENE_BGM.fight, { fadeInMs: 200 });
    await ctx.say([
        bidoof("NO! I don't believe you! You have come here to destroy me!", 'Angry'),
        hero('I think you got the wrong idea'),
        hero("I don't want to fight you"),
    ]);

    void sfx.play('DUN_Flash');
    await director.flashWhite(1);
    await ctx.say([
        bidoof('SILENCE! YOU DARE TRESPASS HERE!', 'Angry'),
        bidoof('YOU WILL PAY FOR YOUR INSOLENCE', 'Angry'),
    ]);
    void sfx.play('EVT_Roar');
    await ctx.say([bidoof('GRRRR-OOOOOO...OOOOOOH!', 'Angry')]);

    void sfx.play('DUN_Flash');
    await director.flashWhite(2);
    await ctx.say([bidoof('PREPARE TO DIE', 'Angry')]);

    // Boss transition: stripes cover the screen, then whiteout
    await director.stripeWipe(650);
    await director.fadeToWhite(450);
    director.clearStripes();
    lone?.destroy();
    // Caller: spawn the swarm, then fadeFromWhite()
}

/**
 * Tiny Woods post-battle outro: the beaten guardian comes around, joins
 * the winning side of history, and hands over its life savings. Runs
 * inside the engine's onAnnihilationVictory hook (engine already
 * stopped); the clear commits after this resolves.
 */
export async function playBidoofOutro(ctx: BidoofCutsceneContext): Promise<void> {
    const { director, music, sfx, player } = ctx;
    const hero = (text: string, emotion = 'Normal'): StoryLine => ({
        text,
        speaker: { dexNo: ctx.playerDexNo, name: 'You', emotion },
    });

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    music.play(BIDOOF_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 400 });
    const lone = await ctx.spawnLoneBidoof(ctx.bidoofTile);
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);

    await ctx.say([
        hero('Will you finally listen to me!', 'Angry'),
        bidoof(ELLIPSIS, 'Angry'),
        bidoof(ELLIPSIS, 'Angry'),
        bidoof(ELLIPSIS, 'Angry'),
    ]);

    music.play(BIDOOF_CUTSCENE_BGM.heartwarming, { fadeInMs: 300, crossfadeMs: 300 });
    await ctx.say([
        bidoof("Alright let's be friends! Can I join your team?!", 'Happy'),
        hero('What? You tried killing me just now...'),
        bidoof("That's in the past buddy! Here, have my life savings", 'Cheerful'),
    ]);

    // Bidoof turns into a golden chest
    void sfx.play('DUN_Transform');
    await director.flashWhite(1);
    lone?.destroy();
    const chest = await ctx.placeGoldenChest(ctx.bidoofTile);

    // Walk up and claim it
    await player.cinematicWalkTo(ctx.bidoofTile.x, ctx.bidoofTile.y + 1, 72);
    await director.wait(300);
    void sfx.play('DUN_Money');
    chest?.destroy();
    ctx.awardMoney(1000);

    await ctx.say([
        'The treasure box contained...',
        "[item]Bidoof's life savings![/item] (1,000 Poké)",
        hero('Well alrighty then...'),
    ]);

    await music.stop(1200);
}
