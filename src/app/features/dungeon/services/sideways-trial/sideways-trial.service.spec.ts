import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { SidewaysTrialService, sidewaysTrialAsked } from './sideways-trial.service';

describe('sidewaysTrialAsked', () => {
    it('reads the one layout and nothing else', () => {
        expect(sidewaysTrialAsked('?dev&sideways-moves=b')).toBe(true);
        for (const search of ['', '?dev', '?sideways-moves', '?sideways-moves=a', '?sideways-moves=B']) {
            expect(sidewaysTrialAsked(search), search).toBe(false);
        }
    });
});

describe('SidewaysTrialService', () => {
    const before = window.location.href;
    afterEach(() => window.history.replaceState(null, '', before));

    function on(at: { search?: string; allowed?: boolean; onSide?: boolean; deck?: boolean }) {
        window.history.replaceState(null, '', `/${at.search ?? '?dev&sideways-moves=b'}`);
        TestBed.configureTestingModule({
            providers: [
                { provide: DEV_TOOLS, useValue: { canUseDevTools: () => at.allowed ?? true } },
                { provide: PictureLogService, useValue: { onSide: signal(at.onSide ?? true) } },
                { provide: TouchDeckService, useValue: { corners: signal(at.deck ?? true) } },
            ],
        });
        return TestBed.inject(SidewaysTrialService).on();
    }

    it('is on, on a floor of a phone on its side with the touch buttons up', () => {
        expect(on({})).toBe(true);
    });

    it.each([
        ['a player: the Dev tools are shut', { allowed: false }],
        ['no query', { search: '?dev' }],
        ['a phone held upright, a computer, or off a floor', { onSide: false }],
        ['the touch buttons are hidden', { deck: false }],
    ])('is what ships: %s', (_, at) => {
        expect(on(at)).toBe(false);
    });
});
