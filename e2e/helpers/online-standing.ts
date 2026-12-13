import type { BrowserContext } from '@playwright/test';
import { ONLINE_CONSENT_VERSION, OnlineStandingSchema, type OnlineStanding } from '@singularity/pmd-contracts';

/**
 * api-time's online standing for a signed-in player in a cold context:
 * `GET /api/pmd/online/standing`, answered with the current online-play
 * notice already accepted and no ban.
 *
 * Every online mode a signed-in player opens goes through the online-play
 * gate first (`OnlineConsentService`), and the multiplayer specs that sign
 * their players in (`dojo-seal`, `zosma-party`, `boss-scene-party`) answer
 * every other `/api` call with a 503. With that 503 the gate finds no record
 * of consent and shows the notice in front of Create a party and Join, which
 * is not what those specs are about. Register this AFTER the catch-all 503:
 * Playwright runs the last matching route first.
 */
export async function routeOnlineStanding(context: BrowserContext, overrides: Partial<OnlineStanding> = {}): Promise<void> {
    const standing = OnlineStandingSchema.parse({
        consent: { version: ONLINE_CONSENT_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
        currentConsentVersion: ONLINE_CONSENT_VERSION,
        notices: [],
        ban: null,
        appealUrl: null,
        ...overrides,
    });
    await context.route('**/api/pmd/online/standing', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(standing) }));
}
