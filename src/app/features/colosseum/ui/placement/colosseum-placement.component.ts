import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, DestroyRef, afterRenderEffect, computed, effect, inject, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ColosseumPlacementStore } from '../../services/colosseum-placement.store';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { ColosseumHudStore } from '../../services/colosseum-hud.store';
import { fighterAt } from '../../lib/colosseum-formation';

const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The menu's plain items, each labelled `story.colosseum.place.<item>`. */
export type PlacementMenuItem = 'start' | 'move' | 'reset' | 'back';

/** Every menu item: the plain ones, and the toggles labelled by their state (the Final bet, an item at the bell). */
export type PlacementChoice = PlacementMenuItem | 'bet' | 'item';

/** Grid-mode actions, through `LibGamepadService` (the Angular input world). */
const GRID_ACTIONS = {
    up: { name: 'colosseumPlaceUp', keyboard: ['arrowup', 'w'], buttons: [LibGamepadButton.DPAD_UP], dx: 0, dy: -1 },
    down: { name: 'colosseumPlaceDown', keyboard: ['arrowdown', 's'], buttons: [LibGamepadButton.DPAD_DOWN], dx: 0, dy: 1 },
    left: { name: 'colosseumPlaceLeft', keyboard: ['arrowleft', 'a'], buttons: [LibGamepadButton.DPAD_LEFT], dx: -1, dy: 0 },
    right: { name: 'colosseumPlaceRight', keyboard: ['arrowright', 'd'], buttons: [LibGamepadButton.DPAD_RIGHT], dx: 1, dy: 0 },
} as const;
const GRID_PICK = { name: 'colosseumPlacePick', keyboard: ['enter', ' '], buttons: [LibGamepadButton.A] };
const GRID_BACK = { name: 'colosseumPlaceBack', keyboard: ['escape', 'backspace'], buttons: [LibGamepadButton.B] };

/**
 * The Colosseum's placement phase (doc 64 v2 §2.1): before a bout is
 * sealed, the player arranges their army inside its formation area.
 *
 * Two input modes, so the arrows never mean two things at once:
 *
 * - **Menu** (on open): a column of `libGameBtn` buttons in the lib's
 *   strong focus scope (`lib-game-focus-strong`, the same ring the HUD
 *   wears): Start the bout, Move fighters, Reset, Back. Start is first and
 *   takes focus, so the default layout is one press away. The dialog bridge
 *   walks them (arrows, WASD, d-pad), Enter/Space/Ⓐ press one, and Escape
 *   or Ⓑ is Back.
 * - **Grid** (Move fighters): the arrows, WASD or the d-pad walk a cursor
 *   over the area in the arena, which the scene draws in Phaser as a thick,
 *   pulsing gold frame; Enter, Space or Ⓐ picks a fighter up and puts it
 *   down (on another fighter, the two swap); Escape or Ⓑ puts a held
 *   fighter back, then returns to the menu, which takes focus again.
 *
 * Start seals the bout on whatever stands, the default line-up or a moved
 * one: placement is unpriced, and nothing is refused (§2.1 C1).
 *
 * With a seed or an orb in the pouch, the menu offers one at the bell
 * (doc 64 §4.3 S5): a toggle (`aria-pressed`), and with it on, the bout
 * pauses on the item panel before turn 1.
 *
 * On the Final, with a purse above 0, the menu also offers the Final bet
 * (§6.2 B3): double or nothing on the whole purse. Taking it asks first
 * (`DialogService.confirm`, saying what a loss takes); the toggle shows it
 * taken (`aria-pressed`), and Start seals it with the bout. No odds are
 * shown, because none are computed.
 *
 * The pointer works in both: a click on a fighter, then on a tile, moves it
 * (the scene's pointer handlers), and every menu item is clickable. The
 * cursor's tile and its occupant are announced in a polite live region, so
 * the grid is usable by ear as well as by eye.
 *
 * On a phone held upright the panel is a sheet under the canvas
 * (`colosseum-sheet.scss`), so the arena stays in view over it. The grid is
 * walked with the on-screen stick and A there, so while it is up the sheet is
 * short, over those: the cursor's tile, what the buttons do, and a Back that
 * does what B does.
 *
 * Under a dialog that is already up (a party invite) the panel is drawn but
 * takes neither the focus nor the input until the dialog closes.
 */
@Component({
    selector: 'app-colosseum-placement',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdBandSheetDirective],
    styleUrl: '../colosseum-sheet.scss',
    template: `
        @if (store.edit()) {
            <ng-template [appPmdBandSheet]="upright()">
            <section
                #panel
                class="placement lib-game-focus-strong"
                data-testid="colosseum-placement"
                [class.colosseum-sheet]="upright()"
                [class.pmd-band-sheet]="upright()"
                [class.short]="gridSheet()"
                [class.away]="upright() && hud.panel() !== null"
                [attr.data-screen-notice-avoid]="upright() ? '' : null"
                [attr.data-hud-obstacle]="upright() ? '' : null"
                [attr.aria-label]="t('story.colosseum.place.title')"
                (focusin)="onFocusIn()">
                @if (gridSheet()) {
                    <div class="grid-row">
                        <p class="keys" data-testid="colosseum-placement-keys">{{ gridHelp() }}</p>
                        <!-- Never focused by the press: the arrows stay the grid's. -->
                        <button type="button"
                            libGameBtn variant="secondary"
                            data-testid="colosseum-place-grid-back"
                            (mousedown)="$event.preventDefault()"
                            (click)="store.back()">
                            {{ t('story.colosseum.place.back') }}
                        </button>
                    </div>
                } @else {
                    <h2 class="title">{{ t('story.colosseum.place.title') }}</h2>
                    <p class="intro">{{ intro() }}</p>
                    <div class="placement-menu" role="group" [attr.aria-label]="t('story.colosseum.place.menuLabel')">
                        @for (option of options(); track option.value; let first = $first) {
                            <button
                                #choice
                                type="button"
                                libGameBtn
                                [variant]="first ? 'primary' : 'secondary'"
                                [attr.aria-pressed]="option.value === 'bet' ? store.betTaken() : option.value === 'item' ? store.itemAtBell() : null"
                                [attr.data-testid]="'colosseum-place-' + option.value"
                                (click)="onSelected(option.value)"
                                (keydown.escape)="onEscape($event)">
                                {{ option.label }}
                            </button>
                        }
                    </div>
                    @if (store.itemAtBell()) {
                        <p class="bet" role="status" aria-live="polite" data-testid="colosseum-placement-item">{{ t('story.colosseum.items.bellTaken') }}</p>
                    }
                    @if (betText(); as text) {
                        <p class="bet" role="status" aria-live="polite" data-testid="colosseum-placement-bet">{{ text }}</p>
                    }
                    @if (store.mode() === 'grid') {
                        <p class="keys" data-testid="colosseum-placement-keys">{{ gridHelp() }}</p>
                    }
                    <p class="keys">{{ t('story.colosseum.place.gridPointer') }}</p>
                }
                <p class="status" role="status" aria-live="polite" data-testid="colosseum-placement-status">{{ status() }}</p>
            </section>
            </ng-template>
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }
            /* Docked in the right-hand column the scene keeps clear of the
               pit while placing (PLACEMENT_PANEL_PX in colosseum-hud-room.ts). */
            .placement {
                pointer-events: auto;
                position: absolute;
                top: 88px;
                right: 16px;
                width: 408px;
                max-height: calc(var(--ui-box-h, 1080px) - 104px);
                overflow-y: auto;
                box-sizing: border-box;
                padding: 14px 18px;
                /* Near-opaque, like the HUD's bars: the stands run on under
                   the panel and a see-through one shows half the crowd. */
                background: rgba(22, 19, 14, 0.96);
                border: calc(6px * var(--ui-font-scale, 1)) solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: calc(8px * var(--ui-font-scale, 1));
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }
            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }
            .intro,
            .keys,
            .status {
                margin: 6px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1;
            }
            .keys {
                color: var(--pmd-info, #9fd3ff);
            }
            .status {
                color: var(--pmd-gold);
            }
            .bet {
                margin: 10px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1;
                color: var(--pmd-gold);
            }
            .placement-menu {
                display: flex;
                flex-direction: column;
                gap: 8px;
                margin-top: 10px;
            }
            /* The sheet: two columns, so every button is in view over the
               text on a short phone too. */
            .colosseum-sheet .placement-menu {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
            .colosseum-sheet .placement-menu .lib-game-btn:first-child,
            .colosseum-sheet .placement-menu .lib-game-btn:nth-child(n + 4) {
                grid-column: 1 / -1;
            }
            .colosseum-sheet .intro,
            .colosseum-sheet .keys,
            .colosseum-sheet .status,
            .colosseum-sheet .bet {
                line-height: 1.2;
            }
            /* The grid is up: only as tall as its text, off the stick and A. */
            .placement.colosseum-sheet.short {
                bottom: auto;
                padding-bottom: 8px;
            }
            .grid-row {
                display: flex;
                align-items: center;
                gap: 12px;
            }
            .grid-row .keys {
                flex: 1 1 0;
                margin: 0;
            }
        `,
    ],
})
export class ColosseumPlacementComponent {
    protected readonly t = injectText();
    protected readonly store = inject(ColosseumPlacementStore);
    private readonly gamepad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('choice');
    private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
    private readonly dialogs = inject(DialogService);
    protected readonly hud = inject(ColosseumHudStore);

    /** A phone held upright: the panel is a sheet under the canvas (the class docblock). */
    protected readonly upright = inject(TouchDeviceService).isPortraitTouch;
    /** The sheet while the grid has the stick and the buttons: short, and off them. */
    protected readonly gridSheet = computed(() => this.upright() && this.store.mode() === 'grid');

    /** Set for the rest of the press that took the grid back to the menu. */
    private gridBackPress = false;

    /** The menu: Start first (the default line-up is one press away), the Final bet when offered, Back last. */
    private readonly choices = computed<readonly PlacementChoice[]>(() => [
        'start',
        'move',
        'reset',
        ...(this.store.itemsOffered() ? (['item'] as const) : []),
        ...(this.store.finalBet() === null ? [] : (['bet'] as const)),
        'back',
    ]);

    protected readonly options = computed<{ label: string; value: PlacementChoice }[]>(() =>
        this.choices().map(choice => ({ label: this.label(choice), value: choice })),
    );

    /** The bet's state, read out politely as it changes. */
    protected readonly betText = computed(() => {
        const stake = this.store.finalBet();
        if (stake === null) return '';
        return this.store.betTaken()
            ? this.t('story.colosseum.finalBet.taken', { amount: fmt(stake), win: fmt(stake * BALANCE.colosseum.finalBetMultiple) })
            : this.t('story.colosseum.finalBet.lede', { amount: fmt(stake) });
    });

    protected readonly intro = computed(() => {
        const edit = this.store.edit();
        if (!edit) return '';
        return this.t('story.colosseum.place.intro', { depth: BALANCE.colosseum.formationDepth - 1 });
    });

    /**
     * The grid's keys line follows the device the player last USED
     * (`InputDeviceService`), never the lib's `lastDevice`: that flag also
     * answers the virtual pad and an idle connected controller, and showed a
     * mouse-and-keyboard player the d-pad line (owner, 2026-11-01). A finger
     * on the sheet has the on-screen pad under it, so it reads the pad's line.
     */
    protected readonly gridHelp = computed(() => {
        const device = this.inputDevice.device();
        const pad = device === 'gamepad' || (device === 'touch' && this.gridSheet());
        return this.t(pad ? 'story.colosseum.place.gridPad' : 'story.colosseum.place.gridKeys');
    });

    /** The cursor's tile and who stands on it, and what is held. */
    protected readonly status = computed(() => {
        const edit = this.store.edit();
        if (!edit) return '';
        const labels = this.store.labels();
        const here = fighterAt(edit, edit.cursor);
        const front = edit.side === 'red' ? edit.area.x1 : edit.area.x0;
        const tile = this.t('story.colosseum.place.tile', {
            row: edit.cursor.y + 1,
            depth: Math.abs(front - edit.cursor.x) + 1,
            who: here === null ? this.t('story.colosseum.place.empty') : (labels[here] ?? ''),
        });
        if (edit.held === null) return tile;
        return `${this.t('story.colosseum.place.holding', { who: labels[edit.held] ?? '' })} ${tile}`;
    });

    constructor() {
        const destroyRef = inject(DestroyRef);
        const dialogs = this.dialogs;

        // The HUD under this panel claims the dialog bridge's arrows and pad
        // for its own surface, so an arrow here would walk focus out into the
        // HUD's buttons. While the placement is up it claims them on top:
        // in the menu the bridge walks this panel's buttons (Ⓑ is Back); in
        // the grid the panel reads its own keys, so the claim is self-driven
        // and one press never both moves the grid cursor and walks focus.
        // Never taken under an open dialog, which would lose the pad to it:
        // it waits for that to close. So does the claim of a phone turned
        // meanwhile, whose panel is drawn anew.
        let releaseClaim: (() => void) | null = null;
        let claimedEl: HTMLElement | null = null;
        let claimedGrid = false;
        // Nothing stood over the grid when last drawn. A dialog closes inside
        // the press that closes it, and that press is not the grid's.
        let uncovered = false;
        afterRenderEffect(() => {
            const el = this.panel()?.nativeElement ?? null;
            const grid = this.store.mode() === 'grid';
            uncovered = !dialogs.hasOpenDialogs();
            if (releaseClaim && (!el || (uncovered && (claimedEl !== el || claimedGrid !== grid)))) {
                releaseClaim();
                releaseClaim = null;
            }
            if (el && uncovered && !releaseClaim) {
                releaseClaim = dialogs.claimInput({ element: el, cancel: () => this.onBack(), selfDriven: grid });
                claimedEl = el;
                claimedGrid = grid;
            }
        });
        destroyRef.onDestroy(() => releaseClaim?.());
        const all = [...Object.values(GRID_ACTIONS), GRID_PICK, GRID_BACK];
        for (const a of all) this.gamepad.registerAction(a.name, { keyboard: [...a.keyboard], gamepad: { buttons: [...a.buttons] } });
        destroyRef.onDestroy(() => {
            for (const a of all) this.gamepad.unregisterAction(a.name);
        });
        // The actions whose press went to a dialog: held on after it closes,
        // their repeats are not the grid's either.
        const dialogPresses = new Set<string>();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type === 'up') dialogPresses.delete(event.action);
                if (event.type !== 'down' || !this.store.edit() || this.store.mode() !== 'grid') return;
                if (!uncovered || dialogs.hasOpenDialogs()) dialogPresses.add(event.action);
                if (dialogPresses.has(event.action)) return;
                const step = Object.values(GRID_ACTIONS).find(a => a.name === event.action);
                if (step) this.store.move(step.dx, step.dy);
                else if (event.action === GRID_PICK.name) this.store.activate();
                else if (event.action === GRID_BACK.name) {
                    // The menu takes the arrows back in this same press, and
                    // its own Back listens on the same key: that one press
                    // must not also leave the placement.
                    this.gridBackPress = true;
                    setTimeout(() => (this.gridBackPress = false));
                    this.store.back();
                }
            });
        // Back to the menu (Escape or Ⓑ in the grid): the first button takes
        // focus again, so the focus ring is never left on nothing. So does a
        // new placement opening, and a phone turned, which draws them anew.
        // Under an open dialog it waits for that to close. Once given it is
        // not given again, so a dialog opened from the menu (the Final bet's
        // question) leaves the focus on the button that asked.
        const startAsked = computed(() => {
            this.choices();
            this.upright();
            return this.store.mode() === 'menu' && this.store.edit() ? {} : null;
        });
        let given: object | null = null;
        effect(() => {
            const asked = startAsked();
            if (asked === given || (asked && dialogs.hasOpenDialogs())) return;
            given = asked;
            if (asked) queueMicrotask(() => this.buttons()[0]?.nativeElement.focus());
        });
    }

    /** A pointer or Tab into the menu while in grid mode hands the arrows back to it. */
    protected onFocusIn(): void {
        if (this.store.mode() === 'grid') this.store.setMode('menu');
    }

    /** Escape on the menu (the grid's own Escape is a `LibGamepadService` action). */
    protected onEscape(event: Event): void {
        if (this.store.mode() !== 'menu') return;
        event.preventDefault();
        this.onBack();
    }

    /** Escape or Ⓑ on the menu: back to the run's panel, nothing sealed. */
    protected onBack(): void {
        if (this.gridBackPress) return;
        this.store.cancel();
    }

    private label(choice: PlacementChoice): string {
        if (choice === 'item') return this.t(this.store.itemAtBell() ? 'story.colosseum.items.bellDrop' : 'story.colosseum.items.bellOffer');
        if (choice !== 'bet') return this.t(`story.colosseum.place.${choice}`);
        const stake = this.store.finalBet() ?? 0;
        return this.store.betTaken()
            ? this.t('story.colosseum.finalBet.drop')
            : this.t('story.colosseum.finalBet.offer', { amount: fmt(stake) });
    }

    /**
     * The Final bet's toggle. Taking it asks first, saying what a loss takes
     * (§6.2 B3, B5: Marowak raising the stakes, never a casino); leaving it
     * does not.
     */
    private async toggleBet(): Promise<void> {
        const stake = this.store.finalBet();
        if (stake === null) return;
        if (this.store.betTaken()) {
            this.store.setBet(false);
            return;
        }
        const yes = await this.dialogs.confirm({
            title: this.t('story.colosseum.finalBet.title'),
            body: this.t('story.colosseum.finalBet.body', {
                amount: fmt(stake),
                win: fmt(stake * BALANCE.colosseum.finalBetMultiple),
            }),
            confirmLabel: this.t('story.colosseum.finalBet.confirm'),
            cancelLabel: this.t('story.colosseum.finalBet.cancel'),
            defaultTo: 'cancel',
        });
        // The placement may have closed while the question was up.
        if (yes && this.store.finalBet() === stake) this.store.setBet(true);
    }

    protected onSelected(choice: PlacementChoice): void {
        switch (choice) {
            case 'bet':
                void this.toggleBet();
                return;
            case 'item':
                this.store.setItemAtBell(!this.store.itemAtBell());
                return;
            case 'start':
                this.store.confirm();
                return;
            case 'move':
                this.store.setMode('grid');
                // The grid's cursor is drawn in the arena; the DOM focus
                // leaves the menu so its arrows cannot also walk the list.
                (this.panel()?.nativeElement.ownerDocument.activeElement as HTMLElement | null)?.blur();
                return;
            case 'reset':
                this.store.reset();
                return;
            case 'back':
                this.store.cancel();
                return;
        }
    }
}
