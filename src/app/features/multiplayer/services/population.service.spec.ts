import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerEachPmdApi } from '../../../../testing/multiplayer-api-testing';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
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
    /** What api-time answers the next read with. */
    let answer: PmdApiAnswer | 'offline';
    let reads: number;
    let http: HttpTestingController;

    /**
     * Answer every read that is out, then let `ms` pass on the clock and
     * answer what that sent too: api-time answering at once, as it does for
     * the poll. Any request but `GET /api/pmd/population` fails `verify`.
     */
    async function elapse(ms: number): Promise<void> {
        for (const step of [0, ms]) {
            await vi.advanceTimersByTimeAsync(step);
            reads += answerEachPmdApi(http, 'GET', '/api/pmd/population', answer).length;
            await vi.advanceTimersByTimeAsync(0);
        }
    }

    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
        reads = 0;
        answer = { body: WIRE };
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
        vi.useRealTimers();
        // Back to jsdom's own getter: specs share this document.
        delete (document as { visibilityState?: unknown }).visibilityState;
    });

    it('reads nothing until something watches, then at once and every minute', async () => {
        const service = TestBed.inject(PopulationService);
        await elapse(5 * populationPollMs);
        expect(reads).toBe(0);

        const stop = service.watch();
        await elapse(0);
        expect(reads).toBe(1);
        expect(service.population()).toEqual({ rescueTeams: 1234, online: 37 });
        await elapse(populationPollMs);
        expect(reads).toBe(2);

        stop();
        await elapse(5 * populationPollMs);
        expect(reads).toBe(2);
    });

    it('shares one poll between watchers and stops with the last', async () => {
        const service = TestBed.inject(PopulationService);
        const a = service.watch();
        const b = service.watch();
        await elapse(populationPollMs);
        expect(reads).toBe(2);
        a();
        a();
        await elapse(populationPollMs);
        expect(reads).toBe(3);
        b();
        await elapse(populationPollMs);
        expect(reads).toBe(3);
    });

    it('stops while the tab is hidden and reads again the moment it is shown', async () => {
        const service = TestBed.inject(PopulationService);
        service.watch();
        await elapse(0);
        setVisibility('hidden');
        await elapse(10 * populationPollMs);
        expect(reads).toBe(1);
        setVisibility('visible');
        await elapse(0);
        expect(reads).toBe(2);
    });

    it('keeps the last good count through a failure or a malformed body', async () => {
        const service = TestBed.inject(PopulationService);
        service.watch();
        await elapse(0);
        answer = { status: 503, body: {} };
        await elapse(populationPollMs);
        answer = { body: { totalTrainers: 'many' } };
        await elapse(populationPollMs);
        answer = 'offline';
        await elapse(populationPollMs);
        expect(reads).toBe(4);
        expect(service.population()).toEqual({ rescueTeams: 1234, online: 37 });
    });

    it('a second watcher reads at once while there is no count yet, and only then', async () => {
        answer = { status: 404, body: '' };
        const service = TestBed.inject(PopulationService);
        service.watch();
        await elapse(0);
        answer = { body: WIRE };
        service.watch();
        await elapse(0);
        expect(reads).toBe(2);
        expect(service.population()).not.toBeNull();
        service.watch();
        await elapse(0);
        expect(reads).toBe(2);
    });

    it('is null before any count has come back', async () => {
        answer = { status: 404, body: '' };
        const service = TestBed.inject(PopulationService);
        service.watch();
        await elapse(0);
        expect(service.population()).toBeNull();
    });
});
