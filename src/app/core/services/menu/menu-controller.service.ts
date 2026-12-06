import { Injectable, inject, signal } from '@angular/core';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { UiSfxService } from '../ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';

/**
 * Holds the menu stack + current-index state for pmd-online's overlay menus.
 *
 * Input handling (keyboard, gamepad) is owned by `<lib-game-menu>` and
 * `LibGamepadService` from `@singularity/ngx-ui`. This service is the
 * data/state layer: scenes push menus in via `openMenu(...)`, the DOM
 * component drives navigation/confirmation, and listeners read the
 * `currentMenu` and `selectedIndex` signals.
 */
@Injectable({ providedIn: 'root' })
export class MenuControllerService {
    private readonly uiSfx = inject(UiSfxService);

    /** Stack of nested menus (with the cursor position to restore on back). */
    private menuStack: { options: MenuOption[]; index: number }[] = [];

    private readonly currentMenuState = signal<MenuOption[]>([]);
    readonly currentMenu = this.currentMenuState.asReadonly();

    private readonly selectedIndexState = signal(0);
    readonly selectedIndex = this.selectedIndexState.asReadonly();

    private readonly busyState = signal<string | null>(null);
    /**
     * A wait the menu's last choice started, in words ("Loading your save…"),
     * or null. The overlay says it, with a spinner, where the hovered row's
     * description goes, through the same polite live region. A second press
     * meanwhile is the scene's to queue or ignore.
     */
    readonly busy = this.busyState.asReadonly();

    setBusy(text: string | null): void {
        this.busyState.set(text);
    }

    clear(): void {
        this.menuStack = [];
        this.currentMenuState.set([]);
        this.selectedIndexState.set(0);
        this.busyState.set(null);
    }

    openMenu(menu: MenuOption[]): void {
        this.menuStack = [{ options: menu, index: 0 }];
        this.currentMenuState.set(menu);
        this.selectedIndexState.set(0);
        this.busyState.set(null);
    }

    selectCurrent(): void {
        const current = this.menuStack[this.menuStack.length - 1];
        const selected = current?.options[this.selectedIndexState()];
        if (!selected) return;
        if (selected.submenu && selected.submenu.length) {
            // Remember where the cursor was so backing out lands on the
            // entry the player came from, not the top of the parent menu
            current.index = this.selectedIndexState();
            this.menuStack.push({ options: selected.submenu, index: 0 });
            this.currentMenuState.set(selected.submenu);
            this.selectedIndexState.set(0);
        } else if (selected.action) {
            selected.action();
        }
    }

    back(): void {
        if (this.menuStack.length > 1) {
            this.menuStack.pop();
            const previous = this.menuStack[this.menuStack.length - 1];
            this.currentMenuState.set(previous.options);
            this.selectedIndexState.set(
                Math.max(0, Math.min(previous.index, previous.options.length - 1)),
            );
        }
    }

    setSelectedIndex(index: number): void {
        this.selectedIndexState.set(index);
    }

    /** Compat shim: lets external callers drive selection by delta. */
    navigate(direction: number): void {
        const options = this.menuStack[this.menuStack.length - 1]?.options;
        if (!options?.length) return;
        const current = this.selectedIndexState();
        const next = (current + direction + options.length) % options.length;
        this.selectedIndexState.set(next);
        this.uiSfx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}
