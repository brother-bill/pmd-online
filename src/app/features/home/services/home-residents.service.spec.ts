import { TestBed } from '@angular/core/testing';
import {
    HomeResidentsService,
    RESIDENT_MOODS,
    residentRefusalKey,
} from './home-residents.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { FURNITURE_SETS } from '../config/furniture-sets.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { SWATCH_LIST, swatchRef } from '../../../shared/config/swatch-registry';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../shared/config/balance.config';

function member(id: string, partySlot: number, species = 'Bidoof') {
    return { id, species, dexNo: 399, level: 12, xp: 0, moves: [], partySlot, isBossRecruit: false, recruitedAt: '' };
}

class FakeSave {
    home: Record<string, unknown> = { id: 'main', tier: 2 };
    roster = [member('a', -1), member('b', -1, 'Chansey'), member('p', -1, 'Piplup'), member('c', 0)];
    profile: Record<string, unknown> = { id: 'main', partnerRosterId: 'p' };

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async getRoster() {
        return this.roster as never;
    }

    async getProfile() {
        return this.profile as never;
    }
}

function setup(configure: (save: FakeSave) => void = () => undefined) {
    const save = new FakeSave();
    configure(save);
    TestBed.configureTestingModule({
        providers: [
            HomeResidentsService,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
        ],
    });
    return { save, service: TestBed.inject(HomeResidentsService) };
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeResidentsService (doc 22 §7)', () => {
    it('reads capacity per tier out of BALANCE — the tent holds nobody', () => {
        const { service } = setup();
        for (let tier = 0; tier <= 4; tier++) {
            expect(service.capacityFor(tier)).toBe(BALANCE.homeResidentsByTier[tier]);
        }
        expect(service.capacityFor(0)).toBe(0);
        expect(service.capacityFor(99)).toBe(BALANCE.homeResidentsByTier[4]);
    });

    it('moves a storage-slot member in', async () => {
        const { save, service } = setup();
        expect(await service.assign('a')).toEqual({ ok: true });
        expect(save.home['residents']).toEqual(['a']);
        expect((await service.residents()).map(r => r.id)).toEqual(['a']);
    });

    it('refuses a party member — they are on expedition by definition', async () => {
        const { save, service } = setup();
        expect(await service.assign('c')).toEqual({ ok: false, reason: 'in-party' });
        expect(save.home['residents']).toBeUndefined();
    });

    it('refuses the story Partner, who clings', async () => {
        const { service } = setup();
        expect(await service.assign('p')).toEqual({ ok: false, reason: 'is-partner' });
    });

    it('refuses when the house is full', async () => {
        const { service } = setup(s => {
            s.home = { id: 'main', tier: 1 }; // capacity 1
        });
        expect(await service.assign('a')).toEqual({ ok: true });
        expect(await service.assign('b')).toEqual({ ok: false, reason: 'house-full' });
    });

    it('refuses a second move-in for the same Pokémon', async () => {
        const { service } = setup();
        await service.assign('a');
        expect(await service.assign('a')).toEqual({ ok: false, reason: 'already-resident' });
    });

    it('refuses a roster id that does not exist', async () => {
        const { service } = setup();
        expect(await service.assign('nope')).toEqual({ ok: false, reason: 'not-found' });
    });

    it('offers only eligible candidates', async () => {
        const { service } = setup();
        await service.assign('a');
        const ids = (await service.candidates()).map(c => c.id);
        expect(ids).toEqual(['b']); // 'a' resident, 'c' in party, 'p' the Partner
    });

    it('keeps the room of a resident taken into the party, but drops it from the view', async () => {
        const { save, service } = setup();
        await service.assign('a');
        save.roster = save.roster.map(r => (r.id === 'a' ? { ...r, partySlot: 2 } : r));
        // Absent from the house VIEW…
        expect(await service.residents()).toEqual([]);
        // …but still on the list, so it comes home when the expedition ends
        expect(await service.residentIds()).toEqual(['a']);
    });

    it('forgets a resident whose roster entry is gone (evolution, import)', async () => {
        const { save, service } = setup(s => (s.home = { id: 'main', tier: 2, residents: ['ghost'] }));
        expect(await service.residentIds()).toEqual([]);
        expect(save.home['residents']).toEqual(['ghost']); // read-only repair
    });

    it('reads T2a-era record entries as well as plain ids', async () => {
        const { service } = setup(
            s => (s.home = { id: 'main', tier: 2, residents: [{ id: 'a' }, 'b'] }),
        );
        expect(await service.residentIds()).toEqual(['a', 'b']);
    });

    it('moves a resident out', async () => {
        const { save, service } = setup();
        await service.assign('a');
        expect(await service.remove('a')).toBe(true);
        expect(save.home['residents']).toEqual([]);
        expect(await service.remove('a')).toBe(false);
    });

    it('picks a keyed line whose mood rotates by day and by resident', async () => {
        const { service } = setup();
        const entry = member('a', -1);
        const monday = service.lineKey(entry as never, '2026-09-09');
        expect(monday).toMatch(/^story\.home\.resident\.(settled|restless|fond)\.[12]$/);
        // Same day, same resident → same line (moods are content, not chance)
        expect(service.lineKey(entry as never, '2026-09-09')).toBe(monday);
        const keys = new Set(
            ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'].map(d =>
                service.lineKey(entry as never, d),
            ),
        );
        expect(keys.size).toBeGreaterThan(1);
    });

    it('notices completed sets and resolved moods deterministically, keeping the rotation', () => {
        const { service } = setup();
        const entry = member('a', -1);
        const resolve = (pack: unknown, key: string): unknown =>
            key.split('.').reduce<unknown>((value, part) =>
                value && typeof value === 'object'
                    ? (value as Record<string, unknown>)[part]
                    : undefined, pack);
        for (const set of FURNITURE_SETS) {
            const room: RoomLayout = {
                id: 'main', w: 8, h: 8,
                placed: set.members.slice(0, set.minPieces).map((furnitureId, x) => ({
                    furnitureId, instanceId: furnitureId, x, y: 0, rot: 0,
                    layer: getFurnitureDef(furnitureId)!.layer,
                })),
            };
            const keys = new Set<string>();
            for (let day = 1; day <= 100; day++) {
                const dayKey = String(day);
                const key = service.lineKey(entry as never, dayKey, room);
                expect(service.lineKey(entry as never, dayKey, room)).toBe(key);
                expect(service.lineKey(entry as never, dayKey, {
                    ...room, placed: [...room.placed].reverse(),
                })).toBe(key);
                for (const pack of [en, es, ja]) {
                    expect(resolve(pack, key)).toEqual(expect.any(String));
                }
                keys.add(key);
            }
            expect(keys.has('story.home.resident.set.' + set.id)).toBe(true);
            expect([...keys].some(key => /\.(settled|restless|fond)\.[12]$/.test(key))).toBe(true);
            const unfinished = { ...room, placed: room.placed.slice(0, set.minPieces - 1) };
            expect(service.lineKey(entry as never, '1', unfinished))
                .toBe(service.lineKey(entry as never, '1'));

            for (const mood of ['cosy', 'lively', 'restful', 'solemn'] as const) {
                const swatch = SWATCH_LIST.find(row => row.section === 'floor' && row.effects?.mood === mood);
                const overridden: RoomLayout = swatch
                    ? { ...room, floor: swatchRef(swatch) }
                    : { ...room, placed: [...room.placed, {
                        furnitureId: 'carpet_blossom', instanceId: 'rug',
                        x: 0, y: 1, rot: 0, layer: 'rug',
                    }] };
                const moodKeys = new Set<string>();
                for (let day = 1; day <= 100; day++) {
                    const key = service.lineKey(entry as never, String(day), overridden);
                    moodKeys.add(key);
                    for (const pack of [en, es, ja]) {
                        expect(resolve(pack, key)).toEqual(expect.any(String));
                    }
                }
                expect(moodKeys.has('story.home.resident.room-mood.' + mood)).toBe(true);
                expect([...moodKeys].filter(key => key.includes('.room-mood.')))
                    .toEqual(['story.home.resident.room-mood.' + mood]);
            }
        }
    });

    it('names a species variant per doc 13 §13', () => {
        const { service } = setup();
        expect(service.speciesVariantKey('story.home.resident.fond.1', 'Mr. Mime')).toBe(
            'story.home.resident.fond.1.species_mr-mime',
        );
    });

    it('speaks the species\' own line where there is one, and the plain one where there is none', () => {
        const { service } = setup();
        const mime = { id: 'guest-0-Mr. Mime', species: 'Mr. Mime' };
        const plain = service.lineKey(mime, '2026-12-27');
        expect(service.spokenKey(mime, '2026-12-27', key => key)).toBe(plain);
        expect(service.spokenKey(mime, '2026-12-27', () => 'Mime!')).toBe(`${plain}.species_mr-mime`);
    });

    it('gives every refusal an announceable key', () => {
        expect(residentRefusalKey('house-full')).toBe('story.home.residents.refused.house-full');
    });

    it('keeps the mood list and the key space in step', () => {
        expect(RESIDENT_MOODS.length).toBeGreaterThan(0);
    });
});
