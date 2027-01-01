import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { holdPadButton } from '../../../../testing/hold-pad-button';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { Colosseum3dViewService } from '../services/colosseum-3d-view.service';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumViewToggleComponent } from './colosseum-view-toggle.component';

describe('ColosseumViewToggleComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('a held pad button or key changes the view once', () => {
        const toggle = vi.fn();
        TestBed.configureTestingModule({
            imports: [ColosseumViewToggleComponent],
            providers: [
                { provide: TranslationService, useValue: enTranslation() },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: Colosseum3dViewService, useValue: { capable: signal(true), showing: signal('2d'), toggle } },
            ],
        });
        TestBed.inject(ColosseumHudStore).bind({} as ColosseumHudActions);
        TestBed.createComponent(ColosseumViewToggleComponent).detectChanges();
        const bindings = TestBed.inject(InputBindingsService);

        holdPadButton(TestBed.inject(LibGamepadService), bindings.buttonsFor(INPUT_ACTIONS.COLOSSEUM_VIEW_3D)[0]!);
        expect(toggle).toHaveBeenCalledTimes(1);

        const key = bindings.keysFor(INPUT_ACTIONS.COLOSSEUM_VIEW_3D)[0]!;
        for (const repeat of [false, true, true]) document.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, cancelable: true }));
        expect(toggle).toHaveBeenCalledTimes(2);
    });
});
