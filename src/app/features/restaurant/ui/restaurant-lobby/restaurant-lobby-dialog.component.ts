import { ChangeDetectionStrategy, Component, ElementRef, Injector, computed, effect, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantLobbyService } from '../../services/restaurant-lobby.service';
import type {
    RestaurantCheckpointEntry,
    RestaurantConfig,
    RestaurantStart,
} from '../../services/restaurant-lobby';
import {
    blueprintChoices,
    blueprintUnlocked,
    dishChoices,
    dishCookable,
    dishUnlocked,
} from '../../services/restaurant-lobby';
import { BALANCE } from '../../../../shared/config/balance.config';
import { dungeonNameById } from '../../../../shared/config/dungeon-registry';
import type { DishDef } from '../../../../shared/config/cafe/recipes.config';
import type { BlueprintDef } from '../../config/restaurant/blueprints';
import type { KitchenAssists, KitchenRunSetup } from '../../lib/kitchen/kitchen-machine';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { openTabAtTop } from '../dialog-top';
import { CafeDishArtComponent } from '../dish-art/cafe-dish-art.component';
import { ASSIST_ROWS } from '../assists/assist-rows';
import { RestaurantAssistsComponent } from '../assists/restaurant-assists.component';
import { RestaurantSignFieldComponent } from '../sign/restaurant-sign-field.component';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import type { PmdTab } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface RestaurantLobbyDialogData {
    /** Our leader's sprite id — what our chef is drawn as (the scene resolved it). */
    selfSpecies: string;
    /** The room on screen, which the draft starts from. */
    blueprintId: string;
    palette: string;
    /** Our café's run facts (doc 45 §13): a start dealt here is a run. */
    run?: KitchenRunSetup;
    /** The head chef's song list (owner 2026-11-26), opened over this dialog. */
    openSongs?: () => void;
}

type LobbyTab = 'blueprint' | 'menu' | 'chefs' | 'continue';
type AssistKey = keyof KitchenAssists;

/**
 * Spinda's chef's table (doc 45 §1.2, §12): pick a layout, a palette and a
 * menu, then cook **Solo** or **Together**.
 *
 * - **Two input worlds, one surface.** Everything is a native button in a
 *   `DialogService` dialog, so keyboard, the pad (the service's focus walk
 *   and A/B) and touch all work without a line of input code here — and
 *   that is why the lobby takes no `DialogService.claimInput`: a claim is
 *   for a panel that is NOT a dialog (fishing's and the Stadium's
 *   overlays), and taking one here would steal B from the dialog it is.
 *   The tabs are the shared `app-pmd-tab-strip`, so LB/RB and Q/E cycle
 *   Blueprint / Menu / Chefs / Continue like every tabbed dialog.
 * - **What you see is the draft or the card, never a blend.** Solo, or the
 *   host at the table, edits the DRAFT; every other chef sees the CARD the
 *   host proposed, read-only, and readies on or vetoes exactly that. The
 *   host's Propose button is live only while the draft differs from the
 *   card, which is the whole "you changed something nobody has seen" cue.
 * - **Every "can't" says why.** A locked dish names the café level that
 *   opens it; an uncookable one says so; a disabled Propose/Start/Solo has
 *   the draft's problem printed beside it (`configProblem`). State is text
 *   plus a glyph — never colour alone (1.4.1).
 * - **One filled button**: Solo, Start for the table's host, Ready for
 *   everybody else at it. The footer stays in view on a phone
 *   (`pinFooter`), and the frame's X, B and Escape are the ways out.
 * - **The status line is a polite live region**: a chef readying, a veto
 *   landing and the card changing are announced where they happen.
 *
 * Closes with the `RestaurantStart` the scene deals from (Solo, or the
 * table's `started`), or with nothing.
 */
@Component({
    selector: 'app-restaurant-lobby-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CafeDishArtComponent, LibGameButtonDirective, PmdDialogFrameComponent, PmdTabStripComponent, RestaurantAssistsComponent, RestaurantSignFieldComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.lobby.title')" scroll="body" [pinFooter]="true">
            <div class="heading-line" pmdDialogHeader data-pmd-frame-split>
                <h2 class="title">{{ t('story.restaurant.lobby.title') }}</h2>
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="tabs"
                    [tabs]="tabs()"
                    [selected]="tab()"
                    (selectedChange)="selectTab($event)"
                    [ariaLabel]="t('story.restaurant.lobby.title')" />
            </div>

            <p class="status" role="status" aria-live="polite">{{ status() }}</p>
            @if (cafeLocked()) {
                <p class="note">{{ t('story.restaurant.lobby.cafeCard') }}</p>
            }

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (tab() === 'chefs') {
                    <div class="panel">
                        <ul class="rows" role="list">
                            @for (seat of lobby.seats(); track seat.id) {
                                <li class="seat">
                                    <span class="pick-name">
                                        {{ seatName(seat.id) }}
                                        @if (seat.id === hostId()) {
                                            <span class="tag">{{ t('story.restaurant.lobby.host') }}</span>
                                        }
                                    </span>
                                    <span class="seat-state" [class.ready]="seat.ready">
                                        <span aria-hidden="true">{{ seat.ready ? '✔' : '…' }}</span>
                                        {{ t(seat.ready ? 'story.restaurant.lobby.ready' : 'story.restaurant.lobby.waiting') }}
                                        @if (lobby.vetoes().includes(seat.id)) {
                                            · {{ t('story.restaurant.lobby.vetoedBy') }}
                                        }
                                    </span>
                                </li>
                            } @empty {
                                <li class="seat">
                                    {{ t(lobby.atTable() ? 'story.restaurant.lobby.noChefs' : 'story.restaurant.lobby.notAtTable') }}
                                </li>
                            }
                        </ul>
                        @if (lobby.spectators().length > 0) {
                            <p class="note">
                                {{ t('story.restaurant.lobby.spectators', { n: lobby.spectators().length }) }}
                            </p>
                        }
                        @if (lobby.atTable()) {
                            <div class="row-actions">
                                @if (!lobby.seated()) {
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary" class="small"
                                        [attr.aria-disabled]="seatsFull() || null"
                                        (click)="sit()">
                                        {{ t('story.restaurant.lobby.sit') }}
                                    </button>
                                } @else {
                                    <button type="button" libGameBtn variant="secondary" class="small" (click)="lobby.stand()">
                                        {{ t('story.restaurant.lobby.stand') }}
                                    </button>
                                }
                                @if (!isSpectating()) {
                                    <button type="button" libGameBtn variant="secondary" class="small" (click)="lobby.spectate()">
                                        {{ t('story.restaurant.lobby.spectate') }}
                                    </button>
                                }
                            </div>
                        }
                    </div>
                } @else if (!shown()) {
                    <p class="note">{{ t('story.restaurant.lobby.waitingForCard', { host: hostName() }) }}</p>
                } @else if (tab() === 'blueprint') {
                    <!-- Where to cook beside how hard it is: both in view at once on a wide screen. -->
                    <div class="columns">
                        <div class="panel">
                            <h3 class="section" id="lobby-layout">{{ t('story.restaurant.lobby.layout') }}</h3>
                            <ul class="rows" role="list" aria-labelledby="lobby-layout">
                                @for (blueprint of blueprints; track blueprint.id) {
                                    <li>
                                        <button
                                            type="button"
                                            libGameBtn variant="card" class="pick"
                                            [attr.aria-pressed]="shown()!.blueprintId === blueprint.id"
                                            [attr.aria-disabled]="!cardEditable() || !layoutOpen(blueprint) || null"
                                            (click)="pickBlueprint(blueprint)">
                                            <span class="pick-mark" aria-hidden="true">
                                                {{ shown()!.blueprintId === blueprint.id ? '●' : '○' }}
                                            </span>
                                            <span class="pick-name">{{ t(blueprint.nameKey) }}</span>
                                            @if (!layoutOpen(blueprint)) {
                                                <span class="pick-why">
                                                    {{ t('story.restaurant.lobby.lockedLevel', { level: blueprint.unlockLevel }) }}
                                                </span>
                                            }
                                        </button>
                                    </li>
                                }
                            </ul>

                            <h3 class="section next">{{ t('story.restaurant.lobby.palette') }}</h3>
                            <div class="stepper">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="small"
                                    [attr.aria-label]="t('story.restaurant.lobby.palettePrev')"
                                    [attr.aria-disabled]="!editable() || lobby.palettes().length < 2 || null"
                                    (click)="stepPalette(-1)">
                                    ◀
                                </button>
                                <span class="stepper-value">{{ paletteName(shown()!.palette) }}</span>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="small"
                                    [attr.aria-label]="t('story.restaurant.lobby.paletteNext')"
                                    [attr.aria-disabled]="!editable() || lobby.palettes().length < 2 || null"
                                    (click)="stepPalette(1)">
                                    ▶
                                </button>
                            </div>
                        </div>

                        <div class="panel">
                            <h3 class="section">{{ t('story.restaurant.lobby.assists') }}</h3>
                            @for (row of assistRows; track row.key) {
                                <div class="stepper">
                                    <span class="stepper-label">{{ t(row.label) }}</span>
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary" class="small"
                                        [attr.aria-label]="t(row.label) + ': ' + t(assistValue(row))"
                                        [attr.aria-disabled]="!editable() || null"
                                        (click)="stepAssist(row.key, row.values.length)">
                                        {{ t(assistValue(row)) }}
                                    </button>
                                </div>
                            }
                            <p class="note">{{ t('story.restaurant.lobby.assistsNote') }}</p>
                            <app-restaurant-assists />
                        </div>

                        <!-- The café's name before day 1 (R18): this save's own sign,
                             which a run dealt from here carries — so only whoever deals
                             (solo, or the table's host) is offered it. -->
                        @if (editable()) {
                            <div class="panel wide">
                                <h3 class="section">{{ t('story.restaurant.sign.heading') }}</h3>
                                <app-restaurant-sign-field
                                    [name]="records.record().cafeName ?? null"
                                    [hint]="t(lobby.atTable() ? 'story.restaurant.sign.lobbyPartyNote' : 'story.restaurant.sign.lobbyNote')"
                                    [announce]="true"
                                    (commit)="renameCafe($event)" />
                                @if (signFailed()) {
                                    <p class="note" role="alert">{{ t('story.restaurant.sign.saveFailed') }}</p>
                                }
                            </div>
                        }
                    </div>
                } @else if (tab() === 'menu') {
                    <div class="menu-head">
                        <p class="note">
                            {{ t('story.restaurant.lobby.menuCount', { n: shown()!.menu.length, min: menuMin, max: menuMax }) }}
                        </p>
                        @if (cardEditable()) {
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="lobby.quickStartMenu()">
                                {{ t('story.restaurant.lobby.quickStart') }}
                            </button>
                        }
                    </div>
                    <ul class="rows dishes" role="list">
                        @for (dish of dishes; track dish.id) {
                            <li>
                                <button
                                    type="button"
                                    libGameBtn variant="card" class="pick"
                                    [attr.aria-pressed]="onMenu(dish)"
                                    [attr.aria-disabled]="!cardEditable() || !dishOpen(dish) || null"
                                    (click)="toggleDish(dish)">
                                    <app-cafe-dish-art [dish]="dish.id" />
                                    <span class="pick-body">
                                        <span class="pick-name">{{ t(dish.nameKey) }}</span>
                                        <span class="pick-desc">{{ dishNote(dish) }}</span>
                                    </span>
                                    <span class="pick-mark" aria-hidden="true">{{ onMenu(dish) ? '✔' : '' }}</span>
                                </button>
                            </li>
                        }
                    </ul>
                } @else {
                    <ul class="rows" role="list">
                        <li>
                            <button
                                type="button"
                                libGameBtn variant="card" class="pick"
                                [attr.aria-pressed]="!shown()!.run?.resume"
                                [attr.aria-disabled]="!cardEditable() || null"
                                (click)="newRun()">
                                <span class="pick-mark" aria-hidden="true">{{ !shown()!.run?.resume ? '●' : '○' }}</span>
                                <span class="pick-name">{{ t('story.restaurant.lobby.newRun') }}</span>
                            </button>
                        </li>
                        @for (entry of lobby.checkpoints(); track entry.runId) {
                            <li>
                                <button
                                    type="button"
                                    libGameBtn variant="card" class="pick"
                                    [attr.aria-pressed]="resuming(entry)"
                                    [attr.aria-disabled]="!cardEditable() || null"
                                    (click)="resume(entry)">
                                    <span class="pick-mark" aria-hidden="true">{{ resuming(entry) ? '●' : '○' }}</span>
                                    <span class="pick-name">
                                        {{ t('story.restaurant.lobby.continueDay', { day: entry.day }) }}
                                    </span>
                                    <span class="pick-why">{{ entry.cooks.join(', ') }}</span>
                                </button>
                            </li>
                        }
                    </ul>
                    @if (lobby.checkpoints().length === 0) {
                        <p class="note">{{ t('story.restaurant.lobby.noCheckpoints') }}</p>
                    }
                    @if (!shown()!.run?.resume) {
                        <button
                            type="button"
                            libGameBtn variant="card" class="pick remix"
                            [attr.aria-pressed]="!!shown()!.run?.remix"
                            [attr.aria-disabled]="!cardEditable() || null"
                            (click)="toggleRemix()">
                            <span class="pick-mark" aria-hidden="true">{{ shown()!.run?.remix ? '✔' : '·' }}</span>
                            <span class="pick-name">{{ t('story.restaurant.lobby.remix') }}</span>
                        </button>
                    }
                }
            </div>

            <!-- One filled button, the next step for whoever is reading; what
                 stops it is said right over it. Leaving is the frame's X. -->
            <div class="actions" pmdDialogFooter>
                @if (problemKey()) {
                    <p class="problem">{{ t(problemKey()!) }}</p>
                }
                @if (!lobby.atTable()) {
                    @if (soloOffered()) {
                        <button
                            type="button"
                            libGameBtn
                            [attr.aria-disabled]="!!lobby.draftProblem() || null"
                            (click)="solo()">
                            {{ t('story.restaurant.lobby.solo') }}
                        </button>
                    }
                    <button type="button" libGameBtn [variant]="soloOffered() ? 'secondary' : 'primary'" (click)="together()">
                        {{ t('story.restaurant.lobby.together') }}
                    </button>
                } @else {
                    @if (lobby.isHost()) {
                        <button
                            type="button"
                            libGameBtn
                            [attr.aria-disabled]="!lobby.canStart() || null"
                            (click)="startTogether()">
                            {{ t('story.restaurant.lobby.start') }}
                        </button>
                    }
                    @if (lobby.seated() && lobby.proposal()) {
                        <button
                            type="button"
                            libGameBtn [variant]="lobby.isHost() ? 'secondary' : 'primary'"
                            [attr.aria-pressed]="lobby.amReady()"
                            (click)="lobby.setReady(!lobby.amReady())">
                            {{ t(lobby.amReady() ? 'story.restaurant.lobby.unready' : 'story.restaurant.lobby.readyUp') }}
                        </button>
                    }
                    @if (lobby.isHost() && lobby.draftUnproposed()) {
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            [attr.aria-disabled]="!lobby.canPropose() || null"
                            (click)="lobby.propose()">
                            {{ t('story.restaurant.lobby.propose') }}
                        </button>
                    }
                    @if (lobby.canVeto()) {
                        <button type="button" libGameBtn variant="secondary" (click)="lobby.veto()">
                            {{ t('story.restaurant.lobby.veto') }}
                        </button>
                    }
                    @if (alone() && soloOffered()) {
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            [attr.aria-disabled]="!!lobby.draftProblem() || null"
                            (click)="solo()">
                            {{ t('story.restaurant.lobby.solo') }}
                        </button>
                    }
                    <button type="button" libGameBtn variant="secondary" (click)="lobby.leaveTable()">
                        {{ t('story.restaurant.lobby.leave') }}
                    </button>
                }
                @if (data.openSongs) {
                    <button type="button" libGameBtn variant="secondary" class="songs apart" (click)="data.openSongs()">
                        {{ t('story.restaurant.songs.open') }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styleUrl: '../cafe-panel.scss',
    styles: [
        `
            app-pmd-dialog-frame {
                width: 600px;
            }

            .tabs {
                flex: 1 1 340px;
            }

            .tab-panel {
                container-type: inline-size;
                min-height: 200px;
                margin-top: var(--ui-space-3);
            }

            .columns {
                display: grid;
                gap: var(--ui-space-4);
            }

            .section.next {
                margin-top: var(--ui-space-5);
            }

            .dishes {
                grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr));
            }

            .menu-head {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: var(--ui-space-2) var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
            }

            .remix {
                height: auto;
                margin-top: var(--ui-space-4);
            }

            .seat,
            .stepper {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                font-size: var(--cafe-body);
                line-height: 1.3;
            }

            .stepper {
                margin-bottom: var(--ui-space-2);
            }

            .stepper-label,
            .stepper-value {
                flex: 1;
            }

            .stepper-value {
                text-align: center;
            }

            .seat-state.ready {
                color: var(--pmd-ok);
            }

            .row-actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3);
                margin-top: var(--ui-space-4);
            }

            .problem {
                flex: 1 0 100%;
                margin: 0;
                font-size: var(--cafe-note);
                line-height: 1.35;
                color: var(--pmd-warn);
            }

            @container (min-width: 440px) {
                .columns {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .columns > .wide {
                    grid-column: 1 / -1;
                }
            }
        `,
    ],
})
export class RestaurantLobbyDialogComponent {
    private readonly dialogRef = inject<DialogRef<RestaurantStart | undefined>>(DialogRef);
    private readonly trans = inject(TranslationService);
    protected readonly data = inject<RestaurantLobbyDialogData>(DIALOG_DATA);
    protected readonly lobby = inject(RestaurantLobbyService);
    protected readonly records = inject(RestaurantRecordsService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly signFailed = signal(false);

    protected readonly blueprints = blueprintChoices();
    protected readonly dishes = dishChoices();
    protected readonly assistRows = ASSIST_ROWS;
    protected readonly menuMin = BALANCE.restaurantLobby.menuMin;
    protected readonly menuMax = BALANCE.restaurantLobby.menuMax;

    protected readonly tab = signal<LobbyTab>('blueprint');
    protected readonly tabs = computed<readonly PmdTab<LobbyTab>[]>(() => [
        { key: 'blueprint', label: this.t('story.restaurant.lobby.tab.blueprint') },
        { key: 'menu', label: this.t('story.restaurant.lobby.tab.menu'), badge: this.shown()?.menu.length },
        { key: 'chefs', label: this.t('story.restaurant.lobby.tab.chefs'), badge: this.lobby.seats().length || undefined },
        { key: 'continue', label: this.t('story.restaurant.lobby.tab.continue') },
    ]);

    /** Solo, or the host at the table, edits; every other chef reads the card. */
    protected readonly editable = computed(() => !this.lobby.atTable() || this.lobby.isHost());
    /** The Zosma café's card is on (doc 75 §3.6): its room, menu and one service are the café's. */
    protected readonly cafeLocked = computed(() => this.lobby.cafeCard() !== null);
    /** The layout, the menu and the run: editable as the rest, unless they are the café's. */
    protected readonly cardEditable = computed(() => this.editable() && !this.cafeLocked());
    protected readonly shown = computed<RestaurantConfig | null>(() =>
        this.editable() ? this.lobby.draft() : this.lobby.proposal(),
    );
    protected readonly hostId = computed(() => this.lobby.state()?.hostId ?? '');
    protected readonly hostName = computed(() => this.seatName(this.hostId()));
    protected readonly alone = computed(() => this.lobby.seats().length <= 1);
    /**
     * Solo, unless this is the Zosma café's crew with somebody else in its
     * room: a second kitchen there would answer the same orders (doc 75 §3.6).
     */
    protected readonly soloOffered = computed(() => !this.cafeLocked() || this.lobby.partyOfOne());
    protected readonly seatsFull = computed(
        () => this.lobby.seats().length >= BALANCE.restaurant.maxChefs,
    );
    protected readonly isSpectating = computed(() =>
        this.lobby.spectators().includes(this.lobby.selfId()),
    );
    /** The draft's problem, shown only to whoever can fix it. */
    protected readonly problemKey = computed(() => (this.editable() ? this.lobby.draftProblem() : null));

    protected readonly status = computed(() => {
        const lobby = this.lobby;
        if (!lobby.atTable()) return this.t('story.restaurant.lobby.status.pick');
        const card = lobby.proposal();
        if (!card) {
            return lobby.isHost()
                ? this.t('story.restaurant.lobby.status.propose')
                : this.t('story.restaurant.lobby.status.waitCard', { host: this.hostName() });
        }
        const seats = lobby.seats();
        const ready = seats.filter(seat => seat.ready).length;
        if (lobby.vetoes().length > 0) {
            return this.t('story.restaurant.lobby.status.vetoes', {
                n: lobby.vetoes().length,
                m: lobby.vetoesNeeded(),
            });
        }
        if (seats.length > 0 && ready === seats.length) {
            return lobby.isHost()
                ? this.t('story.restaurant.lobby.status.allReadyHost')
                : this.t('story.restaurant.lobby.status.allReady', { host: this.hostName() });
        }
        return this.t('story.restaurant.lobby.status.ready', { n: ready, m: seats.length });
    });

    constructor() {
        if (!this.lobby.atTable()) this.lobby.resetDraft(this.data.blueprintId, this.data.palette);

        // The table started: every seated chef's dialog closes on the same
        // payload, read off the same `started` event. Closed from a microtask:
        // closing destroys this view, and doing that from inside its own
        // effect, mid change detection, left Angular walking a destroyed
        // view ("view[EFFECTS] is not iterable" on every chef at Start).
        let closing = false;
        effect(() => {
            const start = this.lobby.start();
            if (!start || closing) return;
            closing = true;
            queueMicrotask(() => this.dialogRef.close(start));
        });

        // Walking away from the table is standing up from it — unless it has
        // started, when the table's work is done and the kitchen has the room.
        this.dialogRef.closed.subscribe(() => this.lobby.leaveTable());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected seatName(peer: string): string {
        return this.lobby.nameOf(peer) ?? this.t('story.restaurant.lobby.you');
    }

    protected paletteName(id: string): string {
        return dungeonNameById(key => this.t(key), id) ?? id;
    }

    protected layoutOpen(blueprint: BlueprintDef): boolean {
        return blueprintUnlocked(blueprint, this.lobby.unlocks());
    }

    protected dishOpen(dish: DishDef): boolean {
        const card = this.shown();
        return (
            dishUnlocked(dish, this.lobby.unlocks()) && !!card && dishCookable(card.blueprintId, dish.id)
        );
    }

    protected onMenu(dish: DishDef): boolean {
        return this.shown()?.menu.includes(dish.id) ?? false;
    }

    /** Why a dish cannot go on the menu — or its tier, when it can. */
    protected dishNote(dish: DishDef): string {
        if (!dishUnlocked(dish, this.lobby.unlocks())) {
            return this.t('story.restaurant.lobby.lockedLevel', { level: dish.tier });
        }
        const card = this.shown();
        if (card && !dishCookable(card.blueprintId, dish.id)) {
            return this.t('story.restaurant.lobby.uncookable');
        }
        return '★'.repeat(dish.tier + 1);
    }

    /** By run id, not identity: every draft edit is a fresh clone of the card. */
    protected resuming(entry: RestaurantCheckpointEntry): boolean {
        return this.shown()?.run?.resume?.['runId'] === entry.runId;
    }

    // ─── edits (the draft only) ───

    protected pickBlueprint(blueprint: BlueprintDef): void {
        if (!this.cardEditable() || !this.layoutOpen(blueprint)) return;
        // A new layout keeps the dishes it can still cook.
        this.lobby.editDraft(draft => ({
            ...draft,
            blueprintId: blueprint.id,
            menu: draft.menu.filter(id => dishCookable(blueprint.id, id)),
        }));
    }

    protected stepPalette(step: 1 | -1): void {
        const palettes = this.lobby.palettes();
        if (!this.editable() || palettes.length < 2) return;
        this.lobby.editDraft(draft => {
            const at = Math.max(0, palettes.indexOf(draft.palette));
            return { ...draft, palette: palettes[(at + step + palettes.length) % palettes.length] };
        });
    }

    /** The row's current level key; a level the table does not know reads as the first. */
    protected assistValue(row: (typeof ASSIST_ROWS)[number]): string {
        const level = this.shown()?.assists[row.key] ?? 0;
        return level >= 0 && level < row.values.length ? row.values[level] : row.values[0];
    }

    protected stepAssist(key: AssistKey, count: number): void {
        if (!this.editable()) return;
        this.lobby.editDraft(draft => ({
            ...draft,
            assists: { ...draft.assists, [key]: (draft.assists[key] + 1) % count },
        }));
    }

    protected toggleDish(dish: DishDef): void {
        if (!this.cardEditable() || !this.dishOpen(dish)) return;
        this.lobby.editDraft(draft => {
            if (draft.menu.includes(dish.id)) {
                return { ...draft, menu: draft.menu.filter(id => id !== dish.id) };
            }
            if (draft.menu.length >= this.menuMax) return draft;
            return { ...draft, menu: [...draft.menu, dish.id] };
        });
    }

    protected newRun(): void {
        if (!this.cardEditable()) return;
        this.lobby.editDraft(draft => {
            const next = { ...draft };
            if (draft.run?.remix) next.run = { remix: true };
            else delete next.run;
            return next;
        });
    }

    protected toggleRemix(): void {
        if (!this.cardEditable()) return;
        this.lobby.editDraft(draft => {
            const next = { ...draft };
            if (draft.run?.remix) delete next.run;
            else next.run = { remix: true };
            return next;
        });
    }

    /** Continue a run: its layout and palette come with it (§13.4). */
    protected resume(entry: RestaurantCheckpointEntry): void {
        if (!this.cardEditable()) return;
        this.lobby.editDraft(draft => ({
            ...draft,
            blueprintId: entry.blueprintId,
            palette: entry.palette,
            run: { resume: entry.checkpoint },
        }));
    }

    protected selectTab(tab: LobbyTab): void {
        this.tab.set(tab);
        openTabAtTop(this.host.nativeElement, this.injector);
    }

    // ─── the footer ───

    protected sit(): void {
        if (!this.seatsFull()) this.lobby.sit();
    }

    /** This save's café, renamed from the Blueprint tab (R18). */
    protected async renameCafe(name: string): Promise<void> {
        const result = await this.records.renameCafe(name);
        this.signFailed.set(!result.ok);
    }

    /**
     * Our café's run facts as they stand NOW: the sign may have been renamed
     * on the Blueprint tab since the scene opened this dialog.
     */
    private runFacts(): KitchenRunSetup | undefined {
        const run = this.data.run;
        if (!run) return undefined;
        const facts: KitchenRunSetup = { ...run };
        delete facts.sign;
        const sign = this.records.record().cafeName;
        if (sign) facts.sign = sign;
        return facts;
    }

    protected solo(): void {
        const start = this.lobby.solo(this.data.selfSpecies, this.runFacts());
        if (start) this.dialogRef.close(start);
    }

    protected together(): void {
        this.lobby.joinTable();
        this.selectTab('chefs');
    }

    protected startTogether(): void {
        this.lobby.startTogether(this.data.selfSpecies, this.runFacts());
    }
}
