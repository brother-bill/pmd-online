import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { SidewaysTrialService, sidewaysTrialAsked } from './sideways-trial.service';

describe('sidewaysTrialAsked', () => {
    it('reads the three layouts and nothing else', () => {
        expect(['a', 'b', 'c'].map(id => sidewaysTrialAsked(`?dev&sideways-moves=${id}`))).toEqual(['a', 'b', 'c']);
        for (const search of ['', '?dev', '?sideways-moves', '?sideways-moves=d', '?sideways-moves=A']) {
            expect(sidewaysTrialAsked(search), search).toBeNull();
        }
    });
});

describe('SidewaysTrialService', () => {
    const before = window.location.href;
    afterEach(() => window.history.replaceState(null, '', before));

    function layout(at: { search?: string; allowed?: boolean; onSide?: boolean; deck?: boolean }) {
        window.history.replaceState(null, '', `/${at.search ?? '?dev&sideways-moves=b'}`);
        TestBed.configureTestingModule({
            providers: [
                { provide: DEV_TOOLS, useValue: { canUseDevTools: () => at.allowed ?? true } },
                { provide: PictureLogService, useValue: { onSide: signal(at.onSide ?? true) } },
                { provide: TouchDeckService, useValue: { corners: signal(at.deck ?? true) } },
            ],
        });
        return TestBed.inject(SidewaysTrialService).layout();
    }

    it('is the layout asked for, on a floor of a phone on its side with the touch buttons up', () => {
        expect(layout({})).toBe('b');
    });

    it.each([
        ['a player: the Dev tools are shut', { allowed: false }],
        ['no query', { search: '?dev' }],
        ['a phone held upright, a computer, or off a floor', { onSide: false }],
        ['the touch buttons are hidden', { deck: false }],
    ])('is what ships: %s', (_, at) => {
        expect(layout(at)).toBeNull();
    });
});
