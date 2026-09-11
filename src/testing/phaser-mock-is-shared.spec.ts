import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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

    function specFiles(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return specFiles(full);
            return entry.isFile() && entry.name.endsWith('.spec.ts') ? [full] : [];
        });
    }

    /** Files that really mock phaser — this one only quotes the call. */
    function mockingSpecs(): string[] {
        return specFiles(SRC).filter(
            file =>
                file !== import.meta.filename && readFileSync(file, 'utf8').includes(MOCK_CALL),
        );
    }

    it('is the only place a phaser stub is defined', () => {
        const offenders = mockingSpecs().filter(
            file => !readFileSync(file, 'utf8').includes('phaserModuleMock('),
        );

        expect(
            offenders.map(f => f.replace(`${SRC}/`, '')),
            'mock phaser via phaserModuleMock() from src/testing/phaser.mock.ts — ' +
                'a hand-rolled stub emitter silently disables every assertion that ' +
                'depends on the EventBus delivering',
        ).toEqual([]);
    });

    it('every spec that mocks phaser gets an emitter that really delivers', () => {
        // Sanity: the guard above is only meaningful while such files exist.
        expect(mockingSpecs().length).toBeGreaterThan(0);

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
