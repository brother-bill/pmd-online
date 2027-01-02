import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PmdPlaytimeRecord } from '../../../shared/lib/records/playtime-records';
import { CrashReportService } from '../crash-report/crash-report.service';
import type { PmdTownRecords } from '../database/database.service';
import { DatabaseService } from '../database/database.service';
import { InputDeviceService } from '../input/input-device.service';
import type { TownRecordsMutation } from '../save/save.service';
import { SaveService } from '../save/save.service';
import { SAVE_SLOT_POINTER_KEY } from '../save-slots/save-slot-pointer';
import { clearSaveOwner, writeRestorePending, writeSaveOwner } from '../sync/save-owner';
import { PLAYTIME_DEVICE_KEY, PlaytimeService } from './playtime.service';
import { UNSAVED_PLAYTIME_KEY } from './unsaved-playtime';

const { idleMs, flushIntervalMs, publishIntervalMs } = BALANCE.playtime;

/** `navigator.locks` with exclusive, `ifAvailable` requests only; shared by every service of a spec. */
class FakeLocks {
    readonly held = new Set<string>();
    readonly asked: string[] = [];
    async request(name: string, options: LockOptions, callback: (lock: Lock | null) => unknown): Promise<unknown> {
        this.asked.push(name);
        await Promise.resolve();
        if (this.held.has(name)) {
            if (options.ifAvailable) return callback(null);
            throw new Error('a queued request is not faked');
        }
        this.held.add(name);
        try {
            return await callback({ name, mode: 'exclusive' } as Lock);
        } finally {
            this.held.delete(name);
        }
    }
}

describe('PlaytimeService', () => {
    let listeners: ((at: number) => void)[];
    let records: PmdTownRecords;
    let db: Pick<DatabaseService, 'ready' | 'onSaveReplaced' | 'onSaveLetGo' | 'withSaveMutation'> & { saveGeneration: number };
    let replaceListeners: Set<() => void>;
    let letGo: Set<() => Promise<unknown>>;
    /** What a save write asked for now waits on: the database of a page that went away. */
    let gate: Promise<void>;
    let mutate: ReturnType<typeof vi.fn>;
    let locks: FakeLocks | undefined;
    let visibility: DocumentVisibilityState;
    let jump: number;
    let reported: ReturnType<typeof vi.fn>;

    const now = () => performance.now();
    /** One input from the player, now. */
    const input = () => {
        for (const listener of [...listeners]) listener(now());
    };
    /** `count` inputs, `every` ms apart, each after its wait; microtasks settle between. */
    async function play(count: number, every = 1000): Promise<void> {
        for (let i = 0; i < count; i++) {
            await vi.advanceTimersByTimeAsync(every);
            input();
        }
    }
    async function settle(ms: number = publishIntervalMs): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
    }
    function hide(): void {
        visibility = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
    }
    function show(): void {
        visibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
    }
    function playtime(): PmdPlaytimeRecord {
        return records.playtime ?? { devices: {} };
    }
    function written(): number {
        return Object.values(playtime().devices).reduce((sum, seconds) => sum + seconds, 0);
    }
    function service(): PlaytimeService {
        return TestBed.runInInjectionContext(() => new PlaytimeService());
    }

    beforeEach(() => {
        vi.useFakeTimers();
        const t0 = Date.now();
        jump = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - t0 + jump);
        visibility = 'visible';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        locks = new FakeLocks();
        Object.defineProperty(window.navigator, 'locks', { configurable: true, get: () => locks });
        listeners = [];
        records = { id: 'main', updatedAt: '' } as PmdTownRecords;
        mutate = vi.fn(async (change: (current: PmdTownRecords) => TownRecordsMutation<unknown>) => {
            const { patch, result } = change(records);
            records = { ...records, ...patch };
            return result;
        });
        gate = Promise.resolve();
        replaceListeners = new Set();
        letGo = new Set();
        db = {
            saveGeneration: 0,
            ready: Promise.resolve(),
            onSaveReplaced: listener => {
                replaceListeners.add(listener);
                return () => replaceListeners.delete(listener);
            },
            onSaveLetGo: write => {
                letGo.add(write);
                return () => letGo.delete(write);
            },
            withSaveMutation: (async (generation, active, write) => {
                await gate;
                const owned = () => generation === db.saveGeneration && active();
                return owned() ? write(owned) : null;
            }) as DatabaseService['withSaveMutation'],
        };
        reported = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: InputDeviceService,
                    useValue: {
                        onInput: (listener: (at: number) => void) => {
                            listeners.push(listener);
                            return () => listeners.splice(listeners.indexOf(listener), 1);
                        },
                    },
                },
                { provide: SaveService, useValue: { getTownRecords: async () => records, mutateTownRecords: mutate } },
                { provide: DatabaseService, useValue: db },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
            ],
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        delete (document as { visibilityState?: unknown }).visibilityState;
        delete (window.navigator as { locks?: unknown }).locks;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('counts steady input, publishes it, and holds the lock named for the save database', async () => {
        records.playtime = { devices: { 'another-device': 100 } };
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(30);
        await settle();
        expect(counter.sessionSeconds()).toBe(30);
        expect(counter.totalSeconds()).toBe(130);
        expect(locks!.asked).toEqual(['pmd_online_db:playtime']);
        expect(locks!.held.has('pmd_online_db:playtime')).toBe(true);
    });

    it('credits nothing for a gap over idleMs, lets the lock go, and resumes on the next input', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(5);
        await settle(idleMs + 1);
        expect(locks!.held.size).toBe(0); // idle: the lock is free for another tab
        input(); // starts a new stretch: the gap is not play
        await settle();
        expect(counter.sessionSeconds()).toBe(5);
        await play(3); // the first of them credits the settled second too
        await settle();
        expect(counter.sessionSeconds()).toBe(9);
    });

    it('stops the credit at the last input, not when the pause is noticed', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(10);
        await settle(idleMs * 3);
        expect(counter.sessionSeconds()).toBe(10);
        expect(written()).toBe(10);
    });

    it('credits a gap of up to idleMs between two inputs', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(1, idleMs - 1000);
        await settle();
        expect(counter.sessionSeconds()).toBe((idleMs - 1000) / 1000);
    });

    it('ends the stretch when the tab is hidden, and the next input after showing starts a new one', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(5);
        await vi.advanceTimersByTimeAsync(500);
        hide();
        await settle();
        expect(locks!.held.size).toBe(0);
        input(); // an input while hidden is ignored
        show();
        await play(1);
        await settle();
        expect(counter.sessionSeconds()).toBe(5);
        await play(2); // the first of them credits the settled second too
        await settle();
        expect(counter.sessionSeconds()).toBe(8);
    });

    it('adds nothing for a huge clock jump (a laptop asleep)', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(3);
        jump += 10 * 60 * 60 * 1000;
        input();
        await settle();
        expect(counter.sessionSeconds()).toBe(3);
        await play(2); // the first of them credits the settled second too
        await settle();
        expect(counter.sessionSeconds()).toBe(6);
    });

    it('lets only one of two tabs sharing the lock count', async () => {
        const first = service();
        const second = service();
        first.start();
        second.start();
        input();
        await play(20);
        await settle(flushIntervalMs);
        expect(first.sessionSeconds()).toBe(20);
        expect(second.sessionSeconds()).toBe(0);
        expect(written()).toBe(20);
    });

    it('asks again once a holder would have let go, and the other tab takes over', async () => {
        const first = service();
        const second = service();
        first.start();
        input(); // the first tab takes the lock
        await play(2);
        second.start();
        // The first tab sees no input from here on: the player moved to the second window.
        listeners.splice(0, 1);
        await play(Math.ceil(idleMs / 1000) + 5);
        await settle();
        expect(first.sessionSeconds()).toBe(2);
        expect(second.sessionSeconds()).toBeGreaterThan(0);
    });

    it('counts without a lock where navigator.locks is missing', async () => {
        locks = undefined;
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(4);
        await settle();
        expect(counter.sessionSeconds()).toBe(4);
    });

    it('writes at the flush cadence, never per input', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(210, 1000);
        expect(mutate).toHaveBeenCalledTimes(3);
        await play(150, 100); // many inputs, fifteen seconds: no write of their own
        await settle();
        expect(mutate).toHaveBeenCalledTimes(3);
        expect(counter.sessionSeconds()).toBe(225);
        const device = localStorage.getItem(PLAYTIME_DEVICE_KEY)!;
        expect(device).toBeTruthy();
        expect(Object.keys(playtime().devices)).toEqual([device]);
    });

    it('writes at once when the tab is hidden and on pagehide', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(10);
        hide();
        await settle();
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(written()).toBe(10);
        show();
        input();
        await play(7);
        window.dispatchEvent(new Event('pagehide'));
        await settle();
        expect(mutate).toHaveBeenCalledTimes(2);
        expect(written()).toBe(17);
        expect(counter.totalSeconds()).toBe(17);
        hide(); // nothing unsaved: no empty write
        await settle();
        expect(mutate).toHaveBeenCalledTimes(2);
    });

    it('writes the counted seconds when a newer build asks for the save, and resolves once they are in it', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(8);
        expect(letGo.size).toBe(1);
        await Promise.all([...letGo].map(write => write()));
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(written()).toBe(8);
    });

    it('saveNow writes the counted seconds and says whether they are in the save (PMD-ONLINE-7)', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(9);
        await expect(counter.saveNow()).resolves.toBe(true);
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(written()).toBe(9);
        // Nothing unsaved: resolves with no write.
        await expect(counter.saveNow()).resolves.toBe(true);
        expect(mutate).toHaveBeenCalledTimes(1);

        mutate.mockRejectedValueOnce(new Error('save closed'));
        input();
        await play(3);
        await expect(counter.saveNow()).resolves.toBe(false);
        expect(reported).toHaveBeenCalledTimes(1);
    });

    it('keeps the device id it minted, across services', async () => {
        localStorage.setItem(PLAYTIME_DEVICE_KEY, 'kept-device');
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(3);
        hide();
        await settle();
        expect(playtime().devices).toEqual({ 'kept-device': 3 });
    });

    it('drops the unsaved seconds when the save is replaced before they are written', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(10);
        db.saveGeneration = 1; // a restore or a reset
        hide();
        await settle();
        expect(mutate).not.toHaveBeenCalled();
        show();
        input();
        await play(4);
        hide();
        await settle();
        expect(written()).toBe(4);
    });

    it('writes nothing when the save is replaced while the write waits its turn', async () => {
        db.withSaveMutation = (async (generation, active, write) => {
            db.saveGeneration++;
            const owned = () => generation === db.saveGeneration && active();
            return write(owned);
        }) as DatabaseService['withSaveMutation'];
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(5);
        hide();
        await settle();
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(records.playtime).toBeUndefined();
        expect(reported).not.toHaveBeenCalled();
    });

    it('reports a failed write and keeps its seconds for the next one', async () => {
        mutate.mockRejectedValueOnce(new Error('disk full'));
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        input();
        await play(6);
        hide();
        await settle();
        expect(reported).toHaveBeenCalledTimes(1);
        show();
        input();
        await play(2);
        hide();
        await settle();
        expect(written()).toBe(8);
    });

    it('starts once however often start() is called', async () => {
        const counter = TestBed.inject(PlaytimeService);
        counter.start();
        counter.start();
        expect(listeners).toHaveLength(1);
        input();
        await play(5);
        hide();
        await settle();
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(counter.sessionSeconds()).toBe(5);
    });

    describe('a page that goes away with seconds not saved', () => {
        interface Page {
            readonly counter: PlaytimeService;
            close(): void;
        }

        /** One page of the game: its own service, over the save and the localStorage every page shares. */
        async function open(): Promise<Page> {
            const injector = createEnvironmentInjector([PlaytimeService], TestBed.inject(EnvironmentInjector));
            const counter = injector.get(PlaytimeService);
            counter.start();
            await settle(0);
            return { counter, close: () => injector.destroy() };
        }
        /** Holds every save write asked for during `during`. Returns what lets those writes go. */
        async function holdWrites(during: () => unknown): Promise<() => void> {
            let release!: () => void;
            gate = new Promise<void>(resolve => (release = resolve));
            await during();
            gate = Promise.resolve();
            return release;
        }
        /** The page goes away, and the writes it asks for wait. */
        function putAway(): Promise<() => void> {
            return holdWrites(() => window.dispatchEvent(new Event('pagehide')));
        }
        /** The player closes the page: what it asked the database for on the way out never happens. */
        async function closeFor(page: Page): Promise<void> {
            await putAway();
            page.close();
        }
        async function playFor(seconds: number): Promise<void> {
            input();
            await settle(0);
            await play(seconds);
        }
        function notes(): string[] {
            return Object.keys(localStorage).filter(key => key.startsWith(UNSAVED_PLAYTIME_KEY));
        }
        function useSlot(slot: 1 | 2): void {
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, 2] }));
        }

        it('closed: the seconds are in localStorage at once, and in the save once at the next boot', async () => {
            const page = await open();
            await playFor(10);
            await closeFor(page);
            expect(written()).toBe(0);
            expect(notes()).toHaveLength(1);

            const next = await open();
            expect(written()).toBe(10);
            expect(next.counter.totalSeconds()).toBe(10);
            expect(notes()).toEqual([]);
            next.close();

            await open();
            expect(written()).toBe(10);
        });

        it('closed with a write in flight: counted once, whether or not that write landed', async () => {
            for (const lands of [false, true]) {
                const before = written();
                const page = await open();
                await playFor(10);
                let release!: () => void;
                mutate.mockImplementationOnce(async change => {
                    const { patch } = change(records);
                    if (lands) records = { ...records, ...patch };
                    return new Promise(resolve => (release = () => resolve(null)));
                });
                hide(); // the browser hides a page it closes, then puts it away
                await settle(0);
                await closeFor(page);
                expect(release, 'the write began').toBeDefined();
                expect(written()).toBe(before + (lands ? 10 : 0));
                show();

                (await open()).close();
                expect(written(), `lands: ${lands}`).toBe(before + 10);
                expect(notes()).toEqual([]);
            }
        });

        it('kept and returned to: the seconds are saved once, and counting goes on', async () => {
            const page = await open();
            await playFor(10);
            const release = await putAway();
            await settle();
            expect(written()).toBe(0);
            expect(notes()).toHaveLength(1);

            release();
            await settle();
            expect(written()).toBe(10);
            expect(page.counter.totalSeconds()).toBe(10);
            expect(notes()).toEqual([]);

            await playFor(5);
            hide();
            await settle();
            expect(written()).toBe(15);
        });

        it('kept, and another page saved them first: the page that returns adds nothing', async () => {
            await open();
            await playFor(10);
            const release = await putAway();
            const other = await open();
            expect(written()).toBe(10);
            other.close();
            release();
            await settle();
            expect(written()).toBe(10);
        });

        it('a write that fails on the way out leaves the seconds to the note', async () => {
            const page = await open();
            await playFor(10);
            mutate.mockRejectedValueOnce(new Error('the page is going away'));
            window.dispatchEvent(new Event('pagehide'));
            await settle();
            expect(reported).toHaveBeenCalledTimes(1);
            expect(notes()).toHaveLength(1);

            // The page lives after all: its next stretch puts them in first.
            await playFor(5);
            hide();
            await settle();
            expect(written()).toBe(15);
            expect(page.counter.totalSeconds()).toBe(15);
            expect(notes()).toEqual([]);
        });

        it('two tabs booting together add them once', async () => {
            const page = await open();
            await playFor(10);
            await closeFor(page);

            const release = await holdWrites(() => Promise.all([open(), open()]));
            expect(written()).toBe(0);
            release();
            await settle();
            expect(mutate, 'both tabs settled the note').toHaveBeenCalledTimes(2);
            expect(written()).toBe(10);
            expect(notes()).toEqual([]);
        });

        it('one of two tabs closes: the other takes its seconds in before it counts its own', async () => {
            const closing = await open();
            await playFor(10);
            const staying = await open();
            // Only the counting tab has seconds; the other one's `pagehide` has nothing to keep.
            await closeFor(closing);
            expect(notes()).toHaveLength(1);

            await playFor(20);
            hide();
            await settle();
            expect(written()).toBe(30);
            expect(staying.counter.sessionSeconds()).toBe(20);
            expect(notes()).toEqual([]);
        });

        it('another save slot: they wait for the slot they were played in', async () => {
            const page = await open();
            await playFor(10);
            // Another tab moved the pointer: this page still plays slot 1.
            useSlot(2);
            await closeFor(page);

            const slot1 = records;
            records = { id: 'main', updatedAt: '' } as PmdTownRecords;
            (await open()).close();
            expect(written(), 'slot 2 gets nothing').toBe(0);
            expect(notes()).toHaveLength(1);

            useSlot(1);
            records = slot1;
            await open();
            expect(written()).toBe(10);
            expect(notes()).toEqual([]);
        });

        it('another account’s save: they wait for the save they were played on', async () => {
            writeSaveOwner(7);
            const page = await open();
            await playFor(10);
            await closeFor(page);

            for (const other of [() => writeSaveOwner(8), clearSaveOwner]) {
                other();
                (await open()).close();
                expect(written()).toBe(0);
                expect(notes()).toHaveLength(1);
            }

            writeSaveOwner(7);
            await open();
            expect(written()).toBe(10);
        });

        it('leaves them alone while a restore is half way', async () => {
            const page = await open();
            await playFor(10);
            await closeFor(page);
            writeRestorePending(7, null);
            await open();
            expect(written()).toBe(0);
            expect(notes()).toHaveLength(1);
        });

        it('a replaced save never gets them', async () => {
            const page = await open();
            await playFor(10);
            await closeFor(page);
            // The next boot asks for them, and the save is reset before its turn comes.
            const release = await holdWrites(open);
            db.saveGeneration++;
            for (const listener of replaceListeners) listener();
            expect(notes()).toEqual([]);
            release();
            await settle();
            (await open()).close();
            expect(written()).toBe(0);
        });

        it('keeps nothing when nothing is unsaved, and still writes when localStorage refuses', async () => {
            await open();
            window.dispatchEvent(new Event('pagehide'));
            expect(notes()).toEqual([]);

            await playFor(10);
            const refused = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new DOMException('full', 'QuotaExceededError');
            });
            window.dispatchEvent(new Event('pagehide'));
            refused.mockRestore();
            await settle();
            expect(notes()).toEqual([]);
            expect(written()).toBe(10);
        });
    });
});
