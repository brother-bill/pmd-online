import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { BehaviorSubject } from 'rxjs';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { SceneService } from '../scene/scene.service';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';

/**
 * Holds the menu stack + current-index state for pmd-online's overlay menus.
 *
 * Input handling (keyboard, gamepad) is owned by `<lib-game-menu>` and
 * `LibGamepadService` from `@singularity/ngx-ui`. This service is the
 * data/state layer: scenes push menus in via `openMenu(...)`, the DOM
 * component drives navigation/confirmation, and listeners observe
 * `currentMenu$` and `selectedIndex$`.
 */
@Injectable({ providedIn: 'root' })
export class MenuControllerService {
    private readonly sceneService = inject(SceneService);

    /** Stack of nested menus (with the cursor position to restore on back). */
    private menuStack: { options: MenuOption[]; index: number }[] = [];

    private readonly currentMenuSubject = new BehaviorSubject<MenuOption[]>([]);
    readonly currentMenu$: Observable<MenuOption[]> = this.currentMenuSubject.asObservable();

    private readonly selectedIndexSubject = new BehaviorSubject<number>(0);
    readonly selectedIndex$: Observable<number> = this.selectedIndexSubject.asObservable();

    clear(): void {
        this.menuStack = [];
        this.currentMenuSubject.next([]);
        this.selectedIndexSubject.next(0);
    }

    openMenu(menu: MenuOption[]): void {
        this.menuStack = [{ options: menu, index: 0 }];
        this.currentMenuSubject.next(menu);
        this.selectedIndexSubject.next(0);
    }

    selectCurrent(): void {
        const current = this.menuStack[this.menuStack.length - 1];
        const selected = current?.options[this.selectedIndexSubject.value];
        if (!selected) return;
        if (selected.submenu && selected.submenu.length) {
            // Remember where the cursor was so backing out lands on the
            // entry the player came from, not the top of the parent menu
            current.index = this.selectedIndexSubject.value;
            this.menuStack.push({ options: selected.submenu, index: 0 });
            this.currentMenuSubject.next(selected.submenu);
            this.selectedIndexSubject.next(0);
        } else if (selected.action) {
            selected.action();
        }
    }

    back(): void {
        if (this.menuStack.length > 1) {
            this.menuStack.pop();
            const previous = this.menuStack[this.menuStack.length - 1];
            this.currentMenuSubject.next(previous.options);
            this.selectedIndexSubject.next(
                Math.max(0, Math.min(previous.index, previous.options.length - 1)),
            );
        }
    }

    setSelectedIndex(index: number): void {
        this.selectedIndexSubject.next(index);
    }

    /** Compat shim: lets external callers drive selection by delta. */
    navigate(direction: number): void {
        const options = this.menuStack[this.menuStack.length - 1]?.options;
        if (!options?.length) return;
        const current = this.selectedIndexSubject.value;
        const next = (current + direction + options.length) % options.length;
        this.selectedIndexSubject.next(next);
        this.sceneService.getCurrentScene()?.sound.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}
