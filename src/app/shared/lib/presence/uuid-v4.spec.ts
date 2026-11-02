import { afterEach, describe, expect, it, vi } from 'vitest';
import { UUID_V4, uuidV4 } from './uuid-v4';

describe('uuidV4', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('is a v4 UUID', () => {
        expect(uuidV4()).toMatch(UUID_V4);
    });

    it('is still a v4 UUID outside a secure context, where randomUUID is missing', () => {
        const real = globalThis.crypto;
        vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => real.getRandomValues(bytes) });
        const ids = new Set(Array.from({ length: 50 }, () => uuidV4()));
        expect(ids.size).toBe(50);
        for (const id of ids) expect(id).toMatch(UUID_V4);
    });
});
