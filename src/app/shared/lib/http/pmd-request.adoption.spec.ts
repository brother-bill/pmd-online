import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * `pmdRequest` is the request path for api-time (audit PMD-07). A service
 * that calls `pmdApiFetch` itself writes its own timeout, body read and
 * status ladder, and that is the copy a fix to the shared one never reaches.
 *
 * The files below still do, counted. The list only SHRINKS: a file moved onto
 * `pmdRequest` comes off it (the spec fails until it does, so the count stays
 * true), and a new direct caller fails here. A caller with a real reason to
 * hold the `Response` itself (the clock times its own round trip) is listed
 * with that reason when its folder's move lands.
 */
const DIRECT_CALLERS: Readonly<Record<string, number>> = {
    // Follow-up: the clock measures the round trip around the fetch itself.
    'core/services/clock/server-clock.service.ts': 1,
    'features/dev-tools/services/debug-tools.service.ts': 1,
    'features/multiplayer/services/friends.service.ts': 1,
    'features/home/services/friend-plots.service.ts': 1,
    'features/home/services/home.service.ts': 4,
    'features/multiplayer/services/install-id.service.ts': 1,
    'features/multiplayer/services/population.service.ts': 1,
    'features/multiplayer/services/presence-heartbeat.service.ts': 1,
    'core/services/registry/registry.service.ts': 2,
    'features/dungeon/services/rescue-thanks.service.ts': 1,
    'core/services/sync/sync.service.ts': 3,
    'core/services/unlock-ledger/unlock-ledger.service.ts': 1,
    'features/wiki/wiki-comments/wiki-comments.service.ts': 2,
    'features/wiki/wiki-patch-notes/patch-notes.service.ts': 1,
};

describe('api-time requests go through pmdRequest', () => {
    const APP = join(import.meta.dirname, '../../..');
    const HTTP = join(APP, 'shared/lib/http');

    function sources(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return full === HTTP ? [] : sources(full);
            return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
        });
    }

    it('calls pmdApiFetch directly only from the counted files, and no more often', () => {
        // Split so this file does not count itself.
        const call = new RegExp(`\\bpmdApi${'Fetch'}\\(`, 'g');
        const found: Record<string, number> = {};
        for (const file of sources(APP)) {
            const count = readFileSync(file, 'utf-8').match(call)?.length ?? 0;
            if (count > 0) found[relative(APP, file)] = count;
        }
        expect(found).toEqual(DIRECT_CALLERS);
    });
});
