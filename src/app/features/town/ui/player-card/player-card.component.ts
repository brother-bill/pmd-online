import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGamePopoverComponent,
    LibGamepadButton,
    LibGamepadInputDevice,
    LibGamepadService,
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
import { PlayerCardService } from '../../services/player-card/player-card.service';
import { loadedCard, playerCardLevel, playerCardStatRows, playerCardTeamLine } from './player-card.model';

/** The card's pad action, namespaced. */
const PAD_CLOSE = 'pmdPlayerCardClose';

/** B closes the card, as it backs out of every other surface. */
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
 * ## Focus and closing
 *
 * Escape inside it (the popover's own), pad B while it holds focus, or its
 * Close. An opening by key or pad (`PlayerCardService.openedBy`) moves focus
 * to the card; a click or tap leaves it with the game, so a pointer player
 * keeps walking. While focus is inside, the card tells the seam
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
            [anchor]="sheet() ? null : placed()"
            [ariaLabelledby]="headingId"
            [focusOnOpen]="card.focus"
            [restoreFocus]="false"
            (dismiss)="close()"
            (focusin)="onFocusIn()"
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
            @if (stats().length > 0) {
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
                <button type="button" libGameBtn variant="secondary" class="close" (click)="close()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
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
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);

    protected readonly headingId = `pmd-player-card-name-${PlayerCardComponent.nextId++}`;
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

    /** The one polite live region's text: the last friend outcome, this opening. */
    protected readonly notice = signal('');

    protected readonly closeGlyph = computed(() => this.inputDevice.padGlyph(PLAYER_CARD_PAD_CLOSE));
    protected readonly padHints = computed(() => this.inputDevice.device() === 'gamepad');

    /** The opening whose loads were started, so a new figure on the same opening starts none. */
    private loadedOpening = -1;
    /** B went down while the card could take it; it closes on the release. */
    private padArmed = false;

    constructor() {
        effect(() => {
            const target = this.cardService.target();
            const opening = this.cardService.opening();
            untracked(() => {
                if (!target) {
                    this.loadedOpening = -1;
                    return;
                }
                if (opening === this.loadedOpening) return;
                this.loadedOpening = opening;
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

        this.gamepad.registerAction(PAD_CLOSE, { gamepad: { buttons: [PLAYER_CARD_PAD_CLOSE] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.device === LibGamepadInputDevice.KEYBOARD || event.action !== PAD_CLOSE) return;
                if (event.type === 'down') {
                    // A held button repeats `down`; only the first arms it.
                    if (!this.padArmed && this.padReaches()) this.padArmed = true;
                    return;
                }
                const armed = this.padArmed;
                this.padArmed = false;
                if (armed && this.padReaches()) this.close();
            });
        destroyRef.onDestroy(() => this.gamepad.unregisterAction(PAD_CLOSE));
    }

    /** Take the card down; focus inside it goes back to the game. */
    protected close(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.player-card')) active.blur();
        this.cardService.close();
    }

    protected onFocusIn(): void {
        this.cardService.setCapturesInput(true);
    }

    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        const card = event.currentTarget;
        if (next instanceof Node && card instanceof Node && card.contains(next)) return;
        this.cardService.setCapturesInput(false);
    }

    /** A friend outcome, in the player's language; a success also drops the cached card (its relation moved). */
    protected announce(outcome: FriendsOutcome): void {
        this.notice.set(this.t(outcome.key));
        const worldPeerId = this.cardService.target()?.worldPeerId;
        if (outcome.code === 'success' && worldPeerId) this.profiles.forget(worldPeerId);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    /** The pad's B reaches the card: it is up, holds focus, and no dialog owns the pad. */
    private padReaches(): boolean {
        return this.cardService.capturesInput() && !this.dialogs.hasOpenDialogs();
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
