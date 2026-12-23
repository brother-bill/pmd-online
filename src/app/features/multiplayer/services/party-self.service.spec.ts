import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { OWN_PEER_ID, PartySelfService, providePartySelf } from './party-self.service';

/**
 * The page's own peer id (`PartySessionService.selfId`): known before the app
 * starts, the same until it reloads, and never a reason not to boot.
 */
describe('PartySelfService', () => {
    const REAL = 'Ab0123456789Cd012345';

    function boot(read: () => Promise<string>) {
        TestBed.configureTestingModule({ providers: [{ provide: OWN_PEER_ID, useValue: read }, providePartySelf()] });
        return { self: TestBed.inject(PartySelfService), started: TestBed.inject(ApplicationInitStatus).donePromise };
    }

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it("is Trystero's id by the time the app starts, asked for once", async () => {
        const read = vi.fn(async () => REAL);
        const { self, started } = boot(read);
        await started;
        expect(self.id()).toBe(REAL);
        await self.resolve();
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('keeps one id of the same shape on a page that can have no key', async () => {
        const { self, started } = boot(() => Promise.reject(new Error('no WebCrypto')));
        const before = self.id();
        expect(before).toMatch(/^[0-9A-Za-z]{20}$/);
        await started;
        expect(self.id()).toBe(before);
        await expect(self.settled()).resolves.toBeUndefined();
    });

    it('starts the app without an answer after its bound, and a join still waits for it', async () => {
        vi.useFakeTimers();
        let answer!: (id: string) => void;
        const { self, started } = boot(() => new Promise(resolve => { answer = resolve; }));
        const booted = vi.fn();
        void started.then(booted);
        await vi.advanceTimersByTimeAsync(BALANCE.partySelfIdWaitMs - 1);
        expect(booted).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(booted).toHaveBeenCalled();
        const joined = vi.fn();
        void self.settled().then(joined);
        await vi.advanceTimersByTimeAsync(0);
        expect(joined).not.toHaveBeenCalled();
        answer(REAL);
        await vi.advanceTimersByTimeAsync(0);
        expect(joined).toHaveBeenCalled();
        expect(self.id()).toBe(REAL);
    });
});
