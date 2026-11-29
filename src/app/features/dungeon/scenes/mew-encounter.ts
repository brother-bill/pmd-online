import { mulberry32 } from '@singularity/pmd-contracts';
import { mixSeed } from '../../../shared/lib/util/rng';
import { bossFightTrack, bossIntroTrack } from '../../../shared/config/music-registry';
import { KEEPER_REVEAL_CUES, playRevealBeat } from './boss-reveal';
import type { BossEncounterContext, CutsceneActor } from './boss-cutscene';
import { MEW_AHEAD } from './keeper-scenes.act1';

/** No oath questions: ACT1_CAMPAIGN summons induction, but does not gate dungeon 6 on it. */
export const MEW_QUESTIONS = [
    { id: 'awakening', optionKeys: ['a', 'b', 'c'], correctKey: 'b' },
    { id: 'savings', optionKeys: ['a', 'b', 'c'], correctKey: 'c' },
    { id: 'woods', optionKeys: ['a', 'b', 'c'], correctKey: 'a' },
    { id: 'memory', optionKeys: ['a', 'b', 'c'], correctKey: 'b' },
    { id: 'fire', optionKeys: ['a', 'b', 'c'], correctKey: 'c' },
    { id: 'water', optionKeys: ['a', 'b', 'c'], correctKey: 'a' },
    { id: 'electric', optionKeys: ['a', 'b', 'c'], correctKey: 'b' },
    { id: 'ghost', optionKeys: ['a', 'b', 'c'], correctKey: 'c' },
] as const;

export function mewQuestionKey(suffix: string): string {
    return `story.act1.mew.questions.${suffix}`;
}

/** A private partial shuffle: three distinct questions, no gameplay draws. */
export function drawMewQuestions(runSeed: number): (typeof MEW_QUESTIONS)[number][] {
    const random = mulberry32(mixSeed(runSeed, 151));
    const pool = [...MEW_QUESTIONS];
    for (let i = 0; i < 3; i++) {
        const j = i + Math.floor(random() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 3);
}

export const MEW_GIFT = { itemId: 'reviver_seed', qty: 1 } as const;

/** First visit only. Every branch decision belongs to the runtime's party ballot. */
export async function playMewIntro(ctx: BossEncounterContext): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    // Runtime wiring owns this value; never substitute a local/default seed.
    if (!('runSeed' in ctx) || typeof ctx.runSeed !== 'number') {
        throw new Error('Mew encounter requires the shared runSeed');
    }
    const questions = drawMewQuestions(ctx.runSeed);
    const { director, music, player, script } = ctx;
    const speaker = { ...ctx.boss, name: ctx.boss.species };
    const mew = script.as(speaker);
    const wasLocked = player.turnLocked;
    let lone: CutsceneActor | null = null;
    player.turnLocked = true;
    try {
        // Mew's own quiz and fight tracks (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`).
        const quiz = bossIntroTrack(ctx.dungeonId);
        if (quiz) music.play(quiz, { fadeInMs: 400, crossfadeMs: 300 });
        await Promise.all([
            ctx.walkAlliesTo(ctx.walkInTarget),
            player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
        ]);
        if (!active()) return;
        await director.fadeToWhite(500);
        if (!active()) return;
        lone = await ctx.spawnLoneBoss(ctx.bossTile);
        if (!active()) return;
        await director.fadeFromWhite(500);
        if (!active()) return;
        player.face('up');
        // The reveal beat (`boss-reveal.ts`), playful as Mew's Keeper scenes.
        await playRevealBeat(ctx, lone, KEEPER_REVEAL_CUES.playful);
        if (!active()) return;
        await ctx.say([mew('story.act1.mew.intro.1'), mew('story.act1.mew.intro.2')]);
        if (!active()) return;
        const offer = await ctx.partyChoice({
            step: 'offer', promptKey: 'story.act1.mew.offer.prompt',
            optionKeys: ['story.act1.mew.offer.quiz', 'story.act1.mew.offer.fight'],
            tieBreak: 'story.act1.mew.offer.fight', speaker,
        });
        if (!active()) return;
        if (offer === 'story.act1.mew.offer.quiz') {
            let passed = true;
            for (const [index, question] of questions.entries()) {
                const key = (option: string) => mewQuestionKey(`${question.id}.${option}`);
                const answer = await ctx.partyChoice({
                    step: `q${index + 1}`, promptKey: key('prompt'),
                    optionKeys: question.optionKeys.map(key),
                    // A tie always selects an incorrect option, even if the right answer tied.
                    tieBreak: key(question.optionKeys.find(option => option !== question.correctKey)!), speaker,
                });
                if (!active()) return;
                const right = answer === key(question.correctKey);
                await ctx.say([mew(right ? 'story.act1.mew.right' : 'story.act1.mew.wrong')]);
                if (!active()) return;
                if (!right) { passed = false; break; }
            }
            if (passed) {
                await ctx.say([
                    mew('story.act1.mew.pass'),
                    script.narrator('story.act1.mew.gift'),
                    ...MEW_AHEAD.map(line => mew(line.key, line.emotion)),
                ]);
                if (!active()) return;
                await director.fadeToWhite(450);
                if (!active()) return;
                await ctx.passWithoutFight({ gift: MEW_GIFT });
                if (!active()) return;
                await music.stop(600);
                return;
            }
            await ctx.say([mew('story.act1.mew.taunt')]);
            if (!active()) return;
        }
        const fight = bossFightTrack(ctx.dungeonId);
        if (fight) music.play(fight, { fadeInMs: 200 });
        await director.stripeWipe(650);
        if (!active()) return;
        await director.fadeToWhite(450);
        if (!active()) return;
        director.clearStripes();
    } finally {
        // Dispose our actor even when its load resolved after this visit ended.
        lone?.destroy();
        // The runtime may already have locked a later visit using this actor.
        if (active()) player.turnLocked = wasLocked;
    }
}
