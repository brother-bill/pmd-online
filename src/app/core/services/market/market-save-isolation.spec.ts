import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The market's load-bearing rule (owner, 2026-09-09): **only server
 * authoritative items/pokemon can be traded.** The player's bag, storage,
 * roster and carried Poké are client-authoritative and must never reach a
 * market route — there is no deposit, and no listing may be minted from a
 * local save row. A client that could POST its own inventory to the market
 * is a client that can print money, whatever the server does about it.
 *
 * A behavioural spec can only prove that the paths it thought to call are
 * clean. This is the structural argument instead: it audits every file that
 * can talk to `/pmd/market/*` and every file that reaches the market client,
 * and fails if save-reading and market-sending ever meet in one place.
 *
 * If a future ticket genuinely needs a new market request, it adds it to
 * MarketService — where the payload shapes below are enforced — rather than
 * fetching a market URL from a component.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SRC = join(nodeProcess?.cwd() ?? '', 'src/app');
const MARKET_SERVICE = join(SRC, 'core/services/market/market.service.ts');

/**
 * Comments are prose about the rule (they name SaveService to explain who
 * owns the other side of the door); the audit is about CODE.
 */
function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) sourceFiles(full, out);
        else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) out.push(full);
    }
    return out;
}

const FILES = sourceFiles(SRC).map(path => ({
    path,
    name: path.slice(SRC.length + 1),
    source: stripComments(readFileSync(path, 'utf8')),
}));

/** Anything that reads the local save's tradeable contents. */
const SAVE_READERS = [
    /\bgetBag\s*\(/,
    /\bgetStorage\s*\(/,
    /\bgetRoster\s*\(/,
    /\bgetParty\s*\(/,
    /\bbuildSaveBlob\s*\(/,
    /\bpmdBag\b/,
    /\bpmdStorage\b/,
    /\bpmdRoster\b/,
];

/** Any request aimed at the Post — market, vault, import or parcel routes. */
const MARKET_ROUTE = /['"`]\/pmd\/(market|vault|import|parcels)/;

describe('market ↔ save isolation (doc 24 §5)', () => {
    it('audits a real source tree (the scan is not looking at an empty dir)', () => {
        expect(FILES.length).toBeGreaterThan(50);
    });

    it('only MarketService talks to the Post', () => {
        const callers = FILES.filter(f => MARKET_ROUTE.test(f.source)).map(f => f.name);
        expect(callers).toEqual(['core/services/market/market.service.ts']);
    });

    it('MarketService cannot read the save: it injects no save/sync/database service', () => {
        const source = stripComments(readFileSync(MARKET_SERVICE, 'utf8'));
        expect(source).not.toMatch(/SaveService/);
        expect(source).not.toMatch(/SyncService/);
        expect(source).not.toMatch(/DatabaseService/);
        // …and therefore cannot push the local save for market reasons either
        expect(source).not.toMatch(/pushSnapshot/);
        for (const reader of SAVE_READERS) {
            expect(source).not.toMatch(reader);
        }
    });

    it('every market request body names server-side ids, never save contents', () => {
        const source = stripComments(readFileSync(MARKET_SERVICE, 'utf8'));
        // Doc 24 §2.2: "the only client-supplied facts on a market write are
        // vault row ids, quantities of vault rows, and prices." Anything else
        // appearing in a body literal here would be a deposit route in
        // disguise, so the field vocabulary is pinned.
        const allowedFields = new Set([
            'kind',
            'itemId',
            'qty',
            'pokemonId',
            'poke',
            'priceEach',
            'toUserId',
            'offer',
            'ask',
            'idempotencyKey',
        ]);
        const bodies = [...source.matchAll(/body:\s*\{([^}]*(?:\{[^}]*\}[^}]*)*)\}/g)].map(
            m => m[1],
        );
        expect(bodies.length).toBeGreaterThan(0);
        for (const body of bodies) {
            for (const [, field] of body.matchAll(/(?:^|[\s{,])([A-Za-z][A-Za-z0-9]*)\s*:/g)) {
                expect(allowedFields).toContain(field);
            }
        }
    });

    it('the Trade Post dialog lists and parcels from the VAULT, never from the bag or roster', () => {
        const dialog = FILES.find(f => f.name.endsWith('trade-post-dialog.component.ts'));
        expect(dialog).toBeDefined();
        // Its only picker source is market.vault() → vaultRows
        expect(dialog!.source).toMatch(/this\.market\.vault\(\)/);
        expect(dialog!.source).not.toMatch(/getBag\s*\(/);
        expect(dialog!.source).not.toMatch(/getStorage\s*\(/);
        expect(dialog!.source).not.toMatch(/getRoster\s*\(/);
        expect(dialog!.source).not.toMatch(/getParty\s*\(/);
        // The only SaveService calls it makes are the inbound door plus the
        // rank lookup that sizes the stall — nothing outbound.
        const saveCalls = [...dialog!.source.matchAll(/this\.save\.([A-Za-z]+)\(/g)].map(
            m => m[1],
        );
        expect([...new Set(saveCalls)].sort()).toEqual(['applyVaultWithdrawal', 'getProfile']);
    });

    it('nothing sends the save blob anywhere but the sync route', () => {
        const blobSenders = FILES.filter(f => /buildSaveBlob\s*\(/.test(f.source)).map(
            f => f.name,
        );
        expect(blobSenders).toEqual(['core/services/sync/sync.service.ts']);
    });
});
