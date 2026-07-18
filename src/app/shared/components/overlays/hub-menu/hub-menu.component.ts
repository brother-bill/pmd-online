import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { SaveService } from '../../../../core/services/save/save.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { AudioSettingsDialogComponent } from '../../dialog/audio-settings-dialog/audio-settings-dialog.component';
import { TeamManagementDialogComponent } from '../../dialog/team-management-dialog/team-management-dialog.component';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { describeItem } from '../../../config/item-registry';
import { describeMove } from '../../../lib/pokemon-data';
import { rankForRp } from '../../../lib/dungeon/progression';

type MenuState = 'closed' | 'main' | 'items' | 'moves';

/** Gamepad actions — hub-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'hubMenuToggle',
    UP: 'hubMenuUp',
    DOWN: 'hubMenuDown',
    CONFIRM: 'hubMenuConfirm',
    BACK: 'hubMenuBack',
} as const;

const MAIN_ENTRIES = ['Bag', 'Moves', 'Team', 'Options'] as const;

/**
 * Hub Tab menu (doc 08): the dungeon ground menu's sibling for the square.
 * Bag and moves are browsable with live Info text; moves are usable (the
 * leader flourishes the animation, replicated to the party) but items are
 * not — eating and throwing stay dungeon verbs. Team and Options route to
 * the existing dialogs (rank card lives in Team Management).
 */
@Component({
    selector: 'app-hub-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (menuState() !== 'closed') {
        <div class="ground-menu-backdrop" (click)="closeMenu()"></div>
        <div class="ground-menu">
            @switch (menuState()) { @case ('main') {
            <div class="menu-title">
                {{ teamName() }}
                <small class="rank-line">{{ rankLine() }}</small>
            </div>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 0"
                (mouseenter)="selectIndex(0)"
                (click)="openItems()"
                [disabled]="bag().length === 0">
                Bag
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 1"
                (mouseenter)="selectIndex(1)"
                (click)="openMoves()"
                [disabled]="moves().length === 0">
                Moves
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 2"
                (mouseenter)="selectIndex(2)"
                (click)="openTeam()">
                Team
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === 3"
                (mouseenter)="selectIndex(3)"
                (click)="openAudioSettings()">
                Options
            </button>
            } @case ('items') {
            <div class="menu-title">Bag</div>
            <div class="menu-scroll">
                @for (item of bag(); track item.itemId; let i = $index) {
                <button
                    class="menu-item item-entry"
                    [class.selected]="selectedIndex() === i"
                    (mouseenter)="selectIndex(i)">
                    <span class="item-name">{{ getItemName(item.itemId) }}</span>
                    <span class="item-count">x{{ item.qty }}</span>
                </button>
                }
            </div>
            } @case ('moves') {
            <div class="menu-title">Moves</div>
            @for (move of moves(); track move; let i = $index) {
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="useMove(move)">
                {{ move }}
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
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 12px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                padding: 4px 16px 8px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.2);
                margin-bottom: 4px;
            }

            .rank-line {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffd54f;
            }

            .menu-scroll {
                max-height: calc(40dvh * var(--ui-dialog-zoom-inv, 0.3333));
                overflow-y: auto;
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
export class HubMenuComponent {
    private readonly save = inject(SaveService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly sceneService = inject(SceneService);
    private readonly dialogService = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);
    protected readonly teamName = signal('Rescue Team');
    protected readonly rankLine = signal('');
    protected readonly bag = signal<{ itemId: string; qty: number }[]>([]);
    protected readonly moves = signal<string[]>([]);

    /** Live info line for the highlighted bag item or move (doc 08). */
    protected readonly infoText = computed(() => {
        const state = this.menuState();
        const idx = this.selectedIndex();
        if (state === 'items') {
            const item = this.bag()[idx];
            return item ? describeItem(item.itemId) : '';
        }
        if (state === 'moves') {
            const move = this.moves()[idx];
            return move ? describeMove(move) : '';
        }
        return '';
    });

    constructor() {
        // The Phaser hub scene reads this to pause walking/interactions
        effect(() => this.hubMenu.setOpen(this.menuState() !== 'closed'));

        this.registerPadActions();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                if (this.dialogService.hasOpenDialogs()) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.navigate(-1);
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.navigate(1);
                        break;
                    case PAD_ACTIONS.CONFIRM:
                        this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                        this.goBack();
                        break;
                }
            });

        this.destroyRef.onDestroy(() => {
            this.menuState.set('closed');
            this.hubMenu.setOpen(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.BACK, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
    }

    @HostListener('document:keydown', ['$event'])
    onGlobalKeydown(event: KeyboardEvent): void {
        if (this.dialogService.hasOpenDialogs()) return;
        if (event.key === 'Tab') {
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
                this.navigate(-1);
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigate(1);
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

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (this.hubMenu.canOpen && !this.hubMenu.canOpen()) return;
            this.menuState.set('main');
            this.selectedIndex.set(0);
            void this.refreshData();
            this.playSound('menuSelect');
        } else {
            this.closeMenu();
        }
    }

    /** Bag/rank/moves snapshot on open — the hub mutates them via dialogs. */
    private async refreshData(): Promise<void> {
        try {
            const [profile, bag, leader] = await Promise.all([
                this.save.getProfile(),
                this.save.getBag(),
                this.save.getLeader(),
            ]);
            const rank = rankForRp(profile.rankPoints);
            this.teamName.set(profile.teamName);
            this.rankLine.set(`${rank.badge} ${rank.name} Rank`);
            this.bag.set(bag);
            this.moves.set(leader?.moves ?? []);
        } catch {
            /* menu still opens; lists stay empty */
        }
    }

    protected selectIndex(index: number): void {
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    protected openItems(): void {
        if (this.bag().length === 0) return;
        this.menuState.set('items');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected openMoves(): void {
        if (this.moves().length === 0) return;
        this.menuState.set('moves');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected openTeam(): void {
        this.closeMenu();
        this.dialogService.open(TeamManagementDialogComponent);
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.open(AudioSettingsDialogComponent);
    }

    /** Show off a move in the square — animated locally, replayed on ghosts. */
    protected useMove(moveName: string): void {
        this.hubMenu.onUseMove?.(moveName);
        this.playSound('menuConfirm');
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    protected getItemName(itemId: string): string {
        return ITEM_CONFIGS[itemId]?.name ?? itemId;
    }

    private navigate(delta: number): void {
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() + delta + max) % max);
        this.playSound('menuSelect');
    }

    private confirmSelection(): void {
        const idx = this.selectedIndex();
        switch (this.menuState()) {
            case 'main':
                if (idx === 0) this.openItems();
                else if (idx === 1) this.openMoves();
                else if (idx === 2) this.openTeam();
                else if (idx === 3) this.openAudioSettings();
                break;
            case 'moves': {
                const move = this.moves()[idx];
                if (move) this.useMove(move);
                break;
            }
            case 'items':
                // View-only: the info panel already shows the highlighted item
                break;
        }
    }

    private goBack(): void {
        if (this.menuState() === 'items' || this.menuState() === 'moves') {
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
                return MAIN_ENTRIES.length;
            case 'items':
                return this.bag().length;
            case 'moves':
                return this.moves().length;
            default:
                return 0;
        }
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            const scene = this.sceneService.getCurrentScene();
            scene?.sound?.play(type, { volume: 0.33 });
        } catch {
            /* sound not loaded — ignore */
        }
    }
}
