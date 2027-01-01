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
import { TRANSFER_CONFIG, TRAVEL_RULES } from '@singularity/pmd-contracts';
import type { MinecraftTraveller, TravellingPokemon } from '@singularity/pmd-contracts';
import { injectDialogPageBack } from '../../../../../core/services/dialog/dialog-page-back';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import {
    BrobotTransferService,
    linkStartKey,
    refusalKey,
} from '../../../../../core/services/transfer/brobot-transfer.service';
import type { TravellingListState } from '../../../../../core/services/transfer/brobot-transfer.service';
import {
    MinecraftTransferService,
    minecraftRefusalKey,
    minecraftSendBlock,
} from '../../../../../core/services/transfer/minecraft-transfer.service';
import type {
    MinecraftListState,
    MinecraftOutcome,
    MinecraftSendBlock,
} from '../../../../../core/services/transfer/minecraft-transfer.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { SpeciesArtNoteComponent } from '../../../../../shared/components/species-art-note/species-art-note.component';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { widestEntry } from '../../../../../shared/lib/columns/widest-entry';
import { portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import type { PortraitSubject } from '../../../../../shared/lib/portraits/species-portrait';
import { speciesArtKey } from '../../../../../shared/lib/portraits/species-portrait';
import { arrivedAsLine } from '../../../../../shared/components/species-art-note/arrived-as-line';
import {
    TRAVELLING_FILTERS,
    readTravellingFilter,
    rowMatches,
    storeTravellingFilter,
    travellingRows,
} from './travelling-rows';
import type { TravelOrigin, TravellingFilter, TravellingRow } from './travelling-rows';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PokemonIconComponent } from '../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { fusedWithWhom, fusionLinks } from '../../../../../shared/lib/pokemon-data/fusions';
import { translateLine } from '../../../../../shared/lib/log-line/log-line';
import { FusionService } from '../../../services/fusion/fusion.service';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';

type BrobotState = TravellingListState | { kind: 'loading' };
type MinecraftState = MinecraftListState | { kind: 'loading' };

/** One row of the Send picker: a registered roster entry, and why it cannot go if it cannot. */
interface Candidate {
    entry: PmdRosterEntry;
    block: MinecraftSendBlock | null;
}

/**
 * The Team Register's "Traveling Pokémon" tab (Chansey's desk): every
 * Pokémon traveling between PMD and another game — brobot, the Twitch bot
 * (doc 46 §3), and the Minecraft (Cobblemon) server (`minecraft-travel.ts`)
 * — in ONE list, each row badged with where it is from.
 *
 * ## At Chansey's, not Kangaskhan's (owner, 2026-12-06)
 *
 * It was Kangaskhan Storage's third tab until then, beside two item tabs.
 * These are Pokémon, so they check in and out where every other Pokémon is
 * managed: a Pokémon brought here is in the register's box one tab away.
 *
 * ## One tab, not two (owner, 2026-10-20)
 *
 * > "it would be nice if travelling pokemon included minecraft pokemon too.
 * > can filter between brobot vs minecraft pokemon still, or maybe have an
 * > icon/text saying which pokemon was from where. Reduces friction in all
 * > these tabs unless there is a good reason not to do this."
 *
 * Minecraft had a fourth tab of its own until then. Only the LIST is shared:
 * each row keeps its own counter's action and refusal copy — brobot's Bring
 * here / Send back, Minecraft's Bring here / Cancel and Send picker — and
 * each origin's status (signed out, offline, unlinked…) is its own line
 * above the list, in its own words. The merge and the filter are
 * `travelling-rows.ts`.
 *
 * The chip row (All · brobot · Minecraft) appears only when the register's
 * first answer said Minecraft travel is available (`minecraft`
 * non-null): without it the list is brobot's alone, exactly as before, and
 * a stored Minecraft choice is not obeyed (nor overwritten). The chips are
 * plain toggle buttons in DOM order before the list, so the dialog's focus
 * walk — arrows, d-pad, Tab — passes through them on its way to the rows.
 *
 * One action per row is the cursor list's shape (doc 29 §7a), so it is an
 * `appPmdCursorList` with a rail, measured (`pageSize="auto"`) against the
 * pane the register's full-size frame gives it.
 *
 * Nothing here is load-bearing for the rest of the game (the offline rule):
 * brobot's list is fetched when the tab opens, Minecraft's comes with the
 * dialog, and a failure is a sentence and a Retry, never a blocked dialog.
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
        LibGameButtonDirective,
        OnlineUnavailableComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        SpeciesArtNoteComponent,
        PokemonIconComponent,
    ],
    template: `
        <!-- Pokémon travel through api-time (brobot, Minecraft): the
             community build has no server, so the pane says so. -->
        @if (!online) {
        <app-online-unavailable class="note" />
        } @else if (picking()) {
        <p class="note cap">{{ t('minecraftTravel.picker.intro') }}</p>
        @if (unregisteredCount() > 0) {
        <p class="note dim cap">
            {{ t('minecraftTravel.picker.unregistered', { count: unregisteredCount() }) }}
        </p>
        }
        <ul
            class="rows"
            [appPmdCursorList]="candidates()"
            [style.--travel-col-name]="pickerColumns().name"
            [style.--travel-col-level]="pickerColumns().level"
            pageSize="auto"
            #list="appPmdCursorList"
            [ariaLabel]="t('minecraftTravel.picker.listLabel')">
            @for (slot of list.window(); track slot.item.entry.id) {
            @let row = slot.item;
            <li class="row" [appPmdCursorRow]="slot">
                <app-pokemon-icon
                    class="portrait-cell"
                    [portraitUrl]="art.url(portraitOf(row.entry)) ?? undefined"
                    [shiny]="row.entry.shiny === true" />
                <span class="name-col pmd-col"><span class="name" appAutoScrollLine>
                    {{ nameOf(row.entry) }}@if (genderGlyph(row.entry.gender); as glyph) {<span class="gender" aria-hidden="true"> {{ glyph }}</span>}
                </span></span>
                <span class="level-col pmd-col end"><span class="level" appAutoScrollLine>
                    {{ t('minecraftTravel.row.level', { level: row.entry.level }) }}
                </span></span>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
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
            <button type="button" libGameBtn variant="secondary" class="action" (click)="closePicker()">
                {{ t('minecraftTravel.action.back') }}
            </button>
        </div>
        } @else {
        @if (minecraftOn()) {
        <div class="filters" role="group" aria-labelledby="travelling-filter-label">
            <span class="filters-label" id="travelling-filter-label">{{ t('transfer.filter.label') }}</span>
            @for (option of filters; track option) {
            <button
                type="button"
                libGameBtn variant="secondary" class="filter-chip"
                [attr.aria-pressed]="filter() === option ? 'true' : 'false'"
                (click)="setFilter(option)">
                @if (option === 'brobot') {
                <svg class="origin-icon" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M3.5 0h1v1.5h-1z M1 1.5h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M2 3.5v1h1v-1z M5 3.5v1h1v-1z" fill-rule="evenodd" /></svg>
                } @else if (option === 'minecraft') {
                <svg class="origin-icon" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M0 0h8v3h-8z M0 3.5h8v4.5h-8z M1.5 4.5v1h1v-1z M5 6v1h1v-1z" fill-rule="evenodd" /></svg>
                }
                {{ filterLabel(option) }}
            </button>
            }
        </div>
        }

        @if (showBrobot()) {
        @switch (brobotState().kind) {
        @case ('loading') {
        <p class="note" role="status">{{ t('transfer.pane.loading') }}</p>
        }
        @case ('signed-out') {
        <p class="note">{{ t('transfer.pane.signedOut') }}</p>
        }
        @case ('offline') {
        <p class="note">{{ t('transfer.pane.offline') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshBrobot()">
                {{ t('transfer.pane.retry') }}
            </button>
        </div>
        }
        @case ('unavailable') {
        <p class="note">{{ t('transfer.pane.unavailable') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshBrobot()">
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
                libGameBtn variant="secondary" class="action"
                [attr.aria-disabled]="linking() ? 'true' : null"
                (click)="link()">
                {{ t('transfer.link.button') }}
            </button>
        </div>
        }
        @case ('linked') {
        <p class="note dim cap">{{ t('transfer.pane.capNote', { cap: levelCap }) }}</p>
        }
        }
        }

        @if (showMinecraft()) {
        @switch (minecraftState().kind) {
        @case ('loading') {
        <p class="note" role="status">{{ t('minecraftTravel.pane.loading') }}</p>
        }
        @case ('signed-out') {
        <p class="note">{{ t('minecraftTravel.pane.signedOut') }}</p>
        }
        @case ('offline') {
        <p class="note">{{ t('minecraftTravel.pane.offline') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshMinecraft()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('unavailable') {
        <p class="note">{{ t('minecraftTravel.pane.unavailable') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshMinecraft()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('not-available') {
        <p class="note">{{ t('minecraftTravel.pane.notAvailable') }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshMinecraft()">
                {{ t('minecraftTravel.pane.retry') }}
            </button>
        </div>
        }
        @case ('unlinked') {
        <p class="note">{{ t('minecraftTravel.pane.unlinked') }}</p>
        <p class="note dim">{{ t('minecraftTravel.pane.capNote', { cap: levelCap }) }}</p>
        <div class="actions">
            <button type="button" libGameBtn variant="secondary" class="action" (click)="refreshMinecraft()">
                {{ t('minecraftTravel.pane.checkAgain') }}
            </button>
        </div>
        }
        @case ('linked') {
        <p class="note dim cap">{{ t('minecraftTravel.pane.capNote', { cap: levelCap }) }}</p>
        @if (minecraftName(); as name) {
        <p class="note dim cap">{{ t('minecraftTravel.pane.deliverTo', { name }) }}</p>
        }
        }
        }
        }

        @if (listShown()) {
        <ul
            class="rows"
            [appPmdCursorList]="rows()"
            [style.--travel-col-name]="columns().name"
            [style.--travel-col-level]="columns().level"
            [style.--travel-col-origin]="columns().origin"
            [style.--travel-col-state]="columns().state"
            [style.--travel-col-action]="columns().action"
            pageSize="auto"
            #list="appPmdCursorList"
            [ariaLabel]="listLabel()">
            @for (slot of list.window(); track slot.item.key) {
            @let row = slot.item;
            <li class="row" [appPmdCursorRow]="slot">
                <app-pokemon-icon
                    class="portrait-cell"
                    [portraitUrl]="art.url(rowPortrait(row)) ?? undefined"
                    [shiny]="row.mon.shiny" />
                <span class="name-col pmd-col"><span class="name" appAutoScrollLine>
                    {{ displayName(row) }}@if (genderGlyph(row.mon.gender); as glyph) {<span class="gender" aria-hidden="true"> {{ glyph }}</span>}
                </span></span>
                <span class="level-col pmd-col end"><span class="level" appAutoScrollLine>{{ levelText(row) }}</span></span>
                <span class="origin" [class.minecraft]="row.origin === 'minecraft'">
                    @if (row.origin === 'brobot') {
                    <svg class="origin-icon" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M3.5 0h1v1.5h-1z M1 1.5h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M2 3.5v1h1v-1z M5 3.5v1h1v-1z" fill-rule="evenodd" /></svg>
                    } @else {
                    <svg class="origin-icon" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M0 0h8v3h-8z M0 3.5h8v4.5h-8z M1.5 4.5v1h1v-1z M5 6v1h1v-1z" fill-rule="evenodd" /></svg>
                    }
                    <span class="origin-col pmd-col">{{ originLabel(row.origin) }}</span>
                </span>
                <span class="chip pmd-col" [class.here]="isHere(row)">{{ stateLabel(row) }}</span>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="actionAria(row)"
                    [attr.aria-disabled]="busy() || blocked(row) ? 'true' : null"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    (pointerenter)="hoverRow($event, slot.index)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="act(row)">
                    <span class="action-col pmd-col">{{ actionLabel(row) }}</span>
                </button>
            </li>
            } @empty {
            <li class="row empty">{{ emptyText() }}</li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        <div class="info" role="note">{{ infoText() }}</div>
        <p class="art-line" appAutoScrollLine><app-species-art-note [status]="cursorArt()" /></p>
        }
        @if (showMinecraft() && minecraftState().kind === 'linked') {
        <div class="actions foot">
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [attr.aria-disabled]="busy() ? 'true' : null"
                (click)="openPicker()">
                {{ t('minecraftTravel.pane.send') }}
            </button>
        </div>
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

            /* Two origins can each put a line here, so none of them flexes:
               the list below takes what is left (doc 29 §3.6). */
            .note {
                flex: 0 0 auto;
                margin: var(--ui-space-2) 0 var(--ui-space-4);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .note.dim {
                opacity: 0.8;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .note.cap {
                margin: 0 0 var(--ui-space-2);
            }

            .actions {
                flex: 0 0 auto;
                display: flex;
                gap: var(--ui-space-3);
                margin-bottom: var(--ui-space-2);
            }

            .actions.foot {
                margin: var(--ui-space-2) 0 0;
            }

            /* The filter: toggle buttons, said by aria-pressed and SHOWN by
               the gold frame and the check, never by colour alone (1.4.1). */
            .filters {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-3);
                margin: 0 0 var(--ui-space-3);
            }

            .filters-label {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                opacity: 0.85;
            }

            .filter-chip {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
            }

            .filter-chip[aria-pressed='true'] {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .filter-chip[aria-pressed='true']::before {
                content: '✓';
                line-height: 1;
            }

            .origin-icon {
                flex: 0 0 auto;
                width: calc(10px * var(--ui-font-scale, 1));
                height: calc(10px * var(--ui-font-scale, 1));
                fill: currentColor;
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
                /* Two lines where one has no room (a narrow phone at a large
                   text size): in every row alike, as every cell is a column. */
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-1) var(--ui-space-4);
                box-sizing: border-box;
                min-height: calc(36px * var(--ui-font-scale, 1));
                background: var(--pmd-card-fill);
                border: 1px solid var(--pmd-card-edge);
                border-radius: var(--ui-radius-sm);
                padding: var(--ui-space-1) var(--ui-space-4);
                margin-bottom: var(--ui-space-1);
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.pmd-cursor-active {
                background: var(--pmd-cursor-row-fill);
                border-color: var(--pmd-cursor-row-edge);
            }

            .row.empty {
                opacity: 0.75;
                /* Holds no widget, so it is the focus target itself. */
                padding: var(--lib-game-ring-clearance);
            }

            /* The face is app-pokemon-icon (doc 29 §6f): the portrait and
               the shiny ✨. The level stays a column of its own, because it
               carries the cap ("Lv 100 (Lv 150 in brobot)"). */
            .portrait-cell {
                flex: 0 0 auto;
                box-sizing: border-box;
                width: calc(30px * var(--ui-font-scale, 1));
                height: calc(30px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window (doc 29 §6.1). */
            .name,
            .level {
                white-space: nowrap;
                line-height: 1;
                min-width: 0;
            }

            .name-col {
                flex: 1 1 auto;
                max-width: 100%;
                --pmd-col-widest: var(--travel-col-name, none);
            }

            /* Level, origin, state and button are columns (.pmd-col): each is
               as wide as the whole list's widest, so the name in front of
               them has the same room, and they the same place, in every row. */
            .level-col {
                flex: 0 1 auto;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                --pmd-col-widest: var(--travel-col-level, none);
            }

            .origin-col {
                --pmd-col-widest: var(--travel-col-origin, none);
            }

            .row .action {
                margin-inline-start: auto;
            }

            .action-col {
                justify-items: center;
                --pmd-col-widest: var(--travel-col-action, none);
            }

            .level {
                color: var(--pmd-info);
            }

            /* The glyph is outside the game font, so its own line box. */
            .gender {
                line-height: 1;
            }

            /* Where it is from: an icon AND the word, so neither shape nor
               colour carries it alone (1.4.1). */
            .origin {
                flex: 0 0 auto;
                display: inline-flex;
                align-items: center;
                gap: calc(3px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1;
                white-space: nowrap;
                color: var(--pmd-info);
            }

            .origin.minecraft {
                color: var(--pmd-ok);
            }

            /* The state as a word on a chip — never colour alone (1.4.1). */
            .chip {
                flex: 0 0 auto;
                justify-items: center;
                --pmd-col-widest: var(--travel-col-state, none);
                padding: var(--ui-space-1) var(--ui-space-3);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: var(--ui-radius-md);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1;
                white-space: nowrap;
            }

            .chip.here {
                border-color: var(--pmd-gold);
                color: var(--pmd-gold-bright);
            }

            .action {
                flex: 0 0 auto;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
            }

            .action[aria-disabled='true'] {
                opacity: 0.55;
            }

            /* Two lines reserved, for the same reason as the storage info
               pane: text that swaps as the cursor moves must not resize the
               list above it. In em: the text has a floor on a phone. */
            .info {
                flex: 0 0 auto;
                height: calc(2 * 1.35em);
                overflow: hidden;
                margin-top: var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.85;
            }

            /* The cursor Pokémon's art status: one line, which scrolls
               rather than wraps, so the list above keeps its height. */
            .art-line {
                flex: 0 0 auto;
                margin: 0;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                min-height: calc(1.35 * 11px * var(--ui-font-scale, 1));
            }

            .notice {
                flex: 0 0 auto;
                margin: var(--ui-space-2) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class TravellingPokemonPaneComponent implements OnInit {
    protected readonly t = injectText();
    private readonly brobotTransfers = inject(BrobotTransferService);
    /** False in the community build: nothing travels, and the pane says why. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly minecraftTransfers = inject(MinecraftTransferService);
    private readonly save = inject(SaveService);
    private readonly fusion = inject(FusionService);
    private readonly dialogs = inject(DialogService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly language = inject(PAGE_LANGUAGE);

    /**
     * The register's first answer about Minecraft travel, or null when
     * it is not available here (no server, signed out, a failed read) — in
     * which case the list is brobot's alone and there is no chip row.
     */
    readonly minecraft = input<MinecraftListState | null>(null);

    /** PMD's level cap, for the explanation lines (brobot migration plan §4). */
    protected readonly levelCap = TRANSFER_CONFIG.pmdLevelCap;
    protected readonly filters = TRAVELLING_FILTERS;

    protected readonly brobotState = signal<BrobotState>({ kind: 'loading' });
    /** Starts from the dialog's answer, so the tab costs no second request. */
    protected readonly minecraftState = linkedSignal<MinecraftState>(
        () => this.minecraft() ?? { kind: 'not-available' },
    );
    protected readonly minecraftOn = computed(() => this.minecraft() !== null);

    /** The chip the player last lit in this browser; All until they do. */
    private readonly chosenFilter = signal<TravellingFilter>(readTravellingFilter());
    /** Without Minecraft there is nothing to filter, whatever was stored. */
    protected readonly filter = computed<TravellingFilter>(() =>
        this.minecraftOn() ? this.chosenFilter() : 'all',
    );
    protected readonly showBrobot = computed(() => this.filter() !== 'minecraft');
    protected readonly showMinecraft = computed(() => this.minecraftOn() && this.filter() !== 'brobot');

    /** The Send picker is up in place of the travellers. */
    protected readonly picking = signal(false);
    protected readonly candidates = signal<Candidate[]>([]);
    /** Roster entries left out of the picker for having no register seal. */
    protected readonly unregisteredCount = signal(0);
    /** A move in flight: every action waits, so two taps are one request. */
    protected readonly busy = signal(false);
    protected readonly linking = signal(false);
    protected readonly notice = signal('');
    /** Each species' portrait (a missing one is a "?") and art status. */
    protected readonly art = new SpeciesArtCache(this.portraits);
    /** For the template: a roster entry's own face. */
    protected readonly portraitOf = portraitOf;

    private readonly list = viewChild(PmdCursorListDirective);

    private readonly brobotPokemon = computed<TravellingPokemon[]>(() => {
        const state = this.brobotState();
        return state.kind === 'linked' ? state.pokemon : [];
    });

    private readonly travellers = computed<MinecraftTraveller[]>(() => {
        const state = this.minecraftState();
        return this.minecraftOn() && state.kind === 'linked' ? state.travellers : [];
    });

    protected readonly minecraftName = computed(() => {
        const state = this.minecraftState();
        return state.kind === 'linked' ? state.minecraftName : null;
    });

    /** Every row of both origins, before the filter. */
    private readonly allRows = computed(() => travellingRows(this.brobotPokemon(), this.travellers()));

    protected readonly rows = computed<TravellingRow[]>(() => {
        const filter = this.filter();
        return this.allRows().filter(row => rowMatches(row, filter));
    });

    /** A list as soon as one origin in view has one; until then, only the status lines. */
    protected readonly listShown = computed(
        () =>
            (this.showBrobot() && this.brobotState().kind === 'linked') ||
            (this.showMinecraft() && this.minecraftState().kind === 'linked'),
    );

    private readonly cursorRow = computed(() => {
        const rows = this.rows();
        if (rows.length === 0) return null;
        return rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
    });

    /**
     * The cursor row in full — what a sighted player reads at a glance off
     * the row, plus the reason a blocked row's action will not run.
     */
    protected readonly infoText = computed(() => {
        const row = this.cursorRow();
        if (!row) return '';
        const parts = [this.describe(row)];
        const arrived = this.arrivedLine(row);
        if (arrived) parts.push(arrived);
        const blocked = this.blockedText(row);
        if (blocked) parts.push(blocked);
        return parts.join(' — ');
    });

    /** The cursor Pokémon's art status, for the line under the info. */
    protected readonly cursorArt = computed(() => {
        const row = this.cursorRow();
        return row ? this.art.status(this.rowPortrait(row)) : null;
    });

    /** The cursor candidate's art status. */
    protected readonly pickerArt = computed(() => {
        const rows = this.candidates();
        if (rows.length === 0) return null;
        const { entry } = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        return this.art.status(portraitOf(entry));
    });

    /** The cursor candidate in full, and why it cannot go if it cannot. */
    protected readonly pickerInfo = computed(() => {
        const rows = this.candidates();
        if (rows.length === 0) return '';
        const row = rows[Math.min(this.list()?.cursor() ?? 0, rows.length - 1)];
        const parts = [this.describeEntry(row.entry)];
        const arrived = arrivedAsLine(this.t.bind(this), row.entry.species, row.entry.arrivedAs);
        if (arrived) parts.push(arrived);
        if (row.block) parts.push(this.blockText(row));
        return parts.join(' — ');
    });

    constructor() {
        injectDialogPageBack(() => this.picking(), () => this.closePicker());
        if (this.online) void this.refreshBrobot();
    }

    ngOnInit(): void {
        // The dialog's answer's portraits; a refresh loads its own.
        this.loadMinecraftPortraits(this.minecraftState());
    }

    async refreshBrobot(): Promise<void> {
        this.brobotState.set({ kind: 'loading' });
        const next = await this.brobotTransfers.list();
        this.brobotState.set(next);
        if (next.kind === 'linked') void this.art.load(next.pokemon.map(mon => portraitOf(mon)));
    }

    async refreshMinecraft(): Promise<void> {
        this.minecraftState.set({ kind: 'loading' });
        this.picking.set(false);
        const next = await this.minecraftTransfers.list();
        this.minecraftState.set(next);
        this.loadMinecraftPortraits(next);
    }

    protected async link(): Promise<void> {
        if (this.linking()) return;
        this.linking.set(true);
        const outcome = await this.brobotTransfers.startTwitchLink();
        // `navigating` leaves the page; anything else stays and says why.
        if (outcome !== 'navigating') {
            this.linking.set(false);
            this.notice.set(this.t(linkStartKey(outcome)));
        }
    }

    // ── the filter ──────────────────────────────────────────────────────────

    protected setFilter(filter: TravellingFilter): void {
        if (filter === this.chosenFilter()) return;
        this.chosenFilter.set(filter);
        storeTravellingFilter(filter);
        this.notice.set('');
        // The cursor indexes the FILTERED list: start it at the top.
        this.list()?.pointTo(0);
    }

    /** Written out, not built: `i18n-keys.spec.ts` reads the literals. */
    protected filterLabel(filter: TravellingFilter): string {
        return filter === 'all' ? this.t('transfer.filter.all') : this.originLabel(filter);
    }

    /** The list's columns, cut for all of its rows, the ones on other pages too. */
    protected readonly columns = computed(() => {
        this.language();
        const rows = this.rows();
        return {
            name: widestEntry(rows.map(row => this.named(this.displayName(row), row.mon.gender))),
            level: widestEntry(rows.map(row => this.levelText(row))),
            origin: widestEntry(rows.map(row => this.originLabel(row.origin))),
            state: widestEntry(rows.map(row => this.stateLabel(row))),
            action: widestEntry(rows.map(row => this.actionLabel(row))),
        };
    });
    protected readonly pickerColumns = computed(() => {
        this.language();
        const entries = this.candidates().map(({ entry }) => entry);
        return {
            name: widestEntry(entries.map(entry => this.named(this.nameOf(entry), entry.gender))),
            level: widestEntry(entries.map(entry => this.t('minecraftTravel.row.level', { level: entry.level }))),
        };
    });

    /** A name with its gender glyph, as the row draws them. */
    private named(name: string, gender: 'M' | 'F' | null | undefined): string {
        return `${name} ${this.genderGlyph(gender) ?? ''}`.trim();
    }

    protected originLabel(origin: TravelOrigin): string {
        return origin === 'brobot' ? this.t('transfer.origin.brobot') : this.t('transfer.origin.minecraft');
    }

    protected listLabel(): string {
        switch (this.filter()) {
            case 'brobot':
                return this.t('transfer.pane.listLabel');
            case 'minecraft':
                return this.t('minecraftTravel.pane.listLabel');
            default:
                return this.minecraftOn() ? this.t('transfer.pane.listLabelAll') : this.t('transfer.pane.listLabel');
        }
    }

    protected emptyText(): string {
        switch (this.filter()) {
            case 'brobot':
                return this.t('transfer.pane.empty');
            case 'minecraft':
                return this.t('minecraftTravel.pane.empty');
            default:
                return this.minecraftOn() ? this.t('transfer.pane.emptyAll') : this.t('transfer.pane.empty');
        }
    }

    // ── row text ────────────────────────────────────────────────────────────

    /** "Sparky (Pikachu)" for a nicknamed Minecraft traveller, else the species. */
    protected displayName(row: TravellingRow): string {
        if (row.counter === 'minecraft' && row.mon.nickname) {
            return this.t('minecraftTravel.row.nicknamed', { nickname: row.mon.nickname, species: row.mon.species });
        }
        return row.mon.species;
    }

    /** A row's own face: its species, its coat, its gender and (a Minecraft traveller's) arrived form. */
    protected rowPortrait(row: TravellingRow): PortraitSubject {
        return portraitOf({ species: row.mon.species, shiny: row.mon.shiny, gender: row.mon.gender, arrivedAs: this.arrivedAsOf(row) });
    }

    /** The form a Minecraft traveller arrived as, where PMD shows it as its species; brobot's never differ. */
    protected arrivedAsOf(row: TravellingRow): MinecraftTraveller['arrivedAs'] {
        return row.counter === 'minecraft' ? (row.mon.arrivedAs ?? null) : null;
    }

    /** "Shown as Unown, arrived as Unown-B", or '' (`arrivedAsLine`). */
    private arrivedLine(row: TravellingRow): string {
        return arrivedAsLine(this.t.bind(this), row.mon.species, this.arrivedAsOf(row));
    }

    /** "Lv 100 (Lv 150 in brobot / Minecraft)" when the cap applies, else "Lv 42". */
    protected levelText(row: TravellingRow): string {
        if (row.counter === 'brobot') {
            const mon = row.mon;
            return mon.levelCapped
                ? this.t('transfer.row.levelCapped', { level: mon.pmdLevel, brobot: mon.brobotLevel })
                : this.t('transfer.row.level', { level: mon.pmdLevel });
        }
        const mon = row.mon;
        return mon.levelCapped
            ? this.t('minecraftTravel.row.levelCapped', { level: mon.pmdLevel, full: mon.level })
            : this.t('minecraftTravel.row.level', { level: mon.pmdLevel });
    }

    protected isHere(row: TravellingRow): boolean {
        return row.counter === 'brobot' ? row.mon.state === 'here' : row.mon.state === 'arrived';
    }

    protected stateLabel(row: TravellingRow): string {
        if (row.counter === 'brobot') {
            switch (row.mon.state) {
                case 'here':
                    return this.t('transfer.state.here');
                case 'in-minecraft':
                    return this.t('transfer.state.inMinecraft');
                default:
                    return this.t('transfer.state.inBrobot');
            }
        }
        switch (row.mon.state) {
            case 'arrived':
                return this.t('minecraftTravel.state.arrived');
            case 'on-the-way':
                return this.t('minecraftTravel.state.onTheWay');
            default:
                return this.t('minecraftTravel.state.inMinecraft');
        }
    }

    private minecraftStateInfo(mon: MinecraftTraveller): string {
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

    protected actionLabel(row: TravellingRow): string {
        if (row.counter === 'brobot') {
            return row.mon.state === 'here' ? this.t('transfer.action.sendBack') : this.t('transfer.action.bring');
        }
        return row.mon.state === 'on-the-way'
            ? this.t('minecraftTravel.action.cancel')
            : this.t('minecraftTravel.action.bring');
    }

    /**
     * The action, then where the Pokémon is from, then what it arrived as
     * when PMD shows it as its species, then why it cannot run if it cannot.
     */
    protected actionAria(row: TravellingRow): string {
        const origin = this.originLabel(row.origin);
        if (row.counter === 'brobot') {
            const mon = row.mon;
            const label =
                mon.state === 'here'
                    ? this.t('transfer.action.sendBackAria', { species: mon.species })
                    : this.t('transfer.action.bringAria', { species: mon.species });
            const blocked = this.blockedText(row);
            return blocked ? `${label} (${origin}) — ${blocked}` : `${label} (${origin})`;
        }
        const mon = row.mon;
        const name = this.displayName(row);
        const arrived = this.arrivedLine(row);
        const from = arrived ? `(${origin}) — ${arrived}` : `(${origin})`;
        switch (mon.state) {
            case 'arrived':
                return `${this.t('minecraftTravel.action.bringAria', { name })} ${from}`;
            case 'on-the-way':
                return `${this.t('minecraftTravel.action.cancelAria', { name })} ${from}`;
            default:
                return `${this.t('minecraftTravel.action.inMinecraftAria', { name })} ${from} — ${this.minecraftStateInfo(mon)}`;
        }
    }

    protected blocked(row: TravellingRow): boolean {
        return row.counter === 'brobot' ? !row.mon.canMove : row.mon.state === 'in-minecraft';
    }

    /** What the team calls a local Pokémon: its nickname, else its species. */
    protected nameOf(entry: PmdRosterEntry): string {
        return pokemonName(entry);
    }

    protected sendAria(row: Candidate): string {
        const label = this.t('minecraftTravel.action.sendAria', { name: pokemonName(row.entry) });
        const arrived = arrivedAsLine(this.t.bind(this), row.entry.species, row.entry.arrivedAs);
        return [label, arrived, row.block ? this.blockText(row) : ''].filter(Boolean).join(' — ');
    }

    /** Name, shiny and gender in words, the level, where it is from and where it is. */
    private describe(row: TravellingRow): string {
        const traits = [this.displayName(row), ...this.traitWords(row.mon.shiny, row.mon.gender)];
        return [traits.join(', '), this.levelText(row), this.originLabel(row.origin), this.stateLabel(row)].join(
            ' · ',
        );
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

    /** Why the row's action will not run — each counter's own words — or ''. */
    private blockedText(row: TravellingRow): string {
        if (row.counter === 'minecraft') {
            return row.mon.state === 'in-minecraft' ? this.minecraftStateInfo(row.mon) : '';
        }
        const mon = row.mon;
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

    private blockText(row: Candidate): string {
        return row.block ? this.t(minecraftRefusalKey(row.block), { name: pokemonName(row.entry) }) : '';
    }

    // ── actions ─────────────────────────────────────────────────────────────

    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }

    protected act(row: TravellingRow): Promise<void> {
        return row.counter === 'brobot' ? this.actBrobot(row) : this.actMinecraft(row);
    }

    private async actBrobot(row: Extract<TravellingRow, { counter: 'brobot' }>): Promise<void> {
        if (this.busy()) return;
        const mon = row.mon;
        const blocked = this.blockedText(row);
        if (blocked) {
            this.notice.set(blocked);
            return;
        }
        if (mon.state === 'here' && mon.registerId && !(await this.mayLeave(mon.registerId, refusalKey('fused'), { species: mon.species }))) return;
        const bringing = mon.state !== 'here';
        const artStatus = bringing ? this.art.status(this.rowPortrait(row)) : null;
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
            const outcome = bringing ? await this.brobotTransfers.bring(mon) : await this.brobotTransfers.sendBack(mon);
            if (outcome.ok) {
                this.notice.set(
                    bringing
                        ? this.t('transfer.done.brought', { species: mon.species })
                        : this.t('transfer.done.sentBack', { species: mon.species }),
                );
                // The row as the server now has it — no second request.
                this.brobotState.update(state =>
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
                this.notice.set(
                    this.t(refusalKey(outcome.reason), {
                        species: mon.species,
                        count: TRAVEL_RULES.sendsPerDay,
                    }),
                );
            }
        } finally {
            this.busy.set(false);
        }
    }

    private async actMinecraft(row: Extract<TravellingRow, { counter: 'minecraft' }>): Promise<void> {
        if (this.busy()) return;
        const mon = row.mon;
        if (mon.state === 'in-minecraft') {
            this.notice.set(this.minecraftStateInfo(mon));
            return;
        }
        const name = this.displayName(row);
        const bringing = mon.state === 'arrived';
        const artStatus = this.art.status(this.rowPortrait(row));
        const arrived = this.arrivedLine(row);
        const note = [artStatus ? this.t(speciesArtKey(artStatus)) : '', arrived].filter(Boolean).join(' · ');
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
                      ...(note ? { note } : {}),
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

        const outcome = await this.runMinecraft(
            () => (bringing ? this.minecraftTransfers.bring(mon) : this.minecraftTransfers.cancel(mon)),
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
            // A brobot Pokémon's own row was hidden behind this one, and
            // still says "in Minecraft": ask brobot where it is now.
            if (row.origin === 'brobot') await this.refreshBrobotKeepingNotice();
        } else if (outcome.reason === 'claimed' || outcome.reason === 'not-found') {
            // The list was out of date; show where it really is.
            await this.refreshMinecraftKeepingNotice();
        }
    }

    /** The registered roster, sendable first; the unsealed ones are counted, not listed. */
    protected async openPicker(keepNotice = false): Promise<void> {
        if (this.busy()) return;
        if (!keepNotice) this.notice.set('');
        const [roster, profile] = await Promise.all([this.save.getRoster(), this.save.getProfile()]);
        const registered = roster.filter(entry => entry.registered === true);
        const fusions = fusionLinks(roster);
        const rows = registered.map(entry => ({ entry, block: minecraftSendBlock(entry, profile, fusions) }));
        this.candidates.set([
            ...rows.filter(row => row.block === null),
            ...rows.filter(row => row.block !== null),
        ]);
        this.unregisteredCount.set(roster.length - registered.length);
        this.picking.set(true);
        void this.art.load(
            registered.map(entry => portraitOf(entry)),
        );
    }

    protected closePicker(): void {
        this.picking.set(false);
    }

    protected async send(row: Candidate): Promise<void> {
        if (this.busy()) return;
        const name = pokemonName(row.entry);
        if (row.block === 'fused') {
            // Separated, the list is read again: it can go now, or the next reason is there to read.
            if (await this.mayLeave(row.entry.id, minecraftRefusalKey('fused'), { name })) await this.openPicker(true);
            return;
        }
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

        const outcome = await this.runMinecraft(() => this.minecraftTransfers.send(row.entry.id), name);
        if (!outcome?.ok) return;
        this.notice.set(this.t('minecraftTravel.done.sent', { name }));
        this.picking.set(false);
        const traveller = outcome.traveller;
        if (traveller) {
            this.replaceTraveller(row.entry.id, traveller);
            void this.art.load([portraitOf(traveller)]);
        } else {
            // It went, but the answer did not describe it: ask where it is.
            await this.refreshMinecraftKeepingNotice();
        }
    }

    /**
     * A Pokémon in a fusion cannot leave (doc 113 §3): offer to separate the
     * two. True when it is in none, or is separated now; else the notice line
     * says why not (`refusal`).
     */
    private async mayLeave(rosterId: string, refusal: string, params: Record<string, string>): Promise<boolean> {
        if (!fusedWithWhom(fusionLinks(await this.save.getRoster()), rosterId)) return true;
        const outcome = await this.fusion.separate(rosterId, { leaving: true });
        if (outcome.kind === 'separated') {
            this.notice.set(this.t('story.fusion.done.separated', { name: outcome.name, partner: outcome.partner }));
            return true;
        }
        this.notice.set(
            outcome.kind === 'fusion-refused'
                ? this.t('story.bag.target.refused', {
                      name: outcome.name,
                      reason: translateLine(outcome.why, (key, values) => this.t(key, values)),
                  })
                : this.t(refusal, params),
        );
        return false;
    }

    /** One Minecraft move, with the busy flag held and a refusal said in the notice line. */
    private async runMinecraft(
        move: () => Promise<MinecraftOutcome>,
        name: string,
    ): Promise<MinecraftOutcome | null> {
        this.busy.set(true);
        try {
            const outcome = await move();
            if (!outcome.ok) {
                this.notice.set(
                    this.t(minecraftRefusalKey(outcome.reason), { name, count: TRAVEL_RULES.sendsPerDay }),
                );
            }
            return outcome;
        } finally {
            this.busy.set(false);
        }
    }

    private async refreshMinecraftKeepingNotice(): Promise<void> {
        const notice = this.notice();
        await this.refreshMinecraft();
        this.notice.set(notice);
    }

    private async refreshBrobotKeepingNotice(): Promise<void> {
        const notice = this.notice();
        await this.refreshBrobot();
        this.notice.set(notice);
    }

    /** The traveller under `registerId` replaced (or added), or dropped when `next` is null. */
    private replaceTraveller(registerId: string, next: MinecraftTraveller | null): void {
        this.minecraftState.update(state => {
            if (state.kind !== 'linked') return state;
            const others = state.travellers.filter(row => row.registerId !== registerId);
            return { ...state, travellers: next ? [...others, next] : others };
        });
    }

    private loadMinecraftPortraits(state: MinecraftState): void {
        if (state.kind === 'linked') void this.art.load(state.travellers.map(traveller => portraitOf(traveller)));
    }
}
