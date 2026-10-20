import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { TRANSFER_CONFIG } from '@singularity/pmd-contracts';
import type { TravellingPokemon } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    BrobotTransferService,
    linkStartKey,
    refusalKey,
} from '../../../../core/services/transfer/brobot-transfer.service';
import type { TravellingListState } from '../../../../core/services/transfer/brobot-transfer.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { SpeciesArtNoteComponent } from '../../species-art-note/species-art-note.component';
import { SpeciesArtCache } from '../../species-art-note/species-art-cache';
import { speciesArtKey } from '../../../lib/dungeon/dungeon-player/species-portrait';

type PaneState = TravellingListState | { kind: 'loading' };

/**
 * Kangaskhan Storage's third tab, "Travelling Pokémon" (doc 46 §3): the
 * player's brobot Pokémon, where each one is, and the one thing that can be
 * done with it — Bring here, or Send back.
 *
 * Its own component rather than a third branch of the storage dialog: the
 * other two tabs are an icon GRID of items, this is a LIST of Pokémon with
 * one action each, and the two share nothing but the frame and the tab
 * strip. One action per row is the cursor list's shape (doc 29 §7a), so it
 * is an `appPmdCursorList` with a rail, measured (`pageSize="auto"`) against
 * the pane the storage dialog's full-size frame gives it.
 *
 * Nothing here is load-bearing for the rest of the game (the offline rule):
 * the list is fetched when the tab opens, and a failure is a sentence and a
 * Retry, never a blocked dialog.
 *
 * The row's action is `aria-disabled`, never `disabled`, when it cannot run
 * — the roving tabindex puts focus ON that button, and a disabled button
 * cannot hold it, so the cursor would land on nothing. Pressing it says why
 * instead, and the reason is also in the info line and the button's name.
 */
@Component({
    selector: 'app-travelling-pokemon-pane',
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
        <p class="note" role="status">{{ t('transfer.pane.loading') }}</p>
        }
        @case ('signed-out') {
        <p class="note">{{ t('transfer.pane.signedOut') }}</p>
        }
        @case ('offline') {
        <p class="note">{{ t('transfer.pane.offline') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('transfer.pane.retry') }}
            </button>
        </div>
        }
        @case ('unavailable') {
        <p class="note">{{ t('transfer.pane.unavailable') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button action" (click)="refresh()">
                {{ t('transfer.pane.retry') }}
            </button>
        </div>
        }
        @case ('unlinked') {
        <p class="note">{{ t('transfer.pane.unlinked') }}</p>
        <p class="note dim">{{ t('transfer.pane.capNote', { cap: levelCap }) }}</p>
        <div class="actions">
            <button
                type="button"
                class="pmd-button action"
                [attr.aria-disabled]="linking() ? 'true' : null"
                (click)="link()">
                {{ t('transfer.link.button') }}
            </button>
        </div>
        }
        @case ('linked') {
        <p class="note dim cap">{{ t('transfer.pane.capNote', { cap: levelCap }) }}</p>
        <ul
            class="rows"
            [appPmdCursorList]="pokemon()"
            pageSize="auto"
            #list="appPmdCursorList"
            [ariaLabel]="t('transfer.pane.listLabel')">
            @for (slot of list.window(); track slot.item.brobotId) {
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
                    {{ mon.species }}@if (mon.shiny) {<span class="shiny" aria-hidden="true"> ★</span>}@if (genderGlyph(mon); as glyph) {<span class="gender" aria-hidden="true"> {{ glyph }}</span>}
                </span>
                <span class="level" appAutoScrollLine>{{ levelText(mon) }}</span>
                <span class="chip" [class.here]="mon.state === 'here'">{{ stateLabel(mon) }}</span>
                <button
                    type="button"
                    class="pmd-button action"
                    [attr.aria-label]="actionAria(mon)"
                    [attr.aria-disabled]="busy() || !mon.canMove ? 'true' : null"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    (pointerenter)="hoverRow($event, slot.index)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="act(mon)">
                    {{ actionLabel(mon) }}
                </button>
            </li>
            } @empty {
            <li class="row empty">{{ t('transfer.pane.empty') }}</li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        <div class="info" role="note">{{ infoText() }}</div>
        <p class="art-line" appAutoScrollLine><app-species-art-note [status]="cursorArt()" /></p>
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
export class TravellingPokemonPaneComponent {
    private readonly transfers = inject(BrobotTransferService);
    private readonly dialogs = inject(DialogService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslateService);

    /** PMD's level cap, for the explanation line (brobot migration plan §4). */
    protected readonly levelCap = TRANSFER_CONFIG.pmdLevelCap;

    protected readonly state = signal<PaneState>({ kind: 'loading' });
    /** A move in flight: every action waits, so two taps are one request. */
    protected readonly busy = signal(false);
    protected readonly linking = signal(false);
    protected readonly notice = signal('');
    /** Each species' portrait (a missing one is a "?") and art status. */
    protected readonly art = new SpeciesArtCache(this.portraits);

    private readonly list = viewChild(PmdCursorListDirective);

    protected readonly pokemon = computed<TravellingPokemon[]>(() => {
        const state = this.state();
        return state.kind === 'linked' ? state.pokemon : [];
    });

    /**
     * The cursor row in full — what a sighted player reads at a glance off
     * the row, plus the reason a blocked row's action will not run.
     */
    protected readonly infoText = computed(() => {
        const rows = this.pokemon();
        if (rows.length === 0) return '';
        const mon = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        const parts = [this.describe(mon)];
        const blocked = this.blockedText(mon);
        if (blocked) parts.push(blocked);
        return parts.join(' — ');
    });

    /** The cursor Pokémon's art status, for the line under the info. */
    protected readonly cursorArt = computed(() => {
        const rows = this.pokemon();
        if (rows.length === 0) return null;
        const mon = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        return this.art.status(mon.species, mon.shiny);
    });

    constructor() {
        void this.refresh();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    async refresh(): Promise<void> {
        this.state.set({ kind: 'loading' });
        const next = await this.transfers.list();
        this.state.set(next);
        if (next.kind === 'linked') void this.art.load(next.pokemon);
    }

    protected async link(): Promise<void> {
        if (this.linking()) return;
        this.linking.set(true);
        const outcome = await this.transfers.startTwitchLink();
        // `navigating` leaves the page; anything else stays and says why.
        if (outcome !== 'navigating') {
            this.linking.set(false);
            this.notice.set(this.t(linkStartKey(outcome)));
        }
    }

    // ── row text ────────────────────────────────────────────────────────────

    /** "Lv 100 (Lv 150 in brobot)" when the cap applies, else "Lv 42". */
    protected levelText(mon: TravellingPokemon): string {
        return mon.levelCapped
            ? this.t('transfer.row.levelCapped', { level: mon.pmdLevel, brobot: mon.brobotLevel })
            : this.t('transfer.row.level', { level: mon.pmdLevel });
    }

    protected stateLabel(mon: TravellingPokemon): string {
        switch (mon.state) {
            case 'here':
                return this.t('transfer.state.here');
            case 'in-minecraft':
                return this.t('transfer.state.inMinecraft');
            default:
                return this.t('transfer.state.inBrobot');
        }
    }

    protected genderGlyph(mon: TravellingPokemon): string {
        if (mon.gender === 'M') return '♂';
        if (mon.gender === 'F') return '♀';
        return '';
    }

    protected actionLabel(mon: TravellingPokemon): string {
        return mon.state === 'here' ? this.t('transfer.action.sendBack') : this.t('transfer.action.bring');
    }

    protected actionAria(mon: TravellingPokemon): string {
        const label =
            mon.state === 'here'
                ? this.t('transfer.action.sendBackAria', { species: mon.species })
                : this.t('transfer.action.bringAria', { species: mon.species });
        const blocked = this.blockedText(mon);
        return blocked ? `${label} — ${blocked}` : label;
    }

    /** Species, shiny and gender in words, the level, and where it is. */
    private describe(mon: TravellingPokemon): string {
        const traits = [mon.species];
        if (mon.shiny) traits.push(this.t('transfer.row.shiny'));
        if (mon.gender === 'M') traits.push(this.t('transfer.row.male'));
        if (mon.gender === 'F') traits.push(this.t('transfer.row.female'));
        return `${traits.join(', ')} · ${this.levelText(mon)} · ${this.stateLabel(mon)}`;
    }

    private blockedText(mon: TravellingPokemon): string {
        if (mon.canMove) return '';
        // Off in Minecraft, it says so even when the server named no reason.
        if (mon.state === 'in-minecraft') return this.t(refusalKey('in-minecraft'));
        if (!mon.blockedReason) return '';
        switch (mon.blockedReason) {
            case 'held-by-market':
                return this.t(refusalKey('held-by-market'));
            case 'register-closed':
                return this.t(refusalKey('register-closed'));
            case 'in-minecraft':
                return this.t(refusalKey('in-minecraft'));
            default:
                return this.t(refusalKey('away-elsewhere'));
        }
    }

    // ── actions ─────────────────────────────────────────────────────────────

    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }

    protected async act(mon: TravellingPokemon): Promise<void> {
        if (this.busy()) return;
        const blocked = this.blockedText(mon);
        if (blocked) {
            this.notice.set(blocked);
            return;
        }
        const bringing = mon.state !== 'here';
        const artStatus = bringing ? this.art.status(mon.species, mon.shiny) : null;
        const confirmed = await this.dialogs.confirm({
            title: bringing
                ? this.t('transfer.confirm.bringTitle', { species: mon.species })
                : this.t('transfer.confirm.sendBackTitle', { species: mon.species }),
            body: bringing
                ? this.t(
                      mon.levelCapped ? 'transfer.confirm.bringBodyCapped' : 'transfer.confirm.bringBody',
                      { species: mon.species, level: mon.pmdLevel, brobot: mon.brobotLevel },
                  )
                : this.t('transfer.confirm.sendBackBody', {
                      species: mon.species,
                      level: mon.pmdLevel,
                  }),
            ...(artStatus ? { note: this.t(speciesArtKey(artStatus)) } : {}),
            confirmLabel: bringing ? this.t('transfer.action.bring') : this.t('transfer.action.sendBack'),
            cancelLabel: this.t('transfer.confirm.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;

        this.busy.set(true);
        try {
            const outcome = bringing
                ? await this.transfers.bring(mon)
                : await this.transfers.sendBack(mon);
            if (outcome.ok) {
                this.notice.set(
                    bringing
                        ? this.t('transfer.done.brought', { species: mon.species })
                        : this.t('transfer.done.sentBack', { species: mon.species }),
                );
                // The row as the server now has it — no second request.
                this.state.update(state =>
                    state.kind === 'linked'
                        ? {
                              kind: 'linked',
                              pokemon: state.pokemon.map(row =>
                                  row.brobotId === outcome.travelling.brobotId ? outcome.travelling : row,
                              ),
                          }
                        : state,
                );
            } else {
                this.notice.set(this.t(refusalKey(outcome.reason), { species: mon.species }));
            }
        } finally {
            this.busy.set(false);
        }
    }
}
