import { KNOWN_BROKEN_SIGNALING_RELAYS, PARTY_SIGNALING_RELAYS } from './signaling.config';

/**
 * The pinned signaling relays (doc 49 §2). Whether a relay is ALIVE can only
 * be checked on the network, with `pnpm run probe:signaling`. These specs
 * check the rules the list must keep between probes.
 */
describe('party signaling relays', () => {
    it('are secure WebSocket URLs, each listed once', () => {
        for (const url of PARTY_SIGNALING_RELAYS) expect(url).toMatch(/^wss:\/\/[a-z0-9.-]+(\/\S*)?$/);
        expect(new Set(PARTY_SIGNALING_RELAYS).size).toBe(PARTY_SIGNALING_RELAYS.length);
    });

    it('never include a relay a probe proved unable to signal', () => {
        for (const broken of KNOWN_BROKEN_SIGNALING_RELAYS) {
            expect(PARTY_SIGNALING_RELAYS).not.toContain(broken);
        }
    });

    it('keep enough independent relays that one outage cannot stop pairing', () => {
        // Any one open relay pairs a party. Three means two can be down at
        // the same time, which the 2026-09-25 probe showed is ordinary. Counted
        // by domain (the last two labels, which is right for every relay listed
        // today), so two hosts of one operator count once.
        const domains = new Set(
            PARTY_SIGNALING_RELAYS.map(url => new URL(url).hostname.split('.').slice(-2).join('.')),
        );
        expect(domains.size).toBeGreaterThanOrEqual(3);
    });
});
