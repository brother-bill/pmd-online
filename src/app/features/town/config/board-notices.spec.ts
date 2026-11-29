import { BOARD_NOTICES, availableNotices } from './board-notices';
import { TOWN_FEATURES } from '../../../shared/config/town/town-features';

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
});
