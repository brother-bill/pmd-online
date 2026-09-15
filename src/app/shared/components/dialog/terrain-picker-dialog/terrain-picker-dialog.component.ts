import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { SaveService } from '../../../../core/services/save/save.service';
import type { TerrainId } from '../../../config/terrain-registry';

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
 * A name, a line about what standing there is like, and — on the five camps
 * with no water — the line that says where the pond went. That last one is
 * not decoration: the pond is a station the player HAS, and picking the
 * forest takes it off their base. A feature that disappears with a choice
 * has to be named in the choice (doc 19 §7), and "Whiscash keeps his pier on
 * the Landing" is a truthful answer rather than a loss.
 *
 * One windowed cursor list, `pageSize="auto"`, `scroll="none"` on the frame
 * — doc 29 §7a/§7b's shape, the same as the visiting sign next door. Every
 * row is one button, so it is a list and not a grid.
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

/** One camp, as a card. */
interface TerrainRow {
    id: TerrainId;
    name: string;
    blurb: string;
    /** The pond note; a non-breaking space on a camp that has water. */
    water: string;
    current: boolean;
}

@Component({
    selector: 'app-terrain-picker-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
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
                    #list="appPmdCursorList"
                    [ariaLabel]="t('story.home.terrain.title')">
                    @for (slot of list.window(); track slot.item.id) { @let row = slot.item;
                    <li class="row" [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            class="pmd-button card"
                            [class.current]="row.current"
                            [disabled]="busy() || row.current"
                            [attr.aria-current]="row.current ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="list.pointTo(slot.index)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="pick(row)">
                            <span class="card-name">
                                {{ row.name }}
                                @if (row.current) {
                                <span class="here">{{ t('story.home.terrain.here') }}</span>
                                }
                            </span>
                            <span class="card-blurb">{{ row.blurb }}</span>
                            <!-- Always rendered, a non-breaking space when
                                 this camp HAS water: a window measures ONE row
                                 stride, and a card a line shorter than its
                                 neighbours breaks it (doc 29 §3.6). -->
                            <span class="card-water">{{ row.water }}</span>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </div>

            <div class="footer" pmdDialogFooter>
                <p class="notice" role="status">{{ notice() }}</p>
                <button type="button" class="pmd-button action" (click)="dialogRef.close()">
                    {{ t('story.home.terrain.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
                max-height: calc(85dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* This heading's ja value is CJK, which the 80-codepoint game
               font does not carry — so the line is sized by a FALLBACK face
               whose box is roughly twice as tall, and the global h2.title
               line-height of 0.625 would halve it. Its own box, stated next
               to the text that needs it (ui-scale.config.spec audits exactly
               this). Selector specific enough (0,2,2) to beat the global rule
               outright rather than bet on stylesheet order. */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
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

            /* Definite, never derived from the rows it measures (doc 29 §3.6). */
            .pane {
                display: flex;
                flex-direction: column;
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

            /* Overrides only — the chrome is the global .pmd-button's. */
            .card {
                display: flex;
                flex-direction: column;
                gap: 2px;
                width: 100%;
                text-align: left;
                padding: 6px 8px;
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

    private readonly picked = signal(this.terrains.terrain());
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    readonly price = this.data?.price ?? 0;

    readonly rows = computed<TerrainRow[]>(() => {
        const here = this.picked();
        return this.terrains.options().map(terrain => ({
            id: terrain.id,
            name: this.t(terrain.nameKey),
            blurb: this.t(terrain.blurbKey),
            water: terrain.water
                ? BLANK_LINE
                : this.t('story.home.terrain.pond-elsewhere'),
            current: terrain.id === here,
        }));
    });

    readonly intro = computed(() =>
        this.price > 0
            ? this.t('story.home.terrain.intro.paid', { price: String(this.price) })
            : this.t('story.home.terrain.intro.free'),
    );

    readonly notice = computed(() => this.message() ?? this.intro());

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
