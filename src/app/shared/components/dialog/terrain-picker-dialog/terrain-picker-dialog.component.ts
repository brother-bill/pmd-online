import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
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
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { TERRAIN_HABITATS, terrainHabitat } from '../../../config/terrain-registry';
import type { TerrainHabitat, TerrainId } from '../../../config/terrain-registry';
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
 * ## Two lists (#2613)
 *
 * With every friend area offered there are ~65 grounds, and one list put the
 * far end 64 presses away. So the dialog is two linked cursor lists in one
 * frame (`PmdDialogLists`: Left/Right switch between them): HABITATS on the
 * left — Camps, then each home zone's first zone tag (`terrainHabitat`) with
 * a count — and the GROUNDS of the habitat under the left cursor on the
 * right. The habitat is derived from that cursor, never stored beside it, so
 * every way the cursor moves (arrows, Home/End, the page keys, a tap) moves
 * the right list with it. Enter or a tap on a habitat carries focus across.
 *
 * It opens on the current ground's habitat with the current ground focused.
 * That card is `aria-disabled` rather than `disabled` so it CAN hold focus —
 * a disabled button cannot, and the row would hand focus to the list box.
 *
 * Both lists are windowed (`pageSize="auto"`, `scroll="none"` on the frame —
 * doc 29 §7a/§7b), and every row is one button, so they are lists and not
 * grids.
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
}

/** One ground, as a card. */
interface TerrainRow {
    id: TerrainId;
    habitat: TerrainHabitat;
    name: string;
    blurb: string;
    /** The pond note; a non-breaking space on ground that has water. */
    water: string;
    current: boolean;
}

/** One habitat, as a row of the left list. */
interface HabitatRow {
    id: TerrainHabitat;
    label: string;
    count: number;
    /** The row's accessible name: the label with its count spelled out. */
    aria: string;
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

            <div class="lists">
                <div class="pane habitats-pane">
                    <ul
                        class="habitats"
                        [appPmdCursorList]="habitats()"
                        pageSize="auto"
                        #habitatList="appPmdCursorList"
                        [ariaLabel]="t('story.home.terrain.habitat-list')">
                        @for (slot of habitatList.window(); track slot.item.id) { @let row = slot.item;
                        <li class="habitat-row" [appPmdCursorRow]="slot">
                            <!-- No pointerenter: hovering on the way to the
                                 right list must not change what it shows. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="habitat"
                                [attr.aria-label]="row.aria"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (focus)="habitatList.pointTo(slot.index)"
                                (click)="openHabitat(slot.index)">
                                <span class="habitat-name">{{ row.label }}</span>
                                <span class="habitat-count">{{ row.count }}</span>
                            </button>
                        </li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="habitatList" />
                </div>

                <div class="pane grounds-pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="grounds()"
                        pageSize="auto"
                        #groundList="appPmdCursorList"
                        cdkFocusInitial
                        [ariaLabel]="groundsLabel()">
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
            </div>

            <div class="footer" pmdDialogFooter>
                <p class="notice" role="status">{{ notice() }}</p>
                <button type="button" libGameBtn variant="secondary" class="action" (click)="dialogRef.close()">
                    {{ t('story.home.terrain.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
                max-width: calc(94dvw * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(85dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .intro {
                margin: 0 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            /* Side by side on every screen, portrait too: Left/Right is what
               moves between them, so that is where they stand. */
            .lists {
                display: flex;
                gap: 8px;
            }

            /* Definite, never derived from the rows it measures (doc 29 §3.6). */
            .pane {
                display: flex;
                flex-direction: column;
                min-width: 0;
                height: calc(260px * var(--ui-font-scale, 1));
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .habitats-pane {
                flex: 0 0 34%;
            }

            .grounds-pane {
                flex: 1 1 0;
            }

            .habitats,
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 0;
                overflow: hidden;
            }

            .habitat-row,
            .row {
                margin: 0 0 4px;
            }

            /* Overrides only — the chrome is the global .lib-game-btn's. */
            .habitat {
                display: flex;
                align-items: baseline;
                gap: 6px;
                width: 100%;
                text-align: left;
                padding: 5px 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            /* The habitat the right list is showing, while focus is over
               there: a bar on its edge, not a border, so it never reads as
               the focus ring two cards away. */
            .habitat-row.pmd-cursor-active .habitat {
                color: var(--pmd-gold-bright);
                box-shadow: inset 4px 0 0 var(--pmd-gold);
            }

            .habitat-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .habitat-count {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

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
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .card-blurb,
            .card-water {
                font-size: calc(10px * var(--ui-font-scale, 1));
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
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .action {
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px 10px;
            }
        `,
    ],
})
export class TerrainPickerDialogComponent {
    readonly dialogRef = inject<DialogRef<TerrainId | undefined>>(DialogRef);
    private readonly data = inject<TerrainPickerData | undefined>(DIALOG_DATA, {
        optional: true,
    });
    private readonly trans = inject(TranslationService);
    private readonly terrains = inject(HomeTerrainService);
    private readonly save = inject(SaveService);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);

    private readonly habitatList = viewChild<PmdCursorListDirective<HabitatRow>>('habitatList');
    private readonly groundList = viewChild<PmdCursorListDirective<TerrainRow>>('groundList');

    private readonly picked = signal(this.terrains.terrain());
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    readonly price = this.data?.price ?? 0;

    /** Every ground on offer, in the registry's order, each with its habitat. */
    readonly rows = computed<TerrainRow[]>(() => {
        const here = this.picked();
        return this.terrains.options().map(terrain => ({
            id: terrain.id,
            habitat: terrainHabitat(terrain.id),
            name: this.t(terrain.nameKey),
            blurb: this.t(terrain.blurbKey),
            water: terrain.water
                ? BLANK_LINE
                : this.t('story.home.terrain.pond-elsewhere'),
            current: terrain.id === here,
        }));
    });

    /** The habitats that hold at least one ground, in `TERRAIN_HABITATS` order. */
    readonly habitats = computed<HabitatRow[]>(() => {
        const rows = this.rows();
        return TERRAIN_HABITATS.flatMap(id => {
            const count = rows.filter(row => row.habitat === id).length;
            if (count === 0) return [];
            const label = this.habitatLabel(id);
            return [{
                id,
                label,
                count,
                aria: this.t('story.home.terrain.habitat-count', { habitat: label, count: String(count) }),
            }];
        });
    });

    /** Where the base stands now — what the left list opens on. */
    private readonly homeHabitat = terrainHabitat(this.terrains.terrain());

    /**
     * The habitat under the left list's cursor. Before the list exists (and
     * in a component built without a view) it is the current ground's.
     */
    readonly habitat = computed<TerrainHabitat>(() => {
        const list = this.habitatList();
        if (!list) return this.homeHabitat;
        return this.habitats()[list.cursor()]?.id ?? this.homeHabitat;
    });

    /** The right list: the grounds of the habitat on the left. */
    readonly grounds = computed(() => this.rows().filter(row => row.habitat === this.habitat()));

    /**
     * The right list's name, and so the footer pager's label while it is the
     * active list: the habitat alone. "Grounds: Mountains" did not fit the
     * pager on a portrait phone.
     */
    readonly groundsLabel = computed(() => this.habitatLabel(this.habitat()));

    readonly intro = computed(() =>
        this.price > 0
            ? this.t('story.home.terrain.intro.paid', { price: String(this.price) })
            : this.t('story.home.terrain.intro.free'),
    );

    readonly notice = computed(() => this.message() ?? this.intro());

    constructor() {
        // A new habitat on the left starts the right list at its top — or on
        // the current ground, when this is the habitat it stands in. After
        // render, and reading the rows the list is BOUND to: a plain effect
        // runs before the lists' inputs exist, and the computed rows run one
        // render ahead of the list (a cursor clamped to the old habitat's
        // length would land on the wrong card).
        afterRenderEffect(() => {
            const list = this.groundList();
            if (!list) return;
            const rows = list.items();
            untracked(() => {
                list.moveTo(Math.max(0, rows.findIndex(row => row.current)));
                // Focus parked on the list box (the opening, below) goes on to
                // the cursor row once the rows on screen are this habitat's.
                if (this.document.activeElement === list.element && rows === this.grounds()) {
                    list.focusCursor();
                }
            });
        });
        // Open on the current ground's habitat, once both lists exist (in a
        // CDK pane that is not the first render after construction). Focus is
        // parked on the grounds list box until the effect above can hand it
        // to the card: a button would be the WRONG card for a render, and the
        // CDK's own autofocus is pointed at the same box (cdkFocusInitial),
        // because its first-tabbable pick runs after this and would focus the
        // stale Camps row — whose focus handler moves the cursor back.
        const opening = afterRenderEffect({
            write: () => {
                const habitats = this.habitatList();
                const grounds = this.groundList();
                if (!habitats || !grounds) return;
                untracked(() => {
                    const index = this.habitats().findIndex(row => row.id === this.homeHabitat);
                    habitats.moveTo(Math.max(0, index));
                    grounds.element.focus();
                });
                opening.destroy();
            },
        });
    }

    t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private habitatLabel(id: TerrainHabitat): string {
        return id === 'camps'
            ? this.t('story.home.terrain.groups.camps')
            : this.t(`story.home.terrain.habitats.${id}`);
    }

    /** Enter, A or a tap on a habitat: show it, and take focus across to it. */
    openHabitat(index: number): void {
        this.habitatList()?.pointTo(index);
        afterNextRender({ write: () => this.groundList()?.focusCursor() }, { injector: this.injector });
    }

    /**
     * Move the base. Money first, ground second — a failure between them
     * costs the player nothing they can see, and the reverse order moves
     * bases for free (`HomeDeedsService.buy` states the same rule).
     */
    async pick(row: TerrainRow): Promise<void> {
        if (this.busy() || row.current) return;
        this.busy.set(true);
        try {
            if (this.price > 0 && !(await this.save.spendMoney(this.price))) {
                this.message.set(this.t('story.home.terrain.too-poor'));
                return;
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
