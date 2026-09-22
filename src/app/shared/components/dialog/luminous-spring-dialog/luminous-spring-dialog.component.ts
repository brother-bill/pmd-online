import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryTextDialogComponent } from '../story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../story-text-dialog/story-text-dialog.component';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import {
    LUMINOUS_RIBBON_ID,
    evolutionOptionsFor,
} from '../../../lib/dungeon/progression';
import type { EvolutionOption } from '../../../lib/dungeon/progression';
import { emitColumn } from '../../../lib/dungeon/sheets/column-vfx';
import { COLUMN_HOLD_MS } from '../../../config/column-vfx.config';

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
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Luminous Spring">
            <h2 class="title" pmdDialogHeader>✨ Luminous Spring</h2>
            <p class="hint">
                The spring stirs for Pokémon ready to evolve.
                @if (ribbons() > 0) { Luminous Ribbons: {{ ribbons() }} }
            </p>
            <ul class="rows">
                @for (row of rows(); track row.member.id) {
                <li class="row">
                    <span class="name">
                        {{ row.member.species }} <small>Lv {{ row.member.level }}</small>
                    </span>
                    <span class="options">
                        @for (option of row.options; track option.toSpecies) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="
                                'Evolve ' + row.member.species + ' into ' + option.toSpecies
                            "
                            (click)="evolve(row.member, option)">
                            → {{ option.toSpecies }}
                            <small class="types">{{ option.toTypes.join('/') }}</small>
                            @if (option.condition === 'ribbon') {
                            <small class="cost">(ribbon)</small>
                            } @else if (option.condition === 'item') {
                            <small class="cost">({{ option.evoItemName }})</small>
                            } @else if (option.condition === 'iq') {
                            <small class="cost">({{ option.iqReq }} IQ)</small>
                            }
                        </button>
                        }
                    </span>
                </li>
                } @empty {
                <li class="row quiet">
                    The water is still — nobody on the roster is ready to evolve yet.
                </li>
                }
            </ul>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button
                pmdDialogFooter
                type="button"
                class="pmd-button action close"
                (click)="dialogRef.close()">
                Leave
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 460px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The one dialog heading whose text is not all Pokemon-MD: the
               leading emoji comes from a fallback face with much taller
               metrics, and it is the emoji that sizes this line box. So this
               overrides the global h2.title line box (styles.scss, 0.625 =
               the game font's own) with one the emoji fits — 1.2 lands within
               ~2 device px of what line-height:normal was already
               producing here, and unlike normal it stays proportional
               through the pane zoom. Selector is deliberately specific enough
               (0,2,2) to beat the global rule outright rather than betting on
               stylesheet order. */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: calc(11px * var(--ui-font-scale, 1));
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
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 10px;
            }

            .types {
                color: #80d8ff;
                margin-left: 4px;
            }

            .cost {
                color: var(--pmd-gold-bright);
                margin-left: 4px;
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class LuminousSpringDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly sync = inject(SyncService);
    private readonly session = inject(PartySessionService);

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
                this.notice.set('You need a Luminous Ribbon for that evolution.');
                return;
            }
        } else if (option.condition === 'item' && option.evoItem) {
            const spent = await this.save.removeFromBag(option.evoItem, 1);
            if (!spent) {
                this.notice.set(`You need a ${option.evoItemName ?? 'special item'} for that evolution.`);
                return;
            }
        }
        const fromSpecies = member.species;
        // The spring's two columns (doc 30 §3.3, A5): green while the old
        // form goes, white while the new one arrives. Emitted with no tile,
        // so the hub anchors them on the leader — the dialog knows the
        // roster and not the map, and the spring is where the leader stands.
        emitColumn('evolution-start');
        this.columnTimer = setTimeout(() => emitColumn('evolution-finish'), COLUMN_HOLD_MS);
        await this.save.applyEvolution(member.id, option.toSpecies, option.toDexNo);
        this.sync.markDirty();
        // The spring changes a species, and when that species is the leader's
        // it changes what presence advertises. Same hole as a leader change:
        // join announces the identity once, so a teammate would keep dressing
        // our ghost as the pre-evolution form. No-op when it wasn't the leader
        // (the re-announce re-derives from the roster) or when solo.
        await this.session.reannounceIdentity();
        await this.refresh();

        this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
            data: {
                lines: [
                    `What…? ${fromSpecies} is evolving!`,
                    `The spring flares with light…`,
                    `Congratulations! ${fromSpecies} evolved into ${option.toSpecies}!`,
                ],
            },
        });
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
