import { describe, expect, it, vi } from 'vitest';
import type { BossEncounterContext, BossPartyChoice } from './boss-cutscene';
import { moltresEncounter, MOLTRES_QUARREL_CHOICE_ID, MOLTRES_SIDES } from './moltres-encounter';
import type { MoltresSide } from './moltres-encounter';
import { StoryScript } from '../../../shared/lib/story/story-script';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { buildVoteResult } from '../../../shared/lib/multiplayer/party-vote';
import { bossEncounterScript, GUARDIAN_TEMPLATE } from '../../../shared/config/boss-encounters.config';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';

function harness(side: MoltresSide) {
    const said: string[] = [];
    const actor = () => ({ destroy: vi.fn() });
    const boss = actor();
    const cameo = actor();
    const story = {
        setChoice: vi.fn(async (_id: string, value: string) => { side = value as MoltresSide; }),
        getChoice: vi.fn(async () => side),
    };
    const speaker = { species: 'Riolu', dexNo: 447, name: 'Riolu' };
    const ctx = {
        boss: { species: 'Moltres', dexNo: 146 },
        dungeonId: 'mt-blaze', firstVisit: true,
        script: new StoryScript({ instant: key => key }, { hero: speaker, partner: speaker }),
        director: {
            fadeToWhite: vi.fn(async () => undefined), fadeFromWhite: vi.fn(async () => undefined),
            flashWhite: vi.fn(async () => undefined), stripeWipe: vi.fn(async () => undefined),
            clearStripes: vi.fn(),
        },
        music: { play: vi.fn(), stop: vi.fn(async () => undefined) },
        player: { turnLocked: false, cinematicWalkTo: vi.fn(async () => undefined), face: vi.fn() },
        walkAlliesTo: vi.fn(async () => undefined), walkInTarget: { x: 5, y: 5 }, bossTile: { x: 5, y: 2 },
        spawnLoneBoss: vi.fn(async () => boss), spawn: vi.fn(async () => cameo),
        say: vi.fn(async (lines: StoryLine[]) => {
            said.push(...lines.map(line => line.text));
            return {};
        }),
        partyChoice: vi.fn(async (_choice: BossPartyChoice) => side as string),
        passWithoutFight: vi.fn(), awardMoney: vi.fn(),
        scene: { cameras: { main: { shake: vi.fn() } } },
    };
    return { ctx, story, said, boss, cameo, play: moltresEncounter(story),
        context: ctx as unknown as BossEncounterContext };
}

describe('the Mt. Blaze quarrel', () => {
    it.each(MOLTRES_SIDES)('records %s before entering the normal fight, with its own challenge and outro', async side => {
        const h = harness(side);
        await h.play.intro(h.context);
        expect(h.ctx.partyChoice).toHaveBeenCalledWith({
            step: 'side', promptKey: 'story.act1.moltres.side',
            optionKeys: [...MOLTRES_SIDES], tieBreak: 'seeded',
            speaker: { species: 'Moltres', dexNo: 146, name: 'Moltres' },
        });
        expect(h.story.setChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID, side);
        expect(h.said).toContain(`story.act1.moltres.challenge.${side}`);
        expect(h.said).not.toContain(`story.act1.moltres.challenge.${side === 'moltres' ? 'zapdos' : 'moltres'}`);
        expect(h.ctx.spawn).toHaveBeenCalledWith('Zapdos', { x: 6, y: 2 });
        expect(h.ctx.say.mock.calls[0][0][1].speaker?.dexNo).toBe(145);
        expect(h.ctx.scene.cameras.main.shake).toHaveBeenCalled();
        expect(h.ctx.director.flashWhite).toHaveBeenCalled();
        expect(h.cameo.destroy).toHaveBeenCalledTimes(1);
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
        expect(h.ctx.music.play).toHaveBeenLastCalledWith(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
        expect(h.ctx.director.fadeToWhite).toHaveBeenLastCalledWith(450);
        expect(h.story.setChoice.mock.invocationCallOrder[0]).toBeLessThan(h.ctx.director.stripeWipe.mock.invocationCallOrder[0]);
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
        await h.play.outro(h.context);
        expect(h.story.getChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID);
        expect(h.said).toContain(`story.act1.moltres.outro.${side}`);
        expect(h.ctx.awardMoney).toHaveBeenCalledWith(1000);
        expect(h.story.setChoice).toHaveBeenCalledTimes(1);
    });

    it('uses the shared seeded tie verdict identically on two clients', async () => {
        const spec = { voteId: 'boss:shared-run:mt-blaze:side', options: [...MOLTRES_SIDES], tieBreak: 'seeded', seed: 2962 };
        const pick = buildVoteResult(spec, ['moltres', 'zapdos'], 'all-in').option;
        const clients = [harness('moltres'), harness('zapdos')];
        for (const h of clients) {
            h.ctx.partyChoice.mockImplementation(async choice => buildVoteResult({
                ...spec, options: choice.optionKeys, tieBreak: choice.tieBreak,
            }, ['moltres', 'zapdos'], 'all-in').option);
            await h.play.intro(h.context);
            expect(h.story.setChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID, pick);
            expect(h.said).toContain(`story.act1.moltres.challenge.${pick}`);
        }
        expect(MOLTRES_SIDES).toContain(pick);
    });

    it('binds the first-visit table row to the client story state when supplied', async () => {
        const h = harness('zapdos');
        const script = bossEncounterScript('mt-blaze', 'first', { storyGuardian: true, storyState: h.story });
        await script.intro(h.context);
        expect(h.story.setChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID, 'zapdos');
    });

    it('keeps revisits, raids and the pit on the template', () => {
        expect(bossEncounterScript('mt-blaze', 'revisit', { storyGuardian: true, storyState: harness('moltres').story })).toBe(GUARDIAN_TEMPLATE);
        expect(bossEncounterScript('mt-blaze', 'first', { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE);
    });

    it('cleans up both staged actors if the vote is cancelled', async () => {
        const h = harness('moltres');
        h.ctx.partyChoice.mockRejectedValue(new Error('cancelled'));
        await expect(h.play.intro(h.context)).rejects.toThrow('cancelled');
        expect(h.story.setChoice).not.toHaveBeenCalled();
        expect(h.cameo.destroy).toHaveBeenCalledTimes(1);
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
    });
});
