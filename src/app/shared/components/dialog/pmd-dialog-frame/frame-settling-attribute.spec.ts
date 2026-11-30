import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { UI_TEXT } from '../../../../core/services/i18n/ui-text';
import { enInstant } from '../../../../../testing/en-pack';
import { PmdDialogFrameMotion } from './frame-height-smoother';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * The frame says on its host when its height is still settling
 * (`data-settling`): a boss scene reads it before a vote's reply, so the
 * camera frames the box the question is GOING to have and the reply is
 * never said under a re-frame (`storyBoxAtRest`, scene-covers.ts).
 * jsdom has no layout, so the smoother never runs here; the flag is set
 * by hand, as the smoother sets it.
 */

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `<app-pmd-dialog-frame title="Mew"><p>Which woods?</p></app-pmd-dialog-frame>`,
})
class FramedComponent {}

describe('dialog frame: data-settling', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is on the host exactly while the frame motion says the height is settling', () => {
        TestBed.configureTestingModule({
            imports: [FramedComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: UI_TEXT, useValue: enInstant },
            ],
        });
        const fixture = TestBed.createComponent(FramedComponent);
        fixture.detectChanges();
        const frame: HTMLElement = fixture.nativeElement.querySelector('app-pmd-dialog-frame');
        const motion = fixture.debugElement.children[0].injector.get(PmdDialogFrameMotion);
        expect(frame.hasAttribute('data-settling')).toBe(false);

        motion.settling.set(true);
        fixture.detectChanges();
        expect(frame.getAttribute('data-settling')).toBe('');

        motion.settling.set(false);
        fixture.detectChanges();
        expect(frame.hasAttribute('data-settling')).toBe(false);
    });
});
