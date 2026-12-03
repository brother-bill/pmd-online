import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { EvolutionSceneService } from '../../../services/evolution-scene.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import {
    LUMINOUS_RIBBON_ID,
    evolutionOptionsFor,
} from '../../../../dungeon/lib/progression';
import type { EvolutionOption } from '../../../../dungeon/lib/progression';
import { emitColumn } from '../../../../dungeon/lib/sheets/column-vfx';
import { COLUMN_HOLD_MS } from '../../../../../shared/config/column-vfx.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslateService } from '@ngx-translate/core';

interface EvolutionRow {
    member: PmdRosterEntry;
    options: EvolutionOption[];
}

/**
 * Luminous Spring (design doc 12): evolve eligible roster members. Level
 * conditions come straight from dex data; everything else consumes a
 * Luminous Ribbon. Species/dexNo change on the roster doc — id, slot,
 * level, xp, and moves are preserved.
 */
@Component({
    selector: 'app-luminous-spring-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.spring.title')">
            <h2 class="title fallback-face" pmdDialogHeader>✨ {{ t('story.spring.title') }}</h2>
            <p class="hint">
                {{ t('story.spring.hint') }}
                @if (ribbons() > 0) { {{ t('story.spring.ribbons', { count: ribbons() }) }} }
            </p>
            <ul class="rows">
                @for (row of rows(); track row.member.id) {
                <li class="row">
                    <span class="name">
                        {{ row.member.species }} <small>{{ t('common_units.level', { level: row.member.level }) }}</small>
                    </span>
                    <span class="options">
                        @for (option of row.options; track option.toSpecies) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="
                                t('story.spring.evolve-aria', { species: row.member.species, into: option.toSpecies })
                            "
                            (click)="evolve(row.member, option)">
                            → {{ option.toSpecies }}
                            <small class="types">{{ option.toTypes.join('/') }}</small>
                            @if (option.condition === 'ribbon') {
                            <small class="cost">{{ t('story.spring.cost-ribbon') }}</small>
                            } @else if (option.condition === 'item') {
                            <small class="cost">({{ option.evoItemName }})</small>
                            } @else if (option.condition === 'iq') {
                            <small class="cost">{{ t('story.spring.cost-iq', { iq: option.iqReq }) }}</small>
                            }
                        </button>
                        }
                    </span>
                </li>
                } @empty {
                <li class="row quiet">
                    {{ t('story.spring.empty') }}
                </li>
                }
            </ul>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 460px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 10px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .row.quiet {
                opacity: 0.7;
            }

            .name {
                min-width: 9em;
            }

            .options {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .types {
                color: var(--pmd-info);
                margin-left: 4px;
            }

            .cost {
                color: var(--pmd-gold-bright);
                margin-left: 4px;
            }

            .notice {
                margin: 8px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class LuminousSpringDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly evolutionScene = inject(EvolutionSceneService);
    private readonly sync = inject(SyncService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, unknown>): string {
        const value: unknown = this.translate.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected readonly rows = signal<EvolutionRow[]>([]);
    protected readonly ribbons = signal(0);
    protected readonly notice = signal('');

    /** The white column chases the green one; cleared if the dialog closes
     *  first, so a timer cannot fire a beam into a torn-down scene. */
    private columnTimer?: ReturnType<typeof setTimeout>;

    constructor() {
        void this.refresh();
        this.dialogRef.closed.subscribe(() => clearTimeout(this.columnTimer));
    }

    protected async evolve(member: PmdRosterEntry, option: EvolutionOption): Promise<void> {
        if (option.condition === 'ribbon') {
            const spent = await this.save.removeFromBag(LUMINOUS_RIBBON_ID, 1);
            if (!spent) {
                this.notice.set(this.t('story.spring.need-ribbon'));
                return;
            }
        } else if (option.condition === 'item' && option.evoItem) {
            const spent = await this.save.removeFromBag(option.evoItem, 1);
            if (!spent) {
                this.notice.set(
                    option.evoItemName
                        ? this.t('story.spring.need-item', { item: option.evoItemName })
                        : this.t('story.spring.need-special-item'),
                );
                return;
            }
        }
        // The spring's two columns (doc 30 §3.3, A5): green while the old
        // form goes, white while the new one arrives. Emitted with no tile,
        // so the hub anchors them on the leader — the dialog knows the
        // roster and not the map, and the spring is where the leader stands.
        emitColumn('evolution-start');
        this.columnTimer = setTimeout(() => emitColumn('evolution-finish'), COLUMN_HOLD_MS);
        // Saved first, played after: a tab closed mid-scene keeps the evolution.
        const evolved = await this.save.applyEvolution(member.id, option.toSpecies, option.toDexNo);
        this.sync.markDirty();
        await this.refresh();
        if (!evolved) return;
        await this.evolutionScene.playRoster(member, evolved);
        afterNextRender(() => this.refocus(), { injector: this.injector });
    }

    /**
     * The button that opened the scene left with the row it evolved, so the
     * scene's focus restore has nowhere to land: the next evolution, else the
     * close button, keeps a keyboard or pad player inside the spring. After
     * a render, so the rows it picks from are the refreshed ones.
     */
    private refocus(): void {
        const host = this.host.nativeElement;
        if (!host.isConnected) return;
        const active = host.ownerDocument.activeElement;
        if (active && active !== host.ownerDocument.body && host.contains(active)) return;
        (host.querySelector<HTMLElement>('button.action') ?? host.querySelector<HTMLElement>('button'))?.focus();
    }

    private async refresh(): Promise<void> {
        const [roster, bag] = await Promise.all([this.save.getRoster(), this.save.getBag()]);
        const ribbons = bag.find(e => e.itemId === LUMINOUS_RIBBON_ID)?.qty ?? 0;
        const bagItemIds = bag.map(e => e.itemId);
        this.ribbons.set(ribbons);
        this.rows.set(
            roster
                .map(member => ({
                    member,
                    options: evolutionOptionsFor(
                        member.species,
                        member.level,
                        ribbons,
                        member.iq ?? 0,
                        bagItemIds,
                        member.moves,
                        member.gender,
                    ),
                }))
                .filter(row => row.options.length > 0),
        );
    }
}
