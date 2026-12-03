import { expectedNetworkKind } from '../../../core/services/crash-report/expected-network';
import { LINK_DEGRADED_KINDS } from '../lib/link-health';
import { CONNECTIVITY_WHERE, DROP_CAUSES, FAILURE_CATEGORIES, connectionFailedMessage, linkDroppedMessage } from './mp-event-log.service';
import { LINK_HEALTH_WHERE, linkDegradedMessage } from './party-link-health.service';

/**
 * `expected-network.ts` repeats the party's report strings, because `core/`
 * may not import a feature. These hold its rows to the messages the party
 * code actually builds, so a renamed message cannot slip off the budget
 * (owner 2026-12-03).
 */
describe('expected-network kinds (the party\'s reports)', () => {
    it('a pairing nobody answered, or no route connected, is the network\'s; a password or a join error is not', () => {
        const kinds = FAILURE_CATEGORIES.map(category => [category, expectedNetworkKind(CONNECTIVITY_WHERE, connectionFailedMessage(category))]);
        expect(Object.fromEntries(kinds)).toEqual({
            password: null,
            pairing: 'party-failed:pairing',
            'join-error': null,
            unavailable: null,
            'no-peer': 'party-failed:no-peer',
        });
    });

    it('every link drop but a graceful one (a breadcrumb already) is a kind', () => {
        const kinds = DROP_CAUSES.map(cause => [cause, expectedNetworkKind(CONNECTIVITY_WHERE, linkDroppedMessage(cause))]);
        expect(Object.fromEntries(kinds)).toEqual({
            graceful: null,
            'ice-disconnected': 'party-drop:ice-disconnected',
            'ice-failed': 'party-drop:ice-failed',
            unbound: 'party-drop:unbound',
            stalled: 'party-drop:stalled',
        });
    });

    it('every link-health trip is a kind of its own', () => {
        for (const kind of LINK_DEGRADED_KINDS) {
            expect(expectedNetworkKind(LINK_HEALTH_WHERE, linkDegradedMessage(kind))).toBe(`link-degraded:${kind}`);
        }
    });

    it('the same message under another where is not a kind', () => {
        expect(expectedNetworkKind('party/other', connectionFailedMessage('no-peer'))).toBeNull();
    });
});
