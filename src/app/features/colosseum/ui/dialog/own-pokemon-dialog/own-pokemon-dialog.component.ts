import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import {
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { OWN_REFUSAL_KEYS } from '../../../lib/colosseum-own';
import { ColosseumRunService, type ColosseumOwnChoice } from '../../../services/colosseum-run.service';

/** One Pokémon as its row reads it. */
interface OwnRow {
    readonly entry: PmdRosterEntry;
    readonly name: string;
    /** Its species, when a nickname stands in front of it. */
    readonly species: string | null;
    readonly level: string;
    /** Why it cannot come, in words; null when it can. */
    readonly reason: string | null;
}

/**
 * Bring your own (doc 64 §15.4): the player's roster at the army picker's
 * pick, one `lib-game-menu` in the order `ColosseumRunService.ownChoices`
 * gives (party first, then by name). A row says what the Pokémon is called,
 * its species when it has a nickname, and its own level. One that cannot
 * come is disabled and says why under its name, on screen and in its
 * accessible name; the cursor still reaches it. It opens on the first that
 * can come, and says so plainly when none can.
 *
 * Closes with the entry chosen, or with nothing. It spends nothing: the
 * picker's Confirm does (`ColosseumHudComponent`).
 *
 * Arrows, Home/End and typeahead, Enter and Space from the keyboard; the
 * d-pad and A through the dialog's own bridge (`DialogService`: the list is
 * its arrow owner, so the menu's own pad actions are off and one press is
 * one move); a tap. B, Escape and the frame's X leave.
 */
@Component({
    selector: 'app-own-pokemon-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameMenuComponent, LibGameMenuRowDirective],
    template: `
        <app-pmd-dialog-frame [label]="t('story.colosseum.own.title')" data-testid="own-pokemon-dialog">
            <h2 class="title" pmdDialogHeader>{{ t('story.colosseum.own.title') }}</h2>
            <!-- Pinned with the title: the list scrolls to its cursor. -->
            <p class="notice" pmdDialogHeader role="status" [class.blank]="!notice()" data-testid="own-pokemon-notice">{{ notice() }}</p>
            <p class="hint">{{ t('story.colosseum.own.hint') }}</p>

            @if (options().length > 0) {
            <div class="roster" data-pmd-arrow-owner>
                <lib-game-menu
                    [options]="options()"
                    [(activeIndex)]="cursor"
                    [ariaLabel]="t('story.colosseum.own.title')"
                    [gamepadEnabled]="false"
                    (selected)="choose($event)"
                    (back)="dialogRef.close()">
                    <ng-template [libGameMenuRow]="options()" let-row>
                        @if (row.value; as own) {
                        <span class="row">
                            <span class="who">
                                <span class="name">{{ own.name }}</span>
                                @if (own.species) {
                                <span class="species" lang="en">{{ own.species }}</span>
                                }
                            </span>
                            <span class="level">{{ own.level }}</span>
                            @if (own.reason) {
                            <span class="reason">{{ own.reason }}</span>
                            }
                        </span>
                        }
                    </ng-template>
                </lib-game-menu>
            </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint,
            .notice {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .hint {
                opacity: 0.8;
            }

            .notice {
                margin: 4px 0 0;
                color: var(--pmd-gold);
            }

            .notice.blank {
                display: none;
            }

            /* The frame's own padding is the list's margin, so more rows show;
               each is a 44 CSS px target whatever the pane's zoom. */
            .roster {
                --lib-game-menu-border-width: 0;
                --lib-game-menu-item-min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .row {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                column-gap: 12px;
                row-gap: 2px;
                width: 100%;
                line-height: 1.3;
            }

            .who {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                column-gap: 8px;
                min-width: 0;
            }

            .level {
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            .species,
            .reason {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .reason {
                grid-column: 1 / -1;
                white-space: normal;
            }
        `,
    ],
})
export class OwnPokemonDialogComponent {
    protected readonly dialogRef = inject<DialogRef<PmdRosterEntry>>(DialogRef);
    private readonly run = inject(ColosseumRunService);
    private readonly trans = inject(TranslationService);
    /** Read by `t()`, so everything it translates follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    /** Null until the roster is read, and when it could not be. */
    private readonly choices = signal<readonly ColosseumOwnChoice[] | null>(null);
    private readonly failed = signal(false);
    protected readonly cursor = signal(0);

    /** The roster read; a spec awaits it. */
    readonly loaded: Promise<void>;

    constructor() {
        this.loaded = this.load();
    }

    private async load(): Promise<void> {
        try {
            const choices = await this.run.ownChoices();
            this.cursor.set(Math.max(0, choices.findIndex(choice => choice.refusal === null)));
            this.choices.set(choices);
        } catch {
            this.failed.set(true);
        }
    }

    protected t(key: string, params?: object): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    /** What the list cannot say for itself: still reading, unreadable, or nobody can come. */
    protected readonly notice = computed(() => {
        if (this.failed()) return this.t('story.colosseum.own.failed');
        const choices = this.choices();
        if (!choices) return this.t('story.colosseum.picker.busy');
        return choices.some(choice => choice.refusal === null) ? '' : this.t('story.colosseum.own.nobody');
    });

    protected readonly options = computed<LibGameMenuOption<OwnRow>[]>(() =>
        (this.choices() ?? []).map(({ entry, refusal }) => {
            const name = pokemonName(entry);
            const row: OwnRow = {
                entry,
                name,
                species: name === entry.species ? null : entry.species,
                level: this.t('story.colosseum.picker.level', { level: entry.level }),
                reason: refusal && this.t(OWN_REFUSAL_KEYS[refusal]),
            };
            return {
                label: name,
                ariaLabel: [name, row.species, row.level, row.reason].filter(Boolean).join(', '),
                value: row,
                disabled: refusal !== null,
            };
        }),
    );

    protected choose({ option }: LibGameMenuSelectEvent<OwnRow>): void {
        if (option.disabled || !option.value) return;
        this.dialogRef.close(option.value.entry);
    }
}

/** Open the roster for the pick the run waits on. Closes with the entry chosen, or nothing. */
export function openOwnPokemon(dialogs: DialogService): DialogRef<PmdRosterEntry, OwnPokemonDialogComponent> {
    return dialogs.open<OwnPokemonDialogComponent, never, PmdRosterEntry>(OwnPokemonDialogComponent);
}
