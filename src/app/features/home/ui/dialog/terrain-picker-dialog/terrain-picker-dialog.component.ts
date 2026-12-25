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
import { SaveService } from '../../../../../core/services/save/save.service';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { campPicture } from '../../../../../shared/config/pack-seasons.config';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { campYardLimit } from '../../../../../shared/config/home/yard-plots.config';
import { piecesPastLimit, yardPastLimit } from '../../../../../shared/lib/home-layout/camp-yard-limit';
import type { RoomLayout } from '../../../../../shared/lib/home-layout/placement';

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
 * ## The four camps (owner 2026-11-05)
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
 * ## A camp that holds a smaller yard (#6142)
 *
 * A yard keeps its saved size wherever the base goes, so a 19×19 yard moved
 * onto a camp that holds 15×15 is refused past the camp's square and the
 * pieces out there are kept out of sight (`camp-yard-limit.ts`). Such a card
 * says so before the move, in words: both sizes and how many pieces would
 * be hidden. The line exists only when some card needs it, and then every
 * card carries it (a non-breaking space on the rest), for the same stride
 * reason as the water line.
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
    /**
     * The window every save meets once in its own camp (owner 2026-12-25):
     * free, and the camp the base stands on is a pick too. `first` for a
     * player who has just arrived, `again` for one who already lived there.
     */
    welcome?: 'first' | 'again';
}

/** One ground, as a card. */
interface TerrainRow {
    id: BaseTerrainId;
    name: string;
    blurb: string;
    /** The pond note; a non-breaking space on ground that has water. */
    water: string;
    /** The smaller-yard note (#6142); empty when this camp holds the yard. */
    yard: string;
    current: boolean;
    /** The camp in this week's season; null where there is no picture. */
    picture: string | null;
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
        <app-pmd-dialog-frame [label]="title" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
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
                            [attr.aria-disabled]="row.current && !welcome ? 'true' : null"
                            [attr.aria-current]="row.current ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="groundList.pointTo(slot.index)"
                            (focus)="groundList.pointTo(slot.index)"
                            (click)="pick(row)">
                            <!-- Decorative: the line beside it says what the place is like. -->
                            @if (row.picture; as picture) {
                            <img class="card-picture" [src]="picture" alt="" width="480" height="285" (error)="lost(row.id)" />
                            }
                            <span class="card-words">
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
                            @if (yardLines()) {
                            <span class="card-yard">{{ row.yard || blankLine }}</span>
                            }
                            </span>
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
                width: 600px;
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
                height: calc(392px * var(--ui-font-scale, 1));
                max-height: calc(58dvh * var(--ui-dialog-zoom-inv, 0.3333));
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
                align-items: center;
                gap: 10px;
                width: 100%;
                text-align: left;
                padding: 6px 8px;
            }

            .card-picture {
                flex: none;
                width: 134px;
                height: 80px;
                object-fit: cover;
                border-radius: 4px;
            }

            .card-words {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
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
            .card-water,
            .card-yard {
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
    private readonly save = inject(SaveService);
    private readonly document = inject(DOCUMENT);

    private readonly groundList = viewChild<PmdCursorListDirective<TerrainRow>>('groundList');

    private readonly picked = signal(this.terrains.terrain());
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    /** The saved yard, once read: what the smaller-yard note measures. */
    private readonly yard = signal<Pick<RoomLayout, 'w' | 'h' | 'placed'> | null>(null);

    readonly blankLine = BLANK_LINE;

    private readonly moved = this.data?.moved === true;
    readonly welcome = this.data?.welcome;
    readonly price = this.moved || this.welcome ? 0 : this.data?.price ?? 0;
    readonly title = this.t(this.welcome ? 'story.home.terrain.title-welcome' : 'story.home.terrain.title');

    private readonly today = inject(GAME_CLOCK).gameDay();
    /** Pictures that did not load: those cards are words alone. */
    private readonly noPicture = signal<ReadonlySet<string>>(new Set());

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
            yard: terrain.id === here ? '' : this.yardNote(terrain.id as BaseTerrainId),
            current: terrain.id === here,
            picture: this.noPicture().has(terrain.id) ? null : campPicture(terrain.id, this.today),
        }));
    });

    /** Does any card carry the smaller-yard note? Then every card has the line. */
    readonly yardLines = computed(() => this.rows().some(row => row.yard !== ''));

    readonly intro = computed(() => {
        if (this.moved) {
            const here = this.terrains.options().find(terrain => terrain.id === this.picked());
            return this.t('story.home.terrain.intro.moved', { camp: here ? this.t(here.nameKey) : '' });
        }
        if (this.welcome === 'first') return this.t('story.home.terrain.intro.first');
        if (this.welcome) return this.t('story.home.terrain.intro.again');
        return this.price > 0
            ? this.t('story.home.terrain.intro.paid', { price: String(this.price) })
            : this.t('story.home.terrain.intro.free');
    });

    readonly notice = computed(() => this.message() ?? (this.welcome
        ? this.t('story.home.terrain.later', { price: BALANCE.terrainRepickPrice.toLocaleString('en-US') })
        : this.intro()));

    /** Set once focus is parked on the list box, so the card effect runs again. */
    private readonly parked = signal(false);

    constructor() {
        void this.terrains.savedYard().then(
            yard => this.yard.set(yard),
            // No note is the only cost of a save that will not read here.
            () => undefined,
        );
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

    /** What moving onto this camp would do to the yard, or '' when it holds the yard whole. */
    private yardNote(id: BaseTerrainId): string {
        const yard = this.yard();
        if (!yard) return '';
        const limit = campYardLimit(id);
        if (!yardPastLimit(yard, limit)) return '';
        return this.t('story.home.terrain.yard-smaller', {
            lw: String(limit.w),
            lh: String(limit.h),
            w: String(yard.w),
            h: String(yard.h),
            hidden: String(piecesPastLimit(yard, limit).length),
        });
    }

    /** This camp's picture did not load. */
    lost(id: string): void {
        this.noPicture.update(lost => new Set([...lost, id]));
    }

    t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Move the base. Money first, ground second — a failure between them
     * costs the player nothing they can see, and the reverse order moves
     * bases for free (`HomeDeedsService.buy` states the same rule).
     */
    async pick(row: TerrainRow): Promise<void> {
        if (this.busy() || (row.current && !this.welcome)) return;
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
