import { Injectable, InjectionToken, inject } from '@angular/core';
import { toBase64 } from '@singularity/pmd-contracts';

/**
 * This device's holder key for one account (doc 62 §3, §10.6 lane 3).
 *
 * The server signs `publicKey` into the attestation as `holder.key`, and a
 * seat proof is signed with `privateKey`. The private half is generated
 * NON-extractable, so nothing here (or anywhere) can read its bytes: it can
 * only be used to sign, by this origin, on this device.
 */
export interface DeviceKeyRecord {
    readonly userId: number;
    /** base64 of the raw 32-byte Ed25519 public key — the `holderKey` POSTed. */
    readonly publicKey: string;
    readonly privateKey: CryptoKey;
}

/**
 * Where device keys live. The browser's is IndexedDB, which (unlike the RxDB
 * save, which is JSON) can hold a `CryptoKey` and keeps it non-extractable.
 * jsdom has no IndexedDB, so specs provide `MemoryDeviceKeyBackend`.
 */
export interface DeviceKeyBackend {
    get(userId: number): Promise<DeviceKeyRecord | null>;
    /**
     * Store `record` unless a key for its user already exists, and return
     * whichever is stored. First writer wins, so two tabs that both minted a
     * key at once end up signing with the same one.
     */
    putIfAbsent(record: DeviceKeyRecord): Promise<DeviceKeyRecord>;
    /** Drop every key except `userId`'s. */
    deleteAllExcept(userId: number): Promise<void>;
}

/** In-memory backend: specs, and nothing else. */
export class MemoryDeviceKeyBackend implements DeviceKeyBackend {
    readonly records = new Map<number, DeviceKeyRecord>();

    async get(userId: number): Promise<DeviceKeyRecord | null> {
        return this.records.get(userId) ?? null;
    }

    async putIfAbsent(record: DeviceKeyRecord): Promise<DeviceKeyRecord> {
        const existing = this.records.get(record.userId);
        if (existing) return existing;
        this.records.set(record.userId, record);
        return record;
    }

    async deleteAllExcept(userId: number): Promise<void> {
        for (const id of [...this.records.keys()]) if (id !== userId) this.records.delete(id);
    }
}

const DB_NAME = 'pmd-device-keys';
const STORE = 'keys';

/** The browser backend: one tiny database, one store keyed by `userId`. */
export class IndexedDbDeviceKeyBackend implements DeviceKeyBackend {
    private db: Promise<IDBDatabase> | null = null;

    constructor(private readonly factory: IDBFactory) {}

    private open(): Promise<IDBDatabase> {
        this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = this.factory.open(DB_NAME, 1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore(STORE, { keyPath: 'userId' });
            };
            request.onsuccess = () => {
                const db = request.result;
                // Another tab upgrading must not be blocked by this one.
                db.onversionchange = () => { db.close(); this.db = null; };
                resolve(db);
            };
            request.onerror = () => reject(request.error ?? new Error('device key store did not open'));
        }).catch(error => {
            // A failed open is retried by the next call, not cached forever.
            this.db = null;
            throw error;
        });
        return this.db;
    }

    private async run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
        const db = await this.open();
        return new Promise<T>((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const request = body(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(request.result);
            tx.onerror = () => reject(tx.error ?? request.error ?? new Error('device key store failed'));
            tx.onabort = () => reject(tx.error ?? new Error('device key store aborted'));
        });
    }

    async get(userId: number): Promise<DeviceKeyRecord | null> {
        const row = await this.run('readonly', store => store.get(userId) as IDBRequest<unknown>);
        return isDeviceKeyRecord(row, userId) ? row : null;
    }

    async putIfAbsent(record: DeviceKeyRecord): Promise<DeviceKeyRecord> {
        try {
            await this.run('readwrite', store => store.add(record));
            return record;
        } catch (error) {
            if ((error as DOMException | null)?.name !== 'ConstraintError') throw error;
            const stored = await this.get(record.userId);
            if (!stored) throw error;
            return stored;
        }
    }

    async deleteAllExcept(userId: number): Promise<void> {
        const keys = await this.run('readonly', store => store.getAllKeys());
        const stale = keys.filter(key => key !== userId);
        if (stale.length === 0) return;
        await this.run('readwrite', store => {
            for (const key of stale) store.delete(key);
            return store.count();
        });
    }
}

/** A row read back from storage is not trusted to be the shape it was written as. */
function isDeviceKeyRecord(row: unknown, userId: number): row is DeviceKeyRecord {
    if (!row || typeof row !== 'object') return false;
    const value = row as Partial<DeviceKeyRecord>;
    const key = value.privateKey;
    return value.userId === userId && typeof value.publicKey === 'string' &&
        !!key && typeof key === 'object' && key.type === 'private' && key.extractable === false &&
        key.algorithm.name === 'Ed25519' && key.usages.includes('sign');
}

export const DEVICE_KEY_BACKEND = new InjectionToken<DeviceKeyBackend | null>('DEVICE_KEY_BACKEND', {
    providedIn: 'root',
    // No IndexedDB (jsdom, or a browser that withholds it) means no device
    // key, which every caller already handles as `no-key`.
    factory: () => typeof indexedDB === 'undefined' ? null : new IndexedDbDeviceKeyBackend(indexedDB),
});

/** What leaves the store: which account, and the public half. Never the private one. */
export interface DeviceKey {
    readonly userId: number;
    /** base64 of the raw 32-byte Ed25519 public key. */
    readonly publicKey: string;
}

const publicView = (record: DeviceKeyRecord): DeviceKey =>
    ({ userId: record.userId, publicKey: record.publicKey });

/**
 * One non-extractable Ed25519 key pair per signed-in account on this device.
 *
 * Never throws from a read: a store that cannot be opened, or a browser
 * without Ed25519 in WebCrypto, reads as "no key". The private half never
 * leaves this class — callers hold a `DeviceKey` and ask `sign()` to use it.
 */
@Injectable({ providedIn: 'root' })
export class DeviceKeyStore {
    private readonly backend = inject(DEVICE_KEY_BACKEND);
    private readonly creating = new Map<number, Promise<DeviceKey | null>>();

    /** The stored key for `userId`, or null. Never creates one. */
    async get(userId: number): Promise<DeviceKey | null> {
        const record = await this.record(userId);
        return record ? publicView(record) : null;
    }

    /**
     * The key for `userId`, minted on first use. Every OTHER account's key is
     * dropped on the way: a device key belongs to the account signed in now.
     */
    getOrCreate(userId: number): Promise<DeviceKey | null> {
        let pending = this.creating.get(userId);
        if (!pending) {
            pending = this.mint(userId).finally(() => this.creating.delete(userId));
            this.creating.set(userId, pending);
        }
        return pending;
    }

    /** Drop every key but `userId`'s — the account change. */
    async retainOnly(userId: number): Promise<void> {
        if (!this.backend) return;
        try {
            await this.backend.deleteAllExcept(userId);
        } catch {
            /* a key that outlives its account is refused by holder-mismatch anyway */
        }
    }

    /**
     * Ed25519 signature over `bytes` by `key`'s private half. Rejects when
     * that key is no longer the one stored for its account (dropped, or
     * replaced), so a caller holding an old `DeviceKey` cannot sign with a
     * key the server never attested.
     */
    async sign(key: DeviceKey, bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
        const record = await this.record(key.userId);
        if (!record || record.publicKey !== key.publicKey) throw new Error('device key is no longer stored');
        return new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, record.privateKey, bytes));
    }

    private async record(userId: number): Promise<DeviceKeyRecord | null> {
        if (!this.backend) return null;
        try {
            return await this.backend.get(userId);
        } catch {
            return null;
        }
    }

    private async mint(userId: number): Promise<DeviceKey | null> {
        const backend = this.backend;
        if (!backend) return null;
        try {
            await backend.deleteAllExcept(userId);
            const stored = await backend.get(userId);
            if (stored) return publicView(stored);
            const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
            // WebCrypto always leaves a generated PUBLIC key extractable,
            // whatever the flag says; the flag binds the private half.
            const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
            return publicView(await backend.putIfAbsent({ userId, publicKey: toBase64(raw), privateKey: pair.privateKey }));
        } catch {
            return null;
        }
    }
}
