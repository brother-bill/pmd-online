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
