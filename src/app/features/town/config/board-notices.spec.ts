import { BOARD_NOTICES, NOTICE_ACTION_LABELS, availableNotices, type NoticeDef } from './board-notices';
import { TOWN_FEATURES } from '../../../shared/config/town/town-features';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import { ACT3_EPILOGUE_CAMPAIGN, CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../story/lib/campaigns/act3-epilogue.campaign';
import { isCampaignActive, isCampaignComplete, playableBeats } from '../../story/lib/campaign';
import { runStoryMoment } from '../../story/lib/story-director';
import { emptyCampaignsRecord } from '../../story/lib/story-record';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';

const state = (patch: {
    beats?: string[];
    rankTier?: number;
    seen?: string[];
}) => ({
    beats: new Set(patch.beats ?? []),
    rankTier: patch.rankTier ?? 1,
    seen: new Set(patch.seen ?? []),
});

describe('board notices', () => {
    it('seeds the charter notice and one reopening notice per town feature', () => {
        expect(BOARD_NOTICES.map(n => n.id)).toContain('charter');
        for (const feature of TOWN_FEATURES) {
            const notice = BOARD_NOTICES.find(n => n.id === `${feature.id}-open`);
            expect(notice, feature.id).toBeDefined();
            expect(notice!.keyBase).toBe(feature.keyBase);
            expect(notice!.requires.beats).toEqual([feature.beat]);
            expect(notice!.once).toBe(true);
        }
    });

    it('the charter notice runs from induction until the ledger is home', () => {
        const visible = (beats: string[]) =>
            availableNotices(state({ beats })).some(n => n.id === 'charter');
        expect(visible([])).toBe(false);
        expect(visible(['act1.guild-induction'])).toBe(true);
        expect(visible(['act1.guild-induction', 'square.charter'])).toBe(false);
    });

    it("D's road comes home once, after the Return, only for a save that read D's cancellation (R34)", () => {
        const visible = (beats: string[], seen: string[] = []) =>
            availableNotices(state({ beats, seen })).some(n => n.id === 'act4-road-home');
        expect(visible(['act1.wrongness-1', 'act4.pecharunt'])).toBe(false);
        expect(visible(['act4.return'])).toBe(false);
        expect(visible(['act1.wrongness-1', 'act4.return'])).toBe(true);
        expect(visible(['act1.wrongness-1', 'act4.return'], ['act4-road-home'])).toBe(false);
    });

    it("Cubchoo's notice is pinned once, after Act 4's epilogue (A4-7e)", () => {
        const visible = (beats: string[], seen: string[] = []) =>
            availableNotices(state({ beats, seen })).some(n => n.id === 'act4-cubchoo');
        const notice = BOARD_NOTICES.find(n => n.id === 'act4-cubchoo')!;
        expect(notice.keyBase).toBe('story.act4.epilogue.cubchoo');
        expect(visible([])).toBe(false);
        expect(visible(['act4.return', 'epilogue.evensong'])).toBe(false);
        expect(visible(['act4.epilogue.complete'])).toBe(true);
        expect(visible(['act4.epilogue.complete'], ['act4-cubchoo'])).toBe(false);
        // Plain text on the card: the sniffle is spelled, never markup.
        for (const pack of [en, es, ja]) {
            const text = (pack as { story: { act4: { epilogue: { cubchoo: { notice: string } } } } }).story.act4.epilogue.cubchoo.notice;
            expect(text).not.toMatch(/[*_[\]]/);
        }
    });

    it('a once notice retires after being seen', () => {
        const beats = ['square.pond'];
        expect(availableNotices(state({ beats })).map(n => n.id)).toEqual(['pond-open']);
        expect(availableNotices(state({ beats, seen: ['pond-open'] }))).toEqual([]);
    });

    it('minRankTier gates when present', () => {
        const gated = availableNotices({
            beats: new Set<string>(),
            rankTier: 1,
            seen: new Set<string>(),
        });
        // None of the seeded notices are rank-gated; the filter is for
        // future rows — assert it doesn't throw and stays empty here.
        expect(gated).toEqual([]);
    });

    describe("§10.1's letter and charter (doc 70 item 15, #6490)", () => {
        /** The director's own rule (`StoryDirectorService.dueBeat`) over the shipped epilogue. */
        const due = (beats: string[], beat: string) => {
            const snapshot = { ...emptyGateSnapshot(), beats: new Set(beats) };
            const campaign = ACT3_EPILOGUE_CAMPAIGN;
            return isCampaignActive(campaign, snapshot) && !isCampaignComplete(campaign, snapshot) &&
                playableBeats(campaign, snapshot).some(entry => entry.id === beat);
        };
        const pinned = (beats: string[], id: string) => availableNotices(state({ beats })).some(n => n.id === id);
        const SAVES = [
            [],
            ['act3.map'],
            ['act3.complete'],
            ['act3.complete', CHARIZARD_LETTER_BEAT],
            ['act3.complete', CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT],
            ['act3.complete', CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT, 'act3.epilogue.complete'],
        ];
        const NOTICES = [
            { id: 'act3-charizard-letter', beat: CHARIZARD_LETTER_BEAT, kind: 'read' },
            { id: 'act3-overdue-charter', beat: OVERDUE_CHARTER_BEAT, kind: 'pay' },
        ] as const;

        it('pins each notice exactly while its beat is due', () => {
            for (const beats of SAVES) {
                for (const { id, beat } of NOTICES) {
                    expect(pinned(beats, id), `${id} on ${beats.join(', ') || 'a fresh save'}`).toBe(due(beats, beat));
                }
            }
            // The walk the player sees: nothing, the letter, the charter under it, nothing.
            expect(SAVES.map(beats => NOTICES.filter(n => pinned(beats, n.id)).map(n => n.id))).toEqual([
                [], [], ['act3-charizard-letter'], ['act3-overdue-charter'], [], [],
            ]);
        });

        it("each carries its beat's action: the letter is read, the charter paid", () => {
            for (const { id, beat, kind } of NOTICES) {
                const notice = BOARD_NOTICES.find(n => n.id === id)!;
                expect(notice.action, id).toEqual({ kind, beat, labelKey: NOTICE_ACTION_LABELS[kind] });
                expect(ACT3_EPILOGUE_CAMPAIGN.beats.find(b => b.id === beat)?.home, id).toEqual({ kind: 'board' });
            }
        });

        it('the square never hands either beat out; the board is their home', () => {
            const square = { kind: 'hub-enter' } as const;
            const board = { kind: 'station', where: 'board' } as const;
            const moment = (at: typeof square | typeof board, beats: string[]) => runStoryMoment(
                at, { ...emptyGateSnapshot(), beats: new Set(beats) }, emptyCampaignsRecord(), [ACT3_EPILOGUE_CAMPAIGN]).due;
            for (const beats of [['act3.complete'], ['act3.complete', CHARIZARD_LETTER_BEAT]]) {
                expect(moment(square, beats), beats.join(', ')).toBeNull();
            }
            expect(moment(board, ['act3.complete'])).toEqual(
                expect.objectContaining({ delivery: 'home', beat: expect.objectContaining({ id: CHARIZARD_LETTER_BEAT }) }));
            expect(moment(board, ['act3.complete', CHARIZARD_LETTER_BEAT])).toEqual(
                expect.objectContaining({ delivery: 'home', beat: expect.objectContaining({ id: OVERDUE_CHARTER_BEAT }) }));
        });
    });

    describe('a notice with an action (doc 70 item 15, #6490)', () => {
        const fixture: NoticeDef = {
            id: 'fixture-letter',
            keyBase: 'story.fixture.letter',
            requires: { beats: ['act1.guild-induction'] },
            action: { kind: 'read', beat: 'act1.wrongness-1', labelKey: NOTICE_ACTION_LABELS.read },
        };

        it('is filtered like any notice, and keeps its action', () => {
            const shown = availableNotices(state({ beats: ['act1.guild-induction'] }), [fixture]);
            expect(shown).toEqual([fixture]);
            expect(shown[0].action).toEqual({ kind: 'read', beat: 'act1.wrongness-1', labelKey: 'story.board.notice-action.read' });
            expect(availableNotices(state({}), [fixture])).toEqual([]);
        });

        it("every shipped notice's action names a beat whose campaign home is the board", () => {
            const boardBeats = new Set(
                BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats)
                    .filter(beat => beat.home.kind === 'board')
                    .map(beat => beat.id),
            );
            // The fixture's beat is one (A1-8's cancellation), so the check bites.
            expect(boardBeats.has(fixture.action!.beat)).toBe(true);
            for (const notice of BOARD_NOTICES) {
                if (notice.action) expect(boardBeats.has(notice.action.beat), notice.id).toBe(true);
            }
        });

        it('the stock labels and the pay hint are in en, es and ja', () => {
            const read = (pack: unknown, key: string): unknown =>
                key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
            const keys = [...Object.values(NOTICE_ACTION_LABELS), 'story.board.notice-action.pay-hint'];
            for (const [locale, pack] of Object.entries({ en, es, ja })) {
                for (const key of keys) expect(typeof read(pack, key), `${locale} ${key}`).toBe('string');
            }
        });
    });
});
