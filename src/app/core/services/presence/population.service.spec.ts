import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { PopulationService } from './population.service';

const { populationPollMs } = BALANCE.presence;

/** api-time's body (`PopulationResponseSchema`). */
const WIRE = { online: 37, inTown: 12, totalPlayers: 900, totalTrainers: 1234, at: '2026-11-02T12:00:00.000Z' };

function setVisibility(state: 'visible' | 'hidden'): void {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
}

describe('PopulationService (#3524)', () => {
    let answer: () => Response | Promise<Response>;
    let reads: number;

    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
        reads = 0;
        answer = () => Response.json(WIRE);
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                expect(url).toBe('/api/pmd/population');
                reads += 1;
                return answer();
            }),
        );
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
        // Back to jsdom's own getter: specs share this document.
        delete (document as { visibilityState?: unknown }).visibilityState;
    });

    it('reads nothing until something watches, then at once and every minute', async () => {
        const service = TestBed.inject(PopulationService);
        await vi.advanceTimersByTimeAsync(5 * populationPollMs);
        expect(reads).toBe(0);

        const stop = service.watch();
        await vi.advanceTimersByTimeAsync(0);
        expect(reads).toBe(1);
        expect(service.population()).toEqual({ trainers: 1234, online: 37, inTown: 12 });
        await vi.advanceTimersByTimeAsync(populationPollMs);
        expect(reads).toBe(2);

        stop();
        await vi.advanceTimersByTimeAsync(5 * populationPollMs);
        expect(reads).toBe(2);
    });

    it('shares one poll between watchers and stops with the last', async () => {
        const service = TestBed.inject(PopulationService);
        const a = service.watch();
        const b = service.watch();
        await vi.advanceTimersByTimeAsync(populationPollMs);
        expect(reads).toBe(2);
        a();
        a();
        await vi.advanceTimersByTimeAsync(populationPollMs);
        expect(reads).toBe(3);
        b();
        await vi.advanceTimersByTimeAsync(populationPollMs);
        expect(reads).toBe(3);
    });

    it('stops while the tab is hidden and reads again the moment it is shown', async () => {
        const service = TestBed.inject(PopulationService);
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(10 * populationPollMs);
        expect(reads).toBe(1);
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(reads).toBe(2);
    });

    it('keeps the last good count through a failure or a malformed body', async () => {
        const service = TestBed.inject(PopulationService);
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        answer = () => new Response('{}', { status: 503 });
        await vi.advanceTimersByTimeAsync(populationPollMs);
        answer = () => Response.json({ totalTrainers: 'many' });
        await vi.advanceTimersByTimeAsync(populationPollMs);
        answer = () => {
            throw new TypeError('Failed to fetch');
        };
        await vi.advanceTimersByTimeAsync(populationPollMs);
        expect(reads).toBe(4);
        expect(service.population()).toEqual({ trainers: 1234, online: 37, inTown: 12 });
    });

    it('a second watcher reads at once while there is no count yet, and only then', async () => {
        answer = () => new Response('', { status: 404 });
        const service = TestBed.inject(PopulationService);
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        answer = () => Response.json(WIRE);
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        expect(reads).toBe(2);
        expect(service.population()).not.toBeNull();
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        expect(reads).toBe(2);
    });

    it('is null before any count has come back', async () => {
        answer = () => new Response('', { status: 404 });
        const service = TestBed.inject(PopulationService);
        service.watch();
        await vi.advanceTimersByTimeAsync(0);
        expect(service.population()).toBeNull();
    });
});
