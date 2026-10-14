import { mulberry32 } from '@singularity/pmd-contracts';
import { mixSeed } from '../../../shared/lib/dungeon/rng';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';
import type { BossEncounterContext } from './boss-cutscene';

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
    // Runtime wiring owns this value; never substitute a local/default seed.
    if (!('runSeed' in ctx) || typeof ctx.runSeed !== 'number') {
        throw new Error('Mew encounter requires the shared runSeed');
    }
    const questions = drawMewQuestions(ctx.runSeed);
    const { director, music, player, script } = ctx;
    const speaker = { ...ctx.boss, name: ctx.boss.species };
    const mew = script.as(speaker);
    player.turnLocked = true;
    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });
    await Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]);
    await director.fadeToWhite(500);
    const lone = await ctx.spawnLoneBoss(ctx.bossTile);
    await director.fadeFromWhite(500);
    player.face('up');
    try {
        await ctx.say([mew('story.act1.mew.intro.1'), mew('story.act1.mew.intro.2')]);
        const offer = await ctx.partyChoice({
            step: 'offer', promptKey: 'story.act1.mew.offer.prompt',
            optionKeys: ['story.act1.mew.offer.quiz', 'story.act1.mew.offer.fight'],
            tieBreak: 'story.act1.mew.offer.fight', speaker,
        });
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
                const right = answer === key(question.correctKey);
                await ctx.say([mew(right ? 'story.act1.mew.right' : 'story.act1.mew.wrong')]);
                if (!right) { passed = false; break; }
            }
            if (passed) {
                await ctx.say([mew('story.act1.mew.pass'), script.narrator('story.act1.mew.gift')]);
                await director.fadeToWhite(450);
                await ctx.passWithoutFight({ gift: MEW_GIFT });
                await music.stop(600);
                return;
            }
            await ctx.say([mew('story.act1.mew.taunt')]);
        }
        music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
        await director.stripeWipe(650);
        await director.fadeToWhite(450);
        director.clearStripes();
    } finally {
        lone?.destroy();
    }
}
