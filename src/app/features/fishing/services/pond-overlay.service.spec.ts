import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { AmbienceService } from '../../../core/services/ambience/ambience.service';
import { PondOverlayService } from './pond-overlay.service';

describe('PondOverlayService', () => {
    function service(): PondOverlayService {
        TestBed.configureTestingModule({});
        return TestBed.inject(PondOverlayService);
    }

    it('open() resolves only once the pond has been closed', async () => {
        const pond = service();
        let closed = false;
        const opened = pond.open().then(() => (closed = true));
        expect(pond.isOpen()).toBe(true);
        await Promise.resolve();
        expect(closed).toBe(false);
        await pond.close();
        await opened;
        expect(closed).toBe(true);
        expect(pond.isOpen()).toBe(false);
    });

    it('close() waits for a mounted overlay to go — its lake wakes Phaser on the way out', async () => {
        const pond = service();
        const opened = pond.open();
        const detach = pond.attach();
        let closeSettled = false;
        let openSettled = false;
        void opened.then(() => (openSettled = true));
        const closing = pond.close().then(() => (closeSettled = true));
        await Promise.resolve();
        await Promise.resolve();
        expect(pond.isOpen()).toBe(false);
        expect(closeSettled).toBe(false);
        expect(openSettled).toBe(false);
        detach();
        await closing;
        await opened;
        expect(openSettled).toBe(true);
    });

    it('closing a pond that is not up resolves at once', async () => {
        const pond = service();
        await expect(pond.close()).resolves.toBeUndefined();
    });

    it('the lake bed is claimed while the pond is up, and let go when it closes (R21 point 33)', async () => {
        const pond = service();
        const ambience = TestBed.inject(AmbienceService);
        const opened = pond.open();
        expect(ambience.isClaimed('pond-lake')).toBe(true);
        await pond.close();
        await opened;
        expect(ambience.isClaimed('pond-lake')).toBe(false);
    });
});
