import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import type { OnInit } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { REGISTRATION_CONFIG } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { OpenReceiptsService, isOrdinaryBoss, placesFor, type OpenReceipt } from '../../../../../core/services/registry/open-receipts.service';
import type { RegisterOutcome } from '../../../../../core/services/registry/recruit-receipts.service';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { PokemonIconComponent } from '../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { PIT_ID, pitName } from '../../../../../shared/config/pit-config';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf, type PortraitSubject } from '../../../../../shared/lib/portraits/species-portrait';
import { registerByDate } from '../../../../../shared/lib/registry/register-by-date';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';

/** What the notice line says for each way a pick can end without the seal. */
const OUTCOME_KEYS: Readonly<Record<Exclude<RegisterOutcome, 'registered'>, string>> = {
    'waiting': 'story.register.list.outcome.waiting',
    'missing': 'story.register.list.row.missing',
    'no-places': 'story.register.list.outcome.no-places',
    'no-boss-places': 'story.register.list.no-boss-places',
    'roster-full': 'story.register.list.outcome.roster-full',
    'expired': 'story.register.list.outcome.expired',
    'account-banned': 'story.register.list.outcome.account-banned',
    'account-frozen': 'story.register.list.outcome.account-frozen',
};

/**
 * The Pokémon that joined and can still be registered (doc 28 §3.1.17), a row
 * each, to tick and register together. ONE list in two places: the window
 * after a run (`RecruitRegisterDialogComponent`), and the "To register" tab
 * at Chansey's desk (`TeamManagementDialogComponent`), which also shows the
 * ones this save does not have, and says so.
 *
 * Every row is one toggle button, so a press anywhere on it ticks it, and
 * its accessible name says every column. The columns share one grid, all of
 * it `fr` and fixed tracks, so they line up without a table. The tick is a
 * drawn box as well as the selected fill (WCAG 1.4.1).
 *
 * A control that cannot act now is `aria-disabled`, never `disabled`: it
 * keeps the cursor, and pressing it says why in the notice line.
 */
@Component({
    selector: 'app-recruit-register-pane',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        AutoScrollOverflowDirective,
        LibGameButtonDirective,
        OnlineUnavailableComponent,
        PmdCursorListDirective,
        PmdCursorRailComponent,
        PmdCursorRowDirective,
        PokemonIconComponent,
    ],
    host: { '[class.in-dialog]': 'inDialog()', '[style.--rows]': 'rows().length' },
    template: `
        @if (!online) {
        <app-online-unavailable class="note" />
        } @else if (!signedIn()) {
        <p class="note">{{ t('story.register.guest') }}</p>
        } @else if (rows().length === 0 && open.state() === 'unheard') {
        <p class="note" role="status">{{ t('story.register.list.unheard') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="read()">
                {{ t('story.register.list.action.retry') }}
            </button>
        </div>
        } @else if (rows().length === 0 && open.state() !== 'read') {
        <p class="note" role="status">{{ t('story.register.list.loading') }}</p>
        } @else {
        <p class="tally" role="status">{{ tally() }}</p>
        @if (rows().length > 0) {
        <!-- The columns' names: each row's button says them in words. -->
        <div class="cells head" aria-hidden="true">
            <span class="who">{{ t('story.register.list.column.pokemon') }}</span>
            <span class="level">{{ t('story.register.list.column.level') }}</span>
            <span class="place">{{ t('story.register.list.column.joined') }}</span>
            <span class="until">{{ t('story.register.list.column.until') }}</span>
        </div>
        }
        <div class="list-box">
            <ul
                class="rows"
                [appPmdCursorList]="rows()"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="t('story.register.list.label')">
                @for (slot of list.window(); track slot.item.receipt.receiptKey) {
                @let row = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <button
                        type="button"
                        libGameBtn
                        variant="card"
                        class="cells pick"
                        [attr.aria-pressed]="isChosen(row) ? 'true' : 'false'"
                        [attr.aria-disabled]="blocked(row) || busy() ? 'true' : null"
                        [attr.aria-label]="rowAria(row)"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="hoverRow($event, slot.index)"
                        (focus)="list.pointTo(slot.index)"
                        (click)="toggle(row)">
                        <span class="tick" aria-hidden="true">{{ isChosen(row) ? '✓' : '' }}</span>
                        <app-pokemon-icon
                            class="face"
                            [portraitUrl]="art.url(portrait(row)) ?? undefined"
                            [shiny]="row.receipt.shiny" />
                        <span class="name" appAutoScrollLine>{{ nameOf(row) }}@if (genderGlyph(row); as glyph) {<span aria-hidden="true"> {{ glyph }}</span>}</span>
                        <span class="level">{{ levelOf(row) }}</span>
                        <span class="place" appAutoScrollLine>{{ placeOf(row) }}</span>
                        <span class="until" appAutoScrollLine>{{ untilCell(row) }}</span>
                    </button>
                </li>
                } @empty {
                <li class="row empty">{{ t('story.register.list.empty') }}</li>
                }
            </ul>
        </div>
        @if (open.unsent() > 0) {
        <p class="note dim">{{ t(open.unsent() === 1 ? 'story.register.list.unsent_one' : 'story.register.list.unsent_other', { count: open.unsent() }) }}</p>
        }
        @if (notice()) {
        <p class="notice" role="status">{{ notice() }}</p>
        }
        <!-- One row where it fits: every line down here is a row of the
             list on a phone held sideways. -->
        <div class="foot">
            <div class="info" role="note">{{ info() }}</div>
            <app-pmd-cursor-rail [list]="list" />
            <div class="actions">
                @if (rows().length > 0) {
                <button
                    type="button"
                    libGameBtn
                    class="action"
                    [attr.aria-disabled]="chosen().length === 0 || busy() ? 'true' : null"
                    (click)="register()">
                    {{ t('story.register.list.action.register') }}
                </button>
                }
                @if (inDialog()) {
                <button type="button" libGameBtn variant="secondary" class="action" (click)="closed.emit()">
                    {{ t(registeredAny() ? 'story.register.list.action.done' : 'story.register.list.action.later') }}
                </button>
                }
            </div>
        </div>
        }
    `,
    styles: [
        `
            /* As the desk's tab, the pane takes what the dialog has left; as
               a window of its own it is as tall as its rows, up to the
               frame's cap, and the list then turns pages. */
            :host {
                --row-height: calc(38px * var(--ui-font-scale, 1));
                --row-gap: calc(2px * var(--ui-font-scale, 1));

                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
                container-type: inline-size;
            }

            .note,
            .tally,
            .notice {
                flex: 0 0 auto;
                margin: 0 0 var(--ui-space-3);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .tally {
                color: var(--pmd-gold-bright);
            }

            .note.dim {
                margin: var(--ui-space-1) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .notice {
                margin: var(--ui-space-2) 0 0;
                color: var(--pmd-info);
            }

            /* The one grid of the heading and every row. No track is sized
               by its content, so the columns cannot drift apart. */
            .cells {
                display: grid;
                grid-template-columns:
                    calc(16px * var(--ui-font-scale, 1))
                    calc(24px * var(--ui-font-scale, 1))
                    minmax(0, 1.3fr)
                    calc(38px * var(--ui-font-scale, 1))
                    minmax(0, 1.7fr)
                    minmax(0, 1fr);
                align-items: center;
                column-gap: var(--ui-space-4);
                box-sizing: border-box;
                width: 100%;
                padding: var(--lib-game-ring-clearance) var(--ui-space-4);
            }

            .head {
                flex: 0 0 auto;
                padding-block: 0 var(--ui-space-1);
                border: 1px solid transparent;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .head .who {
                grid-column: 1 / span 3;
            }

            .list-box {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: calc(var(--row-height) + var(--row-gap));
            }

            :host(.in-dialog) .list-box {
                flex: 0 1 auto;
                /* The 2px: the measurement keeps one in reserve, and the pane's zoom rounds. */
                height: calc(var(--rows, 1) * (var(--row-height) + var(--row-gap)) + 2px);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* A finger, not a cursor (WCAG 2.5.5). */
            @media (pointer: coarse) {
                :host {
                    --row-height: max(calc(38px * var(--ui-font-scale, 1)), var(--lib-game-btn-touch-target, 44px));
                }
            }

            /* Uniform by arithmetic (doc 29 §6.1): a height and a margin. */
            .row {
                box-sizing: border-box;
                height: var(--row-height);
                margin-bottom: var(--row-gap);
            }

            .row.empty {
                height: auto;
                padding: var(--lib-game-ring-clearance);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.85;
            }

            .pick {
                height: 100%;
                min-height: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                text-align: left;
            }

            .tick {
                display: grid;
                place-items: center;
                box-sizing: border-box;
                width: calc(14px * var(--ui-font-scale, 1));
                height: calc(14px * var(--ui-font-scale, 1));
                border: 1px solid currentColor;
                border-radius: var(--ui-radius-sm);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            .face {
                box-sizing: border-box;
                width: calc(24px * var(--ui-font-scale, 1));
                height: calc(24px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
            }

            .name,
            .level,
            .place,
            .until {
                min-width: 0;
                white-space: nowrap;
            }

            /* A long place takes two lines: the row has the height for them. */
            .pick .place {
                line-height: 1.15;
                white-space: normal;
            }

            /* Numbers end at the same place: Lv 5 over Lv 100. */
            .level {
                text-align: end;
            }

            .pick .level,
            .pick .place,
            .pick .until {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            /* A phone held upright has no room for where it joined: the info
               line under the list says it, and every row's name does. */
            @media (orientation: portrait) and (max-width: 500px) {
                .cells {
                    grid-template-columns:
                        calc(16px * var(--ui-font-scale, 1))
                        calc(24px * var(--ui-font-scale, 1))
                        minmax(0, 1.4fr)
                        calc(38px * var(--ui-font-scale, 1))
                        minmax(0, 1fr);
                }

                .place {
                    display: none;
                }
            }

            /* That phone at a large text size: a name and a date do not fit
               one line. Two in every row, still one grid: the tick over the
               face, the name over its level and date. */
            @container (max-width: 240px) {
                .list-box {
                    --row-height: calc(62px * var(--ui-font-scale, 1));
                }

                .cells {
                    grid-template-columns:
                        calc(24px * var(--ui-font-scale, 1))
                        calc(38px * var(--ui-font-scale, 1))
                        minmax(0, 1fr);
                    row-gap: var(--ui-space-2);
                }

                .tick {
                    justify-self: center;
                }

                .name,
                .head .who {
                    grid-column: 2 / -1;
                }

                .face {
                    grid-area: 2 / 1;
                }

                .level {
                    grid-area: 2 / 2;
                }

                .until {
                    grid-area: 2 / 3;
                }
            }

            .foot {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: var(--ui-space-2) var(--ui-space-4);
                margin-top: var(--ui-space-2);
            }

            /* Two lines kept, so a line that changes with the cursor never
               moves the list above it. In em: the text has a floor on a phone. */
            .info {
                flex: 1 1 calc(200px * var(--ui-font-scale, 1));
                height: calc(2 * 1.35em);
                overflow: hidden;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.9;
            }

            .actions {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: var(--ui-space-3);
            }

            .action {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
            }
        `,
    ],
})
export class RecruitRegisterPaneComponent implements OnInit {
    protected readonly open = inject(OpenReceiptsService);
    /** False in the community build: nothing is registered there, and the pane says why. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly trans = inject(TranslationService);

    /** The window after a run: only what this save can register, and a way out. */
    readonly inDialog = input(false);
    /** The player is done with the window. */
    readonly closed = output<void>();

    protected readonly signedIn = this.auth.isSignedIn;
    protected readonly rows = computed(() =>
        this.inDialog() ? this.open.rows().filter(row => row.entry !== null) : this.open.rows());
    /** The receipts ticked, by key, in the order they were. */
    private readonly ticked = signal<readonly string[]>([]);
    /** The ticked ones still here to register. */
    protected readonly chosen = computed(() => {
        const choices = new Map(this.open.choices().map(({ receipt }) => [receipt.receiptKey, receipt]));
        return this.ticked().flatMap(key => choices.get(key) ?? []);
    });
    protected readonly busy = signal(false);
    protected readonly notice = signal('');
    protected readonly registeredAny = signal(false);
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    private readonly list = viewChild<PmdCursorListDirective<OpenReceipt>>('list');
    private readonly cursorRow = computed(() => {
        const rows = this.rows();
        return rows.length === 0 ? null : rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
    });

    /** "Register 3 of 5. 6 places left today." */
    protected readonly tally = computed(() => {
        const left = this.open.places()?.left ?? 0;
        const places = this.t(
            left === 0 ? 'story.register.list.places.none' : left === 1 ? 'story.register.list.places.one' : 'story.register.list.places.other',
            { count: left },
        );
        const open = this.open.choices().length;
        return open === 0 ? places : `${this.t('story.register.list.picked', { picked: this.chosen().length, open })} ${places}`;
    });

    /** The cursor's Pokémon in full. */
    protected readonly info = computed(() => {
        const row = this.cursorRow();
        return row ? this.describe(row) : '';
    });

    constructor() {
        effect(() => {
            void this.art.load(this.rows().map(row => this.portrait(row)));
        });
    }

    /** The window comes with the list just read; the desk reads its own. */
    ngOnInit(): void {
        if (!this.inDialog()) void this.read();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected async read(): Promise<void> {
        if (!this.online || !this.signedIn()) return;
        await this.open.refresh().catch(this.crashReports.reportRejection('register-list/read'));
    }

    // ─── what a row says ───

    protected nameOf({ receipt, entry }: OpenReceipt): string {
        return entry ? pokemonName(entry) : receipt.species;
    }

    protected portrait({ receipt, entry }: OpenReceipt): PortraitSubject {
        return portraitOf(entry ?? { species: receipt.species, shiny: receipt.shiny, gender: receipt.gender });
    }

    protected levelOf({ entry }: OpenReceipt): string {
        return entry ? this.t('common_units.level', { level: entry.level }) : '';
    }

    protected placeOf({ receipt }: OpenReceipt): string {
        const translate = (key: string) => this.t(key);
        const dungeon = receipt.dungeonId === PIT_ID
            ? pitName(translate)
            : dungeonNameById(translate, receipt.dungeonId) ?? receipt.dungeonId;
        return this.t('story.party.location.dungeonFloor', { dungeon, floor: receipt.floor });
    }

    protected untilCell(row: OpenReceipt): string {
        if (!row.entry) return this.t(row.held ? 'story.register.list.row.held_short' : 'story.register.list.row.missing_short');
        return row.picked ? this.t('story.register.list.row.picked_short') : registerByDate(row.receipt.registerBy, this.language());
    }

    protected genderGlyph({ receipt }: OpenReceipt): string {
        return receipt.gender === 'M' ? '♂' : receipt.gender === 'F' ? '♀' : '';
    }

    protected rowAria(row: OpenReceipt): string {
        return this.describe(row);
    }

    /** Why the row's Pokémon can't be picked while it is not on the roster. */
    private absentKey({ held }: OpenReceipt): string {
        return held ? 'story.register.list.row.held' : 'story.register.list.row.missing';
    }

    /** "Sparky (Pikachu), shiny, male · Lv 12 · Tiny Woods B3F · Can be registered until January 22" */
    private describe(row: OpenReceipt): string {
        const { receipt, entry } = row;
        const name = this.nameOf(row);
        const species = entry?.species ?? receipt.species;
        const who = [
            name === species ? name : `${name} (${species})`,
            ...(receipt.shiny ? [this.t('transfer.row.shiny')] : []),
            ...(receipt.kind === 'boss' ? [this.t('story.register.list.row.boss')] : []),
            ...(receipt.gender ? [this.t(receipt.gender === 'M' ? 'transfer.row.male' : 'transfer.row.female')] : []),
        ].join(', ');
        const state = !entry
            ? this.t(this.absentKey(row))
            : row.picked
            ? this.t('story.register.list.row.picked')
            : this.t('story.register.list.row.until', { date: registerByDate(receipt.registerBy, this.language()) });
        return [who, this.levelOf(row), this.placeOf(row), state].filter(Boolean).join(' · ');
    }

    // ─── picking ───

    protected isChosen({ receipt }: OpenReceipt): boolean {
        return this.ticked().includes(receipt.receiptKey);
    }

    protected blocked(row: OpenReceipt): boolean {
        return row.entry === null || row.picked;
    }

    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType === 'mouse') this.list()?.pointTo(index);
    }

    protected toggle(row: OpenReceipt): void {
        if (this.busy()) return;
        if (this.blocked(row)) {
            this.notice.set(this.t(row.entry === null ? this.absentKey(row) : 'story.register.list.row.picked'));
            return;
        }
        const key = row.receipt.receiptKey;
        if (this.isChosen(row)) {
            this.ticked.update(keys => keys.filter(other => other !== key));
            this.notice.set('');
            return;
        }
        const room = Math.min(this.open.places()?.left ?? 0, REGISTRATION_CONFIG.registersPerRequest);
        if (this.chosen().length >= room) {
            this.notice.set(this.t(room === 0 ? 'story.register.list.places.none' : 'story.register.list.full'));
            return;
        }
        if (isOrdinaryBoss(row.receipt) && this.chosen().filter(isOrdinaryBoss).length >= placesFor(row.receipt, this.open.places())) {
            this.notice.set(this.t('story.register.list.no-boss-places'));
            return;
        }
        this.ticked.update(keys => [...keys, key]);
        this.notice.set('');
    }

    protected async register(): Promise<void> {
        if (this.busy()) return;
        const chosen = this.chosen();
        if (chosen.length === 0) {
            this.notice.set(this.t('story.register.list.choose'));
            return;
        }
        const names = new Map(this.rows().map(row => [row.receipt.receiptKey, this.nameOf(row)]));
        this.busy.set(true);
        this.notice.set(this.t('story.register.list.sending'));
        try {
            const outcomes = await this.open.register(chosen);
            this.ticked.set([]);
            this.notice.set(this.outcomeText(outcomes, names));
        } catch (error) {
            this.crashReports.reportRejection('register-list/register')(error);
            this.notice.set(this.t('story.register.list.outcome.failed'));
        } finally {
            this.busy.set(false);
        }
    }

    /** One line for the lot: who is registered now, then each other way it ended, once. */
    private outcomeText(outcomes: ReadonlyMap<string, RegisterOutcome>, names: ReadonlyMap<string, string>): string {
        const done = [...outcomes].filter(([, outcome]) => outcome === 'registered').map(([key]) => names.get(key) ?? '');
        if (done.length > 0) this.registeredAny.set(true);
        const others = new Set([...outcomes.values()].filter(outcome => outcome !== 'registered'));
        return [
            ...(done.length === 1 ? [this.t('story.register.list.done_one', { name: done[0] })] : []),
            ...(done.length > 1 ? [this.t('story.register.list.done_other', { count: done.length })] : []),
            ...[...others].map(outcome => this.t(OUTCOME_KEYS[outcome], { cap: BALANCE.rosterCap.toLocaleString(this.language()) })),
        ].join(' ');
    }
}
