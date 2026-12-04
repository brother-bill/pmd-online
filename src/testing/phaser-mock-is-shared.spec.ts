import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSourceFiles } from './app-sources';
import { TestEventEmitter, phaserModuleMock } from './phaser.mock';

/**
 * The guard for ticket #158.
 *
 * Eighteen spec files each mocked `phaser` with a hand-rolled INERT emitter:
 * `on` stored nothing, `emit` called nobody. `vi.mock` is file-scoped (each
 * spec file gets its own module graph, so its own `EventBus`), which makes
 * that a permanent property of those files rather than a race — every one of
 * them ran against a bus that could not deliver. No assertion that existed at
 * the time depended on delivery, so nothing was silently passing; but any
 * "this listener ran" or "this forged event was ignored" check added later
 * would have passed while proving nothing.
 *
 * The fix is one shared factory. This spec is what keeps it one: a copy
 * re-inlined into a spec file fails the build here rather than a year later.
 */
describe('phaser mock — shared, and not inert', () => {
    const SRC = join(import.meta.dirname, '..');
    // Split so this file does not match its own search.
    const MOCK_CALL = `vi.mock(${"'"}phaser${"'"}`;

    /**
     * The walk is the shared index's; the read stays this spec's own, as
     * bytes (below): the index caches text, and spec text is what this
     * spec keeps off the heap.
     */
    function specFiles(dir: string): readonly string[] {
        return appSourceFiles(dir, { extensions: ['.spec.ts'], specs: true });
    }

    /**
     * Files that really mock phaser (this one only quotes the call), each
     * with its source. ONE walk for both tests, read as bytes and searched
     * as bytes, so no source text lands on the JS heap. The two tests used
     * to walk the tree each and decode it as strings, ~56 MB of heap
     * strings in all (909 of the 1368 spec files carry an em dash or another
     * non-Latin-1 character, which makes the string two-byte). Under
     * `isolate: false` one worker keeps every module it loaded, and a single
     * worker past 2 GB spent 1.2-1.7 s per mark-compact (measured
     * 2026-11-09), so a test that allocates that much pays for whole-heap
     * GCs: bump gate run 42545035233 timed the second test at 5598 ms,
     * ~50 ms on an idle box.
     */
    let mocking: { file: string; source: Buffer }[] = [];
    beforeAll(() => {
        mocking = specFiles(SRC)
            .filter(file => file !== import.meta.filename)
            .map(file => ({ file, source: readFileSync(file) }))
            .filter(({ source }) => source.includes(MOCK_CALL));
    });

    it('is the only place a phaser stub is defined', () => {
        const offenders = mocking
            .filter(({ source }) => !source.includes('phaserModuleMock('))
            .map(({ file }) => file);

        expect(
            offenders.map(f => f.replace(`${SRC}/`, '')),
            'mock phaser via phaserModuleMock() from src/testing/phaser.mock.ts — ' +
                'a hand-rolled stub emitter silently disables every assertion that ' +
                'depends on the EventBus delivering',
        ).toEqual([]);
    });

    it('every spec that mocks phaser gets an emitter that really delivers', () => {
        // Sanity: the guard above is only meaningful while such files exist.
        expect(mocking.length).toBeGreaterThan(0);

        const { Events } = phaserModuleMock() as { Events: { EventEmitter: unknown } };
        expect(Events.EventEmitter).toBe(TestEventEmitter);
    });
});

describe('TestEventEmitter has real emitter semantics', () => {
    it('delivers to every listener, in order, with the payload', () => {
        const bus = new TestEventEmitter();
        const seen: string[] = [];
        bus.on('tick', arg => seen.push(`a:${String(arg)}`));
        bus.on('tick', arg => seen.push(`b:${String(arg)}`));

        expect(bus.emit('tick', 1)).toBe(true);
        expect(seen).toEqual(['a:1', 'b:1']);
    });

    it('reports false for an event nobody listens to', () => {
        expect(new TestEventEmitter().emit('tick')).toBe(false);
    });

    it('off removes one listener; removeAllListeners removes the rest', () => {
        const bus = new TestEventEmitter();
        const kept: unknown[] = [];
        const dropped = () => kept.push('dropped');
        bus.on('tick', dropped);
        bus.on('tick', () => kept.push('kept'));

        bus.off('tick', dropped);
        bus.emit('tick');
        expect(kept).toEqual(['kept']);

        bus.removeAllListeners();
        bus.emit('tick');
        expect(kept).toEqual(['kept']);
        expect(bus.listenerCount('tick')).toBe(0);
    });

    it('once fires exactly once', () => {
        const bus = new TestEventEmitter();
        let count = 0;
        bus.once('tick', () => count++);

        bus.emit('tick');
        bus.emit('tick');
        expect(count).toBe(1);
    });

    it('survives a listener that unsubscribes mid-emit', () => {
        const bus = new TestEventEmitter();
        const seen: string[] = [];
        const second = () => seen.push('second');
        const first = () => {
            seen.push('first');
            bus.off('tick', second);
        };
        bus.on('tick', first);
        bus.on('tick', second);

        // Snapshot semantics: this emit was already in flight, so `second`
        // still runs; the NEXT one is where the removal shows.
        bus.emit('tick');
        bus.emit('tick');
        expect(seen).toEqual(['first', 'second', 'first']);
    });
});
