import { TestBed } from '@angular/core/testing';
import { PmdProfileSchema } from '@singularity/pmd-contracts';
import type { RegisteredPokemon, Withdrawal } from '@singularity/pmd-contracts';
import { SaveService, rosterOriginFor } from './save.service';
import { DatabaseService } from '../database/database.service';
import { BLOB_CARRIES_BANK_MONEY } from '../../../shared/lib/market/blob-capabilities';
import { MARKET_UI } from '../../../shared/config/balance.config';

/**
 * Trade Post withdrawal (doc 24 §5) — the ONE door from the server-side Vault
 * into the client-authoritative save, and the only place a market good may
 * ever touch the bag, storage, roster or bank.
 *
 * What has to hold:
 *  - items land in the bag, spilling into the locked over-cap bin rather than
 *    being dropped;
 *  - a Pokémon joins the roster under the SERVER uuid, stamped `origin:
 *    'vault'` so it stays verified (doc 28) and can never exist twice;
 *  - Poké only moves once the sync blob can actually carry `bankMoney`
 *    (doc 21 M-A) — otherwise the withdrawal would be stripped on the next
 *    restore and the player would simply lose it;
 *  - every one of them is idempotent by ack id: a retried request, a replayed
 *    response or a second tab must never mint the goods twice.
 */

// ─── an in-memory stand-in for the RxDB collections SaveService writes ───

interface FakeDoc {
    toJSON(): Record<string, unknown>;
    incrementalPatch(patch: Record<string, unknown>): Promise<void>;
    remove(): Promise<void>;
    [key: string]: unknown;
}

class FakeCollection {
    readonly rows = new Map<string, Record<string, unknown>>();

    constructor(private readonly primaryKey: string) {}

    private doc(id: string): FakeDoc | null {
        const data = this.rows.get(id);
        if (!data) return null;
        return {
            ...data,
            toJSON: () => ({ ...this.rows.get(id) }),
            incrementalPatch: async (patch: Record<string, unknown>) => {
                this.rows.set(id, { ...this.rows.get(id), ...patch });
            },
            remove: async () => {
                this.rows.delete(id);
            },
        };
    }

    findOne(id: string) {
        return { exec: async () => this.doc(id) };
    }

    find() {
        return {
            exec: async () => [...this.rows.keys()].map(id => this.doc(id)!),
        };
    }

    async insert(row: Record<string, unknown>) {
        this.rows.set(String(row[this.primaryKey]), { ...row });
        return row;
    }

    async upsert(row: Record<string, unknown>) {
        return this.insert(row);
    }
}

function makeDb() {
    const collections = {
        pmdProfile: new FakeCollection('id'),
        pmdRoster: new FakeCollection('id'),
        pmdBag: new FakeCollection('itemId'),
        pmdStorage: new FakeCollection('itemId'),
        pmdMissions: new FakeCollection('id'),
        pmdProgress: new FakeCollection('id'),
        pmdTownRecords: new FakeCollection('id'),
    };
    return {
        collections,
        service: {
            collections: async () => collections,
            listRunStates: async () => [],
            getProgress: async () => ({
                id: 'main',
                highestUnlockedIndex: 1,
                clearedIds: [],
                updatedAt: '2026-09-10T00:00:00.000Z',
            }),
        },
    };
}

/** #233's two-phase row: the server claims it, the client applies and acks. */
const withdrawal = (
    payload: Withdrawal['payload'],
    overrides: Partial<Withdrawal> = {},
): Withdrawal => ({
    id: 1,
    kind: payload.kind,
    payload,
    status: 'claimed',
    claimedAt: '2026-09-11T00:00:00.000Z',
    ackedAt: null,
    ...overrides,
});

const itemWithdrawal = (overrides: Partial<Withdrawal> = {}): Withdrawal =>
    withdrawal({ kind: 'item', itemId: 'reviver_seed', qty: 2 }, overrides);

/**
 * A Vault Pokémon is a REGISTER ROW (doc 28), not a market-shaped copy of
 * one: the immutable half (id/species/dexNo/shiny/origin) is the server's,
 * and `mirror` holds what the player earned by playing. Deliberately a RAID
 * mint, so the spec can prove the withdrawal keeps its real provenance.
 */
const registeredPikachu: RegisteredPokemon = {
    id: 'srv-7f3a-pikachu',
    holder: 'vault',
    species: 'Pikachu',
    dexNo: 25,
    shiny: true,
    gender: 'F',
    origin: 'raid',
    status: 'active',
    mirror: {
        level: 22,
        xp: 1200,
        moves: ['Thunder Shock'],
        iq: 40,
        heldItem: 'oran_berry',
        statBoosts: { atk: 3, def: 0, spAtk: 0, spDef: 0, speed: 1, maxHp: 0 },
    },
    mirrorHash: 'sha256:deadbeef',
    releasedAt: null,
    createdAt: '2026-09-01T00:00:00.000Z',
};

const pokemonWithdrawal = (pokemon: RegisteredPokemon = registeredPikachu): Withdrawal =>
    withdrawal({ kind: 'pokemon', pokemon }, { id: 2 });

const pokeWithdrawal = (): Withdrawal => withdrawal({ kind: 'poke', poke: 1500 }, { id: 3 });

describe('vault withdrawal (doc 24 §5)', () => {
    let save: SaveService;
    let db: ReturnType<typeof makeDb>;

    beforeEach(() => {
        db = makeDb();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        save = TestBed.inject(SaveService);
    });

    describe('items', () => {
        it('puts the stack in the bag', async () => {
            const outcome = await save.applyVaultWithdrawal(itemWithdrawal());
            expect(outcome).toEqual({
                applied: true,
                kind: 'item',
                itemId: 'reviver_seed',
                toBag: 2,
                toStorage: 0,
            });
            expect(await save.getBag()).toEqual([{ itemId: 'reviver_seed', qty: 2 }]);
        });

        it('spills to the locked storage bin when the bag has no stack slots left', async () => {
            // Fill every distinct-stack slot the starting rank tier allows
            const cap = await save.getBagCap();
            for (let i = 0; i < cap; i++) {
                await save.addToBag(`filler_${i}`, 1);
            }
            const outcome = await save.applyVaultWithdrawal(itemWithdrawal());
            expect(outcome).toMatchObject({ applied: true, toBag: 0, toStorage: 2 });
            // Cap-exempt delivery: visible, withdraw-only — never dropped
            const storage = await save.getStorage();
            expect(storage).toEqual([{ itemId: 'reviver_seed', qty: 2, lockedQty: 0 }]);
        });

        it('refuses an item this build has never heard of, leaving the ack unclaimed', async () => {
            const outcome = await save.applyVaultWithdrawal(
                withdrawal({ kind: 'item', itemId: 'not_a_real_item', qty: 1 }),
            );
            expect(outcome).toEqual({ applied: false, reason: 'unsupported-item' });
            // Unclaimed: a later build that knows the item can still collect it
            expect(await save.hasCollected('1')).toBe(false);
        });
    });

    describe('Pokémon', () => {
        it('joins the roster under the register uuid, mirror and all', async () => {
            const outcome = await save.applyVaultWithdrawal(pokemonWithdrawal());
            expect(outcome).toEqual({
                applied: true,
                kind: 'pokemon',
                rosterId: 'srv-7f3a-pikachu',
            });
            const roster = await save.getRoster();
            expect(roster).toHaveLength(1);
            expect(roster[0]).toMatchObject({
                // The register uuid IS the roster id (doc 28), so there is no
                // second copy of it under another name
                id: 'srv-7f3a-pikachu',
                // …and it arrives already sealed: a withdrawal is a register
                // row, so it must not queue for a mint it already has
                registered: true,
                species: 'Pikachu',
                dexNo: 25,
                shiny: true,
                gender: 'F',
                // The mirror is what the player earned — a withdrawal that
                // dropped it would quietly reset a played Pokémon
                level: 22,
                xp: 1200,
                iq: 40,
                heldItem: 'oran_berry',
                statBoosts: { atk: 3, def: 0, spAtk: 0, spDef: 0, speed: 1, maxHp: 0 },
                // storage, not the party: a withdrawal must not shuffle the
                // team the player walked in with
                partySlot: -1,
            });
        });

        it('keeps the provenance instead of flattening it to "came from the Post"', async () => {
            await save.applyVaultWithdrawal(pokemonWithdrawal());
            // A raid prize that travelled through the Post is still a raid
            // prize, mapped onto the roster's own vocabulary (doc 28 §3).
            expect((await save.getRoster())[0].origin).toBe('raid');
        });

        it('maps every register origin onto a roster one', async () => {
            // The two vocabularies describe the same fact from two sides; the
            // Post is the only place both are in scope, so the mapping lives
            // with it rather than being guessed at each call site.
            expect(rosterOriginFor('starter')).toBe('quiz');
            expect(rosterOriginFor('partner')).toBe('partner');
            expect(rosterOriginFor('raid')).toBe('raid');
            expect(rosterOriginFor('recruit')).toBe('wild');
            // 'vault'/'event'/'filed' say the server granted it, not how it
            // was earned — which is what 'unfiled' means.
            expect(rosterOriginFor('vault')).toBe('unfiled');
            expect(rosterOriginFor('event')).toBe('unfiled');
            expect(rosterOriginFor('filed')).toBe('unfiled');
        });

        it('falls back to the starting level for a row that has never been played', async () => {
            await save.applyVaultWithdrawal(
                pokemonWithdrawal({ ...registeredPikachu, mirror: null, mirrorHash: null }),
            );
            const entry = (await save.getRoster())[0];
            expect(entry.level).toBe(MARKET_UI.withdrawnLevelFallback);
            expect(entry.xp).toBe(0);
            expect(entry.moves).toEqual([]);
        });

        it('never lands in the party slots', async () => {
            await save.applyVaultWithdrawal(pokemonWithdrawal());
            expect(await save.getParty()).toEqual([]);
        });
    });

    describe('Poké (doc 21 M-A gate)', () => {
        it('moves only when the sync blob can carry bankMoney', async () => {
            const outcome = await save.applyVaultWithdrawal(pokeWithdrawal());
            if (BLOB_CARRIES_BANK_MONEY) {
                expect(outcome).toEqual({
                    applied: true,
                    kind: 'poke',
                    amount: 1500,
                    bankMoney: 1500,
                });
            } else {
                // Refused, and the ack stays unclaimed so the Poké is still
                // withdrawable the day M-A lands.
                expect(outcome).toEqual({ applied: false, reason: 'poke-gated' });
                expect(await save.hasCollected('3')).toBe(false);
                expect((await save.getProfile()).bankMoney ?? 0).toBe(0);
            }
        });

        it('is open now that the blob carries bankMoney (doc 21 M-A, #231)', () => {
            // Stated as a fact about the system rather than left implicit in
            // the branch above: if a later schema change drops bankMoney, the
            // Poké door closes again and this says so out loud.
            expect(BLOB_CARRIES_BANK_MONEY).toBe(true);
        });

        it('the gate is a feature detect, not a hand-flipped flag', () => {
            // Whatever the schema does today, the constant agrees with it —
            // so the gate opens on its own when M-A adds the field.
            const parsed = PmdProfileSchema.parse({
                id: 'main',
                teamName: 'probe',
                money: 0,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '1970-01-01T00:00:00.000Z',
                bankMoney: 7,
            }) as Record<string, unknown>;
            expect(parsed['bankMoney'] === 7).toBe(BLOB_CARRIES_BANK_MONEY);
        });
    });

    describe('idempotency', () => {
        it('applies an item ack exactly once', async () => {
            await save.applyVaultWithdrawal(itemWithdrawal());
            const replay = await save.applyVaultWithdrawal(itemWithdrawal());
            expect(replay).toEqual({ applied: false, reason: 'duplicate' });
            expect(await save.getBag()).toEqual([{ itemId: 'reviver_seed', qty: 2 }]);
        });

        it('applies a Pokémon ack exactly once, with no second roster row', async () => {
            await save.applyVaultWithdrawal(pokemonWithdrawal());
            const replay = await save.applyVaultWithdrawal(pokemonWithdrawal());
            expect(replay).toEqual({ applied: false, reason: 'duplicate' });
            expect(await save.getRoster()).toHaveLength(1);
        });

        it('distinguishes acks: a different id for the same goods is a real second delivery', async () => {
            await save.applyVaultWithdrawal(itemWithdrawal());
            const second = await save.applyVaultWithdrawal(itemWithdrawal({ id: 99 }));
            expect(second).toMatchObject({ applied: true, toBag: 2 });
            expect(await save.getBag()).toEqual([{ itemId: 'reviver_seed', qty: 4 }]);
        });

        it('records the ack id in the town-records ledger', async () => {
            await save.applyVaultWithdrawal(itemWithdrawal());
            expect(await save.hasCollected('1')).toBe(true);
            expect((await save.getTownRecords()).collectedIds).toEqual(['1']);
        });
    });

    it('takes nothing OUT of the save: the bag, storage and roster only ever grow', async () => {
        await save.addToBag('oran_berry', 3);
        await save.addToRoster('Bulbasaur', 5);
        const bagBefore = await save.getBag();
        const rosterBefore = await save.getRoster();

        await save.applyVaultWithdrawal(itemWithdrawal());
        await save.applyVaultWithdrawal(pokemonWithdrawal());

        const bagAfter = await save.getBag();
        const rosterAfter = await save.getRoster();
        for (const entry of bagBefore) {
            expect(bagAfter).toContainEqual(entry);
        }
        for (const entry of rosterBefore) {
            expect(rosterAfter.map(r => r.id)).toContain(entry.id);
        }
    });
});
