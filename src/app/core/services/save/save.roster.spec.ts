import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { defaultRosterFilters } from '../../../shared/lib/roster/roster-query';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: 'pikachu-1',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const profile = (overrides: Partial<PmdProfile> = {}): PmdProfile => ({
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[], p: PmdProfile = profile()) {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            p as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return { save: TestBed.inject(SaveService), collections };
}

describe('SaveService — roster cap (doc 28 §4)', () => {
    it('has room below the cap and none at it', async () => {
        const nearlyFull = Array.from({ length: BALANCE.rosterCap - 1 }, (_, i) =>
            entry({ id: `mon-${i}` }),
        );
        const { save } = setup(nearlyFull);

        expect(await save.getRosterCount()).toBe(BALANCE.rosterCap - 1);
        expect(await save.canAddToRoster()).toBe(true);

        await save.addToRoster('Eevee', 5, { origin: 'wild' });
        expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
        expect(await save.canAddToRoster()).toBe(false);
    });

    it('reports usage for the cap meter', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b' })]);
        expect(await save.getRosterUsage()).toEqual({
            used: 2,
            cap: BALANCE.rosterCap,
            free: BALANCE.rosterCap - 2,
        });
    });

    it('stamps the origin so the Register page can say where it came from', async () => {
        const { save } = setup([]);
        const wild = await save.addToRoster('Eevee', 5, { origin: 'wild' });
        expect(wild.origin).toBe('wild');
        // Absent origin stays absent — 'unfiled' is derived, never written
        const legacy = await save.addToRoster('Bulbasaur', 5);
        expect(legacy.origin).toBeUndefined();
    });
});

describe('SaveService — Set free (doc 28 §4)', () => {
    it('frees ordinary Pokémon and reports them for the release call', async () => {
        const { save, collections } = setup([
            entry({ id: 'a', registered: true }),
            entry({ id: 'b' }),
            entry({ id: 'c' }),
        ]);

        const outcome = await save.removeFromRoster(['a', 'b']);

        expect(outcome.freed.map(f => f.id)).toEqual(['a', 'b']);
        expect(outcome.refused).toEqual([]);
        // The registered one is reported WITH its seal — only then does the
        // caller know it owes the register a release.
        expect(outcome.freed[0].registered).toBe(true);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['c']);
    });

    it('refuses the hero and the partner — the story is anchored to them', async () => {
        const { save, collections } = setup(
            [entry({ id: 'hero' }), entry({ id: 'partner' }), entry({ id: 'other' })],
            profile({ heroRosterId: 'hero', partnerRosterId: 'partner' }),
        );

        const outcome = await save.removeFromRoster(['hero', 'partner', 'other']);

        expect(outcome.refused).toEqual([
            { id: 'hero', reason: 'hero' },
            { id: 'partner', reason: 'partner' },
        ]);
        expect(outcome.freed.map(f => f.id)).toEqual(['other']);
        // The whole point: they are still there afterwards
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['hero', 'partner']);
    });

    it('reports an id that is already gone instead of pretending it freed it', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        const outcome = await save.removeFromRoster(['ghost']);
        expect(outcome.freed).toEqual([]);
        expect(outcome.refused).toEqual([{ id: 'ghost', reason: 'missing' }]);
    });
});

describe('SaveService — adopting the register uuid (doc 28 §1)', () => {
    it('rewrites the id, sets the seal, and keeps everything else', async () => {
        const { save, collections } = setup([
            entry({ id: 'pikachu-1', level: 30, moves: ['Thunderbolt'], partySlot: 0 }),
        ]);

        const adopted = await save.adoptRegisteredId(
            'pikachu-1',
            'b3f1c0de-0000-4000-8000-000000000001',
            '2026-09-10T12:00:00.000Z',
        );

        expect(adopted?.id).toBe('b3f1c0de-0000-4000-8000-000000000001');
        expect(adopted?.registered).toBe(true);
        expect(adopted?.registeredAt).toBe('2026-09-10T12:00:00.000Z');
        expect(adopted?.level).toBe(30);
        expect(adopted?.moves).toEqual(['Thunderbolt']);
        expect(adopted?.partySlot).toBe(0);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual([
            'b3f1c0de-0000-4000-8000-000000000001',
        ]);
    });

    it('moves the cast anchors with the id — the hero must stay the hero', async () => {
        const { save } = setup(
            [entry({ id: 'hero-local' }), entry({ id: 'partner-local' })],
            profile({ heroRosterId: 'hero-local', partnerRosterId: 'partner-local' }),
        );

        await save.adoptRegisteredId('hero-local', 'uuid-hero', '2026-09-10T12:00:00.000Z');
        expect((await save.getProfile()).heroRosterId).toBe('uuid-hero');
        expect((await save.getProfile()).partnerRosterId).toBe('partner-local');

        await save.adoptRegisteredId('partner-local', 'uuid-partner', '2026-09-10T12:00:00.000Z');
        expect((await save.getProfile()).partnerRosterId).toBe('uuid-partner');
    });

    it('is a no-op for a Pokémon freed while the mint was in flight', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        expect(await save.adoptRegisteredId('gone', 'uuid-x', '2026-09-10T12:00:00.000Z')).toBeNull();
    });

    it('just seals in place when the server echoes the same id', async () => {
        const { save, collections } = setup([entry({ id: 'same' })]);
        await save.adoptRegisteredId('same', 'same', '2026-09-10T12:00:00.000Z');
        expect(collections.pmdRoster.rows[0].registered).toBe(true);
        expect(collections.pmdRoster.rows).toHaveLength(1);
    });
});

describe('SaveService — paged roster query through the database', () => {
    const roster = Array.from({ length: 120 }, (_, i) =>
        entry({
            id: `mon-${String(i).padStart(3, '0')}`,
            level: (i % 50) + 1,
            recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
            ...(i % 2 === 0 ? { registered: true } : {}),
        }),
    );

    it('serves one page at a time with the true total', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 1,
            pageSize: 50,
            sort: 'recruited-asc',
            filters: defaultRosterFilters(),
        });
        expect(page.rows).toHaveLength(50);
        expect(page.total).toBe(120);
        expect(page.pageCount).toBe(3);
        expect(page.rows[0].id).toBe('mon-050');
    });

    it('counts and pages the SAME filtered set', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 50,
            sort: 'recruited-asc',
            filters: { ...defaultRosterFilters(), registered: 'registered' },
        });
        expect(page.total).toBe(60);
        expect(page.rows.every(r => r.registered === true)).toBe(true);
    });

    it('answers "nothing matches" when the species filter matches no species', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 50,
            sort: 'recruited-desc',
            filters: { ...defaultRosterFilters(), species: 'zzzz-not-a-pokemon' },
        });
        expect(page.rows).toEqual([]);
        expect(page.total).toBe(0);
    });
});
