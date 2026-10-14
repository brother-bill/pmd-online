import type { BossEncounterContext } from './boss-cutscene';
import type { BossEncounterScript } from '../../../shared/config/boss-encounters.config';
import type { StoryStateService } from '../../services/story/story-state.service';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';

export const MOLTRES_QUARREL_CHOICE_ID = 'mt-blaze-quarrel';
export const MOLTRES_SIDES = ['moltres', 'zapdos'] as const;
export type MoltresSide = typeof MOLTRES_SIDES[number];

/** Explicit save dependency: each client's verdict is recorded before the fight. */
export type EncounterStory = Pick<StoryStateService, 'setChoice' | 'getChoice'>;

/** First-visit Mt. Blaze scene; the table's revisit remains the guardian template. */
export function moltresEncounter(storyState: EncounterStory): BossEncounterScript {
    return {
        intro: ctx => playMoltresIntro(ctx, storyState),
        outro: ctx => playMoltresOutro(ctx, storyState),
    };
}

export async function playMoltresIntro(ctx: BossEncounterContext, storyState: EncounterStory): Promise<void> {
    const { director, music, player, script } = ctx;
    const moltres = script.as({ ...ctx.boss, name: ctx.boss.species });
    const visitor = { species: 'Zapdos', dexNo: 145, name: 'Zapdos' };
    const zapdos = script.as(visitor);
    player.turnLocked = true;
    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });
    await Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]);
    await director.fadeToWhite(500);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    let cameo = await ctx.spawn('Zapdos', { x: ctx.bossTile.x + 1, y: ctx.bossTile.y });
    await director.fadeFromWhite(500);
    player.face('up');
    try {
        await ctx.say([
            moltres('story.act1.moltres.intro.1', 'Angry'),
            zapdos('story.act1.moltres.intro.2', 'Angry'),
            script.partner('story.act1.moltres.intro.3'),
            moltres('story.act1.moltres.intro.4'),
        ]);
        const side = await ctx.partyChoice({
            step: 'side', promptKey: 'story.act1.moltres.side',
            optionKeys: [...MOLTRES_SIDES], tieBreak: 'seeded',
            speaker: { ...ctx.boss, name: ctx.boss.species },
        });
        await storyState.setChoice(MOLTRES_QUARREL_CHOICE_ID, side);
        await ctx.say([zapdos('story.act1.moltres.departure.1', 'Angry')]);
        ctx.scene.cameras.main.shake(300, 0.008);
        await director.flashWhite(1);
        cameo?.destroy();
        cameo = null;
        await ctx.say([side === 'moltres'
            ? moltres('story.act1.moltres.challenge.moltres', 'Happy')
            : moltres('story.act1.moltres.challenge.zapdos', 'Angry')]);
        music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
        await director.stripeWipe(650);
        await director.fadeToWhite(450);
        director.clearStripes();
    } finally {
        cameo?.destroy();
        lone?.destroy();
    }
    // The caller spawns the combat guardian under the whiteout.
}

/** Keep the side's last word here, rather than splicing it into boss-cutscene.ts. */
export async function playMoltresOutro(ctx: BossEncounterContext, storyState: EncounterStory): Promise<void> {
    const { director, music, player, script } = ctx;
    const moltres = script.as({ ...ctx.boss, name: ctx.boss.species });
    const side = await storyState.getChoice(MOLTRES_QUARREL_CHOICE_ID);
    player.turnLocked = true;
    await director.fadeToWhite(700);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    music.play(BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 300, crossfadeMs: 300 });
    player.face('up');
    await director.fadeFromWhite(700);
    try {
        await ctx.say([side === 'moltres'
            ? moltres('story.act1.moltres.outro.moltres')
            : moltres('story.act1.moltres.outro.zapdos', 'Angry')]);
        ctx.awardMoney(1000);
        await ctx.say([script.narrator('story.act1.moltres.reward.1')]);
        await director.fadeToWhite(500);
    } finally {
        lone?.destroy();
    }
    await director.fadeFromWhite(500);
    await music.stop(1200);
}
