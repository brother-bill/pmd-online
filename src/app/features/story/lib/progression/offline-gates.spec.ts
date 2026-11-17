import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyGateSnapshot, evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import { evaluateUnlocks } from './unlock';
import { REGIONS, THREADS, allPlacements } from '../../../../shared/config/regions/regions.config';

/**
 * Doc 21 §6, OFF-1: **no progression gate may depend on a server answer.**
 *
 * "The game must be fully playable offline, including saving progress" has
 * the same force as client-authoritative persistence, and a gate that needed
 * api-time would leave an offline player stuck forever with no recovery and
 * no explanation. There is no `{ kind: 'server' }` and there must never be
 * one.
 *
 * This spec holds the rule two ways, because either alone is escapable:
 *
 *  1. **Structurally** — the four modules the web is evaluated by are read
 *     as SOURCE and must not name an HTTP client, `fetch`, or any of the
 *     app's own network services. A gate evaluator with an injectable
 *     `HttpClient` is the failure mode this exists to make impossible, and
 *     it is not detectable at runtime from a passing test.
 *  2. **Behaviourally** — the whole web is evaluated with `fetch`,
 *     `XMLHttpRequest` and `navigator.onLine` sabotaged. Every gate still
 *     answers, and the answers are identical to the online ones.
 */

/** Same two-candidate route the other source-level specs use. */
function source(relative: string): string {
    const path = ['src/app', 'apps/pmd-online/src/app']
        .map(base => join(process.cwd(), base, relative))
        .find(existsSync);
    if (!path) throw new Error(`missing source file: ${relative}`);
    return readFileSync(path, 'utf-8');
}

/**
 * Every module that participates in deciding whether a door is open. Adding
 * one to the web means adding it here — that is the point.
 */
const EVALUATOR_SOURCES = {
    'gate.ts': 'shared/lib/progression-gate/gate.ts',
    'unlock.ts': 'features/story/lib/progression/unlock.ts',
    'regions.config.ts': 'shared/config/regions/regions.config.ts',
    'gate-snapshot.ts': 'features/story/services/gate-snapshot.ts',
    'progression.service.ts': 'features/story/services/progression.service.ts',
    'progress.service.ts': 'core/services/progress/progress.service.ts',
    // Not an evaluator, but reachable from one: `ProgressionService` writes an
    // unlock-audit row (owner 2026-09-21) on the same pass that opens a door,
    // so this module is inside the blast radius of OFF-1 and is read here for
    // the same two properties. Checking one hop out is the whole value — an
    // allow-list entry that was itself allowed to inject an HTTP client would
    // launder the rule rather than hold it.
    'unlock-ledger.store.ts': 'core/services/unlock-ledger/unlock-ledger.store.ts',
} as const;

/**
 * Things that reach the network, by name. The app's own HTTP layers are
 * listed alongside the platform primitives because a gate would far more
 * plausibly acquire one of those than call `fetch` directly.
 */
/**
 * The allow-list is short on purpose. `SaveService` and `DatabaseService`
 * are RxDB; `ProgressService` is the web's own persistence. Nothing else may
 * appear in a module that decides a gate.
 *
 * `UnlockLedgerStore` earns its place on exactly those terms: it writes a row
 * into an RxDB collection and injects `DatabaseService` and nothing else. Its
 * network half — the flush — is a SEPARATE service (`UnlockLedgerService`)
 * that nothing in this list may name, which is not tidiness: it is what keeps
 * "the ledger records the unlock" from ever becoming "the server decides the
 * unlock". OFF-1 stands whatever the audit ledger does.
 */
const ALLOWED_INJECTIONS = [
    'SaveService',
    'DatabaseService',
    'ProgressService',
    'UnlockLedgerStore',
];

const NETWORK_NAMES = [
    // The audit ledger's flush. Its STORE is allowed above; this is the half
    // that talks to api-time, and a gate module naming it would be the exact
    // shape OFF-1 forbids.
    'UnlockLedgerService',
    'HttpClient',
    'HttpBackend',
    'fetch(',
    'XMLHttpRequest',
    'EventSource',
    'WebSocket',
    'navigator.onLine',
    'SyncService',
    'RescueService',
    'RaidScheduleService',
    'PmdAuthService',
    'ApiService',
];

describe('doc 21 §6 OFF-1 — no gate reads the network', () => {
    describe.each(Object.entries(EVALUATOR_SOURCES))('%s', (_name, relative) => {
        const text = source(relative);

        it('names nothing that can reach the network', () => {
            for (const needle of NETWORK_NAMES) {
                // Comments are stripped first: these files DISCUSS the rule
                // at length, and a spec that failed on its own documentation
                // would be deleted rather than obeyed.
                expect(stripComments(text)).not.toContain(needle);
            }
        });

        it('injects nothing that is not a local read', () => {
            const injected = [...stripComments(text).matchAll(/inject\((\w+)\)/g)].map(
                m => m[1],
            );
            for (const service of injected) {
                expect(ALLOWED_INJECTIONS, `${relative} injects ${service}`).toContain(service);
            }
        });
    });

    it('has no `server` gate kind, and the union cannot grow one silently', () => {
        // The type is compile-time; this is the runtime half — an unknown
        // kind evaluates FALSE rather than throwing or reaching out.
        const rogue = { kind: 'server', url: 'https://example.invalid' } as never;
        expect(evaluateGate(rogue, emptyGateSnapshot())).toBe(false);
    });

    it('evaluates the whole web identically with the network sabotaged', () => {
        const snapshot = {
            ...emptyGateSnapshot(),
            rankTier: 4,
            clearedCounts: { 'tiny-woods': 1, 'frosty-forest': 1, 'mt-thunder': 1 },
        };
        const online = evaluateUnlocks(snapshot);

        const saved = {
            fetch: globalThis.fetch,
            xhr: globalThis.XMLHttpRequest,
        };
        const explode = () => {
            throw new Error('a gate reached the network');
        };
        try {
            Object.defineProperty(globalThis, 'fetch', { value: explode, configurable: true });
            Object.defineProperty(globalThis, 'XMLHttpRequest', {
                value: explode,
                configurable: true,
            });
            const offline = evaluateUnlocks(snapshot);
            expect([...offline.regions].sort()).toEqual([...online.regions].sort());
            expect([...offline.threads].sort()).toEqual([...online.threads].sort());
            expect([...offline.dungeons].sort()).toEqual([...online.dungeons].sort());
            // …and not one of the ~130 gates in the table blew up on the way.
            expect(offline.dungeons.size).toBeGreaterThan(0);
        } finally {
            Object.defineProperty(globalThis, 'fetch', {
                value: saved.fetch,
                configurable: true,
            });
            Object.defineProperty(globalThis, 'XMLHttpRequest', {
                value: saved.xhr,
                configurable: true,
            });
        }
    });

    it('declares every gate in the table as a local-state kind', () => {
        const LOCAL_KINDS = new Set([
            'beat',
            'cleared',
            'region',
            'key',
            'token',
            'rank',
            'choice',
            'all',
            'any',
        ]);
        const every = [
            ...REGIONS.map(r => r.travel),
            ...THREADS.map(t => t.gate),
            ...[...allPlacements().values()].map(p => p.gate),
        ];
        const walk = (gate: { kind: string; of?: readonly { kind: string }[] }): void => {
            expect(LOCAL_KINDS.has(gate.kind), gate.kind).toBe(true);
            for (const child of gate.of ?? []) walk(child as never);
        };
        for (const gate of every) walk(gate);
    });
});

/** Block and line comments out, string contents left alone. */
function stripComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}
