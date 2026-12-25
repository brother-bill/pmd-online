import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { onTestFinished } from 'vitest';

import { DialogService } from './dialog.service';

/**
 * A drop-down on the pad (doc 101 §8, ticket 11). A click opens no native
 * list, so A never could change one, and Left/Right walked off it: the wiki's
 * filters were out of a controller's reach. Left/Right now pick the option
 * beside, as they already nudge a slider.
 */
describe('DialogService: the d-pad on a drop-down', () => {
    function mount(html: string) {
        const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => buttons },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        const surface = document.createElement('div');
        surface.innerHTML = html;
        document.body.append(surface);
        const release = TestBed.inject(DialogService).claimInput({ element: surface, cancel: () => undefined });
        onTestFinished(() => { release(); surface.remove(); });
        const select = surface.querySelector('select')!;
        const changes: string[] = [];
        select.addEventListener('change', () => changes.push(select.value));
        select.focus();
        return { select, changes, press: (action: string) => buttons.next({ action, type: 'down' }) };
    }

    it('picks the option beside, tells the page each time, and stops at the ends', () => {
        const { select, changes, press } = mount('<select><option>a</option><option>b</option><option>c</option></select>');
        press('pmdDialogRight');
        press('pmdDialogRight');
        press('pmdDialogRight');
        expect(changes).toEqual(['b', 'c']);
        press('pmdDialogLeft');
        press('pmdDialogLeft');
        press('pmdDialogLeft');
        expect(changes).toEqual(['b', 'c', 'b', 'a']);
        expect(document.activeElement).toBe(select);
    });

    it('steps over what cannot be picked', () => {
        const { select, press } = mount(
            '<select><option>a</option><option disabled>b</option><optgroup disabled label="g"><option>c</option></optgroup><option>d</option></select>',
        );
        press('pmdDialogRight');
        expect(select.value).toBe('d');
        press('pmdDialogLeft');
        expect(select.value).toBe('a');
    });
});
