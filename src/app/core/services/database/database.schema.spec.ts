import {
    pmdFurnitureTransferSchema,
    pmdHomeSchema,
    pmdProfileSchema,
    pmdStorageSchema,
    pmdRunStateSchema,
    pmdTradeSchema,
    pmdInstallSchema,
} from './database.schema';
import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { MOVE_RANK_POINTS_CAP } from '../../../shared/lib/pokemon-data';

describe('pmdRunStateSchema', () => {
    it('stores theft value without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.properties.shopTheftValue).toEqual({ type: 'number' });
        expect(pmdRunStateSchema.required).not.toContain('shopTheftValue');
    });

    it('versions shop hostility without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.properties.shopHostile).toEqual({ type: 'boolean' });
        expect(pmdRunStateSchema.required).not.toContain('shopHostile');
    });

    it('carries an offline SOS code since v9, still optional (doc 16 tier 3)', () => {
        // A new top-level property moves the schema hash, and RxDB refuses
        // to open a stored collection whose hash moved without the version
        // moving too — which is why the version is asserted here and not
        // left to a comment. A save written before codes existed simply has
        // no code, which is exactly what it means.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(9);
        expect(pmdRunStateSchema.properties.rescueCode).toEqual({ type: ['string', 'null'] });
        expect(pmdRunStateSchema.required).not.toContain('rescueCode');
    });

    it('carries Well rested’s belly bonus since v10, still optional (doc 58 §4.2)', () => {
        // A run parked before Well rested existed was not rested: absent = 0.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(10);
        expect(pmdRunStateSchema.properties.restedBellyBonus).toEqual({ type: 'number' });
        expect(pmdRunStateSchema.required).not.toContain('restedBellyBonus');
    });
    it('versions frozen-run settlement identity at v11 without requiring it on legacy runs', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(11);
        expect(pmdRunStateSchema.properties.collapseSettlementId).toEqual({ type: 'string', maxLength: 64 });
        expect(pmdRunStateSchema.required).not.toContain('collapseSettlementId');
    });
    it('records a parked run’s story descent (v13) without requiring it on legacy runs', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(13);
        expect(pmdRunStateSchema.properties.storyDescentBeat).toEqual({ type: ['string', 'null'] });
        expect(pmdRunStateSchema.required).not.toContain('storyDescentBeat');
    });

    it('records the floors\' coat salt and the shinies knocked out at v20, required of no row (owner 2026-12-19)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(20);
        expect(pmdRunStateSchema.properties.coatSalt).toEqual({ type: 'integer', minimum: 1, maximum: 2147483647 });
        expect(pmdRunStateSchema.properties.coatsTaken.maxItems).toBe(256);
        expect(pmdRunStateSchema.properties.coatsTaken.items).toEqual({ type: 'integer', minimum: 0, maximum: 100000 });
        expect(pmdRunStateSchema.required).not.toContain('coatSalt');
        expect(pmdRunStateSchema.required).not.toContain('coatsTaken');
    });

    it('records the story guest standing at the park at v19, null for none, without requiring it (bug #7010)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(19);
        const guest = pmdRunStateSchema.properties.storyGuest;
        expect(guest.type).toEqual(['object', 'null']);
        expect(guest.additionalProperties).toBe(false);
        expect(guest.required).toEqual(['id', 'level', 'hp', 'maxHp', 'moves', 'pp']);
        expect(guest.properties.level).toEqual({ type: 'integer', minimum: 1, maximum: 100 });
        expect(guest.properties.moves.maxItems).toBe(4);
        expect(guest.properties.pp.maxItems).toBe(4);
        expect(guest.properties.moveLinks.maxItems).toBe(3);
        expect(guest.properties.id.maxLength).toBe(64);
        expect(pmdRunStateSchema.required).not.toContain('storyGuest');
    });

    it('records a parked run’s café meal at v14 without requiring it on legacy runs (doc 75 §4.3)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(14);
        expect(pmdRunStateSchema.properties.cafeMeal.required).toEqual(['dish', 'floorsLeft']);
        expect(pmdRunStateSchema.properties.cafeMeal.additionalProperties).toBe(false);
        expect(pmdRunStateSchema.required).not.toContain('cafeMeal');
    });

    it('records the parked floor’s spent trap uses at v15 without requiring them on legacy runs', () => {
        // The Summon Trap is spent after `BALANCE.trapSummonUses` springs
        // (owner 2026-12-02). A resumed floor is rebuilt from its seed, so
        // the count has to be in the row, or the trap comes back armed. A
        // run parked before v15 has no count, which reads as none sprung.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(15);
        expect(pmdRunStateSchema.properties.trapUses).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 99 },
        });
        expect(pmdRunStateSchema.required).not.toContain('trapUses');
    });

    it('records the apples\' max-belly raise at v16 without requiring it on legacy runs', () => {
        // Eaten with a full belly, an apple raises the run's max belly (owner
        // 2026-12-06); a resume keeps it. A run parked before v16 had none.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(16);
        expect(pmdRunStateSchema.properties.maxBellyRaise).toEqual({ type: 'integer', minimum: 0, maximum: 1000 });
        expect(pmdRunStateSchema.required).not.toContain('maxBellyRaise');
    });

    it('carries the unbanked move rank points since v17 without requiring them on legacy runs', () => {
        // Rank points a run earned and has not banked yet ride the quicksave
        // (doc 87 §5), so a reload loses none. A run parked before v17 earned none.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(17);
        expect(pmdRunStateSchema.properties.moveRankPoints).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 250 },
        });
        expect(pmdRunStateSchema.required).not.toContain('moveRankPoints');
    });

    it('carries the public seed and its source at v18 (doc 87 §9.2.3), required of no row', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(18);
        expect(pmdRunStateSchema.properties.publicSeed).toEqual({ type: 'integer', minimum: -2147483648, maximum: 2147483647 });
        expect(pmdRunStateSchema.properties.layoutSource).toEqual({ type: 'string', enum: ['salted', 'offline'] });
        expect(pmdRunStateSchema.required).not.toContain('publicSeed');
        expect(pmdRunStateSchema.required).not.toContain('layoutSource');
    });
});

describe('pmdStorageSchema', () => {
    it('versions durable collapse receipts at v2 without requiring them on legacy storage', () => {
        expect(pmdStorageSchema.version).toBe(3);
        expect(pmdStorageSchema.properties.collapseReceipts).toEqual({ type: 'object', additionalProperties: { type: 'boolean' } });
        expect(pmdStorageSchema.required).toEqual(['itemId', 'qty']);
    });
});

describe('pmdHomeSchema (doc 22 §4)', () => {
    it('is version 2 with id as the only required field', () => {
        // v1 (T2b) retyped `residents` to roster ids (doc 22 §7); nothing
        // had written the field, so the migration is the identity.
        // v2 (W5a) added `terrain`/`house`/`seededTerrains` (doc 33 §3). A new
        // TOP-LEVEL property moves the schema hash, and RxDB will not open a
        // stored collection whose hash moved without the version moving too —
        // which is the whole reason this assertion is here rather than in a
        // comment.
        expect(pmdHomeSchema.version).toBe(2);
        expect(pmdHomeSchema.primaryKey).toBe('id');
        // Everything beyond the id is optional so T2b/T2c writes need no
        // migration — a required field added later would break old saves.
        expect(pmdHomeSchema.required).toEqual(['id']);
    });

    it('carries every doc-22 field, plus doc 33\'s ground', () => {
        expect(Object.keys(pmdHomeSchema.properties)).toEqual([
            'id',
            'tier',
            'visibility',
            'terrain',
            'house',
            'seededTerrains',
            'rooms',
            'placed',
            'residents',
            'updatedAt',
        ]);
    });

    it('stores residents as roster ids, not records (doc 22 §7)', () => {
        expect(pmdHomeSchema.properties.residents.items).toEqual({ type: 'string' });
    });
});

describe('pmdFurnitureTransferSchema (doc 22 §5.4)', () => {
    it('is a fresh collection at version 0 — nothing to migrate', () => {
        expect(pmdFurnitureTransferSchema.version).toBe(0);
        expect(pmdFurnitureTransferSchema.primaryKey).toBe('id');
    });

    it('requires both halves of the read a resumed transfer depends on', () => {
        // `instanceId` answers "did the home write land", `expectOwned`
        // answers "did the inventory write land". A row missing either is a
        // transfer that can only be guessed at, which is the failure this
        // collection exists to remove — so both are required, not optional.
        expect(pmdFurnitureTransferSchema.required).toEqual([
            'id',
            'itemId',
            'direction',
            'instanceId',
            'expectOwned',
            'status',
            'createdAt',
        ]);
    });

    it('stores direction, status and outcome as free strings', () => {
        // Same reason `pmdHome.visibility` is a string: a row written by a
        // later build may name an outcome this one has never heard of, and
        // the clamp belongs in code, not in a stored schema.
        for (const field of ['direction', 'status', 'outcome'] as const) {
            expect(pmdFurnitureTransferSchema.properties[field]).toEqual({ type: 'string' });
        }
    });
});

describe('pmdTradeSchema (doc 54 §4.1)', () => {
    it('is a fresh collection at version 0 — nothing to migrate', () => {
        expect(pmdTradeSchema.version).toBe(0);
        expect(pmdTradeSchema.primaryKey).toBe('id');
    });

    it('requires the facts a reload reads to roll a trade forward', () => {
        // `out` and `expectOut` are how a reload tells which removals landed,
        // `in` is what the grants credit, `h` what a repeated `give` is
        // answered against. A row missing any of them could only be guessed at.
        expect(pmdTradeSchema.required).toEqual([
            'id', 'role', 'phase', 'h', 'out', 'in', 'expectOut', 'peerName', 'peerSpecies', 'createdAt',
        ]);
    });

    it('stores role and phase as free strings', () => {
        // The clamp belongs in code (TradeLedgerService leaves a row it
        // cannot read alone), as `pmdFurnitureTransfers.status` does.
        for (const field of ['role', 'phase'] as const) {
            expect(pmdTradeSchema.properties[field]).toEqual({ type: 'string' });
        }
    });
});

describe('pmdInstallSchema (#3524)', () => {
    it('is a fresh collection at version 0 — nothing to migrate', () => {
        expect(pmdInstallSchema.version).toBe(0);
        expect(pmdInstallSchema.primaryKey).toBe('id');
    });

    it('requires the id and when it was minted, and lets sentAt be null until it is acknowledged', () => {
        expect(pmdInstallSchema.required).toEqual(['id', 'installId', 'createdAt']);
        expect(pmdInstallSchema.properties.sentAt).toEqual({ type: ['string', 'null'] });
    });
});

describe('pmdProfileSchema (doc 22 §1.1: the deed receipt; #2027: the thank-you journal)', () => {
    it('is version 7 and requires neither receipt nor rank points of older saves', () => {
        // A new TOP-LEVEL property moves the schema hash, and RxDB refuses to
        // open a stored collection whose hash moved without the version — the
        // same reason pmdHome asserts its own. v5 added `deedPurchase` and v6
        // `rescueThanksJournal`, so a save that predates either migrates by
        // the identity: no deed loan in flight and no thank-you ever sent or
        // received, which is exactly what "absent" means.
        // v7 added `moveRanks` (doc 87 §5): absent = no rank points.
        expect(pmdProfileSchema.version).toBe(7);
        expect(pmdProfileSchema.required).not.toContain('deedPurchase');
        expect(pmdProfileSchema.required).not.toContain('rescueThanksJournal');
        expect(pmdProfileSchema.required).not.toContain('moveRanks');
    });

    it('stores move rank points as whole numbers up to rank 5\'s threshold, the cloud contract\'s bound', () => {
        expect(pmdProfileSchema.properties.moveRanks).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 0, maximum: SAVE_LIMITS.moveRankPointsMax },
        });
        expect(MOVE_RANK_POINTS_CAP).toBe(SAVE_LIMITS.moveRankPointsMax);
    });

    it('stores the thank-you journal free-form; the contracts schema validates it on read', () => {
        expect(pmdProfileSchema.properties.rescueThanksJournal).toEqual({ type: 'object' });
    });

    it('stores the receipt as a free-form object, like storyFlags', () => {
        // Declared sub-properties would cost a profile version for each field
        // the receipt ever grows, and the clamp belongs in code:
        // `readDeedReceipt` validates every record before it credits money.
        expect(pmdProfileSchema.properties.deedPurchase).toEqual({ type: 'object' });
    });
});
