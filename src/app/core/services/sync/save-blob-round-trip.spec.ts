import { PmdSaveBlobSchema, PmdStoryRecordSchema, PutSaveRequestSchema, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import { emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import type { PmdTownRecords } from '../database/database.service';

/**
 * What the save blob actually carries through a `parse()` (doc 21 §3.6 / M-A).
 *
 * `PmdSaveBlobSchema.parse()` runs on EVERY push (`buildSaveBlob`), and
 * `z.object` strips keys it does not declare — which is how the structured
 * story record and the bank balance were silently discarded before v2. The
 * same mechanism is what would silently discard the dojo's belts, so the
 * round trip is asserted here rather than assumed.
 *
 * `townRecords` is `z.unknown()` on the wire on purpose: the server stores it
 * opaquely, so the shape stays a client-side decision and a new facility ships
 * without an api-time redeploy. This spec pins BOTH halves of that bargain —
 * the client's records survive, and so does a key the contract has never
 * heard of.
 */

function baseBlob(overrides: Record<string, unknown> = {}) {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Test',
            money: 100,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: '2026-09-11T00:00:00.000Z',
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: '2026-09-11T00:00:00.000Z',
        },
        missions: [],
        savedAt: '2026-09-11T00:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...overrides,
    };
}

describe('save blob round trip', () => {
    it('carries the dojo record through verbatim — belts included', () => {
        const townRecords: PmdTownRecords = {
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            id: 'main',
            dojo: {
                ...emptyDojoRecord(),
                belts: ['white', 'yellow'],
                clears: { 'marowak-first': 3 },
                firstClearedAt: { 'marowak-first': '2026-09-10T12:00:00.000Z' },
                tickets: 7,
                marowakResident: true,
            },
            updatedAt: '2026-09-11T00:00:00.000Z',
        };

        const parsed = PmdSaveBlobSchema.parse(baseBlob({ townRecords }));

        // A black belt earned on a phone is still a black belt on a laptop
        expect(parsed.townRecords).toEqual(townRecords);
    });

    it('preserves a facility key the contract has never heard of', () => {
        // The reason townRecords is opaque: doc 19's later facilities must
        // round-trip before api-time has ever been redeployed for them.
        const townRecords = {
            id: 'main',
            dojo: emptyDojoRecord(),
            someFacilityFromALaterTicket: { standing: 4 },
            updatedAt: '2026-09-11T00:00:00.000Z',
        };

        const parsed = PmdSaveBlobSchema.parse(baseBlob({ townRecords })) as {
            townRecords: typeof townRecords;
        };

        expect(parsed.townRecords.someFacilityFromALaterTicket).toEqual({ standing: 4 });
    });

    it('keeps the story record and bank balance the same push used to strip', () => {
        // v2's reason for existing (M-A). The dojo rides the same push, so a
        // regression here takes the belts down with it.
        const parsed = PmdSaveBlobSchema.parse(
            baseBlob({
                profile: {
                    ...baseBlob().profile,
                    bankMoney: 2500,
                    heroRosterId: 'hero-1',
                    partnerRosterId: 'partner-1',
                    story: {
                        beats: { 'spine.act1.lugia': true },
                        choices: { 'spine.bidoof-savings': 'take' },
                        witnessed: {},
                    },
                },
                townRecords: { id: 'main', dojo: emptyDojoRecord(), updatedAt: 'now' },
            }),
        );

        expect(parsed.profile.bankMoney).toBe(2500);
        expect(parsed.profile.story?.beats['spine.act1.lugia']).toBe(true);
        expect(parsed.profile.heroRosterId).toBe('hero-1');
        // …and the dojo still came along for the ride
        expect(parsed.townRecords).toBeDefined();
    });

    it("keeps the story's own two names, a story key the contract does not declare (owner 2027-01-02)", () => {
        const story = { v: 3, beats: {}, choices: {}, witnessed: {}, names: { player: 'Ash', partner: 'Misty' } };
        const blob = baseBlob({ profile: { ...baseBlob().profile, story } });
        expect(Object.keys(PmdStoryRecordSchema.shape)).not.toContain('names');
        // The push this build validates, and the body api-time validates with the same schemas.
        expect(PmdSaveBlobSchema.parse(blob).profile.story).toEqual(story);
        expect(PutSaveRequestSchema.parse(blob).profile.story).toEqual(story);
    });

    it('accepts a v1 blob, which simply has no town records yet', () => {
        // SUPPORTED_SAVE_SCHEMA_VERSIONS: a v2 client must still read back a
        // v1 snapshot the server is holding. Pre-dojo, so townRecords is
        // absent — importBlob re-creates the doc on the next facility visit.
        const parsed = PmdSaveBlobSchema.parse(baseBlob({ schemaVersion: 1 }));
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.townRecords).toBeUndefined();
    });
});
