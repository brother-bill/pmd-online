import { describe, expect, it, vi } from 'vitest';
import { StoryScript } from '../../story/lib/story-script';
import { setGameplayRng } from '../../../shared/lib/util/rng';
import { bossEncounter, GUARDIAN_TEMPLATE_SHORT } from '../config/boss-encounters.config';
import { BOSS_FIGHT_BGM, BOSS_INTRO_BGM } from '../../../shared/config/music-registry';
import type { BossEncounterContext, BossPartyChoice } from './boss-cutscene';
import { drawMewQuestions, MEW_GIFT, MEW_QUESTIONS, mewQuestionKey, playMewIntro } from './mew-encounter';

function harness(mode: 'fight' | 'quiz' | 'tie' = 'quiz', wrongAt = 0) {
    const speaker = { species: 'Riolu', dexNo: 447, name: 'Riolu' };
    const lines: string[] = [];
    const questions = drawMewQuestions(42);
    const destroy = vi.fn();
    const mewSprite = { x: 16, y: 16 };
    const stripeWipe = vi.fn(async () => undefined);
    const passWithoutFight = vi.fn(async () => undefined);
    const partyChoice = vi.fn(async (choice: BossPartyChoice) => {
        if (mode === 'tie' || choice.step === `q${wrongAt}`) return choice.tieBreak;
        if (choice.step === 'offer') return `story.act1.mew.offer.${mode}`;
        const question = questions[Number(choice.step.slice(1)) - 1];
        return mewQuestionKey(`${question.id}.${question.correctKey}`);
    });
    const ctx = {
        runSeed: 42,
        dungeonId: 'buried-relic',
        director: { stripeWipe, fadeToWhite: vi.fn(), fadeFromWhite: vi.fn(), clearStripes: vi.fn(), exclaim: vi.fn(async () => undefined) },
        music: { play: vi.fn(), stop: vi.fn() },
        sfx: { play: vi.fn(async () => undefined) },
        player: { turnLocked: false, cinematicWalkTo: vi.fn(), face: vi.fn() },
        script: new StoryScript({ instant: (key: string) => key }, { hero: speaker, partner: speaker }),
        boss: { species: 'Mew', dexNo: 151 },
        walkInTarget: { x: 1, y: 2 }, bossTile: { x: 1, y: 1 },
        walkAlliesTo: vi.fn(), spawnLoneBoss: vi.fn(async () => ({ sprite: mewSprite, destroy })),
        say: vi.fn(async (batch: { text: string }[]) => { lines.push(...batch.map(line => line.text)); return {}; }),
        partyChoice, passWithoutFight,
    } as unknown as BossEncounterContext;
    return { ctx, lines, destroy, mewSprite, stripeWipe, passWithoutFight, partyChoice };
}

describe('Mew first-visit party quiz', () => {
    it('registers the quiz on the Buried Relic first visit only', () => {
        expect(bossEncounter('buried-relic').first.intro).toBe(playMewIntro);
        expect(bossEncounter('buried-relic').revisit).not.toBe(GUARDIAN_TEMPLATE_SHORT);
        expect(bossEncounter('buried-relic').revisit.intro).not.toBe(playMewIntro);
    });
    it.each(['fight', 'tie'] as const)('offer %s starts the normal fight', async mode => {
        const h = harness(mode);
        await playMewIntro(h.ctx);
        expect(h.partyChoice).toHaveBeenCalledTimes(1);
        expect(h.partyChoice.mock.calls[0][0].tieBreak).toBe('story.act1.mew.offer.fight');
        // The reveal beat over Mew, before its first line (owner R11).
        expect(h.ctx.director.exclaim).toHaveBeenCalledExactlyOnceWith(h.mewSprite);
        expect(h.ctx.sfx.play).toHaveBeenCalledWith('EVT_Fade_White', { volume: 0.36 });
        expect(h.stripeWipe).toHaveBeenCalledOnce();
        expect(h.passWithoutFight).not.toHaveBeenCalled();
        expect(h.destroy).toHaveBeenCalledOnce();
    });
    it.each([1, 2, 3])('wrong answer or tie at q%s reveals failure and starts the fight immediately', async wrongAt => {
        const h = harness('quiz', wrongAt);
        await playMewIntro(h.ctx);
        expect(h.partyChoice).toHaveBeenCalledTimes(wrongAt + 1);
        const ballots = h.partyChoice.mock.calls.slice(1).map(([choice]) => choice);
        for (const [index, ballot] of ballots.entries()) {
            const question = drawMewQuestions(42)[index];
            expect(ballot.tieBreak).not.toBe(mewQuestionKey(`${question.id}.${question.correctKey}`));
            expect(ballot.optionKeys).toContain(ballot.tieBreak);
        }
        expect(h.lines.slice(-2)).toEqual(['story.act1.mew.wrong', 'story.act1.mew.taunt']);
        expect(h.stripeWipe).toHaveBeenCalledOnce();
        expect(h.passWithoutFight).not.toHaveBeenCalled();
    });
    // The browser walks the passing branch (e2e boss-encounters). A failing
    // reply there is a real vote, so every wrong option counts, not only the
    // tie-break the harness above returns.
    it.each([1, 2, 3])('every wrong reply at q%s ends the quiz on the fight whiteout', async at => {
        const question = drawMewQuestions(42)[at - 1];
        for (const wrong of question.optionKeys.filter(option => option !== question.correctKey)) {
            const h = harness('quiz');
            h.partyChoice.mockImplementation(async (choice: BossPartyChoice) => {
                if (choice.step === 'offer') return 'story.act1.mew.offer.quiz';
                const asked = drawMewQuestions(42)[Number(choice.step.slice(1)) - 1];
                return mewQuestionKey(`${asked.id}.${choice.step === `q${at}` ? wrong : asked.correctKey}`);
            });
            await playMewIntro(h.ctx);
            expect(h.partyChoice.mock.calls.map(([choice]) => choice.step)).toEqual(
                ['offer', 'q1', 'q2', 'q3'].slice(0, at + 1));
            expect(h.lines.slice(-2)).toEqual(['story.act1.mew.wrong', 'story.act1.mew.taunt']);
            expect(h.passWithoutFight).not.toHaveBeenCalled();
            // Mew's own quiz track, then its own fight (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`).
            expect(h.ctx.music.play).toHaveBeenNthCalledWith(1, BOSS_INTRO_BGM['buried-relic'].track, { fadeInMs: 400, crossfadeMs: 300 });
            expect(h.ctx.music.play).toHaveBeenLastCalledWith(BOSS_FIGHT_BGM['buried-relic'].track, { fadeInMs: 200 });
            expect(h.stripeWipe).toHaveBeenCalledOnce();
            expect(h.ctx.director.fadeToWhite).toHaveBeenLastCalledWith(450);
            expect(h.ctx.director.clearStripes).toHaveBeenCalledOnce();
            expect(h.destroy).toHaveBeenCalledOnce();
        }
    });
    it('passes with one Reviver Seed only after all three correct answers', async () => {
        const h = harness();
        await playMewIntro(h.ctx);
        expect(h.partyChoice.mock.calls.map(([choice]) => choice.step)).toEqual(['offer', 'q1', 'q2', 'q3']);
        expect(h.lines.filter(key => key === 'story.act1.mew.right')).toHaveLength(3);
        expect(h.passWithoutFight).toHaveBeenCalledExactlyOnceWith({ gift: MEW_GIFT });
        expect(h.stripeWipe).not.toHaveBeenCalled();
        expect(h.destroy).toHaveBeenCalledOnce();
    });
    it('draws distinct questions reproducibly without touching gameplay RNG', () => {
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        for (const seed of [0, 42, -1, 123456]) {
            const drawn = drawMewQuestions(seed);
            expect(drawn).toEqual(drawMewQuestions(seed));
            expect(new Set(drawn.map(q => q.id)).size).toBe(3);
            expect(drawn.every(q => MEW_QUESTIONS.includes(q))).toBe(true);
        }
        expect(drawMewQuestions(0)).not.toEqual(drawMewQuestions(42));
        expect(gameplay).not.toHaveBeenCalled();
    });
    it('requires the authoritative run seed instead of inventing one', async () => {
        const h = harness();
        delete (h.ctx as BossEncounterContext & { runSeed?: number }).runSeed;
        await expect(playMewIntro(h.ctx)).rejects.toThrow('shared runSeed');
        expect(h.partyChoice).not.toHaveBeenCalled();
    });
});


describe('Mew visit cancellation', () => {
    it.each(['walk', 'white', 'spawn', 'from-white', 'say', 'choice', 'stripe', 'pass'] as const)(
        'does not continue a %s awaited before shutdown', async phase => {
            const h = harness(phase === 'stripe' ? 'fight' : 'quiz');
            let active = true;
            h.ctx.isActive = () => active;
            let resolve!: () => void;
            const pending = new Promise<void>(done => { resolve = done; });
            const entered = vi.fn();
            let enter!: () => void;
            const entering = new Promise<void>(done => { enter = done; });
            const hold = async () => { entered(); enter(); await pending; };
            if (phase === 'walk') h.ctx.walkAlliesTo = vi.fn(hold);
            if (phase === 'white') h.ctx.director.fadeToWhite = vi.fn(hold);
            if (phase === 'from-white') h.ctx.director.fadeFromWhite = vi.fn(hold);
            if (phase === 'spawn') {
                const spawn = h.ctx.spawnLoneBoss;
                h.ctx.spawnLoneBoss = async pos => { await hold(); return spawn(pos); };
            }
            if (phase === 'say') h.ctx.say = vi.fn(async () => { await hold(); return {}; });
            if (phase === 'choice') {
                const choice = h.ctx.partyChoice;
                h.ctx.partyChoice = async ballot => { const result = choice(ballot); await hold(); return result; };
            }
            if (phase === 'stripe') h.ctx.director.stripeWipe = vi.fn(hold);
            if (phase === 'pass') {
                const pass = h.ctx.passWithoutFight;
                h.ctx.passWithoutFight = async options => { await pass(options); await hold(); };
            }
            const playing = playMewIntro(h.ctx);
            // The actual awaited stage acknowledges entry; no clocks or gameplay RNG.
            await entering;
            expect(entered).toHaveBeenCalledOnce();
            active = false;
            h.ctx.player.turnLocked = true; // a later visit's lock must survive old cleanup
            resolve();
            await playing;
            expect(h.ctx.player.turnLocked).toBe(true);
            expect(h.passWithoutFight).toHaveBeenCalledTimes(phase === 'pass' ? 1 : 0);
            expect(h.ctx.music.stop).not.toHaveBeenCalled();
            if (!['choice', 'stripe', 'pass'].includes(phase)) expect(h.partyChoice).not.toHaveBeenCalled();
            if (!['say', 'choice', 'stripe', 'pass'].includes(phase)) expect(h.ctx.say).not.toHaveBeenCalled();
            expect(h.destroy).toHaveBeenCalledTimes(['spawn', 'from-white', 'say', 'choice', 'stripe', 'pass'].includes(phase) ? 1 : 0);
        },
    );

    it('skips every effect when invoked for an already-ended visit', async () => {
        const h = harness();
        h.ctx.isActive = () => false;
        await playMewIntro(h.ctx);
        expect(h.ctx.player.turnLocked).toBe(false);
        expect(h.ctx.music.play).not.toHaveBeenCalled();
        expect(h.ctx.spawnLoneBoss).not.toHaveBeenCalled();
        expect(h.ctx.say).not.toHaveBeenCalled();
    });

    it('restores the same visit input lock and disposes its actor if dialogue fails', async () => {
        const h = harness();
        h.ctx.isActive = () => true;
        h.ctx.say = vi.fn(async () => { throw new Error('dialogue failed'); });
        await expect(playMewIntro(h.ctx)).rejects.toThrow('dialogue failed');
        expect(h.ctx.player.turnLocked).toBe(false);
        expect(h.destroy).toHaveBeenCalledOnce();
    });
});
