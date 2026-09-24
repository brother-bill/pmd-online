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
        expect(apply).toHaveBeenLastCalledWith(['straw-hat']);
        await appearance.set('b', ['gold-pendant']);
        expect(apply).toHaveBeenCalledTimes(1);
        await appearance.set('a', ['ribbon-hat']);
        expect(apply).toHaveBeenLastCalledWith(['ribbon-hat']);
        first.events.emit('shutdown');
        await appearance.set('a', []);
        expect(apply).toHaveBeenCalledTimes(2);
        const next = scene();
        const release = await appearance.bind(next.scene, 'a', apply);
        expect(apply).toHaveBeenLastCalledWith([]);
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
        expect(apply).toHaveBeenCalledExactlyOnceWith([]);
        release();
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
