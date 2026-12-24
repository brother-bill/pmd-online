import { TestBed } from '@angular/core/testing';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { KitchenSetup } from '../lib/kitchen/kitchen-machine';
import { RestaurantSessionService } from './restaurant-session.service';

/**
 * `devTouched` (doc 45 §20.2): what the Weekly Shift asks before it keeps a
 * best. Dev tools' two service buttons are host inputs, and pass `host`
 * here; the crew bot presses intents like a player, so it says so itself.
 */
describe('RestaurantSessionService.devTouched', () => {
    const SETUP: KitchenSetup = { seed: 1, blueprintId: 'diner', menu: ['apple_slices'], chefs: [{ peer: 'me', species: 'Pikachu' }] };

    function started(): RestaurantSessionService {
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useValue: { selfId: 'me', isActive: () => false } }],
        });
        const service = TestBed.inject(RestaurantSessionService);
        service.start(SETUP, { solo: true });
        return service;
    }

    afterEach(() => {
        TestBed.inject(RestaurantSessionService).stop();
        TestBed.resetTestingModule();
    });

    it('is false for a player’s own shift, host inputs and presses included', () => {
        const service = started();
        service.interact(0);
        expect(service.host({ kind: 'next' })).toBe(true);
        expect(service.devTouched).toBe(false);
    });

    it.each([{ kind: 'devSpawn' as const, order: ['apple_slices'] }, { kind: 'devClose' as const }])('is true once $kind is sent, until the next session', input => {
        const service = started();
        expect(service.host(input)).toBe(true);
        expect(service.devTouched).toBe(true);
        service.start(SETUP, { solo: true });
        expect(service.devTouched).toBe(false);
    });

    it('is true once the crew bot is attached, and stays so when it is taken off', () => {
        const service = started();
        service.noteAutopilot();
        expect(service.devTouched).toBe(true);
    });

    it('is not set by a button pressed with no session to take it', () => {
        const service = started();
        service.stop();
        expect(service.host({ kind: 'devClose' })).toBe(false);
        expect(service.devTouched).toBe(false);
    });
});
