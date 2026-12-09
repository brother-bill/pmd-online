import type { BossCutsceneContext } from './boss-cutscene';
import { payStoryReward } from './boss-cutscene';
import { BOSS_REWARD_GIVEN_KEY } from '../lib/boss-story-reward';
import { bossFightTrack, bossIntroTrack, bossOutroTrack } from '../../../shared/config/music-registry';
import { emitColumn } from '../lib/sheets/column-vfx';
import { KEEPER_REVEAL_CUES, playRevealBeat } from './boss-reveal';
import type { StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Doc 15 A1-7 `mewtwo` — dungeon 5, the act's first H-tier boss, Testing
 * mood (doc 13 §11: "challenges you formally; most talkative after"). This
 * REPLACES the shared guardian template outright — the comedy skeleton
 * (absurd menace, life-savings chest) is tonally wrong for the beat where
 * the story first says the word "called".
 *
 * Testing grammar, distinct from the template on purpose:
 *  - no panic "!" beats, no roar, no rage snap — Mewtwo never loses its
 *    composure; the fight is an examination, not a tantrum. Its arrival
 *    still gets the reveal beat every Keeper gets (owner R11,
 *    `boss-reveal.ts`), at the solemn level: one "!" over Mewtwo, low
 *  - the ONE custom beat (doc 15): after the hook line, the camera holds a
 *    breath too long in silence before the challenge
 *  - outro foreshadows Lugia (dungeon 10) and Uxie (23–25) — the act's
 *    thread, spoken plainly once
 */
export async function playMewtwoIntro(ctx: BossCutsceneContext): Promise<void> {
    const { director, music, sfx, player, script } = ctx;
    const mewtwo = script.as({ ...ctx.boss, name: ctx.boss.species });

    player.turnLocked = true;
    // Mewtwo's own tracks (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`, `BOSS_OUTRO_BGM`).
    const arrival = bossIntroTrack(ctx.dungeonId);
    if (arrival) music.play(arrival, { fadeInMs: 400, crossfadeMs: 300 });

    // The team walks in — same approach staging as every guardian, so the
    // break from formula lands when the formula is expected
    await Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]);
    await director.wait(250);

    // No flash: the music simply dies, and it is already there.
    void music.stop(900);
    await director.wait(900);
    void sfx.play('EVT_CH01_Transition');
    await director.fadeToWhite(500);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    // Mewtwo does not walk in — it is simply there when the white clears
    // (doc 30 §3.3, A5). The purple column plays UNDER the fade so what the
    // player sees is the light already fading on an occupied tile.
    emitColumn('cutscene-mewtwo', { at: ctx.bossTile });
    await director.wait(600);
    await director.fadeFromWhite(500);
    player.face('up');
    await playRevealBeat(ctx, lone, KEEPER_REVEAL_CUES.solemn);

    await ctx.say([
        mewtwo('story.act1.mewtwo.intro.1'),
        mewtwo('story.act1.mewtwo.intro.2'),
        script.hero('story.act1.mewtwo.intro.3'),
        // The disdain for the loud one (#5072 R43): Mew, the act's next
        // Keeper, who calls Mewtwo its cousin
        mewtwo('story.act1.mewtwo.intro.4'),
        mewtwo('story.act1.mewtwo.intro.5'),
    ]);

    await ctx.say([mewtwo('story.act1.mewtwo.hook.1')]);
    // The custom beat (doc 15): silence held one breath too long
    await director.wait(1200);

    const fight = bossFightTrack(ctx.dungeonId);
    if (fight) music.play(fight, { fadeInMs: 200 });
    await ctx.say([mewtwo('story.act1.mewtwo.challenge.1')]);

    await director.stripeWipe(650);
    await director.fadeToWhite(450);
    director.clearStripes();
    lone?.destroy();
    // Caller: spawn the real boss, then fadeFromWhite()
}

/** "Most talkative after": the ledger, the sea, and the door left open. */
export async function playMewtwoOutro(ctx: BossCutsceneContext): Promise<StoryTextResult> {
    const { director, music, sfx, player, script } = ctx;
    const mewtwo = script.as({ ...ctx.boss, name: ctx.boss.species });

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    const after = bossOutroTrack(ctx.dungeonId);
    if (after) music.play(after, { fadeInMs: 400, crossfadeMs: 400 });
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);

    // Trimmed 2026-11-03 (owner: "a bit too much"): one thought per box,
    // the ledger speech cut, the homework kept. The last box (#5072 R43)
    // warns the team about Mew, the next Keeper, and disowns the cousin.
    await ctx.say([
        mewtwo('story.act1.mewtwo.outro.1'),
        mewtwo('story.act1.mewtwo.outro.2'),
        mewtwo('story.act1.mewtwo.outro.3'),
        mewtwo('story.act1.mewtwo.outro.4'),
        mewtwo('story.act1.mewtwo.outro.5'),
    ]);

    // A formal grant, not a comedy chest — the money appears where it
    // stood, no transformation gag
    // Paid on the first clear only (owner 2026-12-06).
    const paid = payStoryReward(ctx);
    if (paid) void sfx.play('DUN_Money');
    await ctx.say([paid ? script.with(paid).narrator('story.act1.mewtwo.reward.1') : script.narrator(BOSS_REWARD_GIVEN_KEY)]);

    void sfx.play('EVT_CH01_Transition');
    await director.fadeToWhite(500);
    lone?.destroy();
    await director.wait(400);
    await director.fadeFromWhite(500);

    // The dry witness gets the last word once the Keeper is gone
    await ctx.say([script.partner('story.act1.mewtwo.after.1')]);

    await music.stop(1200);
    return {};
}
