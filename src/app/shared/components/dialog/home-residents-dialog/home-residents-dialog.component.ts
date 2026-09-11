import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    HomeResidentsService,
    residentRefusalKey,
} from '../../../../core/services/home/home-residents.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';

/**
 * Who lives here (design doc 22 §7). Chansey's Form 9-C, change of address.
 *
 * Only storage-slot roster members can move in — party members are on
 * expedition by definition — and residents are PURELY cosmetic, so this is
 * never a stat decision, just a "who do you want to come home to" one.
 */
@Component({
    selector: 'app-home-residents-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" [attr.aria-label]="t('story.home.residents.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.residents.title') }}</h2>
            <p class="count" role="status" pmdDialogHeader>
                {{ t('story.home.residents.count', countParams()) }}
            </p>

            <div class="lists">
                <section>
                    <h3 class="section-title">{{ t('story.home.residents.living-here') }}</h3>
                    <ul class="rows">
                        @for (entry of residents(); track entry.id) {
                        <li class="row">
                            <span class="name">{{ entry.species }}</span>
                            <span class="level">Lv{{ entry.level }}</span>
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="actionLabel('story.home.residents.move-out-label', entry)"
                                (click)="moveOut(entry)">
                                {{ t('story.home.residents.move-out') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ t('story.home.residents.nobody') }}</li>
                        }
                    </ul>
                </section>

                <section>
                    <h3 class="section-title">{{ t('story.home.residents.could-move-in') }}</h3>
                    <ul class="rows">
                        @for (entry of candidates(); track entry.id) {
                        <li class="row">
                            <span class="name">{{ entry.species }}</span>
                            <span class="level">Lv{{ entry.level }}</span>
                            <button
                                type="button"
                                class="pmd-button action"
                                [disabled]="full()"
                                [attr.aria-label]="actionLabel('story.home.residents.move-in-label', entry)"
                                (click)="moveIn(entry)">
                                {{ t('story.home.residents.move-in') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ t('story.home.residents.no-candidates') }}</li>
                        }
                    </ul>
                </section>
            </div>

            <div class="footer" pmdDialogFooter>
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
                }
                <button type="button" class="pmd-button action close" (click)="dialogRef.close()">
                    {{ t('story.home.residents.done') }}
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

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .count {
                margin: 2px 0 6px;
                color: var(--pmd-gold-bright);
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .lists {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
            }

            .section-title {
                margin: 6px 0 3px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.empty {
                color: rgba(255, 255, 255, 0.75);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .name {
                flex: 1;
            }

            .level {
                color: rgba(255, 255, 255, 0.7);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 12px;
            }

            .close {
                margin-top: 6px;
                align-self: flex-end;
            }

            .notice {
                margin: 6px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class HomeResidentsDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly service = inject(HomeResidentsService);
    private readonly trans = inject(TranslationService);

    protected readonly residents = signal<PmdRosterEntry[]>([]);
    protected readonly candidates = signal<PmdRosterEntry[]>([]);
    protected readonly capacity = signal(0);
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected full(): boolean {
        return this.residents().length >= this.capacity();
    }

    protected countParams(): Record<string, string> {
        return { used: String(this.residents().length), total: String(this.capacity()) };
    }

    protected async moveIn(entry: PmdRosterEntry): Promise<void> {
        const result = await this.service.assign(entry.id);
        this.notice.set(
            result.ok
                ? this.t('story.home.residents.moved-in', { item: entry.species })
                : this.t(residentRefusalKey(result.reason), { item: entry.species }),
        );
        await this.refresh();
    }

    protected async moveOut(entry: PmdRosterEntry): Promise<void> {
        await this.service.remove(entry.id);
        this.notice.set(this.t('story.home.residents.moved-out', { item: entry.species }));
        await this.refresh();
    }

    protected actionLabel(key: string, entry: PmdRosterEntry): string {
        return this.t(key, { item: entry.species });
    }

    private async refresh(): Promise<void> {
        const [residents, candidates, capacity] = await Promise.all([
            this.service.residents(),
            this.service.candidates(),
            this.service.capacity(),
        ]);
        this.residents.set(residents);
        this.candidates.set(candidates);
        this.capacity.set(capacity);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
