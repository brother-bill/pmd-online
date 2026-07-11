import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { BehaviorSubject } from 'rxjs';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { SceneService } from '../scene/scene.service';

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

    /** Stack of nested menus. Top of stack is the active menu. */
    private menuStack: MenuOption[][] = [];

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
        this.menuStack = [menu];
        this.currentMenuSubject.next(menu);
        this.selectedIndexSubject.next(0);
    }

    selectCurrent(): void {
        const currentMenu = this.menuStack[this.menuStack.length - 1];
        const selected = currentMenu?.[this.selectedIndexSubject.value];
        if (!selected) return;
        if (selected.submenu && selected.submenu.length) {
            this.menuStack.push(selected.submenu);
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
            this.currentMenuSubject.next(previous);
            this.selectedIndexSubject.next(0);
        }
    }

    setSelectedIndex(index: number): void {
        this.selectedIndexSubject.next(index);
    }

    /** Compat shim: lets external callers drive selection by delta. */
    navigate(direction: number): void {
        const currentMenu = this.menuStack[this.menuStack.length - 1];
        if (!currentMenu?.length) return;
        const current = this.selectedIndexSubject.value;
        const next = (current + direction + currentMenu.length) % currentMenu.length;
        this.selectedIndexSubject.next(next);
        this.sceneService.getCurrentScene()?.sound.play('menuSelect', { volume: 0.33 });
    }
}
