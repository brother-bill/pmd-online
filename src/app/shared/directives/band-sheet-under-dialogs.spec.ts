import { Component, signal } from '@angular/core';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslateModule } from '@ngx-translate/core';
import { NEVER } from 'rxjs';

import { makeElementsVisible } from '../../../testing/fakes/offset-parent';
import { fakePopoverTopLayer } from '../../../testing/fakes/popover-top-layer';
import type { FakeTopLayer } from '../../../testing/fakes/popover-top-layer';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { GraphicsNoticeService } from '../../core/services/graphics-notice/graphics-notice.service';
import { MenuControllerService } from '../../core/services/menu/menu-controller.service';
import { TouchDeviceService } from '../../core/services/touch-device/touch-device.service';
import { MenuOverlayComponent } from '../components/menu/menu-overlay/menu-overlay.component';

/**
 * A sheet never lands over a dialog that is already on screen (from #8382).
 *
 * On an upright phone's first visit the main menu raises the graphics notice
 * in the same `create` that mounts its rows, so the notice was up first and
 * the menu's sheet, an overlay of its own, covered its lower half and "Got
 * it". The real service, menu and dialogs run here.
 */

@Component({ standalone: true, template: `<button type="button" class="in-dialog">ok</button>` })
class PlainDialogComponent {}

@Component({ standalone: true, template: `<button type="button" class="in-row-menu">row</button>` })
class RowMenuComponent {}

const settle = async () => {
    for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await new Promise<void>(resolve => setTimeout(resolve));
    }
};

describe('a band sheet opens under the dialogs that are up', () => {
    const portrait = signal(true);
    let dialogs: DialogService;
    let topLayer: FakeTopLayer | null = null;
    let undoVisible: () => void;

    /** The overlays as they are painted, the last on top. */
    const painted = () => {
        const inPage = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-container > :not(.cdk-overlay-backdrop)')];
        // Full screen puts the open popovers back in document order, so the two agree.
        if (topLayer) expect(topLayer.hosts()).toEqual(inPage);
        return inPage;
    };
    const layers = (...selectors: string[]) =>
        painted().map(host => selectors.find(selector => host.querySelector(selector)) ?? host.className);

    const openMenu = async () => {
        const fixture = TestBed.createComponent(MenuOverlayComponent);
        TestBed.inject(MenuControllerService).openMenu([
            { label: 'Play', description: 'Start', action: () => undefined },
            { label: 'Settings', description: 'Tune', action: () => undefined },
        ]);
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
        return fixture;
    };

    beforeEach(() => {
        undoVisible = makeElementsVisible();
        portrait.set(true);
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        armConfirmGrace: () => undefined,
                        buttonEvents: () => NEVER,
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: portrait, isPortraitTouch: portrait } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
    });

    afterEach(() => {
        dialogs.closeAll();
        TestBed.inject(MenuControllerService).clear();
        TestBed.resetTestingModule();
        topLayer?.undo();
        topLayer = null;
        undoVisible();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    describe.each([
        ['popovers', fakePopoverTopLayer],
        ['no Popover API', () => null],
    ])('%s', (_api, install) => {
        beforeEach(() => {
            topLayer = install();
        });

        it('the graphics notice of a first visit stays over the main menu, and hands it the focus when closed', async () => {
            const shown = TestBed.inject(GraphicsNoticeService).showOnce({ canvasFallback: false, rendererName: 'Google SwiftShader' });
            expect(shown).toBe(true);
            const fixture = await openMenu();
            expect(layers('.menu-sheet', 'app-graphics-notice-dialog')).toEqual(['.menu-sheet', 'app-graphics-notice-dialog']);
            const gotIt = document.querySelector<HTMLButtonElement>('app-graphics-notice-dialog .actions button')!;
            expect(gotIt.closest('cdk-dialog-container')?.contains(document.activeElement), 'the notice has lost the focus').toBe(true);

            gotIt.click();
            await settle();
            fixture.detectChanges();
            await settle();
            expect(layers('.menu-sheet')).toEqual(['.menu-sheet']);
            expect(document.activeElement?.closest('.menu-sheet'), 'the menu has no focus').not.toBeNull();
            fixture.destroy();
        });

        it('a phone turned upright under two dialogs and an open row menu keeps their order and the focus', async () => {
            portrait.set(false);
            const fixture = await openMenu();
            dialogs.open(PlainDialogComponent);
            dialogs.open(PlainDialogComponent, { panelClass: 'second' });
            // A row menu is an overlay of its own, over the dialog it belongs to.
            const rowMenu = TestBed.inject(Overlay).create();
            rowMenu.attach(new ComponentPortal(RowMenuComponent));
            await settle();
            const row = document.querySelector<HTMLElement>('.in-row-menu')!;
            row.focus();

            portrait.set(true);
            fixture.detectChanges();
            await settle();
            const order = ['.menu-sheet', '.second', '.in-dialog', '.in-row-menu'];
            expect(layers(...order)).toEqual(['.menu-sheet', '.in-dialog', '.second', '.in-row-menu']);
            expect(document.activeElement).toBe(row);
            rowMenu.dispose();
            fixture.destroy();
        });

        it('a dialog opened from the menu still opens over it', async () => {
            const fixture = await openMenu();
            dialogs.open(PlainDialogComponent);
            await settle();
            expect(layers('.menu-sheet', '.in-dialog')).toEqual(['.menu-sheet', '.in-dialog']);
            fixture.destroy();
        });
    });
});
