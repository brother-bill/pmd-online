import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../../core/services/save/save.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { RegisteredSealComponent } from '../../registered-seal/registered-seal.component';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import type { PendingPrize } from '../../../lib/registry/registry-types';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { rankProgress, xpForLevel } from '../../../lib/dungeon/progression';
import type { RankProgress } from '../../../lib/dungeon/progression';
import { getItemDef, describeItem } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import { RosterQueryStore } from '../../../lib/roster/roster-query.store';
import { originOf } from '../../../lib/roster/roster-query';
import type { RosterSort } from '../../../lib/roster/roster-query';
import { filterableTypes } from '../../../lib/roster/species-filter';
// Direct file import: the turn-system barrel pulls Phaser into jsdom suites
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import {
    getPMDSpecies,
    getPMDSpriteInfo,
    getPMDMove,
    describeMove,
    calcPMDTypeEffectiveness,
    getPMDAbilityDesc,
    iqLabel,
    iqGroupFor,
    unlockedIqSkills,
    pmdGenerations,
} from '../../../lib/pokemon-data';
import type { TypeName } from '@pkmn/data';

interface MemberMoveDetail {
    name: string;
    pp: string;
    info: string;
}

/** Expanded per-member card (doc 08 §5 info panels). */
interface MemberDetails {
    types: string;
    ability: string;
    iq: string;
    iqSkills: string;
    xp: string;
    weak: string;
    resist: string;
    held: string;
    moves: MemberMoveDetail[];
    footer: string;
}

/** Which desk the player is at. */
type TeamTab = 'team' | 'register';

/** Pad actions, overlay-prefixed so they can't collide with gameplay. */
const PAD = {
    PAGE_PREV: 'pmdRosterPagePrev',
    PAGE_NEXT: 'pmdRosterPageNext',
} as const;

/**
 * Team management (doc 08 §5) and the Guild Register (doc 28 §6).
 *
 * Two tabs over ONE paged roster query:
 * - Team — leader + party + everyone resting, the shelf you edit.
 * - Register — the same roster sorted registered-first, with each Pokémon's
 *   origin and the date the guild sealed it.
 *
 * Both share the cap meter, the filters, the page controls, and Set free,
 * because they are the same thousand Pokémon seen from two angles. The
 * roster is paged (`RosterQueryStore`, page size `BALANCE.rosterPageSize`)
 * rather than virtual-scrolled: a page is a PLACE you can be told to go to,
 * announce, and come back to (doc 28 §7).
 */
@Component({
    selector: 'app-team-management-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, RegisteredSealComponent],
    template: `
        <app-pmd-dialog-frame label="Team management" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.register.title') }}</h2>
            <div class="board-head" pmdDialogHeader>
                <div class="tabs" role="tablist" [attr.aria-label]="t('story.register.tabs_label')">
                    @for (tabKey of tabs; track tabKey) {
                    <button
                        type="button"
                        class="pmd-button tab"
                        role="tab"
                        [class.active]="tab() === tabKey"
                        [attr.aria-selected]="tab() === tabKey"
                        (click)="selectTab(tabKey)">
                        {{ tabLabel(tabKey) }}
                    </button>
                    }
                </div>
                @if (rank(); as r) {
                <p class="rank-card" role="status">
                    {{ r.tier.badge }} {{ r.tier.name }} Rank
                    @if (r.nextTier) {
                    <span class="rank-progress">
                        · {{ r.rpIntoTier }} RP — {{ r.rpForNextTier }} RP for {{ r.nextTier.name }}
                    </span>
                    }
                </p>
                }
                <!-- Cap meter (doc 28 §4): the number, always, on both tabs -->
                <p class="cap-meter" [class.full]="capFull()">
                    <span aria-hidden="true">{{ capMeter() }}</span>
                    <span class="sr-only">{{ capMeterAria() }}</span>
                    @if (capFull()) {
                    <span class="cap-hint">{{ t('story.register.cap.full_hint') }}</span>
                    }
                </p>
                @if (tab() === 'register' && !signedIn()) {
                <p class="guest-note" role="note">{{ t('story.register.guest') }}</p>
                }
                <p class="hint">{{ tabHint() }}</p>

                <!-- Filters: every one of them narrows the SAME query -->
                <div class="filters">
                    <label class="filter">
                        <span class="filter-label">{{ t('story.register.filter.species') }}</span>
                        <input
                            type="search"
                            class="filter-input"
                            [value]="store.filters().species"
                            (input)="onSpeciesFilter($event)" />
                    </label>
                    <label class="filter">
                        <span class="filter-label">{{ t('story.register.filter.type') }}</span>
                        <select class="filter-input" (change)="onTypeFilter($event)">
                            <option value="" [selected]="store.filters().type === ''">
                                {{ t('story.register.filter.any') }}
                            </option>
                            @for (type of types; track type) {
                            <option [value]="type" [selected]="store.filters().type === type">
                                {{ type }}
                            </option>
                            }
                        </select>
                    </label>
                    <label class="filter">
                        <span class="filter-label">{{ t('story.register.filter.seal') }}</span>
                        <select class="filter-input" (change)="onRegisteredFilter($event)">
                            @for (option of sealOptions; track option) {
                            <option
                                [value]="option"
                                [selected]="store.filters().registered === option">
                                {{ sealOptionLabel(option) }}
                            </option>
                            }
                        </select>
                    </label>
                    <label class="filter">
                        <span class="filter-label">{{ t('story.register.filter.origin') }}</span>
                        <select class="filter-input" (change)="onOriginFilter($event)">
                            <option value="any" [selected]="store.filters().origin === 'any'">
                                {{ t('story.register.filter.any') }}
                            </option>
                            @for (origin of origins; track origin) {
                            <option
                                [value]="origin"
                                [selected]="store.filters().origin === origin">
                                {{ originLabel(origin) }}
                            </option>
                            }
                        </select>
                    </label>
                    <label class="filter narrow">
                        <span class="filter-label">{{ t('story.register.filter.level_min') }}</span>
                        <input
                            type="number"
                            class="filter-input"
                            min="1"
                            max="100"
                            [value]="store.filters().levelMin ?? ''"
                            (change)="onLevelFilter('levelMin', $event)" />
                    </label>
                    <label class="filter narrow">
                        <span class="filter-label">{{ t('story.register.filter.level_max') }}</span>
                        <input
                            type="number"
                            class="filter-input"
                            min="1"
                            max="100"
                            [value]="store.filters().levelMax ?? ''"
                            (change)="onLevelFilter('levelMax', $event)" />
                    </label>
                    <label class="filter check">
                        <input
                            type="checkbox"
                            [checked]="store.filters().shiny === true"
                            (change)="onShinyFilter($event)" />
                        <span class="filter-label">{{ t('story.register.filter.shiny') }}</span>
                    </label>
                    <label class="filter">
                        <span class="filter-label">{{ t('story.register.filter.sort') }}</span>
                        <select class="filter-input" (change)="onSort($event)">
                            @for (option of sortOptions; track option) {
                            <option [value]="option" [selected]="store.sort() === option">
                                {{ sortLabel(option) }}
                            </option>
                            }
                        </select>
                    </label>
                    <button type="button" class="pmd-button action" (click)="clearFilters()">
                        {{ t('story.register.filter.clear') }}
                    </button>
                </div>
            </div>

            <div class="list-scroll" #listScroll>
                <!-- A raid legendary that had nowhere to go still belongs to
                     the player; it waits here until there is room. -->
                @for (prize of prizes(); track prize.id) {
                <div class="prize" role="note">
                    <span class="prize-text">
                        {{ t('story.register.prize.held', { species: prize.species }) }}
                    </span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="
                            t('story.register.prize.claim_aria', { species: prize.species })
                        "
                        (click)="claimPrize(prize)">
                        {{ t('story.register.prize.claim') }}
                    </button>
                </div>
                }

                <ul class="roster-list">
                    @for (member of rows(); track member.id) {
                    <li class="member" [class.leader]="member.partySlot === 0">
                        <span class="select-cell">
                            <input
                                type="checkbox"
                                class="select-box"
                                [checked]="isSelected(member.id)"
                                [disabled]="isAnchor(member.id)"
                                [attr.aria-label]="selectAria(member)"
                                (change)="toggleSelected(member.id)" />
                        </span>
                        <span class="portrait-cell" aria-hidden="true">
                            @if (portraitUrls().get(member.species); as url) {
                            <img class="portrait" [src]="url" alt="" />
                            } @else {
                            <span class="portrait placeholder">?</span>
                            }
                        </span>
                        <span class="slot" aria-hidden="true">
                            {{ slotLabel(member.partySlot) }}
                        </span>
                        <span class="name">
                            @if (member.shiny) {✨ } {{ member.species }}
                            <small>Lv {{ member.level }}</small>
                            @if (member.heldItem; as held) {
                            <small class="held">holds {{ itemName(held) }}</small>
                            }
                            <app-registered-seal
                                class="seal"
                                [registered]="member.registered === true" />
                        </span>
                        @if (tab() === 'register') {
                        <span class="stats">{{ registerLine(member) }}</span>
                        } @else {
                        <span class="stats">{{ statLine(member) }}</span>
                        }
                        <span class="moves">{{ member.moves.join(' · ') || '—' }}</span>
                        @if (givingTo() === member.id) {
                        <span class="give-picker">
                            @for (entry of bagHeldItems(); track entry.itemId) {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="'Give ' + entry.name + ' to ' + member.species"
                                (click)="give(member, entry.itemId)">
                                {{ entry.name }} ×{{ entry.qty }}
                            </button>
                            } @empty {
                            <span class="empty-hint">No held items in the bag.</span>
                            }
                            <button
                                type="button"
                                class="pmd-button action"
                                (click)="givingTo.set(null)">
                                Cancel
                            </button>
                        </span>
                        }
                        <span class="actions">
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-expanded]="expandedId() === member.id"
                                [attr.aria-controls]="
                                    expandedId() === member.id
                                        ? 'member-details-' + member.id
                                        : null
                                "
                                [attr.aria-label]="
                                    (expandedId() === member.id
                                        ? 'Hide details for '
                                        : 'Show details for ') + member.species
                                "
                                (click)="toggleDetails(member)">
                                Info
                            </button>
                            @if (member.partySlot !== 0) {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="'Make ' + member.species + ' the leader'"
                                (click)="makeLeader(member)">
                                Lead
                            </button>
                            } @if (member.partySlot === -1) {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="'Add ' + member.species + ' to the party'"
                                (click)="toParty(member)">
                                Join
                            </button>
                            } @if (member.partySlot > 0) {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="'Send ' + member.species + ' to storage'"
                                (click)="toStorage(member)">
                                Rest
                            </button>
                            } @if (member.heldItem) {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="
                                    'Take ' + itemName(member.heldItem) + ' from ' + member.species
                                "
                                (click)="take(member)">
                                Take
                            </button>
                            } @else {
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="'Give a held item to ' + member.species"
                                (click)="givingTo.set(member.id)">
                                Give
                            </button>
                            }
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="
                                    'Feed a Gummi to ' + member.species + ' to raise IQ'
                                "
                                (click)="feed(member)">
                                Feed
                            </button>
                        </span>
                        @if (detailsFor(member.id); as d) {
                        <div class="details" [id]="'member-details-' + member.id">
                            <p class="detail-line"><span class="detail-label">Type</span>{{ d.types }}</p>
                            <p class="detail-line"><span class="detail-label">Ability</span>{{ d.ability }}</p>
                            <p class="detail-line"><span class="detail-label">IQ</span>{{ d.iq }}</p>
                            <p class="detail-line"><span class="detail-label">IQ Skills</span>{{ d.iqSkills }}</p>
                            <p class="detail-line"><span class="detail-label">Exp</span>{{ d.xp }}</p>
                            <p class="detail-line"><span class="detail-label">Weak to</span>{{ d.weak }}</p>
                            <p class="detail-line"><span class="detail-label">Resists</span>{{ d.resist }}</p>
                            @if (d.held) {
                            <p class="detail-line"><span class="detail-label">Held</span>{{ d.held }}</p>
                            }
                            <ul class="detail-moves">
                                @for (mv of d.moves; track mv.name) {
                                <li>
                                    <strong>{{ mv.name }}</strong>
                                    <span class="pp">{{ mv.pp }}</span>
                                    <br />
                                    {{ mv.info }}
                                </li>
                                } @empty {
                                <li>No moves learned.</li>
                                }
                            </ul>
                            <p class="detail-line detail-footer">{{ d.footer }}</p>
                        </div>
                        }
                    </li>
                    } @empty {
                    <li class="member empty">{{ t('story.register.empty') }}</li>
                    }
                </ul>
            </div>

            <!-- Page controls: keyboard (PageUp/PageDown), pad (L1/R1) and
                 touch all reach the same two moves; the page is announced,
                 not merely shown. -->
            <!-- One footer block, projected as a whole: content inside an
                 @if cannot reach a projection slot, so the notice toggles
                 with a class instead of a structural branch. -->
            <div class="footer" pmdDialogFooter>
                <div class="pager">
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="!store.hasPrev()"
                        [attr.aria-label]="t('story.register.page.prev')"
                        (click)="prevPage()">
                        ◀ L1
                    </button>
                    <span class="page-label">{{ pageLabel() }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="!store.hasNext()"
                        [attr.aria-label]="t('story.register.page.next')"
                        (click)="nextPage()">
                        R1 ▶
                    </button>
                    <span class="selected-count">{{ selectedLabel() }}</span>
                    <button
                        type="button"
                        class="pmd-button action free"
                        [disabled]="selected().size === 0"
                        (click)="setFree()">
                        {{ t('story.register.free.button') }}
                    </button>
                </div>

                <p class="live" role="status" aria-live="polite">{{ announcement() }}</p>
                <p class="notice" role="status" [class.empty]="!notice()">{{ notice() }}</p>
                <button
                    type="button"
                    class="pmd-button action close"
                    (click)="dialogRef.close()">
                    Close
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
                /* The frame caps chrome at 30dvh so the body cannot be
                   squeezed out (pmd-dialog-frame). This header is not a
                   caption, it is a control panel — tab strip, rank card,
                   cap meter and five filters — and every part of it is
                   interactive, so the cap would put controls out of reach
                   rather than trim decoration. Measured at 108 authored px
                   against a header that wants ~135 on a desktop and more
                   than twice that in portrait, where the filters wrap.
                   The list below owns the dialog's scroll either way. */
                --pmd-dialog-chrome-max: none;
            }

            /* "Team & Guild Register" — the ampersand is one of the glyphs
               PKMN-Mystery-Dungeon.ttf does not carry (it has 80 codepoints),
               so a fallback face with much taller metrics renders it and it
               is the ampersand that sizes this line box. Override the global
               h2.title box (styles.scss, 0.625 = the game font's own) with
               one the fallback fits: 1.2 lands within ~2 device px of what
               line-height:normal was already producing here, and unlike
               normal it stays proportional through the pane zoom.
               Specificity (0,2,2) beats the global rule outright rather than
               betting on stylesheet order. ui-scale.config.spec.ts fails if a
               title picks up a non-font glyph without doing this. */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 4px;
            }

            .tab {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 12px;
                opacity: 0.7;
            }

            .tab.active {
                opacity: 1;
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .rank-card {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .rank-progress {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .cap-meter {
                margin: 0 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .cap-meter.full {
                color: #ffab91;
            }

            .cap-hint {
                margin-left: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .guest-note {
                margin: 0 0 4px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #ffcc80;
            }

            .hint {
                margin: 0 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .filters {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-end;
                gap: 4px 8px;
                margin-bottom: 8px;
                padding-bottom: 6px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.15);
            }

            .filter {
                display: flex;
                flex-direction: column;
                gap: 2px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .filter.check {
                flex-direction: row;
                align-items: center;
                gap: 4px;
            }

            .filter.narrow .filter-input {
                width: 4em;
            }

            .filter-label {
                opacity: 0.7;
                text-transform: uppercase;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .filter-input {
                font-family: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                background: rgba(0, 0, 0, 0.35);
                color: white;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 3px;
                padding: 2px 4px;
            }

            /* The dialog's single scroll owner (frame scroll="child"):
               the header (tabs, cap meter, filters) and the pager stay
               pinned while only the roster page scrolls. */
            .list-scroll {
                flex: 1;
                min-height: 64px;
                overflow-y: auto;
            }

            .roster-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .prize {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 215, 0, 0.08);
                border: 1px solid rgba(255, 215, 0, 0.4);
                border-radius: 4px;
                padding: 5px 8px;
                margin-bottom: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .prize-text {
                flex: 1;
            }

            .member {
                display: grid;
                grid-template-columns: auto auto 3.5em 1fr auto;
                grid-template-areas: 'sel portrait slot name actions' 'sel portrait slot stats actions' 'sel portrait slot moves actions' 'details details details details details' 'picker picker picker picker picker';
                gap: 0 8px;
                align-items: center;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .member.empty {
                display: block;
                opacity: 0.7;
            }

            .member.leader {
                border-color: var(--pmd-gold-bright);
            }

            .select-cell {
                grid-area: sel;
            }

            .select-box {
                width: calc(14px * var(--ui-font-scale, 1));
                height: calc(14px * var(--ui-font-scale, 1));
            }

            .slot {
                grid-area: slot;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .portrait-cell {
                grid-area: portrait;
                align-self: center;
            }

            .portrait {
                display: flex;
                align-items: center;
                justify-content: center;
                width: calc(36px * var(--ui-font-scale, 1));
                height: calc(36px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                image-rendering: pixelated;
                background: rgba(0, 0, 0, 0.25);
            }

            .portrait.placeholder {
                opacity: 0.4;
            }

            .name {
                grid-area: name;
            }

            .name .seal {
                margin-left: 6px;
                vertical-align: middle;
            }

            .stats {
                grid-area: stats;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #9fe8a8;
            }

            .moves {
                grid-area: moves;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .held {
                color: var(--pmd-gold-bright);
                margin-left: 6px;
            }

            .details {
                grid-area: details;
                border-top: 1px solid rgba(255, 255, 255, 0.15);
                margin-top: 6px;
                padding-top: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .detail-line {
                margin: 0 0 3px;
            }

            .detail-label {
                display: inline-block;
                min-width: 5.5em;
                margin-right: 4px;
                color: #80d8ff;
                text-transform: uppercase;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .detail-moves {
                list-style: none;
                margin: 4px 0;
                padding: 0;
            }

            .detail-moves li {
                margin-bottom: 4px;
                opacity: 0.85;
            }

            .pp {
                color: #9fe8a8;
                margin-left: 6px;
            }

            .detail-footer {
                margin-top: 4px;
                opacity: 0.6;
            }

            .give-picker {
                grid-area: picker;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                padding-top: 6px;
                align-items: center;
            }

            .empty-hint {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .actions {
                grid-area: actions;
                display: flex;
                gap: 4px;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
            }

            .footer {
                display: flex;
                flex-direction: column;
                flex: 0 0 auto;
                margin-top: 8px;
                padding-top: 6px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
            }

            .pager {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .page-label {
                color: var(--pmd-gold-bright);
            }

            .selected-count {
                margin-left: auto;
                opacity: 0.8;
            }

            .free {
                color: #ffab91;
            }

            .close {
                margin-top: 4px;
                align-self: flex-end;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
            }

            .notice {
                margin: 6px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffab91;
            }

            /* Reserved, not removed: an empty notice keeps its line so the
               footer doesn't jump under the cursor when one appears. */
            .notice.empty {
                visibility: hidden;
            }

            /* Announcements are for the live region; the page label already
               carries the same fact visually. */
            .live,
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class TeamManagementDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly registry = inject(RegistryService);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly session = inject(PartySessionService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly tabs: readonly TeamTab[] = ['team', 'register'];
    protected readonly types = filterableTypes();
    protected readonly origins = ['quiz', 'partner', 'wild', 'boss', 'raid', 'unfiled'] as const;
    protected readonly sealOptions = ['any', 'registered', 'unregistered'] as const;
    protected readonly sortOptions: readonly RosterSort[] = [
        'registered-first',
        'recruited-desc',
        'recruited-asc',
        'level-desc',
        'level-asc',
        'species-asc',
        'dex-asc',
    ];

    /** The paged roster query, served straight out of RxDB. */
    protected readonly store = new RosterQueryStore(query => this.save.queryRoster(query));

    /** species → portrait URL; a missing one degrades to a "?" placeholder */
    protected readonly portraitUrls = signal(new Map<string, string>());
    protected readonly tab = signal<TeamTab>('team');
    protected readonly notice = signal('');
    protected readonly announcement = signal('');
    protected readonly rank = signal<RankProgress | null>(null);
    protected readonly givingTo = signal<string | null>(null);
    protected readonly bagHeldItems = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly expandedId = signal<string | null>(null);
    private readonly expandedDetails = signal<MemberDetails | null>(null);
    protected readonly selected = signal<ReadonlySet<string>>(new Set());
    protected readonly prizes = signal<PendingPrize[]>([]);
    protected readonly signedIn = computed(() => this.auth.isSignedIn());
    private readonly capUsed = signal(0);
    /** The two roster ids the story is anchored to — never freeable. */
    private readonly anchors = signal<ReadonlySet<string>>(new Set());

    protected readonly rows = computed(() => this.store.rows());
    protected readonly capFull = computed(() => this.capUsed() >= BALANCE.rosterCap);

    constructor() {
        void this.refresh();
        void this.save.getProfile().then(p => this.rank.set(rankProgress(p.rankPoints)));

        // Page turning from a controller: L1/R1, overlay-prefixed so the
        // action ids can never collide with gameplay bindings (doc 10's two
        // input worlds).
        this.gamepad.registerAction(PAD.PAGE_PREV, {
            gamepad: { buttons: [LibGamepadButton.LB] },
        });
        this.gamepad.registerAction(PAD.PAGE_NEXT, {
            gamepad: { buttons: [LibGamepadButton.RB] },
        });
        const pad = this.gamepad.buttonEvents().subscribe(event => {
            if (event.type !== 'down') return;
            if (event.action === PAD.PAGE_PREV) void this.prevPage();
            if (event.action === PAD.PAGE_NEXT) void this.nextPage();
        });
        this.document.addEventListener('keydown', this.onKeydown, true);
        this.destroyRef.onDestroy(() => {
            pad.unsubscribe();
            this.gamepad.unregisterAction(PAD.PAGE_PREV);
            this.gamepad.unregisterAction(PAD.PAGE_NEXT);
            this.document.removeEventListener('keydown', this.onKeydown, true);
        });
    }

    /** One keyed string; a missing key renders as the key (StoryScript rule). */
    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Dynamic key families (doc 14 §3). Built with template literals, not
     * concatenated in the template: the key scanner skips `${...}` keys and
     * validates these families from its VARIANTS list instead — a literal
     * prefix in a template would be scanned as a key that cannot exist.
     */
    protected tabLabel(tab: TeamTab): string {
        return this.t(`story.register.tab.${tab}`);
    }

    protected tabHint(): string {
        return this.t(`story.register.hint.${this.tab()}`);
    }

    protected sealOptionLabel(option: (typeof this.sealOptions)[number]): string {
        return this.t(`story.register.filter.seal_${option}`);
    }

    protected originLabel(origin: (typeof this.origins)[number]): string {
        return this.t(`story.register.origin.${origin}`);
    }

    protected sortLabel(sort: RosterSort): string {
        return this.t(`story.register.sort.${sort}`);
    }

    // ─── paging ───

    protected pageLabel(): string {
        return this.t('story.register.page.label', {
            page: this.store.pageLabelIndex(),
            pages: this.store.pageCount(),
        });
    }

    protected capMeter(): string {
        return this.t('story.register.cap.meter', {
            used: this.capUsed().toLocaleString(),
            cap: BALANCE.rosterCap.toLocaleString(),
        });
    }

    protected capMeterAria(): string {
        return this.t('story.register.cap.meter_aria', {
            used: this.capUsed(),
            cap: BALANCE.rosterCap,
        });
    }

    protected selectedLabel(): string {
        return this.t('story.register.free.selected', { count: this.selected().size });
    }

    protected async prevPage(): Promise<void> {
        if (!this.store.hasPrev()) return;
        await this.store.prevPage();
        this.afterPageChange();
    }

    protected async nextPage(): Promise<void> {
        if (!this.store.hasNext()) return;
        await this.store.nextPage();
        this.afterPageChange();
    }

    /**
     * Announce the new page and keep the cursor in the LIST. A page turn that
     * dumps focus back to the dialog root makes a keyboard player re-walk the
     * whole header to reach row 1 — so focus lands on the first row's control
     * only when it had left the list entirely; otherwise it stays put.
     */
    private afterPageChange(): void {
        this.announcement.set(
            this.t('story.register.page.announce', {
                page: this.store.pageLabelIndex(),
                pages: this.store.pageCount(),
                count: this.store.total(),
            }),
        );
        const active = this.document.activeElement;
        const list = this.host.nativeElement.querySelector('.list-scroll');
        if (!list || (active && list.contains(active))) return;
        queueMicrotask(() => {
            list.querySelector<HTMLElement>('.select-box')?.focus();
        });
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        // Only while this dialog holds the page — it's modal, but a stray
        // PageUp from another overlay must not turn our pages.
        if (!this.host.nativeElement.isConnected) return;
        if (event.key === 'PageUp') {
            event.preventDefault();
            void this.prevPage();
        } else if (event.key === 'PageDown') {
            event.preventDefault();
            void this.nextPage();
        }
    };

    // ─── filters ───

    private inputValue(event: Event): string {
        return (event.target as HTMLInputElement | HTMLSelectElement).value;
    }

    protected async onSpeciesFilter(event: Event): Promise<void> {
        await this.store.patchFilters({ species: this.inputValue(event) });
        this.announceResults();
    }

    protected async onTypeFilter(event: Event): Promise<void> {
        await this.store.patchFilters({ type: this.inputValue(event) });
        this.announceResults();
    }

    protected async onRegisteredFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            registered: this.inputValue(event) as 'any' | 'registered' | 'unregistered',
        });
        this.announceResults();
    }

    protected async onOriginFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            origin: this.inputValue(event) as (typeof this.origins)[number] | 'any',
        });
        this.announceResults();
    }

    protected async onLevelFilter(key: 'levelMin' | 'levelMax', event: Event): Promise<void> {
        const raw = this.inputValue(event).trim();
        const value = raw === '' ? null : Math.max(1, Math.min(100, Number(raw)));
        await this.store.patchFilters({
            [key]: value !== null && Number.isFinite(value) ? value : null,
        });
        this.announceResults();
    }

    protected async onShinyFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            shiny: (event.target as HTMLInputElement).checked ? true : null,
        });
        this.announceResults();
    }

    protected async onSort(event: Event): Promise<void> {
        await this.store.setSort(this.inputValue(event) as RosterSort);
        this.announceResults();
    }

    protected async clearFilters(): Promise<void> {
        await this.store.clearFilters();
        this.announceResults();
    }

    private announceResults(): void {
        this.announcement.set(
            this.t('story.register.page.announce', {
                page: this.store.pageLabelIndex(),
                pages: this.store.pageCount(),
                count: this.store.total(),
            }),
        );
        void this.loadPortraits(this.rows());
    }

    // ─── tabs ───

    protected async selectTab(tab: TeamTab): Promise<void> {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        // The Register desk leads with the sealed Pokémon (doc 28 §6); the
        // team desk leads with whoever joined most recently.
        await this.store.setSort(tab === 'register' ? 'registered-first' : 'recruited-desc');
        this.announceResults();
    }

    // ─── selection + Set free (doc 28 §4) ───

    protected isAnchor(id: string): boolean {
        return this.anchors().has(id);
    }

    protected isSelected(id: string): boolean {
        return this.selected().has(id);
    }

    protected selectAria(member: PmdRosterEntry): string {
        return this.t(
            this.isAnchor(member.id)
                ? 'story.register.free.anchor_aria'
                : 'story.register.free.select_aria',
            { species: member.species, level: member.level },
        );
    }

    protected toggleSelected(id: string): void {
        if (this.isAnchor(id)) return;
        const next = new Set(this.selected());
        if (!next.delete(id)) next.add(id);
        this.selected.set(next);
    }

    /**
     * Set free. One confirmation names the count AND says plainly that a
     * released registered Pokémon loses its seal for good — the register does
     * not re-seal a surrendered row, so this is the irreversible half of the
     * whole feature and it is not going to be a silent one.
     */
    protected async setFree(): Promise<void> {
        const ids = [...this.selected()];
        if (ids.length === 0) return;
        const chosen = this.rows().filter(r => ids.includes(r.id));
        const sealed = chosen.filter(r => r.registered === true).length;
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.register.free.confirm_title'),
            body: this.t(
                sealed > 0
                    ? 'story.register.free.confirm_body_sealed'
                    : 'story.register.free.confirm_body',
                { count: ids.length, sealed },
            ),
            confirmLabel: this.t('story.register.free.confirm_yes'),
            cancelLabel: this.t('story.register.free.confirm_no'),
        });
        if (!confirmed) {
            this.notice.set(this.t('story.register.free.cancelled'));
            return;
        }

        const outcome = await this.save.removeFromRoster(ids);
        // Only the register can un-seal a released Pokémon; queued offline.
        await this.registry.release(outcome.freed);
        this.selected.set(new Set());

        const refusedAnchor = outcome.refused.find(
            r => r.reason === 'hero' || r.reason === 'partner',
        );
        this.notice.set(
            refusedAnchor
                ? this.t(`story.register.free.refused_${refusedAnchor.reason}`)
                : this.t('story.register.free.done', { count: outcome.freed.length }),
        );
        this.announcement.set(
            this.t('story.register.free.done', { count: outcome.freed.length }),
        );
        await this.refresh();
    }

    protected async claimPrize(prize: PendingPrize): Promise<void> {
        const entry = await this.registry.claimPrize(prize.id);
        this.notice.set(
            entry
                ? this.t('story.register.prize.claimed', { species: prize.species })
                : this.t('story.register.prize.no_room', { species: prize.species }),
        );
        // Only a RAID prize has a week to close out; a trial prize just goes home.
        if (entry && prize.weekKey) await this.save.markRaidClaimed(prize.weekKey);
        await this.refresh();
    }

    // ─── member cards (doc 08 §5, unchanged behaviour) ───

    /**
     * One static portrait per unique species (partner-select pattern):
     * best-effort, cached by the loader, missing art keeps the placeholder.
     * Only the CURRENT PAGE's species — a thousand-entry roster must not
     * fetch a thousand portraits to show fifty rows.
     */
    private async loadPortraits(roster: readonly PmdRosterEntry[]): Promise<void> {
        const species = [...new Set(roster.map(m => m.species))].filter(
            s => !this.portraitUrls().has(s),
        );
        await Promise.all(
            species.map(async name => {
                try {
                    const id = getPMDSpriteInfo(name).spriteId;
                    const { variant } = await this.portraits.getTraitsForVariant(id);
                    if (!variant || variant.traits.length === 0) return;
                    const trait =
                        variant.traits.find(t => t.toLowerCase() === 'normal') ??
                        variant.traits[0];
                    await this.portraits.preloadTraits(id, variant, [trait]);
                    this.portraitUrls.update(m =>
                        new Map(m).set(name, this.portraits.buildImageUrl(id, variant, trait)),
                    );
                } catch {
                    /* placeholder stays */
                }
            }),
        );
    }

    /**
     * Battle stats for the roster card (doc 08 §5): derived from species +
     * level exactly like dungeon entry does, plus held-item bonuses — the
     * numbers this member actually fights with.
     */
    protected statLine(member: PmdRosterEntry): string {
        const s = createEntityStats(member.species, member.level);
        const held = getItemDef(member.heldItem ?? '')?.held;
        const atk = s.atk + (held?.atk ?? 0);
        const def = s.def + (held?.def ?? 0);
        const spAtk = s.spAtk + (held?.spAtk ?? 0);
        const spDef = s.spDef + (held?.spDef ?? 0);
        return `HP ${s.maxHp} · ATK ${atk} · DEF ${def} · SP.A ${spAtk} · SP.D ${spDef} · SPE ${s.speed}`;
    }

    /** The register's own line: where it came from, and when it was sealed. */
    protected registerLine(member: PmdRosterEntry): string {
        const origin = this.t(`story.register.origin.${originOf(member)}`);
        return member.registered === true
            ? this.t('story.register.row.sealed', {
                  origin,
                  date: (member.registeredAt ?? member.recruitedAt).slice(0, 10),
              })
            : this.t('story.register.row.unsealed', {
                  origin,
                  date: member.recruitedAt.slice(0, 10),
              });
    }

    protected toggleDetails(member: PmdRosterEntry): void {
        if (this.expandedId() === member.id) {
            this.expandedId.set(null);
            this.expandedDetails.set(null);
            return;
        }
        this.expandedId.set(member.id);
        this.expandedDetails.set(this.buildDetails(member));
    }

    protected detailsFor(memberId: string): MemberDetails | null {
        return this.expandedId() === memberId ? this.expandedDetails() : null;
    }

    /**
     * Everything about a member that doesn't fit the one-line card: typing,
     * ability, XP progress, PMD-chart matchups, per-move info + PP, and the
     * held item's passive effects. Built once per expand, not per CD cycle.
     */
    private buildDetails(member: PmdRosterEntry): MemberDetails {
        const gen = pmdGenerations.get(9);
        const species = getPMDSpecies(member.species);
        const types: TypeName[] = species?.types ?? ['Normal'];

        const abilityName = species?.abilities['0'];
        // Prefer the PMD-authentic ability text; fall back to the mainline
        // @pkmn shortDesc for abilities the classic PMD list didn't cover.
        const abilityDesc = abilityName
            ? getPMDAbilityDesc(abilityName) ?? gen.abilities.get(abilityName)?.shortDesc
            : undefined;

        const nextXp = member.level >= 100 ? null : xpForLevel(member.level + 1);
        const xp =
            nextXp === null
                ? `${member.xp} · max level`
                : `${member.xp} · ${Math.max(0, nextXp - member.xp)} to Lv ${member.level + 1}`;

        // PMD chart (1.4x/0.7x/0.5x), per-type factors multiplied for dual types
        const weak: string[] = [];
        const resist: string[] = [];
        for (const attackType of gen.types) {
            if (attackType.name === '???' || attackType.name === 'Stellar') continue;
            const eff = calcPMDTypeEffectiveness(attackType.name, types, gen);
            const entry = `${attackType.name} ×${Number(eff.toFixed(2))}`;
            if (eff > 1) weak.push(entry);
            else if (eff < 1) resist.push(entry);
        }

        const moves = member.moves.map((name, i) => {
            const move = getPMDMove(name);
            const pp = member.pp?.[i] ?? move.maxPp;
            return { name, pp: `${pp}/${move.maxPp} PP`, info: describeMove(name) };
        });

        const held = member.heldItem
            ? `${this.itemName(member.heldItem)} — ${describeItem(member.heldItem)}`
            : '';

        const footer = [
            `Dex #${member.dexNo}`,
            `recruited ${member.recruitedAt.slice(0, 10)}`,
            ...(member.isBossRecruit ? ['boss recruit'] : []),
        ].join(' · ');

        const iqGroup = iqGroupFor(member.dexNo, species?.eggGroups ?? []);
        const iqSkills = unlockedIqSkills(member.iq ?? 0, iqGroup);

        return {
            types: types.join(' · '),
            ability: abilityName
                ? abilityDesc
                    ? `${abilityName} — ${abilityDesc}`
                    : abilityName
                : '—',
            iq: `${iqLabel(member.iq ?? 0)} · Group ${iqGroup}`,
            iqSkills: iqSkills.length
                ? iqSkills.map(s => s.name).join(', ')
                : 'none yet — feed Gummis',
            xp,
            weak: weak.join(', ') || 'nothing',
            resist: resist.join(', ') || 'nothing',
            held,
            moves,
            footer,
        };
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'LEAD';
        if (slot > 0) return `P${slot}`;
        return 'REST';
    }

    protected async makeLeader(member: PmdRosterEntry): Promise<void> {
        await this.save.setLeader(member.id);
        this.notice.set(`${member.species} is now the leader.`);
        // The seal that presence advertises belongs to the LEADER (doc 28 §2)
        this.session.updateLocalStatus({ vf: member.registered === true ? 1 : 0 });
        await this.refresh();
    }

    protected async toParty(member: PmdRosterEntry): Promise<void> {
        const ok = await this.save.moveToParty(member.id);
        this.notice.set(ok ? `${member.species} joined the party.` : 'The party is full (leader + 1).');
        await this.refresh();
    }

    protected async toStorage(member: PmdRosterEntry): Promise<void> {
        await this.save.moveToStorage(member.id);
        this.notice.set(`${member.species} is resting in storage.`);
        await this.refresh();
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    /** Give a held item from the bag (swapping any current one back in). */
    protected async give(member: PmdRosterEntry, itemId: string): Promise<void> {
        const taken = await this.save.removeFromBag(itemId, 1);
        if (!taken) {
            this.notice.set('That item is no longer in the bag.');
            this.givingTo.set(null);
            await this.refresh();
            return;
        }
        if (member.heldItem) {
            // The swapped-out item obeys the rank's stack cap (2026-09-12).
            // It used to bypass it, which quietly grew the bag past its rank
            // — and the alternative, dropping it, is not a trade the player
            // agreed to. So the swap is undone instead: the stack we just
            // decremented is either still there or has left a free slot, so
            // putting it back always succeeds.
            if (!(await this.swapBack(member.heldItem))) {
                await this.save.addToBag(itemId, 1);
                this.notice.set(
                    `No bag slot for the ${this.itemName(member.heldItem)} it is already ` +
                        'holding — make room first.',
                );
                this.givingTo.set(null);
                await this.refresh();
                return;
            }
        }
        await this.save.updateRosterEntry(member.id, { heldItem: itemId });
        this.notice.set(`${member.species} is now holding the ${this.itemName(itemId)}.`);
        this.givingTo.set(null);
        await this.refresh();
    }

    /** Feed the highest-IQ Gummi in the bag to this member (doc 16). */
    protected async feed(member: PmdRosterEntry): Promise<void> {
        const options = await this.save.feedableGummis(member.id);
        if (options.length === 0) {
            this.notice.set('No Gummis in the bag to feed.');
            return;
        }
        const best = options[0];
        const gain = await this.save.feedGummi(member.id, best.itemId);
        this.notice.set(
            gain > 0
                ? `${member.species} ate the ${best.name}! IQ rose by ${gain}.`
                : `Couldn't feed the ${best.name}.`,
        );
        await this.refresh();
    }

    /**
     * Put a held item back in the bag, cap-checked, offering the make-room
     * panel once if there is no slot (owner, 2026-09-12). Not a ledger
     * grant: unequipping repeats, so it has no once-ever id to settle
     * against and a tombstone would block the second unequip.
     */
    private async swapBack(itemId: string): Promise<boolean> {
        if (await this.save.addToBag(itemId, 1, { enforceCap: true })) return true;
        if (!(await this.grants.offerRoomFor(itemId, 1, 'held'))) return false;
        return this.save.addToBag(itemId, 1, { enforceCap: true });
    }

    protected async take(member: PmdRosterEntry): Promise<void> {
        if (!member.heldItem) return;
        // Cap-checked (2026-09-12) rather than cap-bypassing: refusing is
        // honest and recoverable — the item stays held — where silently
        // overfilling the bag was neither. Not a ledger grant: unequipping
        // repeats, so it has no once-ever id to settle against.
        if (!(await this.swapBack(member.heldItem))) {
            this.notice.set(
                `Your bag has no free slot for the ${this.itemName(member.heldItem)} — ` +
                    'make room first.',
            );
            return;
        }
        await this.save.updateRosterEntry(member.id, { heldItem: null });
        this.notice.set(`Took the ${this.itemName(member.heldItem)} back.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.anchors.set(
            new Set(
                [profile.heroRosterId, profile.partnerRosterId].filter(
                    (id): id is string => !!id,
                ),
            ),
        );
        this.capUsed.set(await this.save.getRosterCount());
        await this.store.reload();
        const rows = this.rows();
        // Keep an open details panel in sync with give/take/level changes
        const expanded = this.expandedId();
        if (expanded) {
            const member = rows.find(m => m.id === expanded);
            this.expandedDetails.set(member ? this.buildDetails(member) : null);
            if (!member) this.expandedId.set(null);
        }
        // A selection can't survive a row leaving the page it was made on
        const visible = new Set(rows.map(r => r.id));
        this.selected.update(
            current => new Set([...current].filter(id => visible.has(id))),
        );
        void this.loadPortraits(rows);
        this.prizes.set(await this.registry.pendingPrizes());
        const bag = await this.save.getBag();
        this.bagHeldItems.set(
            bag
                .filter(e => e.qty > 0 && getItemDef(e.itemId)?.category === 'held')
                .map(e => ({ itemId: e.itemId, name: this.itemName(e.itemId), qty: e.qty })),
        );
    }
}
