import {
    CLAIMED_RESCUE_KEEP_DAYS,
    claimedHistoryOverflow,
    isStoryMissionDoc,
    staleClaimedRescueJobs,
} from './claimed-history';
import type { LedgerDocLike } from './claimed-history';

/**
 * Claimed history in the mission ledger (Sentry PMD-ONLINE-CV, 2026-12-16):
 * board rescues past a week go, code rescues and story quests stay, and the
 * safety net brings an over-cap ledger back under it.
 */

const NOW = Date.parse('2026-12-16T15:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function doc(id: string, over: Partial<LedgerDocLike> = {}): LedgerDocLike {
    return {
        id,
        boardDate: '',
        status: 'claimed',
        acceptedAt: new Date(NOW - DAY).toISOString(),
        missionJson: { kind: id.startsWith('story-') ? 'story' : id.startsWith('daily-') ? 'daily' : 'player-rescue' },
        ...over,
    };
}

const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();

describe('staleClaimedRescueJobs', () => {
    it('drops claimed board rescues accepted more than a week ago and keeps the recent ones', () => {
        const docs = [
            doc('player-rescue-1', { acceptedAt: daysAgo(30) }),
            doc('player-rescue-2', { acceptedAt: daysAgo(CLAIMED_RESCUE_KEEP_DAYS + 0.01) }),
            doc('player-rescue-3', { acceptedAt: daysAgo(CLAIMED_RESCUE_KEEP_DAYS - 0.01) }),
            doc('player-rescue-4', { acceptedAt: daysAgo(0) }),
        ];
        expect(staleClaimedRescueJobs(docs, NOW).map(d => d.id)).toEqual(['player-rescue-1', 'player-rescue-2']);
    });

    it('keeps a code rescue, a rescue not yet claimed, a story quest and an unreadable acceptance', () => {
        const old = daysAgo(60);
        const docs = [
            doc('player-rescue-code-ABCDEFGHJKLMNPQRSTUV', { acceptedAt: old }),
            doc('player-rescue-5', { acceptedAt: old, status: 'accepted' }),
            doc('player-rescue-6', { acceptedAt: old, status: 'completed' }),
            doc('story-whismur-lost-sibling', { acceptedAt: old }),
            doc('player-rescue-7', { acceptedAt: 'not a time' }),
            doc('player-rescue-8', { acceptedAt: old, missionJson: { kind: 'story' } }),
        ];
        expect(staleClaimedRescueJobs(docs, NOW)).toEqual([]);
    });

    it('removes nothing when the clock cannot be read', () => {
        expect(staleClaimedRescueJobs([doc('player-rescue-1', { acceptedAt: daysAgo(30) })], Number.NaN)).toEqual([]);
    });
});

describe('isStoryMissionDoc', () => {
    it('reads the story prefix or the kind', () => {
        expect(isStoryMissionDoc(doc('story-cafe'))).toBe(true);
        expect(isStoryMissionDoc(doc('odd', { missionJson: { kind: 'story' } }))).toBe(true);
        expect(isStoryMissionDoc(doc('player-rescue-1'))).toBe(false);
        expect(isStoryMissionDoc(doc('daily-2026-12-16-1'))).toBe(false);
    });
});

describe('claimedHistoryOverflow', () => {
    it('drops nothing at or under the cap', () => {
        const docs = [doc('player-rescue-1'), doc('player-rescue-2')];
        expect(claimedHistoryOverflow(docs, 2)).toEqual([]);
        expect(claimedHistoryOverflow(docs, 3)).toEqual([]);
    });

    it('drops server-guarded history oldest first, code rescues only after it, and never a story quest or an open job', () => {
        const docs = [
            doc('story-a', { acceptedAt: daysAgo(90) }),
            doc('player-rescue-code-OLDEST', { acceptedAt: daysAgo(80) }),
            doc('player-rescue-1', { status: 'accepted', acceptedAt: daysAgo(70) }),
            doc('player-rescue-2', { acceptedAt: daysAgo(3) }),
            doc('daily-2026-12-10-1', { boardDate: '2026-12-10', acceptedAt: daysAgo(6) }),
            doc('player-rescue-3', { acceptedAt: daysAgo(1) }),
            doc('player-rescue-code-NEWER', { acceptedAt: daysAgo(2) }),
        ];
        expect(claimedHistoryOverflow(docs, 4).map(d => d.id)).toEqual([
            'daily-2026-12-10-1',
            'player-rescue-2',
            'player-rescue-3',
        ]);
        expect(claimedHistoryOverflow(docs, 2).map(d => d.id)).toEqual([
            'daily-2026-12-10-1',
            'player-rescue-2',
            'player-rescue-3',
            'player-rescue-code-OLDEST',
            'player-rescue-code-NEWER',
        ]);
    });

    it('takes an unreadable acceptance before a dated one, and stops at the claimed history it has', () => {
        const docs = [
            doc('player-rescue-1', { acceptedAt: daysAgo(1) }),
            doc('player-rescue-2', { acceptedAt: '' }),
            doc('story-a'),
            doc('daily-2026-12-16-1', { boardDate: '2026-12-16', status: 'accepted' }),
        ];
        expect(claimedHistoryOverflow(docs, 3).map(d => d.id)).toEqual(['player-rescue-2']);
        expect(claimedHistoryOverflow(docs, 0).map(d => d.id)).toEqual(['player-rescue-2', 'player-rescue-1']);
    });
});
