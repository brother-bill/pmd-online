import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    effect,
    inject,
    input,
    output,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { SpeciesArtCache } from '../../../../shared/components/species-art-note/species-art-cache';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf, type PortraitSubject } from '../../../../shared/lib/portraits/species-portrait';
import type { ArmyMember } from '../../lib/colosseum-army';
import { colosseumT, type RenownGainWords } from '../colosseum-hud.model';
import { CHAMPION_LINE_KEYS, type ChampionLineKind, type ChampionView } from './colosseum-champion.model';

/**
 * The Champion screen (doc 64 polish, finding 3; owner 2026-12-22): what a
 * won Final shows in place of the result box. The army's six Pokémon, each
 * in its own coat, the payout added up line by line, and Continue, which
 * takes focus. It stands along the foot of the arena, so the gong, Marowak
 * and the crowd are in view over it (`ColosseumScene.championNight` strikes
 * the one and raises the other).
 *
 * - **In design space** (inside `.overlay-wrapper`) everywhere but an
 *   upright phone: the team beside the payout.
 * - **On an upright phone** (`sheet`) the canvas is a strip, so it
 *   is a sheet in the band under it (`colosseum-sheet.scss`), one column,
 *   and the arena keeps the whole strip.
 *
 * The lines come in one after the other. Under reduced motion they are all
 * there at once (`--ui-motion-shift` takes the wait and the slide away), and
 * Continue works from the first frame either way.
 */
@Component({
    selector: 'app-colosseum-champion',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrl: '../colosseum-sheet.scss',
    imports: [LibGameButtonDirective, PmdBandSheetDirective],
    template: `
        <ng-template [appPmdBandSheet]="sheet()">
            <section #screen
                class="champion lib-game-focus-strong"
                [class.sheet]="sheet()"
                [class.colosseum-sheet]="sheet()"
                [class.pmd-band-sheet]="sheet()"
                [class.away]="away()"
                [attr.data-screen-notice-avoid]="sheet() ? '' : null"
                [attr.data-hud-obstacle]="sheet() ? '' : null"
                [class.sideways]="sideways()"
                data-testid="colosseum-champion"
                aria-labelledby="colosseum-champion-title">
                <header class="head">
                    <h2 id="colosseum-champion-title" class="champion-title">{{ t('story.colosseum.champion.title') }}</h2>
                    <p class="lede">{{ t('story.colosseum.champion.lede') }}</p>
                </header>

                <ul class="team" [attr.aria-label]="t('story.colosseum.champion.team')">
                    @for (member of view().team; track member.species) {
                        <li class="member" data-testid="colosseum-champion-member">
                            <span class="portrait" aria-hidden="true">
                                @if (portrait(member); as url) {
                                    <img [src]="url" alt="" />
                                } @else {
                                    <span class="placeholder">?</span>
                                }
                            </span>
                            <span class="name" lang="en">{{ member.species }}</span>
                            @if (member.shiny) {
                                <span class="shiny">{{ t('story.colosseum.picker.shiny') }}</span>
                            }
                        </li>
                    }
                </ul>

                <div class="payout">
                    <dl class="lines">
                        @for (line of view().lines; track line.kind; let i = $index) {
                            <div class="line" [style.--i]="i" [attr.data-testid]="'colosseum-champion-' + line.kind">
                                <dt>{{ t(lineKey(line.kind)) }}</dt>
                                <dd>{{ t(i === 0 ? 'story.colosseum.champion.amount' : 'story.colosseum.champion.plus', { amount: fmt(line.amount) }) }}</dd>
                            </div>
                        }
                        <div class="line total" [style.--i]="view().lines.length" data-testid="colosseum-champion-total">
                            <dt>{{ t('story.colosseum.champion.total') }}</dt>
                            <dd>{{ t('story.colosseum.champion.amount', { amount: fmt(view().total) }) }}</dd>
                        </div>
                    </dl>
                    @if (renown(); as won) {
                        <div class="renown">
                            <p data-testid="colosseum-champion-renown">{{ won.gain }}</p>
                            @if (won.opened) {
                                <p data-testid="colosseum-champion-look">{{ won.opened }}</p>
                            }
                        </div>
                    }
                    <button type="button" #continue libGameBtn class="go-on" data-testid="colosseum-continue" (click)="continued.emit()">
                        {{ t('story.colosseum.continue') }}
                    </button>
                </div>
            </section>
        </ng-template>
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            .champion {
                position: absolute;
                bottom: 16px;
                left: 50%;
                transform: translateX(-50%);
                box-sizing: border-box;
                width: min(1500px, calc(100% - 32px));
                max-height: calc(100% - 92px);
                overflow-y: auto;
                padding: 18px 32px 22px;
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                grid-template-areas:
                    'head head'
                    'team payout';
                gap: 14px 48px;
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: #fff;
                background: rgba(16, 24, 48, 0.97);
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: 8px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                -webkit-font-smoothing: none;
                /* Three times the portrait's own 40px, so its pixels stay square. */
                --portrait: 120px;
            }
            /* Under an open Kit or Log. */
            .champion.away {
                display: none;
            }
            .head {
                grid-area: head;
                text-align: center;
            }
            .champion-title {
                margin: 0;
                font-weight: normal;
                font-size: 1.69em;
                line-height: 1.1;
                color: var(--pmd-gold);
            }
            .lede {
                margin: 0;
                font-size: 0.92em;
            }
            .team {
                grid-area: team;
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: repeat(3, auto);
                justify-content: center;
                gap: 12px 28px;
            }
            .member {
                display: flex;
                flex-direction: column;
                align-items: center;
                font-size: 0.77em;
                white-space: nowrap;
            }
            .portrait {
                box-sizing: content-box;
                width: var(--portrait);
                height: var(--portrait);
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
                border: 3px solid var(--pmd-gold);
                border-radius: 4px;
                overflow: hidden;
            }
            .portrait img {
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }
            .placeholder {
                font-size: 1.85em;
            }
            .shiny {
                color: var(--pmd-info, #9fd3ff);
            }
            .payout {
                grid-area: payout;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                gap: 14px;
            }
            .lines {
                margin: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .line {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 24px;
                animation: champion-line calc(260ms * var(--ui-motion-shift, 1)) ease-out both;
                animation-delay: calc(var(--i) * 320ms * var(--ui-motion-shift, 1));
            }
            @keyframes champion-line {
                from {
                    opacity: 0;
                    transform: translateY(calc(8px * var(--ui-motion-shift, 1)));
                }
            }
            .line dt,
            .line dd {
                margin: 0;
            }
            .line dd {
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
            }
            .total {
                padding-top: 8px;
                border-top: 2px solid rgba(255, 255, 255, 0.45);
                font-size: 1.23em;
                color: var(--pmd-gold);
            }
            .renown p {
                margin: 0;
            }
            .go-on {
                align-self: flex-end;
                line-height: 1.15;
                padding: 10px 28px;
            }

            /* A phone on its side: against the right edge, clear of the deck's
               L and stick on the left, which stay (TouchDeckYieldService).
               Design space draws at 0.43 there, so 104px is 44 on screen. */
            .champion.sideways {
                right: 16px;
                left: auto;
                transform: none;
            }
            .sideways .go-on {
                min-width: 260px;
                min-height: 104px;
            }

            /* The band under an upright phone's canvas. The box is
               colosseum-sheet.scss's, shared with the other panels. */
            .champion.sheet {
                --portrait: 80px;
                transform: none;
                padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
                display: flex;
                flex-direction: column;
                gap: 10px;
                font-size: calc(17px * var(--ui-font-scale, 1));
                overscroll-behavior: contain;
            }
            .sheet .champion-title {
                font-size: 1.53em;
            }
            .sheet .lede,
            .sheet .member {
                font-size: 0.82em;
            }
            .sheet .total {
                font-size: 1.18em;
            }
            .sheet .team {
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: 8px;
                /* The room left over, half above the team and half under it. */
                margin-block: auto;
            }
            .sheet .portrait {
                border-width: 2px;
            }
            .sheet .lines {
                gap: 4px;
            }
            /* Side by side where they fit: two rows would make the screen scroll on an 844 px phone. */
            .sheet .renown {
                display: flex;
                flex-wrap: wrap;
                column-gap: 16px;
            }
            /* A short phone's band is shorter than the screen, which scrolls
               there. Continue stays at its foot, so it is a child of the
               scrolling box: inside the payout it could only stick that far. */
            .sheet .payout {
                display: contents;
            }
            .sheet .go-on {
                position: sticky;
                bottom: 0;
                flex: none;
                align-self: stretch;
                min-height: 44px;
                margin-top: 4px;
            }
            @media (max-height: 700px) {
                .champion.sheet {
                    --portrait: 40px;
                }
            }
        `,
    ],
})
export class ColosseumChampionComponent {
    readonly view = input.required<ChampionView>();
    /** What winning the Final did for the player's Renown (doc 64 §17.4). */
    readonly renown = input<RenownGainWords | null>(null);
    /** Draw it as a sheet in the band under an upright phone's canvas. */
    readonly sheet = input(false);
    /** The Kit or the Log is open over it. */
    readonly away = input(false);
    /** Continue was pressed. */
    readonly continued = output<void>();

    /** The screen's own box: the band sheet's pane, not the HUD's DOM, while it is a sheet. */
    readonly element = viewChild<ElementRef<HTMLElement>>('screen');
    /** A phone on its side: clear of the stick, which stays, and a finger's size for Continue. */
    protected readonly sideways = inject(TouchDeviceService).isPhoneSideways;

    private readonly continueButton = viewChild<ElementRef<HTMLElement>>('continue');
    private readonly dialogs = inject(DialogService);
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    protected readonly t = colosseumT(inject(TranslationService));

    constructor() {
        effect(() => {
            void this.art.load(this.view().team.map(memberPortrait));
        });
        // Continue takes focus when it appears, and again when turning the
        // phone moves the screen in or out of the band (a new button).
        // Under an open dialog it waits for that to close; once taken, a
        // dialog opened later gives the focus back by itself.
        let taken: HTMLElement | undefined;
        afterRenderEffect(() => {
            const button = this.continueButton()?.nativeElement;
            if (button === taken || (button && this.dialogs.hasOpenDialogs())) return;
            taken = button;
            // An open Kit or Log has the focus, and hands it back as it closes.
            if (!untracked(this.away)) button?.focus({ preventScroll: true });
        });
    }

    protected portrait(member: ArmyMember): string | null {
        return this.art.url(memberPortrait(member));
    }

    protected lineKey(kind: ChampionLineKind): string {
        return CHAMPION_LINE_KEYS[kind];
    }

    protected fmt(n: number): string {
        return Math.round(n).toLocaleString('en-US');
    }
}

/** A member's own face: its coat, and for the player's own Pokémon the look, form, spots and gender its copy kept. */
function memberPortrait({ species, shiny, own }: ArmyMember): PortraitSubject {
    return portraitOf({ species, shiny, id: own?.id, look: own?.look, arrivedAs: own?.arrivedAs, spotSeed: own?.spotSeed, gender: own?.gender });
}
