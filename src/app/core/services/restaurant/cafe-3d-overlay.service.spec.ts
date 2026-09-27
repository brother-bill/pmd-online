import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PondOverlayService } from '../fishing/pond-overlay.service';
import { Cafe3dOverlayService } from './cafe-3d-overlay.service';

/**
 * The café's full-view host is the pond's (`FullViewHost`) — these pin that
 * it is its OWN instance of it, and the one ordering the Guild Grounds and
 * the e2e reset lean on: `open()` resolves only after the view has gone.
 */
describe('Cafe3dOverlayService', () => {
    function services() {
        TestBed.configureTestingModule({});
        return { cafe: TestBed.inject(Cafe3dOverlayService), pond: TestBed.inject(PondOverlayService) };
    }

    it('is a separate surface from the pond', async () => {
        const { cafe, pond } = services();
        const opened = cafe.open();
        expect(cafe.isOpen()).toBe(true);
        expect(pond.isOpen()).toBe(false);
        await cafe.close();
        await opened;
        expect(cafe.isOpen()).toBe(false);
    });

    it('open() resolves after the mounted view has gone — it has woken Phaser by then', async () => {
        const { cafe } = services();
        const opened = cafe.open();
        const detach = cafe.attach();
        let resolved = false;
        void opened.then(() => (resolved = true));
        const closing = cafe.close();
        await Promise.resolve();
        await Promise.resolve();
        expect(resolved).toBe(false);
        detach();
        await closing;
        await opened;
        expect(resolved).toBe(true);
    });
});
