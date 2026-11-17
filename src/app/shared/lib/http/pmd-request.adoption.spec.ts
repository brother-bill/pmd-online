import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * A new api-time call is the generated `Pmd*Service` through `pmdCall`
 * (`pmd-call.ts`). Every hand-built request (`pmdApiFetch` writing its own
 * timeout, body read and status ladder, or `pmdRequest` naming a path and
 * method the generated client already knows) is a copy the contract never
 * checks, and a fix to the shared path never reaches.
 *
 * The files below still make them, counted per form. The counts are
 * CEILINGS: a file may make fewer calls than listed, never more, and a file
 * not listed may make none. So a file moved onto `pmdCall` passes without an
 * edit here (take its row off, or lower it, in the same change all the same,
 * so the list says what is left), and a new hand-built request fails. A
 * caller with a real reason to hold the request itself (the clock times its
 * own round trip) keeps its row with that reason.
 */
interface Ceiling {
    pmdApiFetch?: number;
    pmdRequest?: number;
}

const CEILINGS: Readonly<Record<string, Ceiling>> = {
    // Follow-up: the clock measures the round trip around the fetch itself.
    'core/services/clock/server-clock.service.ts': { pmdApiFetch: 1 },
    'core/services/grant/gift.service.ts': { pmdRequest: 1 },
    'core/services/minecraft-link/minecraft-link.store.ts': { pmdRequest: 1 },
    'core/services/pmd-read/pmd-read.service.ts': { pmdRequest: 1 },
    'core/services/registry/registry.service.ts': { pmdApiFetch: 2 },
    'core/services/sync/sync.service.ts': { pmdApiFetch: 3 },
    'core/services/transfer/brobot-transfer.service.ts': { pmdRequest: 1 },
    'core/services/transfer/minecraft-transfer.service.ts': { pmdRequest: 1 },
    'core/services/unlock-ledger/unlock-ledger.service.ts': { pmdApiFetch: 1 },
    'features/dev-tools/services/debug-tools.service.ts': { pmdApiFetch: 1 },
    'features/dungeon/services/raid-schedule.service.ts': { pmdRequest: 1 },
    'features/dungeon/services/rescue-thanks.service.ts': { pmdApiFetch: 1 },
    'features/dungeon/services/rescue.service.ts': { pmdRequest: 2 },
    'features/home/services/friend-plots.service.ts': { pmdApiFetch: 1 },
    'features/home/services/home.service.ts': { pmdApiFetch: 4 },
    'features/multiplayer/services/friends.service.ts': { pmdApiFetch: 1 },
    'features/multiplayer/services/install-id.service.ts': { pmdApiFetch: 1 },
    'features/multiplayer/services/population.service.ts': { pmdApiFetch: 1 },
    'features/multiplayer/services/presence-heartbeat.service.ts': { pmdApiFetch: 1 },
    'features/multiplayer/services/turn-credentials.service.ts': { pmdRequest: 1 },
    'features/multiplayer/services/world-ticket.service.ts': { pmdRequest: 1 },
    'features/town/services/market.service.ts': { pmdRequest: 1 },
    'features/wiki/wiki-comments/wiki-comments.service.ts': { pmdApiFetch: 2 },
    'features/wiki/wiki-patch-notes/patch-notes.service.ts': { pmdApiFetch: 1 },
    'features/wiki/wiki-votes/wiki-votes.service.ts': { pmdRequest: 1 },
};

// Split so this file does not count itself.
const FORMS: Readonly<Record<keyof Ceiling, RegExp>> = {
    pmdApiFetch: new RegExp(`\\bpmdApi${'Fetch'}\\(`, 'g'),
    pmdRequest: new RegExp(`\\bpmd${'Request'}\\(`, 'g'),
};

describe('api-time requests go through the generated client', () => {
    const APP = join(import.meta.dirname, '../../..');
    const HTTP = join(APP, 'shared/lib/http');

    function sources(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return full === HTTP ? [] : sources(full);
            return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
        });
    }

    it.each(Object.keys(FORMS) as (keyof Ceiling)[])('calls %s only from the listed files, and no more often than listed', form => {
        const over: string[] = [];
        for (const file of sources(APP)) {
            const count = readFileSync(file, 'utf-8').match(FORMS[form])?.length ?? 0;
            const path = relative(APP, file);
            const ceiling = CEILINGS[path]?.[form] ?? 0;
            if (count > ceiling) over.push(`${path}: ${count} ${form}( calls, ceiling ${ceiling}`);
        }
        expect(over).toEqual([]);
    });
});
