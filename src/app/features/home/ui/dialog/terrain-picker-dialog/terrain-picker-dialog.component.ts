import {
    ChangeDetectionStrategy,
    Component,
    afterRenderEffect,
    computed,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { HomeTerrainService } from '../../../services/home-terrain.service';
import { TownPaymentService } from '../../../../../core/services/town-payment/town-payment.service';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * "Which ground?" (design doc 33 §3, W5a).
 *
 * The deed asks it once, for free, the moment Persian hands over the cabin —
 * a base is a terrain before it is anything else, and being asked at the
 * counter you paid at is better than finding a picker on a menu later. After
 * that it is a Wares row at `BALANCE.terrainRepickPrice`, which is the same
 * dialog with a price on the button.
 *
 * ## What the rows say
 *
 * A name, a line about what standing there is like, and — on ground with no
 * water — the line that says where the pond went. That last one is not
 * decoration: the pond is a station the player HAS, and picking the forest
 * takes it off their base. A feature that disappears with a choice has to be
 * named in the choice (doc 19 §7), and "Whiscash keeps his pier on the
 * Landing" is a truthful answer rather than a loss.
 *
 * ## The seven camps (owner 2026-11-05)
 *
 * One list, and only the camps (`HomeTerrainService.options`). It was two
 * linked lists for a while (#2613: habitats on the left, their grounds on
 * the right), because every friend area was offered too and one list put
 * the far end 64 presses away. A base stands only on a camp now — the
 * ground the 3D camp view is built for — so the friend areas are Friend
 * Areas (doc 65) and not grounds, and seven rows need no second list.
 *
 * It opens with the current ground focused. That card is `aria-disabled`
 * rather than `disabled` so it CAN hold focus — a disabled button cannot,
 * and the row would hand focus to the list box.
 *
 * The list is windowed (`pageSize="auto"`, `scroll="none"` on the frame —
 * doc 29 §7a/§7b), and every row is one button, so it is a list and not a
 * grid.
 */

/**
 * The placeholder the water line renders when there is nothing to say.
 *
 * A non-breaking space rather than an empty string: an empty inline box has
 * no line box, so the card would be one line shorter than its neighbours and
 * the measured window would divide the pane by the wrong stride.
 */
const BLANK_LINE = '\u00a0';

export interface TerrainPickerData {
    /**
     * Poké this pick costs, paid from carried money. Omitted (or 0) is the
     * deed's free first choice — which is also the only time the dialog
     * cannot be cancelled into "no ground at all", because there is always a
     * terrain: not choosing keeps the default.
     */
    price?: number;
    /**
     * The one free re-pick owed to a save that stood on a ground that is no
     * longer offered (a home zone, before 2026-11-05): the intro says why it
     * is asking. Free, whatever `price` says.
     */
    moved?: boolean;
}

/** One ground, as a card. */
interface TerrainRow {
    id: BaseTerrainId;
    name: string;
    blurb: string;
    /** The pond note; a non-breaking space on ground that has water. */
    water: string;
    current: boolean;
}

@Component({
    selector: 'app-terrain-picker-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <!-- No role/aria-label here: the CDK container carries both, and a
             nested dialog role is the bug dialog-accessible-name.spec audits
             for. The frame's own label input is what hands the name up. -->
        <app-pmd-dialog-frame [label]="t('story.home.terrain.title')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.terrain.title') }}</h2>
            <p class="intro" pmdDialogHeader role="note">{{ intro() }}</p>

            <div class="pane">
                <ul
                    class="rows"
                    [appPmdCursorList]="rows()"
                    pageSize="auto"
                    #groundList="appPmdCursorList"
                    cdkFocusInitial
                    [ariaLabel]="t('story.home.terrain.list')">
                    @for (slot of groundList.window(); track slot.item.id) { @let row = slot.item;
                    <li class="row" [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="card"
                            [class.current]="row.current"
                            [disabled]="busy()"
                            [attr.aria-disabled]="row.current ? 'true' : null"
                            [attr.aria-current]="row.current ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="groundList.pointTo(slot.index)"
                            (focus)="groundList.pointTo(slot.index)"
                            (click)="pick(row)">
                            <span class="card-name">
                                {{ row.name }}
                                @if (row.current) {
                                <span class="here">{{ t('story.home.terrain.here') }}</span>
                                }
                            </span>
                            <span class="card-blurb">{{ row.blurb }}</span>
                            <!-- Always rendered, a non-breaking space when
                                 this ground HAS water: a window measures ONE
                                 row stride, and a card a line shorter than
                                 its neighbours breaks it (doc 29 §3.6). -->
                            <span class="card-water">{{ row.water }}</span>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="groundList" />
            </div>

            <div class="footer" pmdDialogFooter>
                <p class="notice" role="status">{{ notice() }}</p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
                max-width: calc(min(94dvw, var(--pmd-dialog-room-w, 94dvw)) * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(min(85dvh, var(--pmd-dialog-room-h, 85dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .intro {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            /* Definite, never derived from the rows it measures (doc 29 §3.6). */
            .pane {
                display: flex;
                flex-direction: column;
                min-width: 0;
                height: calc(260px * var(--ui-font-scale, 1));
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 0;
                overflow: hidden;
            }

            .row {
                margin: 0 0 4px;
            }

            /* Overrides only — the chrome is the global .lib-game-btn's. */
            .card {
                display: flex;
                flex-direction: column;
                gap: 2px;
                width: 100%;
                text-align: left;
                padding: 6px 8px;
            }

            .card[aria-disabled='true'] {
                cursor: default;
            }

            .card-name {
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .here {
                margin-left: 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold);
            }

            .card-blurb,
            .card-water {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .card-water {
                opacity: 0.8;
            }

            .footer {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 6px;
            }

            .notice {
                flex: 1;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
        `,
    ],
})
export class TerrainPickerDialogComponent {
    readonly dialogRef = inject<DialogRef<BaseTerrainId | undefined>>(DialogRef);
    private readonly data = inject<TerrainPickerData | undefined>(DIALOG_DATA, {
        optional: true,
    });
    private readonly trans = inject(TranslationService);
    private readonly terrains = inject(HomeTerrainService);
    /** The Wares' price is a town price: the bag, then the Persian Bank after a line. */
    private readonly till = inject(TownPaymentService);
    private readonly document = inject(DOCUMENT);

    private readonly groundList = viewChild<PmdCursorListDirective<TerrainRow>>('groundList');

    private readonly picked = signal(this.terrains.terrain());
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    private readonly moved = this.data?.moved === true;
    readonly price = this.moved ? 0 : this.data?.price ?? 0;

    /** Every camp on offer, in the registry's order. */
    readonly rows = computed<TerrainRow[]>(() => {
        const here = this.picked();
        return this.terrains.options().map(terrain => ({
            id: terrain.id as BaseTerrainId,
            name: this.t(terrain.nameKey),
            blurb: this.t(terrain.blurbKey),
            water: terrain.water
                ? BLANK_LINE
                : this.t('story.home.terrain.pond-elsewhere'),
            current: terrain.id === here,
        }));
    });

    readonly intro = computed(() => {
        if (this.moved) {
            const here = this.terrains.options().find(terrain => terrain.id === this.picked());
            return this.t('story.home.terrain.intro.moved', { camp: here ? this.t(here.nameKey) : '' });
        }
        return this.price > 0
            ? this.t('story.home.terrain.intro.paid', { price: String(this.price) })
            : this.t('story.home.terrain.intro.free');
    });

    readonly notice = computed(() => this.message() ?? this.intro());

    /** Set once focus is parked on the list box, so the card effect runs again. */
    private readonly parked = signal(false);

    constructor() {
        // The cursor on the current ground, and focus on its card. After
        // render, and reading the rows the list is BOUND to: a plain effect
        // runs before the list's inputs exist. Focus parked on the list box
        // (the opening, below) goes on to the cursor row from here.
        afterRenderEffect(() => {
            const list = this.groundList();
            if (!list) return;
            const rows = list.items();
            this.parked();
            untracked(() => {
                list.moveTo(Math.max(0, rows.findIndex(row => row.current)));
                if (this.document.activeElement === list.element) list.focusCursor();
            });
        });
        // Park focus on the list box once the list exists (in a CDK pane that
        // is not the first render after construction). A button would be the
        // WRONG card for a render, and the CDK's own autofocus is pointed at
        // the same box (cdkFocusInitial), so whichever runs last, the effect
        // above moves focus from the box to the current ground's card.
        const opening = afterRenderEffect({
            write: () => {
                const list = this.groundList();
                if (!list) return;
                untracked(() => {
                    list.element.focus();
                    this.parked.set(true);
                });
                opening.destroy();
            },
        });
    }

    t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Move the base. Money first, ground second — a failure between them
     * costs the player nothing they can see, and the reverse order moves
     * bases for free (`HomeDeedsService.buy` states the same rule).
     * The money is the till's (`TownPaymentService`): a short bag is topped
     * up from the Persian Bank once the player agrees to the line; a
     * declined line moves nothing and says nothing.
     */
    async pick(row: TerrainRow): Promise<void> {
        if (this.busy() || row.current) return;
        this.busy.set(true);
        try {
            if (this.price > 0) {
                const paid = await this.till.payAtCounter(this.price, row.name);
                if (!paid.ok) {
                    if (paid.reason === 'short') this.message.set(this.t('story.home.terrain.too-poor'));
                    return;
                }
            }
            await this.terrains.choose(row.id);
            this.picked.set(row.id);
            this.dialogRef.close(row.id);
        } catch {
            // A save that will not take the write leaves the base where it
            // was; say so rather than close on a move that did not happen.
            this.message.set(this.t('story.home.terrain.failed'));
        } finally {
            this.busy.set(false);
        }
    }
}
