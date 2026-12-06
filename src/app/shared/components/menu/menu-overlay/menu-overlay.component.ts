import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
    LibGameMenuComponent,
    LibSpinnerComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiOverlayAssetLoaderService } from '../../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import type { MenuOption } from '../menu-option.model';
import { PmdBandSheetDirective } from '../../../directives/band-sheet.directive';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UI_TEXT } from '../../../../core/services/i18n/ui-text';

@Component({
    selector: 'app-menu-overlay',
    standalone: true,
    imports: [LibGameMenuComponent, LibSpinnerComponent, PmdBandSheetDirective],
    template: `
        <div
            class="menu-overlay"
            [class.dock-above]="dock() === 'above-description'">
            <!-- On a portrait phone the default dock is a sheet in the band
                 under the canvas (PmdBandSheetDirective), out of the strip
                 it was squeezed into. -->
            <ng-template [appPmdBandSheet]="sheet()">
            <div class="dock" [class.menu-sheet]="sheet()">
                <!-- The menu's own flex item. It is what YIELDS when the
                     design box is too short to hold both panels (a portrait
                     phone: 461 design px), so the description can never be
                     laid on top of the options — see the scss. -->
                <div class="menu-region">
                    <!-- A dialog raised before the menu mounted (the main
                         menu's graphics notice) keeps the focus it took. -->
                    <lib-game-menu
                        class="menu-overlay-menu"
                        [options]="menuItems()"
                        [activeIndex]="activeIndex()"
                        (activeIndexChange)="onActiveIndexChange($event)"
                        [ariaLabel]="menuLabel()"
                        [keyboardEnabled]="!dialogService.hasOpenDialogs()"
                        [gamepadEnabled]="!dialogService.hasOpenDialogs()"
                        [autoFocus]="!dialogService.hasOpenDialogs()"
                        (selected)="onSelected($event)"
                        (back)="onBack()" />
                </div>

                <!-- A wait the last choice started (the title's Play waiting
                     on the cloud save) takes the description's place, in the
                     same polite live region, so it is announced as it
                     appears. Its words are the accessible text: the
                     spinner is hidden from assistive tech. -->
                <div class="menu-overlay-description" aria-live="polite">
                    @if (menuController.busy(); as busy) {
                        <span class="menu-overlay-busy">
                            <lib-spinner class="menu-overlay-spinner" aria-hidden="true" [diameter]="24" [strokeWidth]="3" />
                            <span>{{ busy }}</span>
                        </span>
                    } @else {
                        {{ activeDescription() }}
                    }
                </div>
            </div>
            </ng-template>
        </div>
    `,
    styleUrls: ['./menu-overlay.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MenuOverlayComponent {
    /**
     * 'top-left' (default): classic main-menu layout — options box in the
     * canvas corner, description strip at the bottom.
     * 'above-description': the options sit ON TOP of the description box,
     * right-aligned — the same shape as a speaker portrait over dialog
     * text (quiz: question in the box, answers above-right of it).
     */
    readonly dock = input<'top-left' | 'above-description'>('top-left');

    private readonly touchDevice = inject(TouchDeviceService);

    private readonly text = inject(UI_TEXT);

    /** The menu's accessible name (`UI_TEXT`: the key itself where no pack is provided). */
    protected menuLabel(): string {
        return this.text('menu_overlay.label');
    }

    /**
     * The default dock on a portrait phone: a sheet in the band under the
     * canvas, with tap-sized rows (hub UI audit 2026-11-06: four 24px rows in
     * the top 200px of a 360x640 screen). The quiz's dock keeps its place;
     * its answers belong to the question box drawn over the scene.
     */
    protected readonly sheet = computed(
        () => this.dock() === 'top-left' && this.touchDevice.isPortraitTouch(),
    );

    protected readonly menuController = inject(MenuControllerService);
    // A dialog on top (sign-in, audio) owns arrows/pad — mute the menu under it
    protected readonly dialogService = inject(DialogService);
    private readonly assetLoader = inject(UiOverlayAssetLoaderService);

    private readonly menuOptions = this.menuController.currentMenu;

    /**
     * The cursor, which is the controller's: it resets to 0 on a submenu push
     * and the menu's own moves (a key, a pad step, a hover) are written
     * straight back into it (`onActiveIndexChange`). One signal, so the
     * description below cannot read an index the cursor has left.
     *
     * It used to be a local copy kept in step by two effects, one each way,
     * and each read both signals: a hover or a key moved the copy, the
     * controller-to-menu effect ran first and put the copy back, and the
     * caption under the menu changed only on a click, which wrote the
     * controller itself (owner, 2026-11-20).
     */
    readonly activeIndex = this.menuController.selectedIndex;

    readonly menuItems = computed<LibGameMenuOption<MenuOption>[]>(() =>
        this.menuOptions().map(option => ({
            label: option.label,
            description: option.description,
            value: option,
        })),
    );

    readonly activeDescription = computed(
        () => this.menuOptions()[this.activeIndex()]?.description ?? '',
    );

    constructor() {
        // Phaser's cursor sprite is published as an APP token,
        // --pmd-menu-cursor-image, never as the lib's own
        // --lib-game-menu-cursor-image. Setting the lib token on <html> made
        // every lib-game-menu in the game draw this 22x11 two-frame sprite
        // with whatever geometry it happened to have: the dungeon ground
        // menu (and the chat's quick-chat list) showed the yellow AND the
        // white arrow at once, over the row's text (owner, 2026-11-03). A
        // menu that wants the arrow maps the app token onto the lib's and
        // states the sprite geometry with it (.menu-overlay-menu here,
        // pmd-menu-panel.scss for the Tab menus).
        this.assetLoader.cursorState$.subscribe(state => {
            if (state.status === 'loaded' && state.url) {
                document.documentElement.style.setProperty(
                    '--pmd-menu-cursor-image',
                    `url('${state.url}')`,
                );
            }
        });
        this.assetLoader.loadCursorImage('ui/Cursor.png');
    }

    onActiveIndexChange(index: number): void {
        this.menuController.setSelectedIndex(index);
    }

    onSelected(event: LibGameMenuSelectEvent<MenuOption>): void {
        this.menuController.setSelectedIndex(event.index);
        this.menuController.selectCurrent();
    }

    onBack(): void {
        this.menuController.back();
    }
}
