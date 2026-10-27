import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHopPrompt } from '../../../../core/services/colosseum/colosseum-hud.store';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { ColosseumHopPanelComponent } from './colosseum-hop-panel.component';

/**
 * The hop-in's prompt names the input the player last used (owner
 * 2026-10-26): the real keys on a keyboard, the real buttons on a pad, what
 * to tap on a touch screen. Read in English, as the player sees it.
 */

type Device = 'keyboard' | 'gamepad' | 'touch';

const PILOT = { id: 'r0', species: 'Blastoise', label: 'Blastoise', hp: 60, maxHp: 67 };
const CLAIM: ColosseumHopPrompt = { phase: 'claim', turn: 2, left: 2, fighters: [PILOT] };
const ORDER: ColosseumHopPrompt = {
    phase: 'order',
    turn: 2,
    pilot: PILOT,
    moves: [{ move: 'Withdraw', usable: true, pp: 1, self: true, targets: [] }],
};

function render(device: Device, prompt: ColosseumHopPrompt): string {
    const current = signal<Device>(device);
    TestBed.configureTestingModule({
        imports: [ColosseumHopPanelComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: current.asReadonly() } },
        ],
    });
    TestBed.inject(ColosseumHudStore).setHop(prompt);
    const fixture = TestBed.createComponent(ColosseumHopPanelComponent);
    fixture.detectChanges();
    const keys = (fixture.nativeElement as HTMLElement).querySelector('[data-testid=colosseum-hop-keys]');
    return keys?.textContent?.trim() ?? '';
}

describe('ColosseumHopPanelComponent — the prompt names the input in use', () => {
    afterEach(() => TestBed.inject(ColosseumHudStore).setHop(null));

    it('a pad: the D-pad and the A and B buttons, on both steps', () => {
        for (const prompt of [CLAIM, ORDER]) {
            const line = render('gamepad', prompt);
            expect(line).toContain('D-pad');
            expect(line).toMatch(/A button/);
            expect(line).toMatch(/B button/);
            expect(line).not.toMatch(/Enter|Esc|Arrow/);
            TestBed.resetTestingModule();
        }
    });

    it('a keyboard: the arrow keys, Enter and Escape, and what back does on each step', () => {
        const claim = render('keyboard', CLAIM);
        expect(claim).toMatch(/Arrow keys/);
        expect(claim).toMatch(/Enter/);
        expect(claim).toMatch(/keep watching/);
        expect(claim).not.toMatch(/button/);
        TestBed.resetTestingModule();
        expect(render('keyboard', ORDER)).toMatch(/let the AI decide/);
    });

    it('touch: what to tap, no keys', () => {
        expect(render('touch', ORDER)).toBe('Tap a move, then a target.');
        TestBed.resetTestingModule();
        expect(render('touch', CLAIM)).toMatch(/^Tap a fighter/);
    });
});
