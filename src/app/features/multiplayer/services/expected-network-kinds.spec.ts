import { expectedNetworkKind, sentFromEveryDevice } from '../../../core/services/crash-report/expected-network';
import { LINK_DEGRADED_KINDS } from '../lib/link-health';
import { WORLD_UNAVAILABLE_WHERE, worldUnavailableBudgetMessage, type WorldUnavailableCause } from '../lib/world-availability';
import { CONNECTIVITY_WHERE, DROP_CAUSES, FAILURE_CATEGORIES, LINK_HELD_MESSAGE, connectionFailedMessage, linkDroppedMessage } from './mp-event-log.service';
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
            'no-signaling': 'party-failed:no-signaling',
        });
        // The owner's own-relay question is decided on this count (doc 49 §5).
        expect(sentFromEveryDevice('party-failed:no-signaling')).toBe(true);
        expect(sentFromEveryDevice('party-failed:no-peer')).toBe(false);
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

    it('a link an ICE restart held is a kind, on the same budget as the drops it stands beside', () => {
        expect(expectedNetworkKind(CONNECTIVITY_WHERE, LINK_HELD_MESSAGE)).toBe('party-held:ice-restart');
    });

    it('every link-health trip is a kind of its own', () => {
        for (const kind of LINK_DEGRADED_KINDS) {
            expect(expectedNetworkKind(LINK_HEALTH_WHERE, linkDegradedMessage(kind))).toBe(`link-degraded:${kind}`);
        }
    });

    it('Zosma unavailable for the weather is a kind; for the server\'s reasons it is not (2026-12-12)', () => {
        const causes: WorldUnavailableCause[] = [
            'socket-lost', 'directory-network', 'directory-timeout',
            'relay-restart', 'banned', 'directory-parse', 'directory-http-503', 'directory-http-404',
        ];
        const kinds = (online: boolean | null) =>
            Object.fromEntries(causes.map(cause => [cause, expectedNetworkKind(WORLD_UNAVAILABLE_WHERE, worldUnavailableBudgetMessage(cause, online))]));
        const online = {
            'socket-lost': 'world-unavailable:socket-lost',
            'directory-network': 'world-unavailable:directory-network',
            'directory-timeout': 'world-unavailable:directory-timeout',
            'relay-restart': null,
            banned: null,
            'directory-parse': null,
            'directory-http-503': null,
            'directory-http-404': null,
        };
        expect(kinds(true)).toEqual(online);
        expect(kinds(null)).toEqual(online);
        // Offline, anything but the server's own answer is the weather.
        expect(kinds(false)).toEqual({
            'socket-lost': 'world-unavailable:offline',
            'directory-network': 'world-unavailable:offline',
            'directory-timeout': 'world-unavailable:offline',
            'relay-restart': null,
            banned: null,
            'directory-parse': null,
            'directory-http-503': null,
            'directory-http-404': 'world-unavailable:offline',
        });
    });

    it('the same message under another where is not a kind', () => {
        expect(expectedNetworkKind('party/other', connectionFailedMessage('no-peer'))).toBeNull();
    });
});
