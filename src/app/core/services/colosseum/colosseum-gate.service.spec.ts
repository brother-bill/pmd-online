import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { ColosseumGateService } from './colosseum-gate.service';

describe('ColosseumGateService: the arena ships dark until the owner signs off', () => {
    let devSettings = false;

    beforeEach(() => {
        devSettings = false;
        TestBed.configureTestingModule({
            providers: [{ provide: DebugToolsService, useValue: { canUseDevSettings: () => devSettings } }],
        });
    });

    it('is shut to players while the launch switch is off', () => {
        expect(BALANCE.colosseum.playerOpen).toBe(false);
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
