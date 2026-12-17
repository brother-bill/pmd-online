import { join, relative, sep } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';

/**
 * A new api-time call is a route definition from `@singularity/pmd-contracts`
 * through `pmdRoute` (`pmd-route.ts`). Every hand-built request (`pmdApiFetch`
 * writing its own timeout, body read and status ladder, or `pmdRequest`
 * naming a path and method a route already declares) is a copy the contract never
 * checks, and a fix to the shared path never reaches.
 *
 * The files below still make them, counted per form. The counts are
 * CEILINGS: a file may make fewer calls than listed, never more, and a file
 * not listed may make none. So a file moved onto `pmdRoute` passes without an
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
    'core/services/pmd-read/pmd-read.service.ts': { pmdRequest: 1 },
    // Stays: the Discord link start (`/auth/discord/link`, asked as JSON) has
    // no route definition in pmd-contracts or auth-contract.
    'core/services/auth/pmd-auth.service.ts': { pmdRequest: 1 },
    // Stays: the Twitch link start (`/auth/twitch/link`, asked as JSON) has
    // no route definition in pmd-contracts or auth-contract.
    'core/services/transfer/brobot-transfer.service.ts': { pmdRequest: 1 },
    'features/dev-tools/services/debug-tools.service.ts': { pmdApiFetch: 1 },
    // Follow-up: both have route definitions (`pmdLanterns`, `pmdStory`) and
    // merged on 2026-12-16 calling `pmdApiFetch` with the routes' paths, over
    // specs that stub `fetch`. Held at today's counts so main is green; the
    // move onto `pmdRoute` takes these rows off.
    'features/story/services/lantern-wall.service.ts': { pmdApiFetch: 2 },
    'features/story/services/story-suggestion.service.ts': { pmdApiFetch: 3 },
    // Stays: the heartbeat's POST carries `keepalive`, which HttpClient's XHR
    // backend cannot send.
    'features/multiplayer/services/presence-heartbeat.service.ts': { pmdApiFetch: 1 },
};

// Split so this file does not count itself.
const FORMS: Readonly<Record<keyof Ceiling, RegExp>> = {
    pmdApiFetch: new RegExp(`\\bpmdApi${'Fetch'}\\(`, 'g'),
    pmdRequest: new RegExp(`\\bpmd${'Request'}\\(`, 'g'),
};

describe('api-time requests go through route definitions', () => {
    const APP = join(import.meta.dirname, '../../..');
    const HTTP = join(APP, 'shared/lib/http');

    /** Every non-spec `.ts` under `dir`, but none under `shared/lib/http` (the seam itself). */
    function sources(dir: string): string[] {
        return appSourceFiles(dir, { extensions: ['.ts'] }).filter(file => !file.startsWith(HTTP + sep));
    }

    it.each(Object.keys(FORMS) as (keyof Ceiling)[])('calls %s only from the listed files, and no more often than listed', form => {
        const over: string[] = [];
        for (const file of sources(APP)) {
            const count = appSourceText(file).match(FORMS[form])?.length ?? 0;
            const path = relative(APP, file);
            const ceiling = CEILINGS[path]?.[form] ?? 0;
            if (count > ceiling) over.push(`${path}: ${count} ${form}( calls, ceiling ${ceiling}`);
        }
        expect(over).toEqual([]);
    });
});
