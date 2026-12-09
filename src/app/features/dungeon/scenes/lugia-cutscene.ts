import type { BossCutsceneContext } from './boss-cutscene';
import { payStoryReward } from './boss-cutscene';
import { BOSS_REWARD_GIVEN_KEY } from '../lib/boss-story-reward';
import { STORY_BGM, bossOutroTrack } from '../../../shared/config/music-registry';
import { emitColumn } from '../lib/sheets/column-vfx';

/** The Lugia beats also need the raw scene (arena tint) — doc 15 A1-9. */
export interface LugiaCutsceneContext extends BossCutsceneContext {
    scene: Phaser.Scene;
    /** Hold/release the gray-sea treatment across intro → fight → outro. */
    setGraypatch(on: boolean): void;
    /** Lerp the desaturation out over ms — the heal beat. */
    healGraypatch(ms: number): Promise<void>;
}

/**
 * Doc 15 A1-9 `lugia` — the act finale and the scene the whole act aims at:
 * the first Keeper met GRIEVING. Breaks every routine the game just taught:
 * no boss-approach music (the sea graypatch is heard first — silence), the
 * boss is found singing with its back turned, and victory doesn't produce
 * a comedy chest — it heals the first graypatch the player ever saw fixed.
 *
 * No jokes anywhere in this scene (doc 13 §12 rule 7).
 */
export async function playLugiaIntro(ctx: LugiaCutsceneContext): Promise<void> {
    const { director, music, sfx, player, script } = ctx;
    const lugia = script.as({ ...ctx.boss, name: ctx.boss.species });

    player.turnLocked = true;

    // ─── 1. The gray sea: silence replaces the boss-approach track ───
    void music.stop(400);
    ctx.setGraypatch(true);

    await Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]);
    await director.wait(600);

    // Pan across the empty water — no boss visible yet
    await director.panTo(
        { x: player.sprite.x, y: player.sprite.y - 120 },
        1200,
    );
    await director.wait(1500);

    // ─── 2. The song: Lugia is found singing, back to the player ───
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    lone?.driver?.setIdle('up');
    // The Keeper is found, not met (doc 30 §3.3, A5): the tan column marks
    // the empty water the song was coming from.
    emitColumn('cutscene-lugia', { at: ctx.bossTile });
    music.play(STORY_BGM.fartherAway, { fadeInMs: 2500 });
    if (lone) {
        void director.emote(lone.sprite, '♪', 900);
        await director.wait(1100);
        void director.emote(lone.sprite, '♪', 900);
        await director.wait(1100);
    }
    await ctx.say([script.partner('story.act1.lugia.approach.1', 'Worried')]);

    // ─── 3. The turn: grief mistaken for intrusion ───
    if (lone) {
        await director.exclaim(lone.sprite);
        lone.driver?.setIdle('down');
    }
    void sfx.play('EVT_Roar');
    await director.wait(200);
    await ctx.say([
        lugia('story.act1.lugia.challenge.1', 'Angry'),
        lugia('story.act1.lugia.challenge.2', 'Angry'),
        lugia('story.act1.lugia.challenge.3', 'Angry'),
        lugia('story.act1.lugia.challenge.4', 'Angry'),
    ]);

    // ─── 4. Fight (standard handoff: stripes → white; caller spawns real boss) ───
    music.play(STORY_BGM.defyLegends, { fadeInMs: 200 });
    await director.stripeWipe(650);
    await director.fadeToWhite(450);
    director.clearStripes();
    lone?.destroy();
}

/** Victory: the fight WOKE it — grief explained in Keeper diction, then the heal. */
export async function playLugiaOutro(ctx: LugiaCutsceneContext): Promise<void> {
    const { director, music, player, script } = ctx;
    const lugia = script.as({ ...ctx.boss, name: ctx.boss.species });

    player.turnLocked = true;
    await director.wait(600);
    await director.fadeToWhite(700);

    void music.stop(400);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    lone?.driver?.setIdle('down');
    player.face('up');
    await director.wait(800);
    await director.fadeFromWhite(700);
    await director.wait(600);

    // ─── 5. Waking: the one load-bearing exposition of the act ───
    await ctx.say([
        lugia('story.act1.lugia.aftermath.1', 'Sad'),
        lugia('story.act1.lugia.aftermath.2', 'Sad'),
        lugia('story.act1.lugia.aftermath.3'),
        lugia('story.act1.lugia.aftermath.4'),
        lugia('story.act1.lugia.aftermath.5'),
    ]);

    // ─── 6. The heal: the first graypatch the player ever HEALS ───
    await director.flashWhite(1);
    // The act's close (`BOSS_OUTRO_BGM`): it was the reconciliation theme, Bidoof's.
    const healed = bossOutroTrack(ctx.dungeonId);
    if (healed) music.play(healed, { fadeInMs: 1200 });
    await ctx.healGraypatch(3000);

    // ─── 7. What it was, and what comes next (#5072 R45) ───
    // Lugia, awake and seeing color again, names the graypatch (the act's
    // first use of the word) and sends the team on to the other Keepers.
    await ctx.say([
        lugia('story.act1.lugia.healed.1'),
        lugia('story.act1.lugia.healed.2'),
        lugia('story.act1.lugia.healed.3'),
        lugia('story.act1.lugia.healed.4'),
    ]);
    await ctx.say([script.partner('story.act1.lugia.aftermath.6')]);

    // Quiet reward — no comedy chest in a grief scene (doc 13 §12 rule 7)
    // Paid on the first clear only (owner 2026-12-06).
    const paid = payStoryReward(ctx);
    await ctx.say([paid ? script.with(paid).narrator('story.act1.lugia.reward.1') : script.narrator(BOSS_REWARD_GIVEN_KEY)]);

    if (lone) {
        void director.emote(lone.sprite, '♪', 900);
        await director.wait(1000);
    }
    lone?.destroy();
    await music.stop(1500);
}
