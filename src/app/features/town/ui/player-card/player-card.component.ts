import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import {
    LIB_GAME_CHOICE,
    LibGameButtonDirective,
    LibGamePopoverComponent,
    LibGamepadButton,
    type LibGamePopoverRect,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { RankBadgeComponent } from '../../../../shared/components/rank-badge/rank-badge.component';
import { SpeciesArtNoteComponent } from '../../../../shared/components/species-art-note/species-art-note.component';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesArt, type SpeciesArt } from '../../../../shared/lib/portraits/species-portrait';
import {
    FriendActionComponent,
    type WorldFriendTarget,
} from '../../../multiplayer/ui/dialog/friend-action/friend-action.component';
import type { FriendsOutcome } from '../../../multiplayer/services/friends.service';
import {
    PlayerProfileService,
    type WorldPeerProfileResult,
} from '../../../multiplayer/services/player-profile.service';
import type { AccessorySlot } from '../../../../shared/lib/sprites/accessory-pose';
import { OwnLookService } from '../../services/player-card/own-look.service';
import { PlayerCardService } from '../../services/player-card/player-card.service';
import {
    loadedCard,
    ownLookSlots,
    playerCardLevel,
    playerCardStatRows,
    playerCardTeamLine,
    wearInSlot,
} from './player-card.model';

/**
 * B backs out of the card, as it backs out of every other surface: out of
 * Edit look first, then the card. The press reaches the card through its
 * `DialogService.claimInput`, which also walks the d-pad and clicks A.
 */
export const PLAYER_CARD_PAD_CLOSE = LibGamepadButton.B;

/**
 * The player card (parent #4541): who another player on a town map is.
 * Their Pokémon in what it wears, the name over their ghost, their rescue
 * team, rank and level, the records the server has, and Add friend.
 *
 * ## Where it stands
 *
 * A canvas sibling (`phaser-game.component.html`), drawn from
 * `PlayerCardService`, which the town maps fill (a click, a tap, `[E]` or
 * the pad on a ghost). It is ngx-ui's `lib-game-popover` at the seam's live
 * anchor, the ghost's box in client px: the host is a fixed, full-viewport
 * layer that takes no pointer events, so client px ARE the popover's offset
 * parent's coordinates, and only the card takes clicks. A ghost walking off
 * camera publishes no anchor, and the card stays where the ghost was last
 * seen rather than jumping to a corner.
 *
 * On a portrait phone (`TouchDeviceService.isPortraitTouch`) the canvas is a
 * strip a card cannot stand beside, so the same popover renders through
 * `PmdBandSheetDirective` into the band under it, unanchored, with 44px rows
 * and a Close of its own (the deck's B is under the sheet).
 *
 * ## What it shows
 *
 *  - The figure the map drew (`snapshotFigure`); until then, or when it
 *    cannot be drawn, the species portrait (`loadSpeciesArt`); with no
 *    portrait either, the "No art yet" note. Never placeholder art.
 *  - The presence name (a pseudonym in Zosma, a team name in a party) as
 *    the heading, and the server card's team name under it when it differs.
 *  - The rank badge, in words, and the level (presence first, else the
 *    server's leader level).
 *  - The server's records, a null one left out.
 *  - `app-friend-action` for the world target, only when a card came back:
 *    never for a guest (no account session) or a peer with no world between
 *    us (a pure-P2P party-mate). Its outcome is spoken in one polite live
 *    region, which is there from the card's first frame.
 *
 * ## The player's own card, and Edit look (#4561)
 *
 * A click or tap on your own walker, `[E]` with nothing in reach, or the
 * Tab menu's Team → Your card opens this same card about yourself
 * (`PlayerCardTarget.own`): no friend action and no server records, and an
 * Edit look button. Edit look is a toggle (`aria-expanded`) that swaps the
 * records for one radio group a slot (`libGameChoice` + `libGameRadio`):
 * "none" and every piece the player may wear there (`ownLookSlots`; an
 * unowned piece is not listed). Choosing one redraws the figure at once
 * (`PlayerCardService.previewLook`, the map's `snapshotFigure`) and saves it
 * (`OwnLookService`, through `AppearanceService`), which dresses the walker
 * and tells the room. A save that fails puts the last saved look back on the
 * figure and says so in the live region. The toggle stays in the DOM through
 * both modes, so focus on it is never dropped; leaving Edit look from inside
 * it (Done, Escape, B) puts focus back on it first.
 *
 * ## Focus and closing
 *
 * Escape inside it (the popover's own), pad B while it holds focus, or its
 * Close; in Edit look, Escape and B leave Edit look first. While focus is
 * inside, the card claims the pad (`DialogService.claimInput`): the d-pad
 * walks its controls (Left/Right change a slot's piece, Up/Down move between
 * slots), A presses, B backs out, as in a dialog. An opening by key or
 * pad (`PlayerCardService.openedBy`) moves focus to the card; a click or
 * tap leaves it with the game, so a pointer player keeps walking. While focus is inside, the card tells the seam
 * (`setCapturesInput`) and the map stops reading the walker's keys. On
 * close, focus inside the card is released to the page, which is where the
 * game reads its keys (Phaser listens on window, and the canvas itself is
 * never focusable: `scope-phaser-keyboard.ts`).
 *
 * Screen space: one font size off `--ui-magnification` on the host (and on
 * the sheet, which leaves the host's DOM for the overlay container), `em`
 * for every other length, real px only for the 44px and 24px tap floors and
 * the safe-area inset. Explicit unitless line-heights.
 */
@Component({
    selector: 'app-player-card',
    standalone: true,
    imports: [
        LibGamePopoverComponent,
        LibGameButtonDirective,
        ...LIB_GAME_CHOICE,
        PmdBandSheetDirective,
        RankBadgeComponent,
        SpeciesArtNoteComponent,
        FriendActionComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @for (card of cards(); track card.opening) {
        <ng-template [appPmdBandSheet]="sheet()">
        <lib-game-popover
            class="player-card lib-game-focus-strong"
            [class.sheet]="sheet()"
            [class.editing]="editing()"
            [anchor]="sheet() ? null : placed()"
            [ariaLabelledby]="headingId"
            [focusOnOpen]="card.focus"
            [restoreFocus]="false"
            (dismiss)="back()"
            (focusin)="onFocusIn($event)"
            (focusout)="onFocusOut($event)">
            <div class="head">
                <figure class="figure">
                    @if (card.target.figure; as figure) {
                    <img class="art figure-art" [src]="figure" alt="" />
                    } @else if (art()?.url; as url) {
                    <img class="art portrait" [src]="url" alt="" />
                    } @else if (art()?.status; as status) {
                    <app-species-art-note class="art-note" [status]="status" />
                    }
                    <figcaption class="species">{{ card.target.presence.species }}</figcaption>
                </figure>
                <div class="names">
                    <h2 class="name" [id]="headingId">{{ card.target.presence.name }}</h2>
                    @if (teamLine(); as team) {
                    <p class="team">{{ t('story.player-card.team', { team: team }) }}</p>
                    }
                    @if (rank() || level() !== null) {
                    <p class="rank">
                        @if (rank(); as view) {
                        <!-- Named in words beside it when we can name it; a
                             glyph we cannot name is silent (RankBadgeComponent). -->
                        <app-rank-badge [rank]="view" [decorative]="!!view.label" />
                        @if (view.label) {<span class="rank-name">{{ view.label }}</span>}
                        }
                        @if (level(); as lv) {
                        <span class="level">{{ t('story.player-card.level', { level: lv }) }}</span>
                        }
                    </p>
                    }
                </div>
            </div>
            @if (editing()) {
            <div class="look" [id]="lookId" role="group" [attr.aria-label]="t('story.player-card.look.title')">
                @if (lookSlots(); as slots) {
                @for (slot of slots; track slot.slot) {
                <fieldset class="look-slot">
                    <legend class="look-slot-name">{{ t(slot.key) }}</legend>
                    <div class="look-options">
                        @for (option of slot.options; track option.id) {
                        <label libGameChoice class="look-option">
                            <input type="radio" libGameRadio
                                [name]="lookGroup(slot.slot)"
                                [value]="option.id"
                                [checked]="option.id === slot.worn"
                                (change)="wear(slot.slot, option.id)" />
                            @if (option.preview; as preview) {
                            <svg class="swatch" aria-hidden="true" focusable="false"
                                [attr.viewBox]="'0 0 ' + preview.w + ' ' + preview.h">
                                @for (run of preview.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1" [attr.fill]="run.fill" />
                                }
                            </svg>
                            }
                            <span class="look-name">{{ t(option.key) }}</span>
                        </label>
                        }
                    </div>
                </fieldset>
                }
                } @else {
                <p class="look-loading">{{ t('story.player-card.look.loading') }}</p>
                }
            </div>
            } @else if (stats().length > 0) {
            <dl class="stats" [attr.aria-label]="t('story.player-card.stats')">
                @for (row of stats(); track row.key) {
                <div class="stat">
                    <dt>{{ t(row.key) }}</dt>
                    <dd>{{ row.value }}</dd>
                </div>
                }
            </dl>
            }
            <div class="actions">
                @if (friendTarget(); as world) {
                <app-friend-action class="friend" [world]="world" (outcome)="announce($event)" />
                }
                @if (card.target.own) {
                <button type="button" libGameBtn variant="secondary" class="edit-look"
                    [id]="editLookId"
                    [attr.aria-expanded]="editing()"
                    [attr.aria-controls]="editing() ? lookId : null"
                    (click)="toggleLook()">
                    @if (padHints() && editing()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ editing() ? t('story.player-card.look.done') : t('story.player-card.look.edit') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" class="close" (click)="close()">
                    @if (padHints() && !editing()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ t('story.player-card.close') }}
                </button>
            </div>
            <p class="notice" role="status">{{ notice() }}</p>
        </lib-game-popover>
        </ng-template>
        }
    `,
    styles: [
        `
            :host {
                position: fixed;
                inset: 0;
                z-index: var(--pmd-z-wheel);
                /* The layer is only the card's coordinate box: the game
                   under it keeps every click but the card's own. */
                pointer-events: none;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .player-card {
                --lib-game-popover-bg: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                --lib-game-popover-color: #fff;
                --lib-game-popover-border-color: rgba(255, 255, 255, 0.5);
                --lib-game-popover-font-family: var(--ui-font-family, inherit);
                --lib-game-popover-max-width: 22em;
                /* The friend action sizes its text off this design-space
                   hook, which is an inert 1 out here: restated as this
                   surface's magnification, the band sheet's rule. */
                --ui-font-scale: max(1, var(--ui-magnification, 1));
                /* A tap target, not only a click one (WCAG 2.5.8); a coarse
                   pointer still gets the lib's 44px touch floor. */
                --lib-game-btn-min-height: 24px;
                pointer-events: auto;
                line-height: 1.2;
            }

            /* The band under a portrait phone's canvas (PmdBandSheetDirective).
               Out in the overlay container it inherits nothing from the host,
               so it carries its own magnified size, 14px at the least (hub UI
               audit 2026-11-06), and docks under the deck's shoulder row. */
            .player-card.sheet {
                --lib-game-popover-max-width: 640px;
                --lib-game-popover-radius: 0;
                /* Rows of 44px or more in the band, whatever the pointer. */
                --lib-game-btn-min-height: 44px;
                --lib-game-ring-strong-width: 3px;
                --lib-game-ring-strong-frame: 2px;
                position: fixed;
                top: calc(100vw / var(--pmd-game-aspect, 1.78) + var(--pmd-touch-shoulder-h, 64px));
                right: 0;
                bottom: 0;
                left: 0;
                width: auto;
                margin: 0 auto;
                overflow-y: auto;
                overscroll-behavior: contain;
                padding-bottom: calc(0.75em + env(safe-area-inset-bottom, 0px));
                font-size: max(14px, calc(12px * var(--ui-magnification, 3)));
            }

            .head {
                display: flex;
                align-items: flex-start;
                gap: 0.75em;
            }

            .figure {
                flex: none;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.25em;
                margin: 0;
                width: 5em;
            }

            .art {
                display: block;
                width: 4em;
                height: 4em;
                object-fit: contain;
                image-rendering: pixelated;
            }

            .art-note {
                font-size: 0.85em;
                text-align: center;
            }

            .species {
                font-size: 0.85em;
                text-align: center;
                opacity: 0.85;
            }

            .names {
                min-width: 0;
            }

            .name {
                margin: 0 0 0.25em;
                font-size: 1.25em;
                font-weight: normal;
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .team,
            .rank {
                margin: 0 0 0.25em;
            }

            .rank {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0.35em;
                color: var(--pmd-gold-bright);
            }

            .level {
                color: #fff;
            }

            .stats {
                margin: 0.6em 0 0;
                display: grid;
                gap: 0.2em;
            }

            .stat {
                display: flex;
                justify-content: space-between;
                gap: 1em;
            }

            .stat dt {
                opacity: 0.85;
            }

            .stat dd {
                margin: 0;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: 0.5em;
                margin-top: 0.75em;
            }

            .friend {
                margin-right: auto;
            }

            .close {
                font-size: 1em;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }

            /* Edit look widens the card for two columns of pieces. */
            .player-card.editing {
                --lib-game-popover-max-width: 30em;
            }

            /* The pieces scroll inside the card, under the figure, so the
               preview stays in sight while a long slot is browsed. Focus
               walking into a piece scrolls it into view. */
            .look {
                margin-top: 0.6em;
                max-height: 16em;
                overflow-y: auto;
                overscroll-behavior: contain;
                /* Room for a row's focus ring at the scroller's edge. */
                padding: 0.2em;
            }

            .player-card.sheet .look {
                max-height: none;
                overflow: visible;
            }

            .look-slot {
                margin: 0 0 0.5em;
                padding: 0;
                border: 0;
                min-width: 0;
            }

            .look-slot-name {
                padding: 0;
                margin-bottom: 0.25em;
                color: var(--pmd-gold);
            }

            .look-options {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(12em, 1fr));
                gap: 0.25em;
            }

            .look-option {
                /* A tap target, not only a click one (WCAG 2.5.8); the band
                   sheet raises it to 44px below. */
                --lib-game-choice-min-height: 24px;
                gap: 0.4em;
                line-height: 1.2;
            }

            .player-card.sheet .look-option {
                --lib-game-choice-min-height: 44px;
            }

            @media (pointer: coarse) {
                .look-option {
                    --lib-game-choice-min-height: 44px;
                }
            }

            .swatch {
                flex: none;
                width: 2em;
                height: 1.25em;
                image-rendering: pixelated;
                shape-rendering: crispEdges;
            }

            .look-loading {
                margin: 0;
            }

            .notice {
                margin: 0.4em 0 0;
                font-size: 0.9em;
            }

            .notice:empty {
                margin: 0;
            }
        `,
    ],
})
export class PlayerCardComponent {
    private static nextId = 0;

    private readonly cardService = inject(PlayerCardService);
    private readonly profiles = inject(PlayerProfileService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly looks = inject(OwnLookService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);

    private readonly instance = PlayerCardComponent.nextId++;
    protected readonly headingId = `pmd-player-card-name-${this.instance}`;
    protected readonly lookId = `pmd-player-card-look-${this.instance}`;
    protected readonly editLookId = `pmd-player-card-edit-look-${this.instance}`;
    protected readonly sheet = inject(TouchDeviceService).isPortraitTouch;

    /**
     * The card up now, as a one-item list keyed on its opening: a new
     * opening is a new popover, so it takes focus (or not) afresh, and the
     * last one's live region and anchor go with it.
     */
    protected readonly cards = computed(() => {
        const target = this.cardService.target();
        if (!target) return [];
        return [{ opening: this.cardService.opening(), target, focus: this.cardService.openedBy() === 'key' }];
    });

    /** Where the card stands: the live anchor, else where its ghost was last drawn this opening. */
    private readonly lastAnchor = signal<{ opening: number; box: LibGamePopoverRect } | null>(null);
    protected readonly placed = computed<LibGamePopoverRect | null>(() => {
        const live = this.cardService.anchor();
        if (live) return live;
        const last = this.lastAnchor();
        return last && last.opening === this.cardService.opening() ? last.box : null;
    });

    /** The server's answer for this opening's world peer, once it is in. */
    private readonly profile = signal<{ opening: number; result: WorldPeerProfileResult } | null>(null);
    private readonly card = computed(() => {
        const profile = this.profile();
        return profile && profile.opening === this.cardService.opening() ? loadedCard(profile.result) : null;
    });

    /** The species portrait, for while there is no figure. */
    protected readonly art = signal<SpeciesArt | null>(null);

    protected readonly teamLine = computed(() => {
        const target = this.cardService.target();
        return target ? playerCardTeamLine(target, this.card()?.card.teamName ?? null) : null;
    });

    protected readonly rank = computed(() => {
        const target = this.cardService.target();
        if (!target) return null;
        return rankBadgeView(target.presence.rankTier ?? this.card()?.card.rankTier ?? 0, target.presence.badge);
    });

    protected readonly level = computed(() => {
        const target = this.cardService.target();
        return target ? playerCardLevel(target, this.card()?.stats ?? null) : null;
    });

    protected readonly stats = computed(() => playerCardStatRows(this.card()?.stats ?? null, this.lang()));

    /** Add friend's target: only with a card, which a guest or a peer with no world never gets. */
    protected readonly friendTarget = computed<WorldFriendTarget | null>(() => {
        const card = this.card();
        const target = this.cardService.target();
        if (!card || !target) return null;
        return { token: card.token, relation: card.relation, requestId: card.requestId, name: target.presence.name };
    });

    /** The one polite live region's text: the last friend outcome, or a look that would not save, this opening. */
    protected readonly notice = signal('');

    protected readonly closeGlyph = computed(() => this.inputDevice.padGlyph(PLAYER_CARD_PAD_CLOSE));
    protected readonly padHints = computed(() => this.inputDevice.device() === 'gamepad');

    // ─── Edit look ───

    /** The opening Edit look is open on; a new opening starts with it shut. */
    private readonly lookOpening = signal<number | null>(null);
    /** Edit look is open, on the player's own card. */
    protected readonly editing = computed(() => {
        const target = this.cardService.target();
        return !!target?.own && this.lookOpening() === this.cardService.opening();
    });
    /** What the player owns, read when Edit look opened, for that opening. */
    private readonly owned = signal<{ opening: number; set: ReadonlySet<string> } | null>(null);
    /** Edit look's radio groups, once the owned set is in. */
    protected readonly lookSlots = computed(() => {
        const target = this.cardService.target();
        const owned = this.owned();
        if (!target?.own || !owned || owned.opening !== this.cardService.opening()) return null;
        return ownLookSlots(owned.set, target.presence.accessories);
    });
    /** The last look that saved (or the one worn when Edit look opened), to put back if a save fails. */
    private savedLook: { opening: number; ids: readonly string[] } | null = null;

    /** The opening whose loads were started, so a new figure on the same opening starts none. */
    private loadedOpening = -1;
    /** Gives the pad back, while the card holds it (focus is inside). */
    private releaseClaim: (() => void) | null = null;

    constructor() {
        effect(() => {
            const target = this.cardService.target();
            const opening = this.cardService.opening();
            untracked(() => {
                if (!target) {
                    this.loadedOpening = -1;
                    this.releasePad();
                    return;
                }
                if (opening === this.loadedOpening) return;
                this.loadedOpening = opening;
                // A new opening is a new popover: the last one's claim went with it.
                this.releasePad();
                this.notice.set('');
                this.art.set(null);
                this.loadProfile(opening, target.worldPeerId);
                this.loadArt(opening, target.presence.species, target.presence.shiny);
            });
        });
        effect(() => {
            const anchor = this.cardService.anchor();
            const opening = this.cardService.opening();
            if (anchor) untracked(() => this.lastAnchor.set({ opening, box: anchor }));
        });
        inject(DestroyRef).onDestroy(() => this.releasePad());
    }

    /** Take the card down; focus inside it goes back to the game. */
    protected close(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.player-card')) active.blur();
        this.releasePad();
        this.cardService.close();
    }

    /** Escape, and the pad's B: out of Edit look first, then the card. */
    protected back(): void {
        if (this.editing()) this.leaveLook();
        else this.close();
    }

    protected onFocusIn(event: FocusEvent): void {
        this.cardService.setCapturesInput(true);
        const card = event.currentTarget;
        if (this.releaseClaim || !(card instanceof HTMLElement)) return;
        this.releaseClaim = this.dialogs.claimInput({ element: card, cancel: () => this.back() });
    }

    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        const card = event.currentTarget;
        if (next instanceof Node && card instanceof Node && card.contains(next)) return;
        this.cardService.setCapturesInput(false);
        this.releasePad();
    }

    /** A friend outcome, in the player's language; a success also drops the cached card (its relation moved). */
    protected announce(outcome: FriendsOutcome): void {
        this.notice.set(this.t(outcome.key));
        const worldPeerId = this.cardService.target()?.worldPeerId;
        if (outcome.code === 'success' && worldPeerId) this.profiles.forget(worldPeerId);
    }

    /** Edit look's toggle: open it (reading what the player owns), or Done. */
    protected toggleLook(): void {
        if (this.editing()) {
            this.leaveLook();
            return;
        }
        const target = this.cardService.target();
        if (!target?.own) return;
        const opening = this.cardService.opening();
        this.savedLook = { opening, ids: [...target.presence.accessories] };
        this.notice.set('');
        this.lookOpening.set(opening);
        void this.looks.owned().then(
            set => {
                if (this.cardService.opening() !== opening) return;
                this.owned.set({ opening, set });
                this.focusWornPiece(opening);
            },
            () => {
                if (this.cardService.opening() !== opening) return;
                this.lookOpening.set(null);
                this.notice.set(this.t('story.player-card.look.load-error'));
            },
        );
    }

    /** One radio group's name: one group a slot, unique to this card. */
    protected lookGroup(slot: AccessorySlot): string {
        return `${this.lookId}-${slot}`;
    }

    /**
     * Put `id` on in `slot` ('' takes the slot's piece off): the figure is
     * redrawn at once and the look saved. A failed save puts the last saved
     * look back, unless the player has chosen again since.
     */
    protected wear(slot: AccessorySlot, id: string): void {
        const target = this.cardService.target();
        if (!target?.own || !this.editing()) return;
        const worn = target.presence.accessories;
        const next = wearInSlot(worn, slot, id);
        if (sameLook(next, worn)) return;
        const opening = this.cardService.opening();
        this.notice.set('');
        this.cardService.previewLook(opening, next);
        void this.looks.wear(target.own.rosterId, next).then(saved => {
            if (this.cardService.opening() !== opening) return;
            if (saved) {
                this.savedLook = { opening, ids: next };
                return;
            }
            const now = this.cardService.target()?.presence.accessories ?? [];
            if (!sameLook(now, next)) return;
            this.notice.set(this.t('story.player-card.look.save-error'));
            const last = this.savedLook;
            if (last && last.opening === opening) this.cardService.previewLook(opening, last.ids);
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Shut Edit look; focus inside it moves to the toggle first, so it is never dropped with the pieces. */
    private leaveLook(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.look')) {
            this.document.getElementById(this.editLookId)?.focus();
        }
        this.lookOpening.set(null);
    }

    /**
     * Once the pieces are drawn, move focus to the one worn in the first
     * slot (its "none" when bare), the way Tab lands in a radio group: but
     * only when focus is in the card, so a pointer player's game keeps it.
     */
    private focusWornPiece(opening: number): void {
        afterNextRender(
            () => {
                if (this.cardService.opening() !== opening || !this.editing()) return;
                const active = this.document.activeElement;
                if (!(active instanceof HTMLElement) || !active.closest('.player-card')) return;
                const look = this.document.getElementById(this.lookId);
                const first = look?.querySelector<HTMLInputElement>('input[type=radio]:checked')
                    ?? look?.querySelector<HTMLInputElement>('input[type=radio]');
                first?.focus();
            },
            { injector: this.injector },
        );
    }

    private releasePad(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    private lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    /** A world peer's card from the server; nobody else has one to ask for. */
    private loadProfile(opening: number, worldPeerId: string | null): void {
        if (worldPeerId === null) return;
        void this.profiles.load(worldPeerId).then(result => {
            if (this.cardService.opening() === opening) this.profile.set({ opening, result });
        });
    }

    private loadArt(opening: number, species: string, shiny: boolean): void {
        void loadSpeciesArt(this.portraits, species, { shiny }).then(
            art => {
                if (this.cardService.opening() === opening) this.art.set(art);
            },
            () => undefined,
        );
    }
}

function sameLook(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}
