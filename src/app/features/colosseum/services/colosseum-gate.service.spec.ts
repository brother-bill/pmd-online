import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { DebugToolsService } from '../../../core/services/debug-tools/debug-tools.service';
import { ColosseumGateService } from './colosseum-gate.service';

describe('ColosseumGateService: the launch switch', () => {
    const switchable = BALANCE.colosseum as unknown as { playerOpen: boolean };
    const shipped = switchable.playerOpen;
    let devSettings = false;

    beforeEach(() => {
        devSettings = false;
        TestBed.configureTestingModule({
            providers: [{ provide: DebugToolsService, useValue: { canUseDevTools: () => devSettings } }],
        });
    });

    afterEach(() => {
        switchable.playerOpen = shipped;
    });

    it('ships open to players (owner, 2026-11-04)', () => {
        expect(BALANCE.colosseum.playerOpen).toBe(true);
        expect(TestBed.inject(ColosseumGateService).open()).toBe(true);
    });

    describe('with the switch turned off', () => {
        beforeEach(() => {
            switchable.playerOpen = false;
        });

        it('is shut to players', () => {
            expect(TestBed.inject(ColosseumGateService).open()).toBe(false);
        });

        it('opens for an admin under ?dev', () => {
            devSettings = true;
            expect(TestBed.inject(ColosseumGateService).open()).toBe(true);
        });

        it('opens and closes for a test', () => {
            const gate = TestBed.inject(ColosseumGateService);
            gate.useTestGate(true);
            expect(gate.open()).toBe(true);
            gate.useTestGate(false);
            expect(gate.open()).toBe(false);
        });
    });
});
