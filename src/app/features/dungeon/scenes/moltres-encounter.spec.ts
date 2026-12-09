import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { BossEncounterContext, BossPartyChoice } from './boss-cutscene';
import { moltresEncounter, MOLTRES_QUARREL_CHOICE_ID, MOLTRES_SIDES } from './moltres-encounter';
import type { MoltresSide } from './moltres-encounter';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { buildVoteResult } from '../../multiplayer/lib/party-vote';
import { bossEncounterScript, GUARDIAN_TEMPLATE_SHORT } from '../config/boss-encounters.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { BOSS_FIGHT_BGM, BOSS_OUTRO_BGM } from '../../../shared/config/music-registry';
import { StoryStateService } from '../../story/services/story-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import type { PmdProfile } from '../../../core/services/database/database.service';

function harness(side: MoltresSide) {
    const said: string[] = [];
    const actor = () => ({ sprite: { x: 0, y: 0 }, destroy: vi.fn() });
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
        // Mt. Blaze's dungeon level: its reward is 500 on the curve.
        dungeonLevel: 6,
        script: new StoryScript({ instant: key => key }, { hero: speaker, partner: speaker }),
        director: {
            fadeToWhite: vi.fn(async () => undefined), fadeFromWhite: vi.fn(async () => undefined),
            flashWhite: vi.fn(async () => undefined), stripeWipe: vi.fn(async () => undefined),
            clearStripes: vi.fn(), exclaim: vi.fn(async () => undefined),
            rumble: vi.fn(() => 0),
        },
        music: { play: vi.fn(), stop: vi.fn(async () => undefined) },
        sfx: { play: vi.fn(async () => undefined) },
        player: { turnLocked: false, cinematicWalkTo: vi.fn(async () => undefined), face: vi.fn() },
        walkAlliesTo: vi.fn(async () => undefined), walkInTarget: { x: 5, y: 5 }, bossTile: { x: 5, y: 2 },
        spawnLoneBoss: vi.fn(async () => boss), spawn: vi.fn(async () => cameo),
        say: vi.fn(async (lines: StoryLine[]) => {
            said.push(...lines.map(line => line.text));
            return {};
        }),
        partyChoice: vi.fn(async (_choice: BossPartyChoice) => side as string),
        passWithoutFight: vi.fn(), awardMoney: vi.fn(),
        scene: { cameras: { main: {} } },
    };
    return { ctx, story, said, boss, cameo, play: moltresEncounter(story),
        context: ctx as unknown as BossEncounterContext };
}

/** The real story service over an in-memory profile: the record as saved. */
function savedStory() {
    let profile = { id: 'main' } as PmdProfile;
    const save = {
        getProfile: async () => profile,
        mutateProfile: async <T>(
            mutator: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T },
        ): Promise<T> => {
            const { patch, result } = mutator(profile);
            profile = { ...profile, ...patch };
            return result;
        },
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: {} },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    return { story: TestBed.inject(StoryStateService), profile: () => profile };
}

describe('the Mt. Blaze quarrel', () => {
    afterEach(() => vi.useRealTimers());
    it('continues the actual choice and fight when both presentation loaders stall, and destroys their late actors', async () => {
        vi.useFakeTimers();
        const h = harness('moltres');
        let boss!: (actor: typeof h.boss) => void;
        let visitor!: (actor: typeof h.cameo) => void;
        h.ctx.spawnLoneBoss.mockReturnValue(new Promise(resolve => { boss = resolve; }));
        h.ctx.spawn.mockReturnValue(new Promise(resolve => { visitor = resolve; }));
        const intro = h.play.intro(h.context);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs);
        await intro;
        expect(h.ctx.partyChoice).toHaveBeenCalledTimes(1);
        expect(h.story.setChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID, 'moltres');
        boss(h.boss); visitor(h.cameo);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
        expect(h.cameo.destroy).toHaveBeenCalledTimes(1);
        expect(h.ctx.partyChoice).toHaveBeenCalledTimes(1);
    });
    it('keeps the truthful vote and fight when a presentation loader rejects', async () => {
        const h = harness('zapdos');
        h.ctx.spawnLoneBoss.mockRejectedValue(new Error('asset unavailable'));
        h.ctx.spawn.mockRejectedValue(new Error('asset unavailable'));
        await h.play.intro(h.context);
        expect(h.story.setChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID, 'zapdos');
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
    });
    it('does not open dialogue or record a choice after shutdown during loading', async () => {
        vi.useFakeTimers();
        const h = harness('moltres');
        let active = true;
        Object.assign(h.ctx, { isActive: () => active });
        let finish!: (actor: typeof h.boss) => void;
        h.ctx.spawnLoneBoss.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const intro = h.play.intro(h.context);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.ctx.spawnLoneBoss).toHaveBeenCalledTimes(1);
        active = false;
        finish(h.boss);
        await intro;
        expect(h.ctx.say).not.toHaveBeenCalled();
        expect(h.ctx.partyChoice).not.toHaveBeenCalled();
        expect(h.story.setChoice).not.toHaveBeenCalled();
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
        expect(h.cameo.destroy).toHaveBeenCalledTimes(1);
    });
    it('bounds a stalled outro actor without duplicating the actual reward', async () => {
        vi.useFakeTimers();
        const h = harness('moltres');
        let finish!: (actor: typeof h.boss) => void;
        h.ctx.spawnLoneBoss.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const outro = h.play.outro(h.context);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs);
        await outro;
        expect(h.ctx.awardMoney).toHaveBeenCalledExactlyOnceWith(500);
        finish(h.boss);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
        expect(h.ctx.awardMoney).toHaveBeenCalledTimes(1);
    });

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
        // The reveal beat over Moltres, before its first line (owner R11).
        expect(h.ctx.director.exclaim).toHaveBeenCalledExactlyOnceWith(h.boss.sprite);
        expect(h.ctx.sfx.play).toHaveBeenCalledWith('EVT_Roar');
        expect(h.ctx.director.exclaim.mock.invocationCallOrder[0]).toBeLessThan(h.ctx.say.mock.invocationCallOrder[0]);
        // Zapdos' thunderclap: the one soft rumble, through the director.
        expect(h.ctx.director.rumble).toHaveBeenCalledWith('light', expect.anything());
        expect(h.ctx.director.flashWhite).toHaveBeenCalled();
        expect(h.cameo.destroy).toHaveBeenCalledTimes(1);
        expect(h.boss.destroy).toHaveBeenCalledTimes(1);
        expect(h.ctx.music.play).toHaveBeenLastCalledWith(BOSS_FIGHT_BGM['mt-blaze'].track, { fadeInMs: 200 });
        expect(h.ctx.director.fadeToWhite).toHaveBeenLastCalledWith(450);
        expect(h.story.setChoice.mock.invocationCallOrder[0]).toBeLessThan(h.ctx.director.stripeWipe.mock.invocationCallOrder[0]);
        expect(h.ctx.passWithoutFight).not.toHaveBeenCalled();
        await h.play.outro(h.context);
        expect(h.story.getChoice).toHaveBeenCalledWith(MOLTRES_QUARREL_CHOICE_ID);
        expect(h.said).toContain(`story.act1.moltres.outro.${side}`);
        // Its own after-battle track, not the reconciliation theme every outro shared (owner 2026-11-29).
        expect(h.ctx.music.play).toHaveBeenLastCalledWith(BOSS_OUTRO_BGM['mt-blaze'].track, { fadeInMs: 300, crossfadeMs: 300 });
        expect(h.ctx.awardMoney).toHaveBeenCalledWith(500);
        expect(h.story.setChoice).toHaveBeenCalledTimes(1);
    });

    // The browser sides with ONE bird (e2e boss-encounters); this is both
    // sides' save record, under the key the e2e reads back.
    it.each(MOLTRES_SIDES)('saves %s as spine.mt-blaze-quarrel and reads it back for the outro', async side => {
        const saved = savedStory();
        const h = harness(side);
        const play = moltresEncounter(saved.story);
        await play.intro(h.context);
        expect(saved.profile().story?.choices).toEqual({ 'spine.mt-blaze-quarrel': side });
        await play.outro(h.context);
        const other = side === 'moltres' ? 'zapdos' : 'moltres';
        expect(h.said).toContain(`story.act1.moltres.outro.${side}`);
        expect(h.said).not.toContain(`story.act1.moltres.outro.${other}`);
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

    it('gives revisits Moltres remembering, and keeps raids and the pit on the template', () => {
        expect(bossEncounterScript('mt-blaze', 'revisit', { storyGuardian: true, storyState: harness('moltres').story })).not.toBe(GUARDIAN_TEMPLATE_SHORT);
        expect(bossEncounterScript('mt-blaze', 'first', { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE_SHORT);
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
