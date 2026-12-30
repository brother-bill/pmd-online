import type { PlayerNotice } from '@singularity/pmd-contracts';
import { EN_PACK } from '../../../../testing/en-pack';
import { PlayerStandingSchema, restrictionNotice, restrictionReason } from './restriction';

const ID = '44444444-4444-4444-8444-444444444444';
const STANDING = { consent: null, currentConsentVersion: 1, notices: [] as PlayerNotice[], ban: null, appealUrl: null };
/** What api-time appends to the reason: the English of the three lines the game shows itself. */
const WORDS = (EN_PACK as unknown as { player_notices: { restriction: Record<'closed' | 'open' | 'appeal', string> } })
    .player_notices.restriction;
const SERVER_TEXT = `${WORDS.closed} ${WORDS.open} ${WORDS.appeal}`;

describe('the restriction in a standing', () => {
    it('is read when the server names one, and absent when it does not', () => {
        const restriction = { since: '2026-12-29T12:00:00.000Z', noticeId: ID };
        expect(PlayerStandingSchema.parse({ ...STANDING, restriction }).restriction).toEqual(restriction);
        expect(PlayerStandingSchema.parse({ ...STANDING, restriction: { since: null, noticeId: null } }).restriction)
            .toEqual({ since: null, noticeId: null });
        expect(PlayerStandingSchema.parse(STANDING).restriction).toBeUndefined();
    });

    it('finds the notice that explains it, and none for one set without a notice', () => {
        const notice: PlayerNotice = {
            id: ID, level: 'warning', createdAt: '2026-12-29T12:00:00.000Z', summary: 'Found.', changes: [],
            mustAcknowledge: true, acknowledgedAt: null,
        };
        const standing = { ...STANDING, notices: [notice] };
        expect(restrictionNotice({ ...standing, restriction: { since: null, noticeId: ID } })).toBe(notice);
        expect(restrictionNotice({ ...standing, restriction: { since: null, noticeId: null } })).toBeNull();
        expect(restrictionNotice(standing)).toBeNull();
    });
});

describe('the reason in a restriction notice', () => {
    it('drops what the server adds, which the game says in the player’s language', () => {
        expect(restrictionReason(`A value the game cannot give.\n\n${SERVER_TEXT}`)).toBe('A value the game cannot give.');
    });

    it('is the whole summary when it ends in anything else', () => {
        expect(restrictionReason('A value the game cannot give.')).toBe('A value the game cannot give.');
        expect(restrictionReason(`${SERVER_TEXT} And more.`)).toBe(`${SERVER_TEXT} And more.`);
    });
});
