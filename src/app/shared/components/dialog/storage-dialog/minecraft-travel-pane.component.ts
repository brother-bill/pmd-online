import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import type { OnInit } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { TRANSFER_CONFIG } from '@singularity/pmd-contracts';
import type { MinecraftTraveller } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import {
    MinecraftTransferService,
    minecraftRefusalKey,
    minecraftSendBlock,
} from '../../../../core/services/transfer/minecraft-transfer.service';
import type {
    MinecraftListState,
    MinecraftOutcome,
    MinecraftSendBlock,
} from '../../../../core/services/transfer/minecraft-transfer.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { SpeciesArtNoteComponent } from '../../species-art-note/species-art-note.component';
import { speciesArtKey } from '../../../lib/dungeon/dungeon-player/species-portrait';
import { SpeciesArtCache } from '../../species-art-note/species-art-cache';

type PaneState = MinecraftListState | { kind: 'loading' };

/** One row of the Send picker: a registered roster entry, and why it cannot go if it cannot. */
interface Candidate {
    entry: PmdRosterEntry;
    block: MinecraftSendBlock | null;
}

/**
 * Kangaskhan Storage's Minecraft tab: Pokémon travelling between PMD and
 * the Minecraft (Cobblemon) server (`minecraft-travel.ts`). The storage
 * dialog shows the tab only once api-time has said Minecraft travel is
 * available, and hands this pane that first answer (`initial`), so opening
 * the tab costs no second request.
 *
 * Two views over the brobot pane's row shape (one action per row, a measured
 * `appPmdCursorList`):
 *
 *  - **the travellers**: `arrived` (Bring here), `on-the-way` ("arrives next
 *    time you join", Cancel) and `in-minecraft` (nothing to do here; the
 *    button says why). Nicknames show as "Nickname (Species)", and the level
 *    cap is explained above the list and in the row;
 *  - **the Send picker**: the REGISTERED roster entries only — a line says
 *    how many unsealed ones are left out and why — with each blocked entry's
 *    reason (party, story anchor, held item) on its row.
 *
 * Unlinked, it points at Settings, where the Minecraft row does the linking.
 *
 * As in the brobot pane, a blocked action is `aria-disabled`, never
 * `disabled`, so the roving tabindex can still land on it and a press says
 * why.
 */
@Component({
    selector: 'app-minecraft-travel-pane',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        SpeciesArtNoteComponent,
    ],
    template: `
        @switch (state().kind) {
        @case ('loading') {
        <p class="note" role="status">{{ t('minecraftTravel.pane.loading') }}</p>
        }
        @case ('signed-out') {
        <p class="note">{{ t('minecraftTravel.pane.signedOut') }}</p>
        }
        @case ('offline') {
        <p class="note">{{ t('minecraftTravel.pane.offline') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('unavailable') {
        <p class="note">{{ t('minecraftTravel.pane.unavailable') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('not-available') {
        <p class="note">{{ t('minecraftTravel.pane.notAvailable') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('unlinked') {
        <p class="note">{{ t('minecraftTravel.pane.unlinked') }}</p>
        <p class="note dim">{{ t('minecraftTravel.pane.capNote', { cap: levelCap }) }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('minecraftTravel.pane.checkAgain') }}
            </button>
        </div>
        }
        @case ('linked') {
        @if (picking()) {
        <p class="note cap">{{ t('minecraftTravel.picker.intro') }}</p>
        @if (unregisteredCount() > 0) {
        <p class="note dim cap">
            {{ t('minecraftTravel.picker.unregistered', { count: unregisteredCount() }) }}
        </p>
        }
        <ul
            class="rows"
            [appPmdCursorList]="candidates()"
            pageSize="auto"
            #list="appPmdCursorList"
            [ariaLabel]="t('minecraftTravel.picker.listLabel')">
            @for (slot of list.window(); track slot.item.entry.id) {
            @let row = slot.item;
            <li class="row" [appPmdCursorRow]="slot">
                <span class="portrait-cell" aria-hidden="true">
                    @if (art.url(row.entry.species, row.entry.shiny === true); as url) {
                    <img class="portrait" [src]="url" alt="" />
                    } @else {
                    <span class="portrait placeholder">?</span>
                    }
                </span>
                <span class="name" appAutoScrollLine>
                    {{ row.entry.species }}@if (row.entry.shiny) {<span class="shiny" aria-hidden="true"> ★</span>}@if (genderGlyph(row.entry.gender); as glyph) {<span class="gender" aria-hidden="true"> {{ glyph }}</span>}
                </span>
                <span class="level" appAutoScrollLine>
                    {{ t('minecraftTravel.row.level', { level: row.entry.level }) }}
                </span>
                <button
                    type="button"
                    class="pmd-button action"
                    [attr.aria-label]="sendAria(row)"
                    [attr.aria-disabled]="busy() || row.block ? 'true' : null"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    (pointerenter)="hoverRow($event, slot.index)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="send(row)">
                    {{ t('minecraftTravel.action.send') }}
                </button>
            </li>
            } @empty {
            <li class="row empty">{{ t('minecraftTravel.picker.empty') }}</li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        <div class="info" role="note">{{ pickerInfo() }}</div>
        <p class="art-line" appAutoScrollLine><app-species-art-note [status]="pickerArt()" /></p>
        <div class="actions foot">
            <button type="button" class="pmd-button action" (click)="closePicker()">
                {{ t('minecraftTravel.action.back') }}
            </button>
        </div>
        } @else {
        <p class="note dim cap">{{ t('minecraftTravel.pane.capNote', { cap: levelCap }) }}</p>
        @if (minecraftName(); as name) {
        <p class="note dim cap">{{ t('minecraftTravel.pane.deliverTo', { name }) }}</p>
        }
        <ul
            class="rows"
            [appPmdCursorList]="travellers()"
            pageSize="auto"
            #list="appPmdCursorList"
            [ariaLabel]="t('minecraftTravel.pane.listLabel')">
            @for (slot of list.window(); track slot.item.registerId) {
            @let mon = slot.item;
            <li class="row" [appPmdCursorRow]="slot">
                <span class="portrait-cell" aria-hidden="true">
                    @if (art.url(mon.species, mon.shiny); as url) {
                    <img class="portrait" [src]="url" alt="" />
                    } @else {
                    <span class="portrait placeholder">?</span>
                    }
                </span>
                <span class="name" appAutoScrollLine>
                    {{ displayName(mon) }}@if (mon.shiny) {<span class="shiny" aria-hidden="true"> ★</span>}@if (genderGlyph(mon.gender); as glyph) {<span class="gender" aria-hidden="true"> {{ glyph }}</span>}
                </span>
                <span class="level" appAutoScrollLine>{{ levelText(mon) }}</span>
                <span class="chip" [class.here]="mon.state === 'arrived'">{{ stateLabel(mon) }}</span>
                <button
                    type="button"
                    class="pmd-button action"
                    [attr.aria-label]="actionAria(mon)"
                    [attr.aria-disabled]="busy() || mon.state === 'in-minecraft' ? 'true' : null"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    (pointerenter)="hoverRow($event, slot.index)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="act(mon)">
                    {{ actionLabel(mon) }}
                </button>
            </li>
            } @empty {
            <li class="row empty">{{ t('minecraftTravel.pane.empty') }}</li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        <div class="info" role="note">{{ infoText() }}</div>
        <p class="art-line" appAutoScrollLine><app-species-art-note [status]="travellerArt()" /></p>
        <div class="actions foot">
            <button
                type="button"
                class="pmd-button action"
                [attr.aria-disabled]="busy() ? 'true' : null"
                (click)="openPicker()">
                {{ t('minecraftTravel.pane.send') }}
            </button>
        </div>
        }
        }
        }
        @if (notice()) {
        <p class="notice" role="status">{{ notice() }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            .note {
                margin: 4px 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .note.dim {
                opacity: 0.8;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .note.cap {
                flex: 0 0 auto;
                margin: 0 0 4px;
            }

            .actions {
                display: flex;
                gap: 6px;
            }

            .actions.foot {
                flex: 0 0 auto;
                margin-top: 4px;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit (doc 29 §3.6). */
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 portrait 28 + 2 border             = 30
                 row      30 + 4 padding + 2 border = 36
                 stride   36 + 2 margin             = 38 */
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: calc(36px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 2px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .row.empty {
                opacity: 0.75;
                /* Holds no widget, so it is the focus target itself. */
                padding: var(--pmd-ring-clearance);
            }

            .portrait-cell {
                flex: 0 0 auto;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: calc(30px * var(--ui-font-scale, 1));
                height: calc(30px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                background: rgba(0, 0, 0, 0.25);
            }

            .portrait {
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: pixelated;
            }

            .portrait.placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                opacity: 0.45;
                line-height: 1;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window (doc 29 §6.1). */
            .name,
            .level {
                white-space: nowrap;
                line-height: 1;
                min-width: 0;
            }

            .name {
                flex: 1 1 auto;
            }

            .level {
                flex: 0 1 auto;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            /* The glyphs are outside the game font, so their own line box. */
            .shiny,
            .gender {
                line-height: 1;
            }

            .shiny {
                color: var(--pmd-gold-bright, #ffe082);
            }

            /* The state as a word on a chip — never colour alone (1.4.1). */
            .chip {
                flex: 0 0 auto;
                padding: 2px 6px;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 8px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                white-space: nowrap;
            }

            .chip.here {
                border-color: var(--pmd-gold, #d4af37);
                color: var(--pmd-gold-bright, #ffe082);
            }

            .action {
                flex: 0 0 auto;
                font-size: calc(11px * var(--ui-font-scale, 1));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: 6px 10px;
            }

            .action[aria-disabled='true'] {
                opacity: 0.55;
            }

            /* Two lines reserved, for the same reason as the storage info
               pane: text that swaps as the cursor moves must not resize the
               list above it. */
            .info {
                flex: 0 0 auto;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
                margin-top: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.85;
            }

            /* The cursor Pokémon's art status: one line, which scrolls
               rather than wraps, so the list above keeps its height. */
            .art-line {
                flex: 0 0 auto;
                margin: 0;
                white-space: nowrap;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                min-height: calc(1.35 * 11px * var(--ui-font-scale, 1));
            }

            .notice {
                flex: 0 0 auto;
                margin: 4px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class MinecraftTravelPaneComponent implements OnInit {
    private readonly transfers = inject(MinecraftTransferService);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslateService);

    /** The storage dialog's first answer, which is what made the tab appear. */
    readonly initial = input.required<MinecraftListState>();

    /** PMD's level cap, for the explanation line. */
    protected readonly levelCap = TRANSFER_CONFIG.pmdLevelCap;

    protected readonly state = linkedSignal<PaneState>(() => this.initial());
    /** The Send picker is up in place of the travellers. */
    protected readonly picking = signal(false);
    protected readonly candidates = signal<Candidate[]>([]);
    /** Roster entries left out of the picker for having no register seal. */
    protected readonly unregisteredCount = signal(0);
    /** A move in flight: every action waits, so two taps are one request. */
    protected readonly busy = signal(false);
    protected readonly notice = signal('');
    /** Each species' portrait (a missing one is a "?") and art status. */
    protected readonly art = new SpeciesArtCache(this.portraits);

    private readonly list = viewChild(PmdCursorListDirective);

    protected readonly travellers = computed<MinecraftTraveller[]>(() => {
        const state = this.state();
        return state.kind === 'linked' ? state.travellers : [];
    });

    protected readonly minecraftName = computed(() => {
        const state = this.state();
        return state.kind === 'linked' ? state.minecraftName : null;
    });

    /** The cursor traveller in full, and what can be done with it. */
    protected readonly infoText = computed(() => {
        const rows = this.travellers();
        if (rows.length === 0) return '';
        const mon = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        return `${this.describe(mon)} — ${this.stateInfo(mon)}`;
    });

    /** The cursor traveller's art status, for the line under the info. */
    protected readonly travellerArt = computed(() => {
        const rows = this.travellers();
        if (rows.length === 0) return null;
        const mon = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        return this.art.status(mon.species, mon.shiny);
    });

    /** The cursor candidate's art status. */
    protected readonly pickerArt = computed(() => {
        const rows = this.candidates();
        if (rows.length === 0) return null;
        const { entry } = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        return this.art.status(entry.species, entry.shiny === true);
    });

    /** The cursor candidate in full, and why it cannot go if it cannot. */
    protected readonly pickerInfo = computed(() => {
        const rows = this.candidates();
        if (rows.length === 0) return '';
        const row = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        const parts = [this.describeEntry(row.entry)];
        if (row.block) parts.push(this.blockText(row));
        return parts.join(' — ');
    });

    ngOnInit(): void {
        // The first answer's portraits; a refresh loads its own.
        this.loadPortraitsFor(this.initial());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    async refresh(): Promise<void> {
        this.state.set({ kind: 'loading' });
        this.picking.set(false);
        const next = await this.transfers.list();
        this.state.set(next);
        this.loadPortraitsFor(next);
    }

    // ── row text ────────────────────────────────────────────────────────────

    /** "Sparky (Pikachu)" for a nicknamed traveller, else the species. */
    protected displayName(mon: MinecraftTraveller): string {
        return mon.nickname
            ? this.t('minecraftTravel.row.nicknamed', { nickname: mon.nickname, species: mon.species })
            : mon.species;
    }

    /** "Lv 100 (Lv 150 in Minecraft)" when the cap applies, else "Lv 42". */
    protected levelText(mon: MinecraftTraveller): string {
        return mon.levelCapped
            ? this.t('minecraftTravel.row.levelCapped', { level: mon.pmdLevel, full: mon.level })
            : this.t('minecraftTravel.row.level', { level: mon.pmdLevel });
    }

    protected stateLabel(mon: MinecraftTraveller): string {
        switch (mon.state) {
            case 'arrived':
                return this.t('minecraftTravel.state.arrived');
            case 'on-the-way':
                return this.t('minecraftTravel.state.onTheWay');
            default:
                return this.t('minecraftTravel.state.inMinecraft');
        }
    }

    private stateInfo(mon: MinecraftTraveller): string {
        switch (mon.state) {
            case 'arrived':
                return this.t('minecraftTravel.info.arrived');
            case 'on-the-way':
                return this.t('minecraftTravel.info.onTheWay');
            default:
                return this.t('minecraftTravel.info.inMinecraft');
        }
    }

    protected genderGlyph(gender: 'M' | 'F' | null | undefined): string {
        if (gender === 'M') return '♂';
        if (gender === 'F') return '♀';
        return '';
    }

    protected actionLabel(mon: MinecraftTraveller): string {
        return mon.state === 'on-the-way'
            ? this.t('minecraftTravel.action.cancel')
            : this.t('minecraftTravel.action.bring');
    }

    protected actionAria(mon: MinecraftTraveller): string {
        const name = this.displayName(mon);
        switch (mon.state) {
            case 'arrived':
                return this.t('minecraftTravel.action.bringAria', { name });
            case 'on-the-way':
                return this.t('minecraftTravel.action.cancelAria', { name });
            default:
                return `${this.t('minecraftTravel.action.inMinecraftAria', { name })} — ${this.stateInfo(mon)}`;
        }
    }

    protected sendAria(row: Candidate): string {
        const label = this.t('minecraftTravel.action.sendAria', { name: row.entry.species });
        return row.block ? `${label} — ${this.blockText(row)}` : label;
    }

    /** Name, shiny and gender in words, the level, and where it is. */
    private describe(mon: MinecraftTraveller): string {
        const traits = [this.displayName(mon), ...this.traitWords(mon.shiny, mon.gender)];
        return `${traits.join(', ')} · ${this.levelText(mon)} · ${this.stateLabel(mon)}`;
    }

    private describeEntry(entry: PmdRosterEntry): string {
        const traits = [entry.species, ...this.traitWords(entry.shiny === true, entry.gender)];
        return `${traits.join(', ')} · ${this.t('minecraftTravel.row.level', { level: entry.level })}`;
    }

    /** The coat and gender as words, for the info line (the glyphs are aria-hidden). */
    private traitWords(shiny: boolean, gender: 'M' | 'F' | null | undefined): string[] {
        const words: string[] = [];
        if (shiny) words.push(this.t('transfer.row.shiny'));
        if (gender === 'M') words.push(this.t('transfer.row.male'));
        if (gender === 'F') words.push(this.t('transfer.row.female'));
        return words;
    }

    private blockText(row: Candidate): string {
        return row.block ? this.t(minecraftRefusalKey(row.block), { name: row.entry.species }) : '';
    }

    // ── actions ─────────────────────────────────────────────────────────────

    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }

    /** The registered roster, sendable first; the unsealed ones are counted, not listed. */
    protected async openPicker(): Promise<void> {
        if (this.busy()) return;
        this.notice.set('');
        const [roster, profile] = await Promise.all([this.save.getRoster(), this.save.getProfile()]);
        const registered = roster.filter(entry => entry.registered === true);
        const rows = registered.map(entry => ({ entry, block: minecraftSendBlock(entry, profile) }));
        this.candidates.set([
            ...rows.filter(row => row.block === null),
            ...rows.filter(row => row.block !== null),
        ]);
        this.unregisteredCount.set(roster.length - registered.length);
        this.picking.set(true);
        void this.art.load(registered.map(entry => ({ species: entry.species, shiny: entry.shiny === true })));
    }

    protected closePicker(): void {
        this.picking.set(false);
    }

    protected async send(row: Candidate): Promise<void> {
        if (this.busy()) return;
        const name = row.entry.species;
        if (row.block) {
            this.notice.set(this.blockText(row));
            return;
        }
        const confirmed = await this.dialogs.confirm({
            title: this.t('minecraftTravel.confirm.sendTitle', { name }),
            body: this.t('minecraftTravel.confirm.sendBody', { name }),
            confirmLabel: this.t('minecraftTravel.action.send'),
            cancelLabel: this.t('minecraftTravel.confirm.no'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;

        const outcome = await this.run(() => this.transfers.send(row.entry.id), name);
        if (!outcome?.ok) return;
        this.notice.set(this.t('minecraftTravel.done.sent', { name }));
        this.picking.set(false);
        const traveller = outcome.traveller;
        if (traveller) {
            this.replaceTraveller(row.entry.id, traveller);
            void this.art.load([traveller]);
        } else {
            // It went, but the answer did not describe it: ask where it is.
            await this.refreshKeepingNotice();
        }
    }

    protected async act(mon: MinecraftTraveller): Promise<void> {
        if (this.busy()) return;
        if (mon.state === 'in-minecraft') {
            this.notice.set(this.stateInfo(mon));
            return;
        }
        const name = this.displayName(mon);
        const bringing = mon.state === 'arrived';
        const artStatus = this.art.status(mon.species, mon.shiny);
        const confirmed = await this.dialogs.confirm(
            bringing
                ? {
                      title: this.t('minecraftTravel.confirm.bringTitle', { name }),
                      body: this.t(
                          mon.levelCapped
                              ? 'minecraftTravel.confirm.bringBodyCapped'
                              : 'minecraftTravel.confirm.bringBody',
                          { name, level: mon.pmdLevel, full: mon.level },
                      ),
                      ...(artStatus ? { note: this.t(speciesArtKey(artStatus)) } : {}),
                      confirmLabel: this.t('minecraftTravel.action.bring'),
                      cancelLabel: this.t('minecraftTravel.confirm.no'),
                      defaultTo: 'cancel',
                  }
                : {
                      title: this.t('minecraftTravel.confirm.cancelTitle', { name }),
                      body: this.t('minecraftTravel.confirm.cancelBody', { name }),
                      confirmLabel: this.t('minecraftTravel.confirm.keep'),
                      cancelLabel: this.t('minecraftTravel.confirm.no'),
                      defaultTo: 'cancel',
                  },
        );
        if (!confirmed) return;

        const outcome = await this.run(
            () => (bringing ? this.transfers.bring(mon) : this.transfers.cancel(mon)),
            name,
        );
        if (!outcome) return;
        if (outcome.ok) {
            this.notice.set(
                this.t(bringing ? 'minecraftTravel.done.brought' : 'minecraftTravel.done.cancelled', {
                    name,
                }),
            );
            // Home now: it leaves the travellers.
            this.replaceTraveller(mon.registerId, null);
        } else if (outcome.reason === 'claimed' || outcome.reason === 'not-found') {
            // The list was out of date; show where it really is.
            await this.refreshKeepingNotice();
        }
    }

    /** One move, with the busy flag held and a refusal said in the notice line. */
    private async run(
        move: () => Promise<MinecraftOutcome>,
        name: string,
    ): Promise<MinecraftOutcome | null> {
        this.busy.set(true);
        try {
            const outcome = await move();
            if (!outcome.ok) this.notice.set(this.t(minecraftRefusalKey(outcome.reason), { name }));
            return outcome;
        } finally {
            this.busy.set(false);
        }
    }

    private async refreshKeepingNotice(): Promise<void> {
        const notice = this.notice();
        await this.refresh();
        this.notice.set(notice);
    }

    /** The traveller under `registerId` replaced (or added), or dropped when `next` is null. */
    private replaceTraveller(registerId: string, next: MinecraftTraveller | null): void {
        this.state.update(state => {
            if (state.kind !== 'linked') return state;
            const others = state.travellers.filter(row => row.registerId !== registerId);
            return { ...state, travellers: next ? [...others, next] : others };
        });
    }

    private loadPortraitsFor(state: PaneState): void {
        if (state.kind === 'linked') void this.art.load(state.travellers);
    }
}
