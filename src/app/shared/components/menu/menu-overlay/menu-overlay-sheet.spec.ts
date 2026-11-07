import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MenuOverlayComponent } from './menu-overlay.component';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import type { MenuOption } from '../menu-option.model';

/**
 * Hub UI audit 2026-11-06: on a 360x640 phone the main menu's four options
 * were ~24px rows in the top 200px of the screen, over a band of empty deck.
 * On a phone held upright the default dock is a sheet in that band
 * (PmdBandSheetDirective); the quiz's dock stays over its scene. The sheet's
 * sizes are measured in a browser; this holds where it is drawn.
 */
describe('the main menu on a phone held upright', () => {
    const portrait = signal(true);
    const menu: MenuOption[] = [
        { label: 'Play', description: 'Start your adventure.', action: () => undefined },
        { label: 'Settings', description: 'Tune', action: () => undefined },
    ];
    const settle = () => new Promise<void>(resolve => setTimeout(resolve));

    beforeEach(() => {
        portrait.set(true);
        TestBed.configureTestingModule({
            imports: [MenuOverlayComponent],
            providers: [
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: portrait, isPortraitTouch: portrait } },
            ],
        });
    });

    afterEach(() => TestBed.inject(MenuControllerService).clear());

    it('draws the options and their description as one sheet out of the canvas, and back in place on its side', async () => {
        const fixture = TestBed.createComponent(MenuOverlayComponent);
        const root = fixture.nativeElement as HTMLElement;
        try {
            TestBed.inject(MenuControllerService).openMenu(menu);
            fixture.detectChanges();
            await settle();
            fixture.detectChanges();

            const sheet = document.querySelector<HTMLElement>('.pmd-band-sheet-pane .dock.menu-sheet');
            expect(sheet, 'no sheet in the overlay container').not.toBeNull();
            expect(root.querySelector('lib-game-menu'), 'still drawn in the canvas strip').toBeNull();
            expect(sheet!.querySelector('lib-game-menu')).not.toBeNull();
            expect(sheet!.querySelector('.menu-overlay-description')?.textContent?.trim()).toBe('Start your adventure.');
            // The menu still takes focus, out there as in place
            expect((document.activeElement as HTMLElement | null)?.textContent).toContain('Play');

            portrait.set(false);
            fixture.detectChanges();
            expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
            expect(root.querySelector('.menu-overlay .dock:not(.menu-sheet) lib-game-menu')).not.toBeNull();
        } finally {
            fixture.destroy();
        }
        expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
    });

    it('leaves the quiz dock over its scene', async () => {
        const fixture = TestBed.createComponent(MenuOverlayComponent);
        fixture.componentRef.setInput('dock', 'above-description');
        try {
            TestBed.inject(MenuControllerService).openMenu(menu);
            fixture.detectChanges();
            await settle();
            expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
            expect((fixture.nativeElement as HTMLElement).querySelector('.menu-overlay.dock-above lib-game-menu')).not.toBeNull();
        } finally {
            fixture.destroy();
        }
    });
});
