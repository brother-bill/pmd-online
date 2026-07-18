import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    HostListener,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import type { InventoryItem } from '../../../lib/dungeon/turn-system';
import { megaEligibility } from '../../../lib/pokemon-data';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { AudioSettingsDialogComponent } from '../../dialog/audio-settings-dialog/audio-settings-dialog.component';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { describeItem } from '../../../config/item-registry';
import { describeMove } from '../../../lib/pokemon-data';
import { AppEvents, EventBus } from '../../../events';

type MenuState = 'closed' | 'main' | 'moves' | 'items' | 'throw' | 'item-action' | 'give-target' | 'party';

/**
 * Gamepad actions for the ground menu, registered on LibGamepadService.
 * Names are dungeon-specific so they never collide with the
 * `libGameMenu*` actions the main-menu overlay registers. Keyboard stays
 * on the HostListener below (Tab/arrows/Enter/Backspace), so these map
 * gamepad buttons only.
 */
const PAD_ACTIONS = {
    TOGGLE: 'dungeonGroundMenuToggle',
    UP: 'dungeonGroundMenuUp',
    DOWN: 'dungeonGroundMenuDown',
    /** Console idiom: right enters the selection, left backs out. */
    LEFT: 'dungeonGroundMenuLeft',
    RIGHT: 'dungeonGroundMenuRight',
    CONFIRM: 'dungeonGroundMenuConfirm',
    BACK: 'dungeonGroundMenuBack',
} as const;

@Component({
    selector: 'app-dungeon-ground-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (menuState() !== 'closed') {
        <div class="ground-menu-backdrop" (click)="closeMenu()"></div>
        <div class="ground-menu">
            @switch (menuState()) { @case ('main') {
            <div class="menu-title">Actions</div>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 0"
                (mouseenter)="selectIndex(0)"
                (click)="openMoves()">
                Moves
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 1"
                (mouseenter)="selectIndex(1)"
                (click)="openItems()"
                [disabled]="store.inventory().length === 0">
                Items
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 2"
                (mouseenter)="selectIndex(2)"
                (click)="openThrow()"
                [disabled]="store.inventory().length === 0">
                Throw
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 3"
                (mouseenter)="selectIndex(3)"
                (click)="doWait()">
                Wait
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 4"
                (mouseenter)="selectIndex(4)"
                (click)="openAudioSettings()">
                Options
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 5"
                (mouseenter)="selectIndex(5)"
                (click)="openParty()">
                Party
            </button>
            @if (canRest()) {
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 6"
                (mouseenter)="selectIndex(6)"
                (click)="doRest()">
                Rest (save & leave)
            </button>
            }
            @if (canMega()) {
            <button
                class="menu-item mega-item"
                [class.selected]="selectedIndex() === megaIndex()"
                (mouseenter)="selectIndex(megaIndex())"
                (click)="doMegaEvolve()">
                ⚡ Mega Evolve
            </button>
            }
            } @case ('party') {
            <div class="menu-title">Party Tactics</div>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 0"
                (mouseenter)="selectIndex(0)"
                (click)="setTactic('normal')">
                {{ store.allyTactic() === 'normal' ? '▶ ' : '' }}Fight freely
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 1"
                (mouseenter)="selectIndex(1)"
                (click)="setTactic('retreat')">
                {{ store.allyTactic() === 'retreat' ? '▶ ' : '' }}Fall back (fight if cornered)
            </button>
            } @case ('moves') {
            <div class="menu-title">Moves</div>
            @for (slot of moveSlots(); track slot.name; let i = $index) {
            <button
                class="menu-item move-item"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="selectMove(slot.name)"
                [disabled]="slot.currentPp <= 0">
                <span class="move-name">{{ slot.name }}</span>
                <span class="move-pp" [class.empty]="slot.currentPp <= 0">
                    {{ slot.currentPp }}/{{ slot.maxPp }}
                </span>
            </button>
            } } @case ('items') {
            <div class="menu-title">Items</div>
            @for (item of inventoryItems(); track item.itemKey; let i = $index) {
            <button
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="selectItem(item.itemKey)">
                <span class="item-name">{{ getItemName(item.itemKey) }}</span>
                <span class="item-count">x{{ item.count }}</span>
            </button>
            } } @case ('throw') {
            <div class="menu-title">Throw</div>
            @for (item of inventoryItems(); track item.itemKey; let i = $index) {
            <button
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="throwItem(item.itemKey)">
                <span class="item-name">{{ getItemName(item.itemKey) }}</span>
                <span class="item-count">x{{ item.count }}</span>
            </button>
            } } @case ('item-action') {
            <div class="menu-title">{{ getItemName(pendingItemKey()) }}</div>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 0"
                (mouseenter)="selectIndex(0)"
                (click)="useSelectedItem()">
                Use
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 1"
                (mouseenter)="selectIndex(1)"
                (click)="openGiveTargets()">
                Give
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 2"
                (mouseenter)="selectIndex(2)"
                (click)="throwItem(pendingItemKey())">
                Throw
            </button>
            } @case ('give-target') {
            <div class="menu-title">Give to…</div>
            @for (member of giveTargets(); track member.id; let i = $index) {
            <button
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="giveToTarget(member.id)">
                <span class="item-name">{{ member.name }}</span>
                <span class="item-count">{{ member.holding }}</span>
            </button>
            } } }
            @if (menuState() !== 'main') {
            <!-- Fixed-height slot: hover swaps the text without resizing the
                 menu (a growing info line shifted rows under the cursor and
                 hover-looped between two entries) -->
            <div class="menu-info">{{ infoText() }}</div>
            }
        </div>
        }
    `,
    styles: [
        `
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
                /* Fixed width: per-entry info text must never resize the menu */
                width: 360px;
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

            .menu-info {
                margin-top: 4px;
                padding: 6px 16px 2px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: #80d8ff;
                /* Reserve 4 lines: swapping descriptions must not change the
                   menu height (see template comment) */
                height: calc(4 * 1.35 * 11px * var(--ui-font-scale, 1) + 8px);
                overflow: hidden;
            }
        `,
    ],
})
export class DungeonGroundMenuComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    private readonly sceneService = inject(SceneService);
    private readonly dialogService = inject(DialogService);
    private readonly runService = inject(DungeonRunService);

    /** Rest needs a real run to park — free-roam debug has nothing to save. */
    protected readonly canRest = computed(() => this.runService.isActive());
    /** Leader can mega-evolve now (holds a stone / knows Dragon Ascent, not yet mega). */
    protected readonly canMega = computed(() => {
        const p = this.store.playerEntity();
        return (
            !!p &&
            !p.megaForme &&
            !!megaEligibility(p.speciesName, p.heldItem, p.moves)
        );
    });
    /** Menu index of the Mega Evolve entry (after Options / optional Rest). */
    protected megaIndex(): number {
        return this.canRest() ? 7 : 6;
    }
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);

    /** ?debug reserves ESC for the dungeon-generator dialog (scene hotkey). */
    private readonly debugMode = new URLSearchParams(window.location.search).has('debug');

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);
    /** The bag item whose Use/Give/Throw submenu is open. */
    protected readonly pendingItemKey = signal('');
    /**
     * Where we came from, per submenu level: backing out returns the
     * cursor to the entry you were on, not to the top of the parent menu
     * (resetting to 0 made every B press lose your place).
     */
    private readonly returnStack: { state: MenuState; index: number }[] = [];

    protected readonly moveSlots = computed(() => {
        return this.store.playerEntity()?.moveSlots ?? [];
    });

    protected readonly inventoryItems = computed((): InventoryItem[] => {
        return this.store.inventory();
    });

    /**
     * Live info line for whatever the cursor rests on (doc 08): move effect
     * text in the moves list, item effect text in the item/throw lists and
     * the per-item action submenu.
     */
    protected readonly infoText = computed(() => {
        const state = this.menuState();
        const idx = this.selectedIndex();
        if (state === 'moves') {
            const slot = this.moveSlots()[idx];
            return slot ? describeMove(slot.name) : '';
        }
        if (state === 'items' || state === 'throw') {
            const item = this.inventoryItems()[idx];
            return item ? describeItem(item.itemKey) : '';
        }
        if (state === 'item-action' || state === 'give-target') {
            return describeItem(this.pendingItemKey());
        }
        return '';
    });

    /** Give targets: the leader + living allies, with what they hold now. */
    protected readonly giveTargets = computed(() => {
        const player = this.store.playerEntity();
        const members = [
            ...(player ? [{ id: player.id, name: `${player.speciesName} (you)`, held: player.heldItem }] : []),
            ...this.store
                .allyEntities()
                .map(a => ({ id: a.id, name: a.speciesName, held: a.heldItem })),
        ];
        return members.map(m => ({
            id: m.id,
            name: m.name,
            holding: m.held ? `holds ${ITEM_CONFIGS[m.held]?.name ?? m.held}` : 'holds nothing',
        }));
    });

    constructor() {
        // Mirror the menu state into the turn store so the Phaser player
        // (which can't inject anything) pauses gameplay pad/key polling
        // while the menu owns input.
        effect(() => this.store.setGroundMenuOpen(this.menuState() !== 'closed'));

        this.registerPadActions();

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                // Dialog on top: the pad drives the dialog, not this menu
                if (this.dialogService.hasOpenDialogs()) return;
                // Move wheel is held: X/START cast a spoke, not toggle us
                if (this.store.moveWheelOpen()) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.navigateUp();
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.navigateDown();
                        break;
                    case PAD_ACTIONS.CONFIRM:
                    case PAD_ACTIONS.RIGHT:
                        this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                    case PAD_ACTIONS.LEFT:
                        this.goBack();
                        break;
                }
            });

        this.destroyRef.onDestroy(() => {
            this.menuState.set('closed');
            this.store.setGroundMenuOpen(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        // START or X both toggle — X matches the hub's interact button, so
        // one thumb button covers "open the menu / interact" everywhere
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START, LibGamepadButton.X] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.LEFT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.RIGHT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.BACK, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
    }

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (this.store.isPlayerTurn()) {
                this.returnStack.length = 0;
                this.menuState.set('main');
                this.selectedIndex.set(0);
                this.playSound('menuSelect');
            }
        } else {
            this.closeMenu();
        }
    }

    /** Enter a submenu, remembering where the cursor was for the way back. */
    private pushMenu(state: MenuState): void {
        this.returnStack.push({ state: this.menuState(), index: this.selectedIndex() });
        this.menuState.set(state);
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    @HostListener('document:keydown', ['$event'])
    onGlobalKeydown(event: KeyboardEvent): void {
        // An open dialog owns input — Tab must not toggle the ground menu
        // underneath it (and the menu's own keys are irrelevant while
        // covered by a dialog)
        if (this.dialogService.hasOpenDialogs()) return;
        if (event.key === 'Tab') {
            event.preventDefault();
            this.toggleMenu();
            return;
        }
        // ESC opens the menu for players too (Tab isn't discoverable); in
        // ?debug the scene owns ESC for the dungeon-generator dialog
        if (event.key === 'Escape' && this.menuState() === 'closed' && !this.debugMode) {
            event.preventDefault();
            this.toggleMenu();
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
            case 'ArrowRight':
                event.preventDefault();
                this.confirmSelection();
                break;
            case 'Backspace':
            case 'ArrowLeft':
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
        this.pushMenu('moves');
    }

    protected openItems(): void {
        if (this.store.inventory().length === 0) return;
        this.pushMenu('items');
    }

    protected doWait(): void {
        this.actionService.submitAction({ type: 'wait' });
        this.closeMenu();
    }

    /** Audio sliders, reachable mid-run (doc 08: settings shouldn't need a trip home). */
    protected openParty(): void {
        this.pushMenu('party');
    }

    protected setTactic(tactic: 'normal' | 'retreat'): void {
        this.store.setAllyTactic(tactic);
        this.store.addMessage(
            tactic === 'retreat'
                ? 'The team will fall back from enemies! (They still fight when cornered.)'
                : 'The team will fight freely!',
        );
        this.closeMenu();
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.open(AudioSettingsDialogComponent);
    }

    /** Park the run on the expedition board and head home (doc 05 §4). */
    protected doRest(): void {
        this.closeMenu();
        EventBus.emit(AppEvents.SUSPEND_RUN, {});
    }

    protected selectMove(moveName: string): void {
        this.actionService.submitAction({ type: 'attack', moveName });
        this.closeMenu();
    }

    /** Picking a bag item opens its Use / Give / Throw submenu. */
    protected selectItem(itemKey: string): void {
        this.pendingItemKey.set(itemKey);
        this.pushMenu('item-action');
    }

    protected useSelectedItem(): void {
        this.actionService.submitAction({ type: 'useItem', itemKey: this.pendingItemKey() });
        this.closeMenu();
    }

    protected openGiveTargets(): void {
        this.pushMenu('give-target');
    }

    protected giveToTarget(targetId: string): void {
        this.actionService.submitAction({
            type: 'giveItem',
            itemKey: this.pendingItemKey(),
            targetId,
        });
        this.closeMenu();
    }

    protected openThrow(): void {
        if (this.store.inventory().length === 0) return;
        this.pushMenu('throw');
    }

    protected throwItem(itemKey: string): void {
        this.actionService.submitAction({ type: 'throwItem', itemKey });
        this.closeMenu();
    }

    /** In-battle mega evolution (2026-07-16): costs the turn, transforms live. */
    protected doMegaEvolve(): void {
        if (!this.canMega()) return;
        this.actionService.submitAction({ type: 'megaEvolve' });
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.returnStack.length = 0;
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
                else if (idx === 4) this.openAudioSettings();
                else if (idx === 5) this.openParty();
                else if (idx === 6 && this.canRest()) this.doRest();
                else if (idx === this.megaIndex() && this.canMega()) this.doMegaEvolve();
                break;
            case 'party':
                this.setTactic(idx === 1 ? 'retreat' : 'normal');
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
            case 'item-action':
                if (idx === 0) this.useSelectedItem();
                else if (idx === 1) this.openGiveTargets();
                else if (idx === 2) this.throwItem(this.pendingItemKey());
                break;
            case 'give-target': {
                const targets = this.giveTargets();
                if (targets[idx]) {
                    this.giveToTarget(targets[idx].id);
                }
                break;
            }
        }
    }

    private goBack(): void {
        const previous = this.returnStack.pop();
        if (!previous || this.menuState() === 'main') {
            this.closeMenu();
            return;
        }
        this.menuState.set(previous.state);
        // Restore the cursor to the entry we entered from — clamped in
        // case the list shrank (an item was consumed) in the meantime
        const max = this.getItemCount();
        this.selectedIndex.set(Math.max(0, Math.min(previous.index, max - 1)));
        this.playSound('menuCancel');
    }

    private getItemCount(): number {
        switch (this.menuState()) {
            case 'main':
                return (this.canRest() ? 7 : 6) + (this.canMega() ? 1 : 0);
            case 'moves':
                return this.moveSlots().length;
            case 'items':
            case 'throw':
                return this.inventoryItems().length;
            case 'item-action':
                return 3;
            case 'party':
                return 2;
            case 'give-target':
                return this.giveTargets().length;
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
                    scene.sound.play('menuSelect', { volume: 0.33 });
                    break;
                case 'menuConfirm':
                    scene.sound.play('menuConfirm', { volume: 0.33 });
                    break;
                case 'menuCancel':
                    scene.sound.play('menuCancel', { volume: 0.33 });
                    break;
            }
        } catch {
            // Sound not loaded — ignore
        }
    }
}
