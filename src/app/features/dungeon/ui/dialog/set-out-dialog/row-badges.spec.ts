import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { ROW_BADGE_CAP, ROW_BADGE_ORDER, requestsSpoken, rowBadges, type RowBadgeKey, type RowBadgeState } from './row-badges';

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const NEXT = 'Next for the story. Find the lost Caterpie.';
const NONE: RowBadgeState = { next: false, nextSpoken: NEXT, storyWaits: false, requests: null, cleared: false };

/**
 * A row's badges (#6365 item 2): at most two, in the order ⚑ Next, ✦ Story
 * waits, ▤ requests (story quests + board + taken as ONE count), ★ Cleared.
 */
describe('rowBadges', () => {
    it('the order is Next, Story waits, Requests, Cleared, and the cap is two', () => {
        expect(ROW_BADGE_ORDER).toEqual(['next', 'story', 'requests', 'cleared']);
        expect(ROW_BADGE_CAP).toBe(2);
    });

    const ALL = { story: 1, board: 1, taken: 1 };
    it.each<{ name: string; state: Partial<RowBadgeState>; shown: RowBadgeKey[]; more: RowBadgeKey[] }>([
        { name: 'nothing', state: {}, shown: [], more: [] },
        { name: 'cleared only', state: { cleared: true }, shown: ['cleared'], more: [] },
        { name: 'requests only', state: { requests: { story: 0, board: 2, taken: 0 } }, shown: ['requests'], more: [] },
        { name: 'requests and cleared', state: { requests: ALL, cleared: true }, shown: ['requests', 'cleared'], more: [] },
        { name: 'story waits and cleared', state: { storyWaits: true, cleared: true }, shown: ['story', 'cleared'], more: [] },
        {
            name: 'story waits, requests, cleared: Cleared drops',
            state: { storyWaits: true, requests: ALL, cleared: true },
            shown: ['story', 'requests'],
            more: ['cleared'],
        },
        { name: 'Next and cleared', state: { next: true, cleared: true }, shown: ['next', 'cleared'], more: [] },
        {
            name: 'Next and requests: Next first',
            state: { next: true, requests: { story: 1, board: 0, taken: 0 } },
            shown: ['next', 'requests'],
            more: [],
        },
        {
            name: 'everything: Next and Story waits, the rest in words',
            state: { next: true, storyWaits: true, requests: ALL, cleared: true },
            shown: ['next', 'story'],
            more: ['requests', 'cleared'],
        },
        { name: 'zero counts are no requests', state: { requests: { story: 0, board: 0, taken: 0 } }, shown: [], more: [] },
    ])('$name', ({ state, shown, more }) => {
        const badges = rowBadges(t, { ...NONE, ...state });
        expect(badges.shown.map(badge => badge.key)).toEqual(shown);
        expect(badges.more.map(badge => badge.key)).toEqual(more);
        expect(badges.shown.length).toBeLessThanOrEqual(ROW_BADGE_CAP);
    });

    it('each badge is a glyph with its words for a screen reader', () => {
        const { shown, more } = rowBadges(t, {
            next: true,
            nextSpoken: NEXT,
            storyWaits: true,
            requests: { story: 1, board: 2, taken: 0 },
            cleared: true,
        });
        const byKey = Object.fromEntries([...shown, ...more].map(badge => [badge.key, badge]));
        expect(byKey['next']).toMatchObject({ glyph: '⚑', text: t('set_out.row.story_next_short'), spoken: NEXT });
        expect(byKey['story']).toMatchObject({ glyph: '✦', text: '', spoken: t('set_out.row.beacon') });
        expect(byKey['requests']).toMatchObject({ glyph: '▤', text: '3' });
        expect(byKey['cleared']).toMatchObject({ glyph: '★', text: '', spoken: t('set_out.row.cleared') });
        for (const badge of [...shown, ...more]) expect(badge.spoken).not.toBe('');
    });

    it('requests are ONE number on the row; the words list the parts', () => {
        const [badge] = rowBadges(t, { ...NONE, requests: { story: 1, board: 1, taken: 2 } }).shown;
        expect(badge.text).toBe('4');
        expect(badge.spoken).toBe(
            t('set_out.row.requests_many', {
                count: 4,
                parts: [
                    t('set_out.row.story', { count: 1 }),
                    t('set_out.row.board', { count: 1 }),
                    t('set_out.row.taken', { count: 2 }),
                ].join(', '),
            }),
        );
        expect(badge.spoken).toBe('4 requests: 1 side quest(s), 1 on the board, 2 taken');
    });

    it('one request reads in the singular; none reads as nothing', () => {
        expect(requestsSpoken(t, { story: 0, board: 0, taken: 1 })).toBe('1 request: 1 taken');
        expect(requestsSpoken(t, { story: 0, board: 0, taken: 0 })).toBe('');
        expect(requestsSpoken(t, null)).toBe('');
    });
});
