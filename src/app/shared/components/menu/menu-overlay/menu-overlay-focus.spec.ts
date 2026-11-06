import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MenuOverlayComponent } from './menu-overlay.component';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import type { MenuOption } from '../menu-option.model';

/**
 * The main menu raises its graphics notice in the same `create` that mounts
 * this menu, so the dialog is up BEFORE the menu renders. The menu's own
 * mount focus used to take focus back from the dialog, leaving the keyboard
 * on "Play" behind a modal (a phone's Tab then walked the touch deck).
 */
describe('the menu overlay under a dialog raised before it mounted', () => {
    const open = signal(true);
    const menu: MenuOption[] = [
        { label: 'Play', description: 'Start', action: () => undefined },
        { label: 'Settings', description: 'Tune', action: () => undefined },
    ];
    const settle = () => new Promise<void>(resolve => setTimeout(resolve));

    beforeEach(() => {
        open.set(true);
        TestBed.configureTestingModule({
            imports: [MenuOverlayComponent],
            providers: [{ provide: DialogService, useValue: { hasOpenDialogs: open } }],
        });
    });

    afterEach(() => TestBed.inject(MenuControllerService).clear());

    it('leaves focus with the dialog, and takes it once the dialog closes', async () => {
        const dialogButton = document.body.appendChild(document.createElement('button'));
        try {
            dialogButton.focus();
            const fixture = TestBed.createComponent(MenuOverlayComponent);
            TestBed.inject(MenuControllerService).openMenu(menu);
            fixture.detectChanges();
            await settle();
            fixture.detectChanges();
            expect(document.activeElement).toBe(dialogButton);

            open.set(false);
            fixture.detectChanges();
            await settle();
            expect((document.activeElement as HTMLElement | null)?.textContent).toContain('Play');
        } finally {
            dialogButton.remove();
        }
    });
});
