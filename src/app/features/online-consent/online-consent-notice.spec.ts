import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ONLINE_CONSENT_VERSION } from '@singularity/pmd-contracts';
import { enText } from '../../../testing/en-pack';

/**
 * The online-play notice's English text is what a player agrees to, and
 * `ONLINE_CONSENT_VERSION` (pmd-contracts) is the number api-time records
 * their agreement against. The two must move together: a changed text under
 * the same number would count every player who accepted the old words as
 * having accepted the new ones.
 *
 * So the English text is pinned here by its SHA-256, one row per version.
 * When this fails because the notice was edited on purpose:
 *
 * 1. bump `ONLINE_CONSENT_VERSION` in `libs/pmd-shared/pmd-contracts/src/online-standing.ts`
 *    (api-time reads the same constant, so every player is asked again);
 * 2. add a row below for the new version with the hash this spec printed;
 * 3. update the es and ja translations, then `pnpm run i18n:state -- --mark`.
 *
 * Old rows stay: they are the record of which words each version meant.
 */
const NOTICE_SHA256_BY_VERSION: Readonly<Record<number, string>> = {
    1: '38e9d89cd153120857ce5aa6ecb1626c458b6370608a3923cdf58405b165fe1f',
};

describe('online-play notice', () => {
    it('is the text ONLINE_CONSENT_VERSION was pinned to', () => {
        const hash = createHash('sha256').update(enText('online_consent.notice'), 'utf8').digest('hex');
        expect(
            NOTICE_SHA256_BY_VERSION[ONLINE_CONSENT_VERSION],
            `no notice hash is pinned for ONLINE_CONSENT_VERSION ${ONLINE_CONSENT_VERSION}: add the row ${ONLINE_CONSENT_VERSION}: '${hash}'`,
        ).toBeDefined();
        expect(
            hash,
            `online_consent.notice in en.json changed without a bump of ONLINE_CONSENT_VERSION (still ${ONLINE_CONSENT_VERSION}); see this spec's header`,
        ).toBe(NOTICE_SHA256_BY_VERSION[ONLINE_CONSENT_VERSION]);
    });

    it('carries the owner\'s words', () => {
        expect(enText('online_consent.notice')).toBe(
            'Online saves are scanned for unusual activity; a failed scan can lead to items/progress being rolled back or the account reset.',
        );
    });
});
