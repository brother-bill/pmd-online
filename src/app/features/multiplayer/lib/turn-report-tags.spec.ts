import { describe, expect, it } from 'vitest';
import { turnReportTags } from './turn-report-tags';

describe('turnReportTags (the 2026-12-07 party failure report)', () => {
    it('a signed-out guest whose join failed: no TURN offered, none used', () => {
        expect(turnReportTags({ offered: false, route: 'none', intent: 'join', fetch: 'signed-out' })).toEqual({
            turn_offered: 'no', turn_used: 'none', party_role: 'guest', account: 'signed-out',
        });
    });

    it('a signed-in host on a relayed link', () => {
        expect(turnReportTags({ offered: true, route: 'relayed', intent: 'create', fetch: 'ok' })).toEqual({
            turn_offered: 'yes', turn_used: 'yes', party_role: 'host', account: 'signed-in',
        });
    });

    it('a direct link is TURN not used, whatever was offered', () => {
        for (const route of ['direct-lan', 'direct-nat'] as const) {
            expect(turnReportTags({ offered: true, route, intent: 'join', fetch: 'ok' }).turn_used).toBe('no');
        }
    });

    it('any fetch outcome but signed-out means signed in: only a signed-in player is asked for', () => {
        for (const fetch of ['ok', 'unconfigured', 'timeout', 'error'] as const) {
            expect(turnReportTags({ offered: null, route: null, intent: null, fetch }).account).toBe('signed-in');
        }
    });

    it('unknown is said, not guessed', () => {
        expect(turnReportTags({ offered: null, route: 'unknown', intent: null, fetch: null })).toEqual({
            turn_offered: 'unknown', turn_used: 'unknown', party_role: 'unknown', account: 'unknown',
        });
        expect(turnReportTags({ offered: null, route: null, intent: null, fetch: null }).turn_used).toBe('unknown');
    });
});
