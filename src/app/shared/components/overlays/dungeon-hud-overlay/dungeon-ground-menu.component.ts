import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    HostListener,
    inject,
    signal,
} from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import type { InventoryItem } from '../../../lib/dungeon/turn-system';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';

type MenuState = 'closed' | 'main' | 'moves' | 'items' | 'throw';

@Component({
    selector: 'app-dungeon-ground-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (menuState() !== 'closed') {
            <div class="ground-menu-backdrop" (click)="closeMenu()"></div>
            <div class="ground-menu">
                @switch (menuState()) {
                    @case ('main') {
                        <div class="menu-title">Actions</div>
                        <button class="menu-item" [class.selected]="selectedIndex() === 0"
                                (mouseenter)="selectIndex(0)" (click)="openMoves()">
                            Moves
                        </button>
                        <button class="menu-item" [class.selected]="selectedIndex() === 1"
                                (mouseenter)="selectIndex(1)" (click)="openItems()"
                                [disabled]="store.inventory().length === 0">
                            Items
                        </button>
                        <button class="menu-item" [class.selected]="selectedIndex() === 2"
                                (mouseenter)="selectIndex(2)" (click)="openThrow()"
                                [disabled]="store.inventory().length === 0">
                            Throw
                        </button>
                        <button class="menu-item" [class.selected]="selectedIndex() === 3"
                                (mouseenter)="selectIndex(3)" (click)="doWait()">
                            Wait
                        </button>
                    }
                    @case ('moves') {
                        <div class="menu-title">Moves</div>
                        @for (slot of moveSlots(); track slot.name; let i = $index) {
                            <button class="menu-item move-item" [class.selected]="selectedIndex() === i"
                                    (mouseenter)="selectIndex(i)"
                                    (click)="selectMove(slot.name)"
                                    [disabled]="slot.currentPp <= 0">
                                <span class="move-name">{{ slot.name }}</span>
                                <span class="move-pp" [class.empty]="slot.currentPp <= 0">
                                    {{ slot.currentPp }}/{{ slot.maxPp }}
                                </span>
                            </button>
                        }
                    }
                    @case ('items') {
                        <div class="menu-title">Items</div>
                        @for (item of inventoryItems(); track item.itemKey; let i = $index) {
                            <button class="menu-item item-entry" [class.selected]="selectedIndex() === i"
                                    (mouseenter)="selectIndex(i)"
                                    (click)="selectItem(item.itemKey)">
                                <span class="item-name">{{ getItemName(item.itemKey) }}</span>
                                <span class="item-count">x{{ item.count }}</span>
                            </button>
                        }
                    }
                    @case ('throw') {
                        <div class="menu-title">Throw</div>
                        @for (item of inventoryItems(); track item.itemKey; let i = $index) {
                            <button class="menu-item item-entry" [class.selected]="selectedIndex() === i"
                                    (mouseenter)="selectIndex(i)"
                                    (click)="throwItem(item.itemKey)">
                                <span class="item-name">{{ getItemName(item.itemKey) }}</span>
                                <span class="item-count">x{{ item.count }}</span>
                            </button>
                        }
                    }
                }
            </div>
        }
    `,
    styles: [`
        :host {
            display: block;
            pointer-events: none;
        }

        .ground-menu-backdrop {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            pointer-events: auto;
        }

        .ground-menu {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(0, 0, 0, 0.85);
            border: 2px solid rgba(255, 255, 255, 0.3);
            border-radius: 4px;
            padding: 8px 0;
            min-width: 280px;
            font-family: 'Pokemon-MD', sans-serif;
            color: white;
            image-rendering: pixelated;
            -webkit-font-smoothing: none;
            pointer-events: auto;
        }

        .menu-title {
            font-size: calc(16px * var(--ui-font-scale, 1));
            padding: 4px 16px 8px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.2);
            margin-bottom: 4px;
        }

        .menu-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            width: 100%;
            padding: 6px 16px;
            background: transparent;
            color: white;
            border: 0;
            font-family: 'Pokemon-MD', sans-serif;
            font-size: calc(14px * var(--ui-font-scale, 1));
            cursor: pointer;
            text-align: left;
            image-rendering: pixelated;
            -webkit-font-smoothing: none;
        }

        .menu-item:disabled {
            opacity: 0.4;
            cursor: not-allowed;
        }

        .menu-item.selected {
            background: rgba(255, 255, 255, 0.15);
        }

        .move-item {
            gap: 16px;
        }

        .move-pp {
            opacity: 0.7;
            font-size: calc(12px * var(--ui-font-scale, 1));
        }

        .move-pp.empty {
            color: #f44336;
            opacity: 1;
        }

        .item-entry {
            gap: 16px;
        }

        .item-count {
            opacity: 0.7;
            font-size: calc(12px * var(--ui-font-scale, 1));
        }
    `],
})
export class DungeonGroundMenuComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    private readonly sceneService = inject(SceneService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);

    protected readonly moveSlots = computed(() => {
        return this.store.playerEntity()?.moveSlots ?? [];
    });

    protected readonly inventoryItems = computed((): InventoryItem[] => {
        return this.store.inventory();
    });

    constructor() {
        this.destroyRef.onDestroy(() => {
            this.menuState.set('closed');
        });
    }

    @HostListener('document:keydown', ['$event'])
    onGlobalKeydown(event: KeyboardEvent): void {
        if (event.key === 'Tab') {
            event.preventDefault();
            if (this.menuState() === 'closed') {
                if (this.store.isPlayerTurn()) {
                    this.menuState.set('main');
                    this.selectedIndex.set(0);
                    this.playSound('menuSelect');
                }
            } else {
                this.closeMenu();
            }
            return;
        }

        if (this.menuState() === 'closed') return;

        switch (event.key) {
            case 'Escape':
                event.preventDefault();
                this.closeMenu();
                break;
            case 'ArrowUp':
                event.preventDefault();
                this.navigateUp();
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigateDown();
                break;
            case 'Enter':
            case ' ':
                event.preventDefault();
                this.confirmSelection();
                break;
            case 'Backspace':
                event.preventDefault();
                this.goBack();
                break;
        }
    }

    protected selectIndex(index: number): void {
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    protected openMoves(): void {
        this.menuState.set('moves');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected openItems(): void {
        if (this.store.inventory().length === 0) return;
        this.menuState.set('items');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected doWait(): void {
        this.actionService.submitAction({ type: 'wait' });
        this.closeMenu();
    }

    protected selectMove(moveName: string): void {
        this.actionService.submitAction({ type: 'attack', moveName });
        this.closeMenu();
    }

    protected selectItem(itemKey: string): void {
        this.actionService.submitAction({ type: 'useItem', itemKey });
        this.closeMenu();
    }

    protected openThrow(): void {
        if (this.store.inventory().length === 0) return;
        this.menuState.set('throw');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected throwItem(itemKey: string): void {
        this.actionService.submitAction({ type: 'throwItem', itemKey });
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    protected getItemName(itemKey: string): string {
        return ITEM_CONFIGS[itemKey]?.name ?? itemKey;
    }

    private navigateUp(): void {
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() - 1 + max) % max);
        this.playSound('menuSelect');
    }

    private navigateDown(): void {
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() + 1) % max);
        this.playSound('menuSelect');
    }

    private confirmSelection(): void {
        const state = this.menuState();
        const idx = this.selectedIndex();

        switch (state) {
            case 'main':
                if (idx === 0) this.openMoves();
                else if (idx === 1) this.openItems();
                else if (idx === 2) this.openThrow();
                else if (idx === 3) this.doWait();
                break;
            case 'moves': {
                const slots = this.moveSlots();
                if (slots[idx] && slots[idx].currentPp > 0) {
                    this.selectMove(slots[idx].name);
                }
                break;
            }
            case 'items': {
                const items = this.inventoryItems();
                if (items[idx]) {
                    this.selectItem(items[idx].itemKey);
                }
                break;
            }
            case 'throw': {
                const throwItems = this.inventoryItems();
                if (throwItems[idx]) {
                    this.throwItem(throwItems[idx].itemKey);
                }
                break;
            }
        }
    }

    private goBack(): void {
        const state = this.menuState();
        if (state === 'moves' || state === 'items' || state === 'throw') {
            this.menuState.set('main');
            this.selectedIndex.set(0);
            this.playSound('menuCancel');
        } else {
            this.closeMenu();
        }
    }

    private getItemCount(): number {
        switch (this.menuState()) {
            case 'main':
                return 4;
            case 'moves':
                return this.moveSlots().length;
            case 'items':
            case 'throw':
                return this.inventoryItems().length;
            default:
                return 0;
        }
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            const scene = this.sceneService.getCurrentScene();
            if (!scene?.sound) return;
            switch (type) {
                case 'menuSelect':
                    scene.sound.play('menuSelect', { volume: 0.1 });
                    break;
                case 'menuConfirm':
                    scene.sound.play('menuConfirm', { volume: 0.1 });
                    break;
                case 'menuCancel':
                    scene.sound.play('menuCancel', { volume: 0.1 });
                    break;
            }
        } catch {
            // Sound not loaded — ignore
        }
    }
}
