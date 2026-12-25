import type {
    ElementRef} from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    afterRenderEffect,
    computed,
    inject,
    signal,
    untracked,
    viewChildren,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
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
 * It is also the window every save meets once in its own camp
 * (`TerrainPickerData.welcome`, owner 2026-12-25).
 *
 * ## Four cards, all in view
 *
 * A pick of one out of four is made by looking from one to the other, so all
 * four stand side by side with a picture each (two by two on an upright
 * phone), and nothing is paged. The picture is the camp in this week's
 * season (`campPicture`); a card whose picture does not load is its words
 * alone. Arrows and the pad walk the cards as in every dialog
 * (`DialogService`). It opens with the current camp focused; where staying is
 * not a pick, that card is `aria-disabled` rather than `disabled` so it CAN
 * hold focus.
 *
 * ## A camp that holds a smaller yard (#6142)
 *
 * A yard keeps its saved size wherever the base goes, so a 19×19 yard moved
 * onto a camp that holds 15×15 is refused past the camp's square and the
 * pieces out there are kept out of sight (`camp-yard-limit.ts`). Such a card
 * says so before the move, in words: both sizes and how many pieces would
 * be hidden.
 */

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
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <!-- No role/aria-label here: the CDK container carries both, and a
             nested dialog role is the bug dialog-accessible-name.spec audits
             for. The frame's own label input is what hands the name up. -->
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="intro" pmdDialogHeader role="note">{{ intro() }}</p>

            <ul class="camps" [attr.aria-label]="t('story.home.terrain.list')">
                @for (row of rows(); track row.id) {
                <li>
                    <button
                        #camp
                        type="button"
                        libGameBtn variant="card" class="card"
                        [disabled]="busy()"
                        [attr.aria-disabled]="row.current && !welcome ? 'true' : null"
                        [attr.aria-current]="row.current ? 'true' : null"
                        (click)="pick(row)">
                        <!-- Decorative: the line under it says what the place is like. -->
                        @if (row.picture; as picture) {
                        <img class="card-picture" [src]="picture" alt="" width="480" height="285" (error)="lost(row.id)" />
                        }
                        <span class="card-name">{{ row.name }}</span>
                        @if (row.current) {
                        <span class="here">{{ t('story.home.terrain.here') }}</span>
                        }
                        <span class="card-blurb">{{ row.blurb }}</span>
                        @if (row.yard) {
                        <span class="card-yard">{{ row.yard }}</span>
                        }
                    </button>
                </li>
                }
            </ul>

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

            .camps {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: repeat(4, minmax(0, 1fr));
                gap: 8px;
            }

            @media (orientation: portrait) {
                .camps {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }
            }

            .camps li {
                display: flex;
                min-width: 0;
            }

            /* Overrides only: the chrome is the global .lib-game-btn's. */
            .card {
                display: flex;
                flex-direction: column;
                align-items: stretch;
                justify-content: flex-start;
                gap: 3px;
                width: 100%;
                min-width: 0;
                padding: 6px;
                text-align: left;
                white-space: normal;
            }

            .card[aria-disabled='true'] {
                cursor: default;
            }

            .card-picture {
                width: 100%;
                height: auto;
                border-radius: 4px;
            }

            .card-name {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold-bright);
            }

            .here {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .card-blurb,
            .card-yard {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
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

    private readonly camps = viewChildren<ElementRef<HTMLButtonElement>>('camp');

    private readonly picked = signal(this.terrains.terrain());
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    /** The saved yard, once read: what the smaller-yard note measures. */
    private readonly yard = signal<Pick<RoomLayout, 'w' | 'h' | 'placed'> | null>(null);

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
            yard: terrain.id === here ? '' : this.yardNote(terrain.id as BaseTerrainId),
            current: terrain.id === here,
            picture: this.noPicture().has(terrain.id) ? null : campPicture(terrain.id, this.today),
        }));
    });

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

    constructor() {
        void this.terrains.savedYard().then(
            yard => this.yard.set(yard),
            // No note is the only cost of a save that will not read here.
            () => undefined,
        );
        // The cursor on the camp the base stands on. After render: in a CDK
        // pane the cards are not there on the first one.
        const opening = afterRenderEffect(() => {
            const camps = this.camps();
            if (camps.length === 0) return;
            const here = untracked(this.rows).findIndex(row => row.current);
            camps[Math.max(0, here)].nativeElement.focus();
            opening.destroy();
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
