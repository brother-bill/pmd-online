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
 * fetching a market URL, or sending one of pmd-contracts' `pmdMarket` route
 * definitions, from a component.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SRC = join(nodeProcess?.cwd() ?? '', 'src/app');
const MARKET_SERVICE = join(SRC, 'features/town/services/market.service.ts');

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

/**
 * A request aimed at any Trade Post route (doc 24 §5): the market itself, the
 * vault, the Import stall and the parcel office are four prefixes on one API,
 * and the rule is about all of them.
 */
const MARKET_ROUTE = /['"`]\/pmd\/(market|vault|import|parcels)/;

/**
 * The contract request schemas a write may be built from. Every one of them
 * is `@singularity/pmd-contracts` naming exactly which server-side ids,
 * quantities and prices a caller may supply — which is what makes the list
 * below a rule and not a wish.
 */
const CONTRACT_WRITE_SCHEMAS = [
    'CreateListingSchema',
    'CreateParcelSchema',
    'ImportTradeSchema',
    'WithdrawSchema',
];

describe('market ↔ save isolation (doc 24 §5)', () => {
    it('audits a real source tree (the scan is not looking at an empty dir)', () => {
        expect(FILES.length).toBeGreaterThan(50);
    });

    it('only MarketService talks to the Trade Post routes', () => {
        const callers = FILES.filter(f => MARKET_ROUTE.test(f.source)).map(f => f.name);
        expect(callers).toEqual(['features/town/services/market.service.ts']);
    });

    it('only MarketService holds the Trade Post route definitions', () => {
        // The routes themselves are pmd-contracts' `pmdMarket` definitions,
        // outside this tree, so the route scan above sees only the read-cache
        // keys. Sending one of those definitions is the other way to reach
        // the Post, and it has the same one owner.
        const holders = FILES.filter(f => /\bpmdMarket\b/.test(f.source)).map(f => f.name);
        expect(holders).toEqual(['features/town/services/market.service.ts']);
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

    it('every market request body is a server-side id, never a save payload', () => {
        const source = stripComments(readFileSync(MARKET_SERVICE, 'utf8'));
        // Every write with a payload goes through `post(path, Schema, …)`, and
        // the schema is the contract's own — so the field vocabulary a request
        // can carry is the contract's, not something hand-rolled here. That is
        // a stronger guarantee than an allow-list of field names, because the
        // schema also rejects a well-named field with an impossible value.
        const writes = [...source.matchAll(/this\.post\([^,]+,\s*([A-Za-z][A-Za-z0-9]*)\s*,/g)].map(
            m => m[1],
        );
        expect(writes.length).toBeGreaterThan(0);
        for (const schema of writes) {
            expect(CONTRACT_WRITE_SCHEMAS).toContain(schema);
        }
        // …and every one of those schemas really is imported from the contracts
        // package rather than being a local object that merely looks like one.
        for (const schema of new Set(writes)) {
            expect(source).toMatch(
                new RegExp(`import\\s*\\{[^}]*\\b${schema}\\b[^}]*\\}\\s*from\\s*'@singularity/pmd-contracts'`, 's'),
            );
        }
        // Nothing hand-rolls a body around them: `request()` is the only place
        // that serialises, and it serialises what a schema already accepted.
        expect([...source.matchAll(/JSON\.stringify\(/g)]).toHaveLength(2);
    });

    it('the Trade Post dialog lists and parcels from the VAULT, never from the bag or roster', () => {
        // The dialog is a folder: a shell, its store, its labels and five
        // counters. The rule holds for the folder as a whole, so a counter
        // added later is audited without anyone listing it here.
        const folder = 'features/town/ui/dialog/trade-post-dialog/';
        const files = FILES.filter(f => f.name.startsWith(folder));
        expect(files.map(f => f.name.slice(folder.length)).sort()).toEqual(
            expect.arrayContaining([
                'trade-post-dialog.component.ts',
                'trade-post-store.ts',
                'trade-post-labels.ts',
                'market-counter/market-counter.component.ts',
                'stall-counter/stall-counter.component.ts',
                'vault-counter/vault-counter.component.ts',
                'imports-counter/imports-counter.component.ts',
                'parcels-counter/parcels-counter.component.ts',
            ]),
        );
        const source = files.map(f => f.source).join('\n');
        // Its only picker source is market.vault() → vaultPicks / vaultRows
        expect(source).toMatch(/this\.market\.vault\(\)/);
        expect(source).not.toMatch(/getBag\s*\(/);
        expect(source).not.toMatch(/getStorage\s*\(/);
        expect(source).not.toMatch(/getRoster\s*\(/);
        expect(source).not.toMatch(/getParty\s*\(/);
        // Its one SaveService call is the rank lookup that sizes the stall —
        // the inbound door is VaultWithdrawalService's, audited below.
        const saveCalls = [...source.matchAll(/this\.save\.([A-Za-z]+)\(/g)].map(m => m[1]);
        expect([...new Set(saveCalls)].sort()).toEqual(['getProfile']);
        // …and nothing in the folder reaches the save some other way: the
        // store is the one file that injects SaveService at all.
        expect(files.filter(f => /\bSaveService\b/.test(f.source)).map(f => f.name)).toEqual([
            `${folder}trade-post-store.ts`,
        ]);
    });

    it('the withdrawal door is the ONE place a market answer meets a save write, and it only writes inward', () => {
        // Where the door is opened: exactly one file.
        const openers = FILES.filter(f => /\.applyVaultWithdrawal\s*\(/.test(f.source)).map(
            f => f.name,
        );
        expect(openers).toEqual(['features/town/services/vault-withdrawal.service.ts']);

        const door = FILES.find(f => f.name === 'features/town/services/vault-withdrawal.service.ts')!;
        // …which makes that one call on the save and reads nothing out of it…
        const saveCalls = [...door.source.matchAll(/this\.save\.([A-Za-z]+)\(/g)].map(m => m[1]);
        expect([...new Set(saveCalls)]).toEqual(['applyVaultWithdrawal']);
        for (const reader of SAVE_READERS) {
            expect(door.source).not.toMatch(reader);
        }
        // …never pushes the save for market reasons (a checkpoint only)…
        expect(door.source).not.toMatch(/pushSnapshot/);
        // …and tells the Post only an id: the ack, never a body.
        const marketCalls = [...door.source.matchAll(/this\.market\.([A-Za-z]+)\b/g)].map(
            m => m[1],
        );
        expect([...new Set(marketCalls)].sort()).toEqual([
            'ackWithdrawal',
            'pendingWithdrawals',
            'signedIn',
        ]);
    });

    it('nothing sends the save blob anywhere but the sync route', () => {
        const blobSenders = FILES.filter(f => /buildSaveBlob\s*\(/.test(f.source)).map(
            f => f.name,
        );
        // The test API's `exportSave` hands the blob back to the page that
        // asked for it (an e2e arranging a restore) and sends it nowhere; the
        // developer map preview keeps it in memory, to put the save back on
        // Return; the developer story browser parks it in this browser's
        // localStorage while its dev save slot is up, to put the real save
        // back on Restore; a Team Log scene ledger replay parks it there the
        // same way while its scene plays on a throwaway save, and imports it
        // back when the scene ends; Settings' save file download (#2202)
        // writes it to a file on the player's own device and sends it nowhere
        // (the market never reads a save, whatever a player edits into one).
        expect(blobSenders).toEqual([
            'core/services/sync/sync.service.ts',
            'features/dev-tools/services/map-preview.service.ts',
            'features/dev-tools/services/story-dev/story-dev.service.ts',
            'features/settings/services/save-file.service.ts',
            'features/town/services/story-stage/scene-ledger-stage.service.ts',
            'shell/test-api/test-api.service.ts',
        ]);
    });
});
