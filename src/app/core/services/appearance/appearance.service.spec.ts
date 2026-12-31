import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { TestBed } from '@angular/core/testing';
import { AppearanceService } from './appearance.service';
import { SaveService } from '../save/save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { parseAccessoryIds } from '../../../shared/config/accessories.config';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';

function setup() {
    const profiles = new FakeCollection('id', [{
        id: 'main', teamName: 'Team', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '',
        settings: { volume: 0.5 } as Record<string, string | number | boolean>,
    }]);
    const roster = new FakeCollection('id', [{ id: 'a', species: 'Pikachu' }, { id: 'b', species: 'Pikachu' }]);
    const town = new FakeCollection('id', []);
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: {
        collections: async () => ({ pmdProfile: profiles, pmdRoster: roster, pmdTownRecords: town }),
    } }] });
    return { appearance: TestBed.inject(AppearanceService), save: TestBed.inject(SaveService), profiles };
}

function scene() {
    const events = new EventEmitter();
    return { events, scene: { events } as unknown as Pick<Scene, 'events'> };
}

describe('saved appearances', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('keeps duplicate species separate, serializes concurrent saves, and survives a new service instance', async () => {
        const { appearance, profiles } = setup();
        expect(await appearance.get('a')).toEqual([]);
        await Promise.all([
            appearance.set('a', ['ribbon-hat', 'gold-pendant', 'unknown']),
            appearance.set('b', ['straw-hat']),
        ]);
        const reloaded = TestBed.runInInjectionContext(() => new AppearanceService());
        expect(await reloaded.get('a')).toEqual(['ribbon-hat', 'gold-pendant']);
        expect(await reloaded.get('b')).toEqual(['straw-hat']);
        expect(profiles.rows[0].settings['volume']).toBe(0.5);
        await reloaded.set('a', []);
        expect(await reloaded.get('a')).toEqual([]);
        expect(await reloaded.get('b')).toEqual(['straw-hat']);
    });

    it('retains an appearance when registration replaces a local roster id', async () => {
        const { appearance, save, profiles } = setup();
        await appearance.set('a', ['gold-pendant']);
        await save.adoptRegisteredId('a', 'server-a', '2026-09-17');
        expect(await appearance.get('server-a')).toEqual(['gold-pendant']);
        expect(profiles.rows[0].settings['accessories:a']).toBeUndefined();
    });

    it('reapplies on scene entry, updates only the wearer, and releases listeners', async () => {
        const { appearance } = setup();
        await appearance.set('a', ['straw-hat']);
        const first = scene();
        const apply = vi.fn();
        await appearance.bind(first.scene, 'a', apply);
        expect(apply).toHaveBeenLastCalledWith(['straw-hat'], {});
        await appearance.set('b', ['gold-pendant']);
        expect(apply).toHaveBeenCalledTimes(1);
        await appearance.set('a', ['ribbon-hat']);
        expect(apply).toHaveBeenLastCalledWith(['ribbon-hat'], {});
        first.events.emit('shutdown');
        await appearance.set('a', []);
        expect(apply).toHaveBeenCalledTimes(2);
        const next = scene();
        const release = await appearance.bind(next.scene, 'a', apply);
        expect(apply).toHaveBeenLastCalledWith([], {});
        release();
        expect(next.events.listenerCount('shutdown')).toBe(0);
    });

    it('ignores an initial read that completes after shutdown', async () => {
        const { appearance } = setup();
        const first = scene();
        const apply = vi.fn();
        const binding = appearance.bind(first.scene, 'a', apply);
        first.events.emit('shutdown');
        await binding;
        expect(apply).not.toHaveBeenCalled();
    });

    it('refuses an earned piece until it is owned, keeping the rest of the outfit (doc 45 §16.7)', async () => {
        const { appearance } = setup();
        expect(await appearance.set('a', ['golden-toque', 'sunglasses'])).toEqual(['sunglasses']);
        expect(await appearance.get('a')).toEqual(['sunglasses']);
        await TestBed.inject(WardrobeOwnershipService).grantMilestone('cafe-day-10');
        expect(await appearance.set('a', ['golden-toque', 'sunglasses'])).toEqual(['golden-toque', 'sunglasses']);
        expect(await appearance.get('a')).toEqual(['golden-toque', 'sunglasses']);
    });

    it('does not publish a failed save', async () => {
        const { appearance, save } = setup();
        const current = scene();
        const apply = vi.fn();
        const release = await appearance.bind(current.scene, 'a', apply);
        vi.spyOn(save, 'mutateProfile').mockRejectedValueOnce(new Error('disk full'));
        await expect(appearance.set('a', ['straw-hat'])).rejects.toThrow('disk full');
        expect(apply).toHaveBeenCalledExactlyOnceWith([], {});
        release();
    });
});

const HAT_FIT = { x: 2, y: -1, rotation: 15, layer: 'behind' } as const;
const NECK_FIT = { x: -3, y: 4, rotation: 0, layer: 'auto' } as const;

describe('saved nudges (parent #7316)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('reads a legacy look as the same ids and no nudge, with no new settings key', async () => {
        const { appearance, profiles } = setup();
        profiles.rows[0].settings['accessories:a'] = 'straw-hat,gold-pendant';
        expect(await appearance.getLook('a')).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit: {} });
        expect(await appearance.get('a')).toEqual(['straw-hat', 'gold-pendant']);
        await appearance.set('a', ['straw-hat']);
        expect(profiles.rows[0].settings['accessories:a']).toBe('straw-hat');
        expect(Object.keys(profiles.rows[0].settings).sort()).toEqual(['accessories:a', 'volume']);
    });

    it('round-trips a nudge inside the one setting, clamped and snapped by the contract', async () => {
        const { appearance, profiles } = setup();
        const saved = await appearance.setLook('a', ['straw-hat', 'gold-pendant'], {
            hat: HAT_FIT,
            neck: { x: -5, y: 4.4, rotation: 12, layer: 'auto' },
            face: { x: 1, y: 1, rotation: 0, layer: 'front' },
        });
        const expected = {
            ids: ['straw-hat', 'gold-pendant'],
            fit: { hat: HAT_FIT, neck: { x: -5, y: 4, rotation: 10, layer: 'auto' } },
        };
        expect(saved).toEqual(expected);
        expect(profiles.rows[0].settings['accessories:a']).toBe('straw-hat,gold-pendant,hat_2_-1_b_r15,neck_-5_4_r10');
        const reloaded = TestBed.runInInjectionContext(() => new AppearanceService());
        expect(await reloaded.getLook('a')).toEqual(expected);
        expect(await reloaded.get('a')).toEqual(['straw-hat', 'gold-pendant']);
        expect(await reloaded.getLook('b')).toEqual({ ids: [], fit: {} });
    });

    it('keeps a nudge past ±6 and ±8, which `set` and a reload read back whole', async () => {
        const { appearance } = setup();
        const far = { x: -18, y: 25, rotation: 0, layer: 'auto' as const };
        expect((await appearance.setLook('a', ['straw-hat'], { hat: far })).fit).toEqual({ hat: far });
        await appearance.set('a', ['ribbon-hat']);
        expect(await appearance.getLook('a')).toEqual({ ids: ['ribbon-hat'], fit: { hat: far } });
    });

    it('keeps the ownership filter, and drops the nudge of a refused piece', async () => {
        const { appearance } = setup();
        expect(await appearance.setLook('a', ['golden-toque', 'sunglasses'], { hat: HAT_FIT })).toEqual({
            ids: ['sunglasses'],
            fit: {},
        });
    });

    it('set keeps the nudge of a slot still worn across a swap, and clears it when the slot is emptied', async () => {
        const { appearance, profiles } = setup();
        await appearance.setLook('a', ['straw-hat', 'gold-pendant'], { hat: HAT_FIT, neck: NECK_FIT });
        expect(await appearance.set('a', ['ribbon-hat', 'gold-pendant'])).toEqual(['ribbon-hat', 'gold-pendant']);
        expect(await appearance.getLook('a')).toEqual({
            ids: ['ribbon-hat', 'gold-pendant'],
            fit: { hat: HAT_FIT, neck: NECK_FIT },
        });
        await appearance.set('a', ['ribbon-hat']);
        expect(await appearance.getLook('a')).toEqual({ ids: ['ribbon-hat'], fit: { hat: HAT_FIT } });
        // Putting a neck piece back on starts it from the catalog seat.
        await appearance.set('a', ['ribbon-hat', 'gold-pendant']);
        expect(await appearance.getLook('a')).toEqual({ ids: ['ribbon-hat', 'gold-pendant'], fit: { hat: HAT_FIT } });
        await appearance.set('a', []);
        expect(profiles.rows[0].settings['accessories:a']).toBe('');
        await appearance.set('a', ['straw-hat']);
        expect(await appearance.getLook('a')).toEqual({ ids: ['straw-hat'], fit: {} });
    });

    it('a set racing a setLook keeps the nudge setLook wrote, never the one before it', async () => {
        for (const order of ['setLook first', 'set first'] as const) {
            TestBed.resetTestingModule();
            const { appearance } = setup();
            await appearance.setLook('a', ['straw-hat'], { hat: { x: 1, y: 1, rotation: 0, layer: 'auto' } });
            const writes = order === 'setLook first'
                ? [appearance.setLook('a', ['straw-hat'], { hat: HAT_FIT }), appearance.set('a', ['ribbon-hat', 'gold-pendant'])]
                : [appearance.set('a', ['ribbon-hat', 'gold-pendant']), appearance.setLook('a', ['straw-hat', 'gold-pendant'], { hat: HAT_FIT })];
            await Promise.all(writes);
            const look = await appearance.getLook('a');
            expect(look.fit, order).toEqual({ hat: HAT_FIT });
            expect(look.ids, order).toEqual(order === 'setLook first' ? ['ribbon-hat', 'gold-pendant'] : ['straw-hat', 'gold-pendant']);
        }
    });

    it('bind delivers the nudge on entry and on every save', async () => {
        const { appearance } = setup();
        await appearance.setLook('a', ['straw-hat'], { hat: HAT_FIT });
        const current = scene();
        const apply = vi.fn();
        const release = await appearance.bind(current.scene, 'a', apply);
        expect(apply).toHaveBeenLastCalledWith(['straw-hat'], { hat: HAT_FIT });
        await appearance.set('a', ['ribbon-hat']);
        expect(apply).toHaveBeenLastCalledWith(['ribbon-hat'], { hat: HAT_FIT });
        await appearance.setLook('a', ['ribbon-hat'], { hat: NECK_FIT });
        expect(apply).toHaveBeenLastCalledWith(['ribbon-hat'], { hat: NECK_FIT });
        await appearance.set('a', []);
        expect(apply).toHaveBeenLastCalledWith([], {});
        release();
    });

    it('moves the nudge with the look when registration replaces a local roster id', async () => {
        const { appearance, save } = setup();
        await appearance.setLook('a', ['straw-hat'], { hat: HAT_FIT });
        await save.adoptRegisteredId('a', 'server-a', '2026-09-17');
        expect(await appearance.getLook('server-a')).toEqual({ ids: ['straw-hat'], fit: { hat: HAT_FIT } });
        expect(await appearance.getLook('a')).toEqual({ ids: [], fit: {} });
    });
});

describe('appearance wire validation', () => {
    it('accepts only known ids and one item per slot in catalogue order', () => {
        expect(parseAccessoryIds('gold-pendant,ribbon-hat,straw-hat')).toEqual(['straw-hat', 'gold-pendant']);
        expect(parseAccessoryIds('straw-hat,straw-hat,alien')).toEqual(['straw-hat']);
        expect(parseAccessoryIds('gold-pendant,unknown')).toEqual(['gold-pendant']);
    });
    it('never filters a peer by ownership: an earned piece on the wire is drawn', () => {
        expect(parseAccessoryIds('golden-toque,monocle,bow-tie')).toEqual(['golden-toque', 'monocle', 'bow-tie']);
    });
    it('bounds untrusted payloads and defaults old peers and saves to bare', () => {
        for (const raw of [undefined, null, {}, ['straw-hat'], 42, 'x'.repeat(1000), 'https://evil/hat.png', '']) {
            expect(parseAccessoryIds(raw)).toEqual([]);
        }
    });
});
