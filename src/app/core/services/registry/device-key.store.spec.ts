import { TestBed } from '@angular/core/testing';
import { fromBase64 } from '@singularity/pmd-contracts';
import { DEVICE_KEY_BACKEND, DeviceKeyStore, MemoryDeviceKeyBackend } from './device-key.store';

function setup(backend: MemoryDeviceKeyBackend | null = new MemoryDeviceKeyBackend()) {
    TestBed.configureTestingModule({ providers: [{ provide: DEVICE_KEY_BACKEND, useValue: backend }] });
    return { store: TestBed.inject(DeviceKeyStore), backend };
}

describe('DeviceKeyStore (doc 62 §3)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('mints ONE non-extractable Ed25519 key per account, however many ask at once', async () => {
        const { store, backend } = setup();
        expect(await store.get(42)).toBeNull();
        const [a, b] = await Promise.all([store.getOrCreate(42), store.getOrCreate(42)]);
        expect(a).toEqual(b);
        expect(fromBase64(a!.publicKey)).toHaveLength(32);
        expect(await store.getOrCreate(42)).toEqual(a);
        const record = backend!.records.get(42)!;
        expect(record.privateKey.extractable).toBe(false);
        expect(record.privateKey.algorithm.name).toBe('Ed25519');
        // What leaves the store is the public half only.
        expect(Object.keys(a!).sort()).toEqual(['publicKey', 'userId']);
    });

    it('drops every other account when one signs in', async () => {
        const { store, backend } = setup();
        await store.getOrCreate(1);
        await store.getOrCreate(2);
        expect([...backend!.records.keys()]).toEqual([2]);
        await store.getOrCreate(3);
        await store.retainOnly(4);
        expect(backend!.records.size).toBe(0);
    });

    it('signs only with the key still stored for that account', async () => {
        const { store, backend } = setup();
        const key = (await store.getOrCreate(42))!;
        const bytes = new TextEncoder().encode('seat');
        const sig = await store.sign(key, bytes);
        const pub = await crypto.subtle.importKey('raw', fromBase64(key.publicKey), { name: 'Ed25519' }, false, ['verify']);
        expect(await crypto.subtle.verify({ name: 'Ed25519' }, pub, sig, bytes)).toBe(true);

        backend!.records.clear();
        await expect(store.sign(key, bytes)).rejects.toThrow();
        const replacement = (await store.getOrCreate(42))!;
        expect(replacement.publicKey).not.toBe(key.publicKey);
        await expect(store.sign(key, bytes)).rejects.toThrow();
    });

    it('reads as "no key" with no backend or a failing one', async () => {
        expect(await setup(null).store.getOrCreate(42)).toBeNull();
        TestBed.resetTestingModule();
        const broken = new MemoryDeviceKeyBackend();
        vi.spyOn(broken, 'get').mockRejectedValue(new Error('blocked'));
        const { store } = setup(broken);
        expect(await store.get(42)).toBeNull();
        expect(await store.getOrCreate(42)).toBeNull();
    });
});
