import { createHmac } from 'node:crypto';
import {
    LAYOUT_SALT_MESSAGE_PREFIX,
    LAYOUT_SEED_MESSAGE_PREFIX,
    LAYOUT_SEED_VECTORS,
    layoutSaltMessage,
    layoutSeedFromDigest,
    layoutSeedMessage,
} from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION } from './generator-version';

/**
 * The layout salt's derivation is part of what an expedition code promises
 * (generator 17, doc 87 §9.2.4).
 *
 * Since v17 an expedition's floors are built from a LAYOUT seed that
 * api-time derives from the PUBLIC seed a code carries:
 * `HMAC(salt_V, "pmd-layout:v1:expedition:" + P)`, first four bytes, with
 * `salt_V = HMAC(master, "pmd-layout-salt:v1:" + V)`. That happens before
 * any floor is built, so `floor-purity.spec.ts`, which pins the floors built
 * FROM a layout seed, cannot see it move. This spec pins it instead.
 *
 * If it goes red, the derivation changed: every public seed now names other
 * floors, and an outstanding code would walk them under its own name. Bump
 * `GENERATOR_VERSION` (its "When to bump"), with its history entry and a
 * `SEEDED_GENERATOR_PINS` row, and only then re-pin what is below.
 */
describe('the layout salt is generator ' + String(GENERATOR_VERSION) + "'s", () => {
    it('keeps its v1 message formats and the expedition tag', () => {
        expect(LAYOUT_SALT_MESSAGE_PREFIX).toBe('pmd-layout-salt:v1:');
        expect(LAYOUT_SEED_MESSAGE_PREFIX).toBe('pmd-layout:v1:');
        expect(layoutSaltMessage(17)).toBe('pmd-layout-salt:v1:17');
        expect(layoutSeedMessage('expedition', 123456789)).toBe('pmd-layout:v1:expedition:123456789');
        expect(layoutSeedMessage('expedition', 4294967295)).toBe('pmd-layout:v1:expedition:4294967295');
    });

    it('reads the first four bytes of the digest, big-endian and unsigned', () => {
        expect(layoutSeedFromDigest(Uint8Array.from([0x12, 0x34, 0x56, 0x78, 0xff]))).toBe(0x12345678);
        expect(layoutSeedFromDigest(Uint8Array.from([0xff, 0xff, 0xff, 0xff]))).toBe(0xffffffff);
    });

    it("derives the contracts' golden expedition seeds, which api-time's HMAC answers", () => {
        const expedition = LAYOUT_SEED_VECTORS.seeds.filter(vector => vector.domain === 'expedition');
        expect(expedition.length).toBeGreaterThan(0);
        for (const vector of expedition) {
            const salt = createHmac('sha256', LAYOUT_SEED_VECTORS.masterSecret).update(layoutSaltMessage(vector.generator)).digest();
            const digest = createHmac('sha256', salt).update(layoutSeedMessage('expedition', vector.input)).digest();
            expect(layoutSeedFromDigest(digest), `${vector.generator}:${vector.input}`).toBe(vector.layoutSeed);
        }
    });

    it('pins one salted seed as a literal, so vectors rewritten in passing still show', () => {
        const salt = createHmac('sha256', LAYOUT_SEED_VECTORS.masterSecret).update(layoutSaltMessage(16)).digest();
        const digest = createHmac('sha256', salt).update(layoutSeedMessage('expedition', 123456789)).digest();
        expect(layoutSeedFromDigest(digest)).toBe(1216857445);
    });
});
