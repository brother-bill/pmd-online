import type { BossEncounterContext, CutsceneActor } from './boss-cutscene';
import { payStoryReward } from './boss-cutscene';
import { BOSS_REWARD_GIVEN_KEY } from '../lib/boss-story-reward';
import type { BossEncounterScript } from '../config/boss-encounters.config';
import type { StoryStateService } from '../../story/services/story-state.service';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { bossFightTrack, bossIntroTrack, bossOutroTrack } from '../../../shared/config/music-registry';
import { KEEPER_REVEAL_CUES, playRevealBeat } from './boss-reveal';

export const MOLTRES_QUARREL_CHOICE_ID = 'mt-blaze-quarrel';
export const MOLTRES_SIDES = ['moltres', 'zapdos'] as const;
export type MoltresSide = typeof MOLTRES_SIDES[number];

/** Explicit save dependency: each client's verdict is recorded before the fight. */
export type EncounterStory = Pick<StoryStateService, 'setChoice' | 'getChoice'>;

/** Missing presentation assets never hold the actual choice or fight hostage. */
async function stageActor(ctx: BossEncounterContext, load: () => Promise<CutsceneActor | null>): Promise<CutsceneActor | null> {
    let expired = false;
    const owned: { actor: CutsceneActor | null } = { actor: null };
    const work = Promise.resolve().then(load).then(actor => {
        owned.actor = actor;
        if (expired || ctx.isActive?.() === false) { actor?.destroy(); owned.actor = null; return null; }
        return actor;
    }).catch(() => null);
    const actor = await bounded(work);
    if (actor === undefined) {
        expired = true;
        owned.actor?.destroy();
        owned.actor = null;
    }
    return actor ?? null;
}

/** First-visit Mt. Blaze scene; the revisit is Moltres's Keeper scene (`MOLTRES_REVISIT`). */
export function moltresEncounter(storyState: EncounterStory): BossEncounterScript {
    return {
        intro: ctx => playMoltresIntro(ctx, storyState),
        outro: ctx => playMoltresOutro(ctx, storyState),
    };
}

export async function playMoltresIntro(ctx: BossEncounterContext, storyState: EncounterStory): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    const { director, music, player, script } = ctx;
    const moltres = script.as({ ...ctx.boss, name: ctx.boss.species });
    const visitor = { species: 'Zapdos', dexNo: 145, name: 'Zapdos' };
    const zapdos = script.as(visitor);
    player.turnLocked = true;
    // Moltres's own tracks (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`, `BOSS_OUTRO_BGM`).
    const arrival = bossIntroTrack(ctx.dungeonId);
    if (arrival) music.play(arrival, { fadeInMs: 400, crossfadeMs: 300 });
    await bounded(Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]));
    if (!active()) return;
    await bounded(director.fadeToWhite(500));
    if (!active()) return;
    const [lone, visitorActor] = await Promise.all([
        stageActor(ctx, () => ctx.spawnLoneBoss(ctx.bossTile)),
        stageActor(ctx, () => ctx.spawn('Zapdos', { x: ctx.bossTile.x + 1, y: ctx.bossTile.y })),
    ]);
    let cameo = visitorActor;
    try {
        if (!active()) return;
        await bounded(director.fadeFromWhite(500));
        if (!active()) return;
        player.face('up');
        // The reveal beat (`boss-reveal.ts`): the quarrel is loud.
        await playRevealBeat(ctx, lone, KEEPER_REVEAL_CUES.loud);
        if (!active()) return;
        await ctx.say([
            moltres('story.act1.moltres.intro.1', 'Angry'),
            zapdos('story.act1.moltres.intro.2', 'Angry'),
            script.partner('story.act1.moltres.intro.3'),
            moltres('story.act1.moltres.intro.4'),
        ]);
        if (!active()) return;
        const side = await ctx.partyChoice({
            step: 'side', promptKey: 'story.act1.moltres.side',
            optionKeys: [...MOLTRES_SIDES], tieBreak: 'seeded',
            speaker: { ...ctx.boss, name: ctx.boss.species },
        });
        if (!active()) return;
        await storyState.setChoice(MOLTRES_QUARREL_CHOICE_ID, side);
        if (!active()) return;
        await ctx.say([zapdos('story.act1.moltres.departure.1', 'Angry')]);
        if (!active()) return;
        // Zapdos leaves in a thunderclap: a light rumble under the flash (none under Reduce motion).
        director.rumble('light', { reducedMotion: ctx.reducedMotion?.() });
        await bounded(director.flashWhite(1));
        if (!active()) return;
        cameo?.destroy();
        cameo = null;
        await ctx.say([side === 'moltres'
            ? moltres('story.act1.moltres.challenge.moltres', 'Happy')
            : moltres('story.act1.moltres.challenge.zapdos', 'Angry')]);
        if (!active()) return;
        const fight = bossFightTrack(ctx.dungeonId);
        if (fight) music.play(fight, { fadeInMs: 200 });
        await bounded(director.stripeWipe(650));
        if (!active()) return;
        await bounded(director.fadeToWhite(450));
        if (!active()) return;
        director.clearStripes();
    } finally {
        cameo?.destroy();
        lone?.destroy();
    }
    // The caller spawns the combat guardian under the whiteout.
}

/** Keep the side's last word here, rather than splicing it into boss-cutscene.ts. */
export async function playMoltresOutro(ctx: BossEncounterContext, storyState: EncounterStory): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    const { director, music, player, script } = ctx;
    const moltres = script.as({ ...ctx.boss, name: ctx.boss.species });
    const side = await storyState.getChoice(MOLTRES_QUARREL_CHOICE_ID);
    if (!active()) return;
    player.turnLocked = true;
    await bounded(director.fadeToWhite(700));
    if (!active()) return;
    const lone = await stageActor(ctx, () => ctx.spawnLoneBoss(ctx.bossTile));
    try {
        if (!active()) return;
        const verdict = bossOutroTrack(ctx.dungeonId);
        if (verdict) music.play(verdict, { fadeInMs: 300, crossfadeMs: 300 });
        player.face('up');
        await bounded(director.fadeFromWhite(700));
        if (!active()) return;
        await ctx.say([side === 'moltres'
            ? moltres('story.act1.moltres.outro.moltres')
            : moltres('story.act1.moltres.outro.zapdos', 'Angry')]);
        if (!active()) return;
        // Paid on the first clear only (owner 2026-12-06).
        const paid = payStoryReward(ctx);
        await ctx.say([paid ? script.with(paid).narrator('story.act1.moltres.reward.1') : script.narrator(BOSS_REWARD_GIVEN_KEY)]);
        if (!active()) return;
        await bounded(director.fadeToWhite(500));
    } finally {
        lone?.destroy();
    }
    if (!active()) return;
    await bounded(director.fadeFromWhite(500));
    if (!active()) return;
    await bounded(music.stop(1200));
}
