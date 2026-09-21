import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import {
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiOverlayAssetLoaderService } from '../../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import type { MenuOption } from '../menu-option.model';

@Component({
    selector: 'app-menu-overlay',
    standalone: true,
    imports: [LibGameMenuComponent],
    template: `
        <div
            class="menu-overlay"
            [class.dock-above]="dock() === 'above-description'"
            [style.--lib-game-menu-border-image]="borderImage()">
            <div class="dock">
                <!-- The menu's own flex item. It is what YIELDS when the
                     design box is too short to hold both panels (a portrait
                     phone: 461 design px), so the description can never be
                     laid on top of the options — see the scss. -->
                <div class="menu-region">
                    <lib-game-menu
                        class="menu-overlay-menu"
                        [options]="menuItems()"
                        [(activeIndex)]="activeIndex"
                        ariaLabel="Main menu"
                        [keyboardEnabled]="!dialogService.hasOpenDialogs()"
                        [gamepadEnabled]="!dialogService.hasOpenDialogs()"
                        (selected)="onSelected($event)"
                        (back)="onBack()" />
                </div>

                <div class="menu-overlay-description" aria-live="polite">
                    {{ activeDescription() }}
                </div>
            </div>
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

    protected readonly menuController = inject(MenuControllerService);
    // A dialog on top (sign-in, audio) owns arrows/pad — mute the menu under it
    protected readonly dialogService = inject(DialogService);
    private readonly assetLoader = inject(UiOverlayAssetLoaderService);

    private readonly menuOptions = toSignal(this.menuController.currentMenu$, {
        initialValue: [] as MenuOption[],
    });
    private readonly controllerIndex = toSignal(this.menuController.selectedIndex$, {
        initialValue: 0,
    });

    /**
     * Two-way bound to <lib-game-menu>. The controller is the source of truth
     * for which menu is open (and resets to 0 on submenu push); user nav from
     * the lib pushes back into the controller. We mirror controllerIndex into
     * this writable signal whenever the controller changes value.
     */
    readonly activeIndex = signal(0);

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

    readonly borderImage = toSignal(
        this.assetLoader.borderState$.pipe(map(state => state.style ?? 'none')),
        { initialValue: 'none' },
    );

    constructor() {
        // Phaser's cursor sprite is loaded into a CSS var so the library
        // renders it via background-image. The lib falls back to a glyph if
        // no image is provided.
        this.assetLoader.cursorState$.subscribe(state => {
            if (state.status === 'loaded' && state.url) {
                document.documentElement.style.setProperty(
                    '--lib-game-menu-cursor-image',
                    `url('${state.url}')`,
                );
            }
        });
        this.assetLoader.loadCursorImage('ui/Cursor.png');

        // Controller → menu: mirror the controller's index into our writable
        // signal so submenu pushes (which reset the controller to 0) move the
        // cursor to the first item of the new menu. The reverse direction —
        // menu → controller — is handled by the [(activeIndex)] binding and
        // the dedicated onActiveIndexChange effect below.
        effect(() => {
            const idx = this.controllerIndex();
            if (idx !== this.activeIndex()) {
                this.activeIndex.set(idx);
            }
        });

        // Menu → controller: when the user navigates the menu, push the new
        // active index back into the controller so submenu state stays in sync.
        effect(() => {
            const idx = this.activeIndex();
            if (idx !== this.controllerIndex()) {
                this.menuController.setSelectedIndex(idx);
            }
        });
    }

    onSelected(event: LibGameMenuSelectEvent<MenuOption>): void {
        this.menuController.setSelectedIndex(event.index);
        this.menuController.selectCurrent();
    }

    onBack(): void {
        this.menuController.back();
    }
}
