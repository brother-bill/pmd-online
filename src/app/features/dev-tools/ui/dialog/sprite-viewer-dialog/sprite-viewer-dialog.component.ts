import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    InjectionToken,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SpriteViewerLiveComponent, SpriteViewerPortraitsComponent } from './sprite-viewer-extras.component';
import { SpriteViewerSpotsComponent } from './sprite-viewer-spots.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { AssetService } from '../../../../../core/services/asset.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../../shared/enums/scenes';
import { AppEvents, EventBus } from '../../../../../shared/events';
import { allPokemonList } from '../../../../../shared/config/pokemon.config';
import type { Direction8 } from '../../../../../shared/types/grid';
import type { PokemonManifest } from '../../../../../shared/types/sprite-manifest';
import type { SpottedStill } from '../../../../../shared/lib/pokemon-sprite/spotted-atlas';
import { hasSpotPattern, rollSpotSeed } from '../../../../../shared/lib/sprites/spot-seed';
import {
    SPOT_GALLERY_SIZE,
    SPRITE_VIEWER_PAGE_SIZE,
    SPRITE_VIEWER_SPEEDS,
    checkSheetSize,
    filterSpecies,
    missingFileLabel,
    spriteViewerAnimations,
    spriteViewerSpecies,
    spriteViewerVariants,
} from '../../../lib/sprite-viewer/sprite-viewer';
import type {
    SheetSizeCheck,
    SpriteViewerFrameState,
    SpriteViewerMissingFile,
    SpriteViewerSpecies,
    SpriteViewerStage,
    SpriteViewerStageFactory,
    SpriteViewerVariant,
} from '../../../lib/sprite-viewer/sprite-viewer';

/**
 * Fetches the Phaser stage (`sprite-viewer-stage.ts`) as its own chunk. A
 * token so a spec stands a fake stage in and never boots Phaser.
 */
export const SPRITE_VIEWER_STAGE_LOADER = new InjectionToken<() => Promise<SpriteViewerStageFactory>>(
    'SPRITE_VIEWER_STAGE_LOADER',
    {
        providedIn: 'root',
        factory: () => async () =>
            (await import('../../../lib/sprite-viewer/sprite-viewer-stage')).createSpriteViewerStage,
    },
);

/** The species the viewer opens on: a sprite with many coats and forms. */
const FIRST_SPECIES = '0025';

/** The compass, in screen order (a 3x3 grid with the middle cell empty). */
const COMPASS: readonly (Direction8 | null)[] = [
    'up-left', 'up', 'up-right',
    'left', null, 'right',
    'down-left', 'down', 'down-right',
];

const ARROWS: Readonly<Record<Direction8, string>> = {
    'up-left': '↖', up: '↑', 'up-right': '↗',
    left: '←', right: '→',
    'down-left': '↙', down: '↓', 'down-right': '↘',
};

/** Each facing's name; literal keys, so the i18n spec finds every one. */
const DIRECTION_KEYS: Readonly<Record<Direction8, string>> = {
    down: 'spriteViewer.direction.down',
    'down-right': 'spriteViewer.direction.down-right',
    right: 'spriteViewer.direction.right',
    'up-right': 'spriteViewer.direction.up-right',
    up: 'spriteViewer.direction.up',
    'up-left': 'spriteViewer.direction.up-left',
    left: 'spriteViewer.direction.left',
    'down-left': 'spriteViewer.direction.down-left',
};

/** The tabs beside the stage, in order. */
export type SpriteViewerTab = 'animations' | 'variants' | 'spots' | 'species' | 'playback' | 'numbers' | 'portraits' | 'floor';

/** Each tab's label; literal keys, so the i18n spec finds every one. */
const TAB_KEYS: Readonly<Record<SpriteViewerTab, string>> = {
    animations: 'spriteViewer.tabs.animations',
    variants: 'spriteViewer.tabs.variants',
    spots: 'spriteViewer.tabs.spots',
    species: 'spriteViewer.tabs.species',
    playback: 'spriteViewer.tabs.playback',
    numbers: 'spriteViewer.tabs.numbers',
    portraits: 'spriteViewer.tabs.portraits',
    floor: 'spriteViewer.tabs.floor',
};

/** One species' one variant's one sheet, so a row read for it never speaks for another's. */
const sheetId = (manifest: PokemonManifest, variantId: string, animation: string): string =>
    `${manifest.id}/${variantId}/${animation}`;

type ViewerStatus =
    | { kind: 'booting' }
    | { kind: 'loading'; species: SpriteViewerSpecies }
    | { kind: 'loadingAnimation'; name: string }
    | { kind: 'painting' }
    | { kind: 'ready' }
    | { kind: 'noStage'; reason: string };

interface SheetSweep {
    readonly running: boolean;
    readonly count: number;
    readonly bad: readonly { name: string; check: SheetSizeCheck | null }[];
}

/**
 * Dev tools → Pokémon → Sprite viewer (owner request 2026-11-14). Pick any species the game names, any variant its
 * manifest has, and any animation it declares; play, loop, pause, step a
 * frame at a time, turn it, slow it down. The numbers beside it are the
 * manifest's and the loaded sheet's, and a sheet that does not measure
 * frame size x frames x directions is flagged.
 *
 * The drawing is the game's own (`sprite-viewer-stage.ts`), never a second
 * renderer. Behind `DebugToolsService.canUseDevTools`: a player who
 * reaches this some other way gets a locked notice and no stage.
 *
 * Keyboard and pad come from `DialogService`: arrows / the d-pad walk the
 * buttons, Enter, Space or A presses one, Escape or B closes. Every control
 * is a button or the search box, so touch is a tap.
 */
@Component({
    selector: 'app-sprite-viewer-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdTabStripComponent,
        PmdCursorRailComponent,
        PmdPagerDirective,
        TranslatePipe,
        SpriteViewerPortraitsComponent,
        SpriteViewerLiveComponent,
        SpriteViewerSpotsComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="'spriteViewer.label' | translate" scroll="child">
            <div class="head" pmdDialogHeader>
                <h2 class="title">{{ 'spriteViewer.title' | translate }}</h2>
            </div>

            @if (!allowed) {
                <p class="locked" role="status" data-testid="sprite-viewer-locked">
                    {{ 'spriteViewer.locked' | translate }}
                </p>
            } @else {
                <!-- Owner 2026-11-14: the lists were below the stage and had
                     to be scrolled to. Now the stage and its transport and
                     direction controls are a column that never scrolls, and
                     everything to choose from is a TAB beside it, each panel
                     scrolling on its own: picking an animation or a variant
                     can never move the preview out of sight. On a narrow
                     pane the stage column pins to the top instead. -->
                <div class="layout">
                    <section class="viewer" [attr.aria-label]="'spriteViewer.title' | translate">
                        <div class="species-nav">
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="sprite-viewer-prev-species"
                                [attr.aria-label]="'spriteViewer.species.prev' | translate"
                                (click)="stepSpecies(-1)">
                                ◀
                            </button>
                            <span class="current" aria-live="polite">
                                @if (selected(); as s) {
                                    {{ 'spriteViewer.species.current' | translate: { dex: dexLabel(s), name: s.name } }}
                                }
                            </span>
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="sprite-viewer-next-species"
                                [attr.aria-label]="'spriteViewer.species.next' | translate"
                                (click)="stepSpecies(1)">
                                ▶
                            </button>
                        </div>

                                <div class="stage" #stageHost data-testid="sprite-viewer-stage"></div>

                                <p class="status" role="status" data-testid="sprite-viewer-status">{{ statusText() }}</p>
                                @if (missing().length > 0) {
                                    <div class="missing" role="alert" data-testid="sprite-viewer-missing">
                                        <strong>{{ 'spriteViewer.status.missingTitle' | translate }}</strong>
                                        <ul>
                                            @for (file of missing(); track file.url) {
                                                <li>{{ missingText(file) }}</li>
                                            }
                                        </ul>
                                    </div>
                                }

                                <div class="pad-row">
                                <div class="transport" role="group" [attr.aria-label]="'spriteViewer.transport.play' | translate">
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-step-back"
                                        [disabled]="!animation()"
                                        (click)="step(-1)">
                                        {{ 'spriteViewer.transport.stepBack' | translate }}
                                    </button>
                                    <button
                                        type="button"
                                        libGameBtn
                                        data-testid="sprite-viewer-play"
                                        [disabled]="!animation()"
                                        (click)="togglePlay()">
                                        {{ (frame().playing ? 'spriteViewer.transport.pause' : 'spriteViewer.transport.play') | translate }}
                                    </button>
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-step-forward"
                                        [disabled]="!animation()"
                                        (click)="step(1)">
                                        {{ 'spriteViewer.transport.stepForward' | translate }}
                                    </button>
                                </div>
                                <div class="compass-row">
                                    <span class="group-label" id="sprite-viewer-dir-label">{{ 'spriteViewer.direction.label' | translate }}</span>
                                    <div class="compass" role="group" aria-labelledby="sprite-viewer-dir-label">
                                        @for (dir of compass; track $index) {
                                            @if (dir) {
                                                <button
                                                    type="button"
                                                    libGameBtn
                                                    variant="secondary"
                                                    class="dir"
                                                    [attr.data-testid]="'sprite-viewer-dir-' + dir"
                                                    [attr.aria-label]="directionKey(dir) | translate"
                                                    [attr.aria-pressed]="direction() === dir"
                                                    (click)="setDirection(dir)">
                                                    <span aria-hidden="true">{{ arrow(dir) }}</span>
                                                </button>
                                            } @else {
                                                <span class="dir-gap" aria-hidden="true"></span>
                                            }
                                        }
                                    </div>
                                </div>
                                @if (directionMissing()) {
                                    <p class="note">
                                        {{ 'spriteViewer.direction.missing' | translate: { direction: (directionKey(direction()) | translate) } }}
                                    </p>
                                }
                                </div>
                    </section>

                    <section class="side">
                        <app-pmd-tab-strip
                            #strip="pmdTabStrip"
                            class="tabs"
                            data-testid="sprite-viewer-tabs"
                            [tabs]="tabs()"
                            [selected]="tab()"
                            (selectedChange)="pickedTab.set($event)"
                            [ariaLabel]="'spriteViewer.tabs.label' | translate" />
                        <div
                            class="panel"
                            role="tabpanel"
                            appPmdDialogScroll
                            [id]="strip.panelId(tab())"
                            [attr.aria-labelledby]="strip.tabId(tab())">
                            @switch (tab()) {
                                @case ('animations') {
                        @if (manifest()) {
                            <h3 class="section-title">{{ 'spriteViewer.animations.title' | translate: { count: animations().length } }}</h3>
                            <div class="chips" data-testid="sprite-viewer-animations">
                                @for (a of animations(); track a.name) {
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        [attr.data-testid]="'sprite-viewer-anim-' + a.name"
                                        [attr.aria-pressed]="animation() === a.name"
                                        (click)="selectAnimation(a.name)">
                                        {{ 'spriteViewer.animations.row' | translate: { name: a.name, frames: a.frameCount } }}
                                    </button>
                                } @empty {
                                    <p class="note">{{ 'spriteViewer.animations.none' | translate }}</p>
                                }
                            </div>
                        }

                                }
                                @case ('variants') {
                        @if (variants().length > 0) {
                            <h3 class="section-title">{{ 'spriteViewer.variants.title' | translate }}</h3>
                            <div class="chips">
                                @for (v of variants(); track v.id) {
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        [attr.data-testid]="'sprite-viewer-variant-' + v.id"
                                        [attr.aria-pressed]="variantId() === v.id"
                                        (click)="selectVariant(v)">
                                        {{ v.label ?? ('spriteViewer.variants.base' | translate) }}
                                    </button>
                                }
                            </div>
                        }

                                    @if (variants().length === 0) {
                                        <p class="note">{{ 'spriteViewer.variants.none' | translate }}</p>
                                    }
                                }
                                @case ('spots') {
                                    <app-sprite-viewer-spots
                                        [seed]="spots()"
                                        [gallery]="gallery()"
                                        (seedChange)="selectSpots($event)"
                                        (reroll)="rollGallery()" />
                                }
                                @case ('species') {
                        <h3 class="section-title">
                            <label for="sprite-viewer-search">{{ 'spriteViewer.search.label' | translate }}</label>
                        </h3>
                        <input
                            id="sprite-viewer-search"
                            type="search"
                            class="search"
                            data-testid="sprite-viewer-search"
                            aria-describedby="sprite-viewer-results"
                            [value]="query()"
                            (input)="setQuery($any($event.target).value)" />
                        <p class="note" id="sprite-viewer-results" aria-live="polite">
                            {{ 'spriteViewer.search.results' | translate: { count: results().length } }}
                            @if (pages() > 1) {
                                · {{ 'spriteViewer.search.page' | translate: { page: page() + 1, pages: pages() } }}
                            }
                        </p>
                        <ul class="results" data-testid="sprite-viewer-results">
                            @for (s of pageRows(); track s.id) {
                                <li>
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        class="species"
                                        [attr.data-testid]="'sprite-viewer-species-' + s.id"
                                        [attr.aria-pressed]="selected()?.id === s.id"
                                        (click)="selectSpecies(s)">
                                        {{ 'spriteViewer.species.row' | translate: { dex: dexLabel(s), name: s.name } }}
                                        @if (!s.spriteFolder) {
                                            <span class="note">({{ 'spriteViewer.search.noFolder' | translate }})</span>
                                        }
                                    </button>
                                </li>
                            } @empty {
                                <li class="note">{{ 'spriteViewer.search.none' | translate }}</li>
                            }
                        </ul>
                        <app-pmd-cursor-rail data-testid="sprite-viewer-pager" [list]="searchPager" [hideSingle]="true" [inPlace]="true"
                            appPmdPager (pmdPageTurn)="turnPage($event)" />
                                }
                                @case ('playback') {
                                <div class="toggles">
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-loop"
                                        [attr.aria-pressed]="loop()"
                                        (click)="setLoop(!loop())">
                                        {{ 'spriteViewer.transport.loop' | translate }}
                                    </button>
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-shadow"
                                        [attr.aria-pressed]="shadow()"
                                        (click)="setShadow(!shadow())">
                                        {{ 'spriteViewer.transport.shadow' | translate }}
                                    </button>
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-overlay"
                                        [attr.aria-pressed]="overlay()"
                                        (click)="setOverlay(!overlay())">
                                        {{ 'spriteViewer.transport.overlay' | translate }}
                                    </button>
                                </div>
                                <div class="speeds" role="group" [attr.aria-label]="'spriteViewer.transport.speed' | translate">
                                    <span class="group-label" aria-hidden="true">{{ 'spriteViewer.transport.speed' | translate }}</span>
                                    @for (s of speeds; track s) {
                                        <button
                                            type="button"
                                            libGameBtn
                                            variant="secondary"
                                            [attr.data-testid]="'sprite-viewer-speed-' + s"
                                            [attr.aria-pressed]="speed() === s"
                                            (click)="setSpeed(s)">
                                            {{ 'spriteViewer.transport.speedValue' | translate: { speed: s } }}
                                        </button>
                                    }
                                </div>
                                @if (overlay() && current()) {
                                    <ul class="legend" [attr.aria-label]="'spriteViewer.legend.title' | translate">
                                        <li><span class="swatch box" aria-hidden="true"></span>{{ 'spriteViewer.legend.frameBox' | translate }}</li>
                                        <li><span class="swatch anchor" aria-hidden="true"></span>{{ 'spriteViewer.legend.anchor' | translate }}</li>
                                        @if (current()?.hasOffsets) {
                                            <li><span class="swatch head" aria-hidden="true"></span>{{ 'spriteViewer.legend.head' | translate }}</li>
                                            <li><span class="swatch body" aria-hidden="true"></span>{{ 'spriteViewer.legend.body' | translate }}</li>
                                            <li><span class="swatch left" aria-hidden="true"></span>{{ 'spriteViewer.legend.leftHand' | translate }}</li>
                                            <li><span class="swatch right" aria-hidden="true"></span>{{ 'spriteViewer.legend.rightHand' | translate }}</li>
                                        } @else {
                                            <li>{{ 'spriteViewer.legend.noOffsets' | translate }}</li>
                                        }
                                    </ul>
                                }
                                <div class="leader">
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        data-testid="sprite-viewer-use-leader"
                                        aria-describedby="sprite-viewer-leader-hint"
                                        [disabled]="leaderBlock() !== null"
                                        (click)="useAsLeader()">
                                        {{ 'spriteViewer.leader.use' | translate }}
                                    </button>
                                    <p class="note" id="sprite-viewer-leader-hint">
                                        {{ (leaderBlock() ?? 'spriteViewer.leader.hint') | translate }}
                                    </p>
                                </div>
                                }
                                @case ('numbers') {
                        @if (current(); as a) {
                            <h3 class="section-title">{{ 'spriteViewer.stats.title' | translate }}</h3>
                            <dl class="stats" data-testid="sprite-viewer-stats">
                                <dt>{{ 'spriteViewer.stats.animation' | translate }}</dt>
                                <dd>{{ a.name }}</dd>
                                <dt>{{ 'spriteViewer.stats.frameSize' | translate }}</dt>
                                <dd>{{ 'spriteViewer.stats.frameSizeValue' | translate: { width: a.frameWidth, height: a.frameHeight } }}</dd>
                                <dt>{{ 'spriteViewer.stats.frameCount' | translate }}</dt>
                                <dd>{{ a.frameCount }}</dd>
                                <dt>{{ 'spriteViewer.stats.directions' | translate }}</dt>
                                <dd>{{ a.directions.length }}</dd>
                                <dt>{{ 'spriteViewer.stats.durations' | translate }}</dt>
                                <dd>
                                    {{ a.durations.join(', ') }}
                                    ({{ 'spriteViewer.stats.total' | translate: { ticks: a.totalTicks, ms: a.totalMs } }})
                                    @if (a.durationMismatch) {
                                        <span class="flag">{{ 'spriteViewer.stats.durationsBad' | translate: { durations: a.durations.length, frames: a.frameCount } }}</span>
                                    }
                                </dd>
                                <dt>{{ 'spriteViewer.stats.currentFrame' | translate }}</dt>
                                <dd data-testid="sprite-viewer-frame">
                                    @if (frame().index >= 0) {
                                        {{ 'spriteViewer.stats.currentFrameValue' | translate: { index: frame().index + 1, count: frame().count } }}
                                    } @else {
                                        {{ 'spriteViewer.stats.currentFrameNone' | translate }}
                                    }
                                </dd>
                                <dt>{{ 'spriteViewer.stats.loops' | translate }}</dt>
                                <dd>{{ (a.loops ? 'spriteViewer.stats.yes' : 'spriteViewer.stats.no') | translate }}</dd>
                                <dt>{{ 'spriteViewer.stats.file' | translate }}</dt>
                                <dd>{{ a.sheetFile }}</dd>
                                <dt>{{ 'spriteViewer.stats.sheet' | translate }}</dt>
                                <dd data-testid="sprite-viewer-sheet">
                                    @if (sheet(); as c) {
                                        @if (c.ok) {
                                            {{ 'spriteViewer.stats.sheetOk' | translate: { width: c.actual.width, height: c.actual.height } }}
                                        } @else {
                                            <span class="flag">
                                                {{ 'spriteViewer.stats.sheetBad' | translate: sheetBadParams(c, a.frameCount, a.directions.length) }}
                                            </span>
                                        }
                                    } @else {
                                        {{ 'spriteViewer.stats.sheetPending' | translate }}
                                    }
                                </dd>
                            </dl>
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="sprite-viewer-check-all"
                                [disabled]="sweep()?.running"
                                (click)="checkAllSheets()">
                                {{ 'spriteViewer.check.run' | translate }}
                            </button>
                            @if (sweep(); as sw) {
                                <div class="sweep" role="status" data-testid="sprite-viewer-sweep">
                                    @if (sw.running) {
                                        {{ 'spriteViewer.check.running' | translate }}
                                    } @else if (sw.bad.length === 0) {
                                        {{ 'spriteViewer.check.ok' | translate: { count: sw.count } }}
                                    } @else {
                                        <span class="flag">{{ 'spriteViewer.check.bad' | translate: { bad: sw.bad.length, count: sw.count } }}</span>
                                        <ul>
                                            @for (row of sw.bad; track row.name) {
                                                <li>
                                                    @if (row.check; as c) {
                                                        {{ 'spriteViewer.check.row' | translate: sweepRowParams(row.name, c) }}
                                                    } @else {
                                                        {{ 'spriteViewer.check.unloaded' | translate: { name: row.name } }}
                                                    }
                                                </li>
                                            }
                                        </ul>
                                    }
                                </div>
                            }
                        }

                                    @if (!current()) {
                                        <p class="note">{{ 'spriteViewer.stats.none' | translate }}</p>
                                    }
                                }
                                @case ('portraits') {
                                    @if (selected(); as sp) {
                                        <app-sprite-viewer-portraits [speciesId]="sp.id" [variantId]="variantId()" [spots]="spots()" />
                                    }
                                }
                                @case ('floor') {
                                    <app-sprite-viewer-live [animation]="animation()" [direction]="direction()" />
                                }
                            }
                        </div>
                    </section>
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Real px in a zoomed pane, capped to the room the frame is
               given (the map browser's rule, for the same reason). */
            :host {
                display: block;
                width: min(980px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
            }
            .head { display: flex; align-items: center; gap: 8px; }
            .locked, .status, .note, .missing, .sweep, .legend, .stats { font-size: 0.8125rem; line-height: 1.35; margin: 0; }
            /* Two columns, side by side at every pane width the game gives
               it (1366x768 leaves ~600 pane px): the stage and its
               controls, and beside it what to show (variants, animations)
               FIRST, then the numbers, portraits, the live floor and the
               species search. Nothing the owner picks with is below the
               stage any more. */
            /* The stage column never scrolls; the tab panel beside it does
               (scroll="child", the panel is the one appPmdDialogScroll). */
            .layout {
                display: grid;
                grid-template-columns: minmax(170px, 2fr) minmax(220px, 3fr);
                gap: 12px;
                align-items: stretch;
                flex: 1;
                min-height: 0;
            }
            .viewer { display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 0; }
            .side { display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 0; }
            .panel { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
            /* A narrow pane (a phone held upright): one column, the stage
               pinned on top and the tabs under it, the panel still the only
               thing that scrolls. */
            @media (max-aspect-ratio: 1/1) {
                .layout { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
                .stage { max-height: 30dvh; }
            }
            .species-nav { display: flex; align-items: center; gap: 6px; }
            .species-nav .current { flex: 1; text-align: center; font-size: 0.875rem; line-height: 1.3; }
            /* Square, sized off the pane's height (a laptop's 768px leaves
               ~330 pane px), so the stage, the frame buttons and the
               compass all fit the column that never scrolls. */
            .stage {
                height: min(220px, calc(var(--pmd-dialog-room-h, 90dvh) * var(--ui-dialog-zoom-inv, 0.3333) * 0.32));
                aspect-ratio: 1 / 1;
                max-width: 100%;
                align-self: center;
                background: #2b3550;
                border: 2px solid #4a5a7a;
                border-radius: 4px;
                overflow: hidden;
            }
            /* Phaser sets the canvas's own px size; the box decides it here. */
            .stage ::ng-deep canvas {
                width: 100% !important;
                height: 100% !important;
                image-rendering: pixelated;
                display: block;
            }
            .missing { color: var(--pmd-warn); word-break: break-all; }
            .missing ul, .sweep ul { margin: 4px 0 0; padding-left: 18px; }
            .transport, .toggles, .speeds, .chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
            .group-label { font-size: 0.8125rem; line-height: 1.3; margin-right: 4px; }
            .compass-row { display: flex; flex-direction: column; align-items: center; gap: 2px; }
            .pad-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; justify-content: center; }
            .pad-row .transport { flex-direction: column; align-items: stretch; flex: 1 1 7em; }
            .compass { display: grid; grid-template-columns: repeat(3, 32px); grid-auto-rows: 32px; gap: 2px; }
            .dir { min-width: 32px; min-height: 32px; padding: 6px; font-size: 1rem; line-height: 1; }
            .legend { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; }
            .swatch { display: inline-block; width: 10px; height: 10px; margin-right: 4px; border: 1px solid #fff; vertical-align: middle; }
            .swatch.box { background: transparent; }
            .swatch.anchor { background: #ffd76a; }
            .swatch.head { background: #000; }
            .swatch.body { background: #00ff00; }
            .swatch.left { background: #ff0000; }
            .swatch.right { background: #0000ff; }
            .section-title { font-size: 0.9375rem; line-height: 1.3; margin: 8px 0 2px; color: var(--pmd-gold); }
            .stats { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; }
            .stats dt { opacity: 0.8; }
            .stats dd { margin: 0; word-break: break-word; }
            .flag { color: var(--pmd-warn); }
            .search { font: inherit; font-size: 0.875rem; line-height: 1.3; padding: 6px 8px; width: 100%; box-sizing: border-box; }
            .results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
            .species { width: 100%; text-align: left; font-size: 0.8125rem; line-height: 1.25; }
        `,
    ],
})
export class SpriteViewerDialogComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);
    private readonly scenes = inject(SceneService);
    private readonly loadStage = inject(SPRITE_VIEWER_STAGE_LOADER);
    private readonly translations = inject(TranslationService);
    private readonly t = (key: string, params?: Record<string, unknown>): string =>
        this.translations.instant(key, params) as string;

    /** The gate, read once: a closed one renders the notice and boots nothing. */
    protected readonly allowed = this.tools.canUseDevTools();

    protected readonly speeds = SPRITE_VIEWER_SPEEDS;

    /** The tab beside the stage; Animations first, since that is what a sprite is picked for. */
    protected readonly pickedTab = signal<SpriteViewerTab>('animations');
    /** The tab shown: the picked one, or Animations while Spots was picked and this species has none. */
    protected readonly tab = computed<SpriteViewerTab>(() =>
        this.pickedTab() === 'spots' && !this.hasSpots() ? 'animations' : this.pickedTab(),
    );
    /** The strip, with the counts that say there is more to see before you switch. */
    protected readonly tabs = computed<readonly PmdTab<SpriteViewerTab>[]>(() =>
        (Object.keys(TAB_KEYS) as SpriteViewerTab[]).filter(key => key !== 'spots' || this.hasSpots()).map(key => ({
            key,
            label: this.t(TAB_KEYS[key]),
            badge:
                key === 'animations' ? this.animations().length
                : key === 'variants' ? this.variants().length
                : key === 'species' ? this.results().length
                : undefined,
        })),
    );
    protected readonly compass = COMPASS;

    private readonly species = spriteViewerSpecies(allPokemonList);
    protected readonly query = signal('');
    protected readonly page = signal(0);
    protected readonly results = computed(() => filterSpecies(this.species, this.query()));
    protected readonly pages = computed(() =>
        Math.max(1, Math.ceil(this.results().length / SPRITE_VIEWER_PAGE_SIZE)),
    );
    protected readonly pageRows = computed(() => {
        const start = this.page() * SPRITE_VIEWER_PAGE_SIZE;
        return this.results().slice(start, start + SPRITE_VIEWER_PAGE_SIZE);
    });
    protected readonly searchPager: PmdCursorRailHost = {
        total: computed(() => this.results().length),
        pageIndex: this.page,
        pageCount: this.pages,
        atStart: computed(() => this.page() === 0),
        atEnd: computed(() => this.page() >= this.pages() - 1),
        describedBy: signal(''),
        pageBy: direction => this.turnPage(direction),
    };

    protected readonly selected = signal<SpriteViewerSpecies | null>(null);
    protected readonly manifest = signal<PokemonManifest | null>(null);
    protected readonly variantId = signal<string | null>(null);
    protected readonly variants = computed<SpriteViewerVariant[]>(() => {
        const manifest = this.manifest();
        return manifest ? spriteViewerVariants(manifest) : [];
    });
    /** The facings each loaded sheet draws, by `sheetId`: read off the atlas, not the manifest. */
    private readonly drawnRows = signal<ReadonlyMap<string, readonly Direction8[]>>(new Map());
    protected readonly animations = computed(() => {
        const manifest = this.manifest();
        const variant = this.variantId();
        if (!manifest || !variant) return [];
        const drawn = this.drawnRows();
        return spriteViewerAnimations(manifest, variant, name => drawn.get(sheetId(manifest, variant, name)));
    });
    /** Whether the species wears a spot pattern (Spinda): only then is there a Spots tab. */
    protected readonly hasSpots = computed(() => hasSpotPattern(this.selected()?.name));
    /** The spot seed picked, null for the stock spots. Never saved. */
    protected readonly spots = signal<number | null>(null);
    /** The gallery's random seeds, painted in the coat on the stage. */
    protected readonly gallery = signal<readonly SpottedStill[]>([]);
    private gallerySeeds: readonly number[] = [];
    protected readonly animation = signal<string | null>(null);
    protected readonly current = computed(
        () => this.animations().find(a => a.name === this.animation()) ?? null,
    );
    protected readonly direction = signal<Direction8>('down');
    protected readonly directionMissing = computed(() => {
        const current = this.current();
        return !!current && !current.directions.includes(this.direction());
    });
    protected readonly loop = signal(true);
    protected readonly speed = signal(1);
    protected readonly shadow = signal(true);
    protected readonly overlay = signal(false);
    protected readonly frame = signal<SpriteViewerFrameState>({
        animation: null,
        direction: 'down',
        index: -1,
        count: 0,
        playing: false,
    });
    protected readonly status = signal<ViewerStatus>({ kind: 'booting' });
    protected readonly missing = signal<readonly SpriteViewerMissingFile[]>([]);
    protected readonly sheet = signal<SheetSizeCheck | null>(null);
    protected readonly sweep = signal<SheetSweep | null>(null);

    /** Why "Use as leader" is off (an i18n key), or null when the swap is legal now. */
    protected readonly leaderBlock = computed<string | null>(() => {
        if (!this.manifest() || !this.selected()) return 'spriteViewer.leader.notLoaded';
        if (this.scenes.currentScene()?.scene.key !== Scenes.Dungeon) return 'spriteViewer.leader.notInDungeon';
        return null;
    });

    private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');
    private stage: SpriteViewerStage | null = null;
    private destroyed = false;
    /** Bumped by each species pick, so a slow load that lands late is dropped. */
    private pick = 0;

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.stage?.destroy();
            this.stage = null;
        });
        if (!this.allowed) return;
        afterNextRender(() => void this.boot());
    }

    protected statusText(): string {
        const status = this.status();
        const t = this.t;
        switch (status.kind) {
            case 'booting':
                return t('spriteViewer.status.booting');
            case 'loading':
                return t('spriteViewer.status.loading', {
                    dex: this.dexLabel(status.species),
                    name: status.species.name,
                });
            case 'loadingAnimation':
                return t('spriteViewer.status.loadingAnimation', { name: status.name });
            case 'painting':
                return t('spriteViewer.spots.painting');
            case 'noStage':
                return t('spriteViewer.status.noStage', { reason: status.reason });
            case 'ready': {
                const species = this.selected();
                if (!species) return '';
                const animation = this.animation();
                if (!animation) {
                    return t('spriteViewer.status.readyNoAnimation', { dex: this.dexLabel(species), name: species.name });
                }
                return t('spriteViewer.status.ready', {
                    dex: this.dexLabel(species),
                    name: species.name,
                    animation,
                });
            }
        }
    }

    protected missingText(file: SpriteViewerMissingFile): string {
        const label = missingFileLabel(file.url);
        return file.status > 0
            ? this.t('spriteViewer.status.missingFile', { status: file.status, file: label })
            : this.t('spriteViewer.status.missingNoStatus', { file: label });
    }

    protected dexLabel(species: SpriteViewerSpecies): string {
        return String(species.dex).padStart(4, '0');
    }

    protected directionKey(direction: Direction8): string {
        return DIRECTION_KEYS[direction];
    }

    protected arrow(direction: Direction8): string {
        return ARROWS[direction];
    }

    protected sheetBadParams(check: SheetSizeCheck, frames: number, directions: number) {
        return {
            width: check.actual.width,
            height: check.actual.height,
            expectedWidth: check.expected.width,
            expectedHeight: check.expected.height,
            frames,
            directions,
        };
    }

    protected sweepRowParams(name: string, check: SheetSizeCheck) {
        return {
            name,
            width: check.actual.width,
            height: check.actual.height,
            expectedWidth: check.expected.width,
            expectedHeight: check.expected.height,
        };
    }

    protected setQuery(query: string): void {
        this.query.set(query);
        this.page.set(0);
    }

    protected turnPage(delta: number): void {
        this.page.set(Math.min(this.pages() - 1, Math.max(0, this.page() + delta)));
    }

    /** The previous or next species in dex order, whatever the search shows. */
    protected stepSpecies(delta: number): void {
        const at = this.species.findIndex(s => s.id === this.selected()?.id);
        const next = this.species[(Math.max(0, at) + delta + this.species.length) % this.species.length];
        if (next) void this.selectSpecies(next);
    }

    protected async selectSpecies(species: SpriteViewerSpecies): Promise<void> {
        const stage = this.stage;
        if (!stage) return;
        const pick = ++this.pick;
        this.selected.set(species);
        this.manifest.set(null);
        this.variantId.set(null);
        this.spots.set(null);
        this.gallery.set([]);
        this.animation.set(null);
        this.sheet.set(null);
        this.sweep.set(null);
        this.missing.set([]);
        this.status.set({ kind: 'loading', species });
        const result = await stage.loadSpecies(species.id);
        if (pick !== this.pick || this.destroyed) return;
        if (!result.ok) {
            this.missing.set(result.missing);
            this.status.set({ kind: 'ready' });
            return;
        }
        this.manifest.set(result.manifest);
        this.variantId.set(result.variantId);
        this.rollGallery();
        const names = this.animations().map(a => a.name);
        const first = names.includes('Idle') ? 'Idle' : names[0];
        if (first) await this.selectAnimation(first);
        else this.status.set({ kind: 'ready' });
    }

    protected async selectVariant(variant: SpriteViewerVariant): Promise<void> {
        const stage = this.stage;
        if (!stage || variant.id === this.variantId()) return;
        const pick = this.pick;
        this.status.set({ kind: 'loadingAnimation', name: variant.label ?? this.t('spriteViewer.variants.base') });
        this.sweep.set(null);
        const ok = await stage.switchVariant(variant.id);
        if (pick !== this.pick || this.destroyed) return;
        if (ok) {
            this.variantId.set(variant.id);
            this.paintGallery();
        }
        // The new coat may not have the animation that was playing.
        const name = this.animation();
        const names = this.animations().map(a => a.name);
        if (name && !names.includes(name) && names[0]) await this.selectAnimation(names[0]);
        else this.afterPlay();
    }

    /** Paint the species on the stage from `seed`, or go back to the stock spots (null). */
    protected async selectSpots(seed: number | null): Promise<void> {
        const stage = this.stage;
        if (!stage || !this.hasSpots() || !this.manifest() || seed === this.spots()) return;
        const pick = this.pick;
        this.spots.set(seed);
        this.status.set({ kind: 'painting' });
        await stage.setSpots(seed);
        // A newer seed is still painting: its own landing writes the status.
        if (pick !== this.pick || this.destroyed || seed !== this.spots()) return;
        this.afterPlay();
    }

    /** New random seeds for the gallery. */
    protected rollGallery(): void {
        if (!this.hasSpots()) return;
        const seeds = new Set<number>();
        while (seeds.size < SPOT_GALLERY_SIZE) seeds.add(rollSpotSeed());
        this.gallerySeeds = [...seeds];
        this.paintGallery();
    }

    /** The gallery's seeds painted again, in the coat now on the stage. */
    private paintGallery(): void {
        if (!this.hasSpots()) return;
        this.gallery.set(this.stage?.spotStills(this.gallerySeeds) ?? []);
    }

    protected async selectAnimation(name: string): Promise<void> {
        const stage = this.stage;
        if (!stage) return;
        const pick = this.pick;
        this.animation.set(name);
        this.sheet.set(null);
        this.status.set({ kind: 'loadingAnimation', name });
        await stage.play(name, this.direction());
        if (pick !== this.pick || this.destroyed) return;
        this.afterPlay();
    }

    protected togglePlay(): void {
        if (this.frame().playing) this.stage?.pause();
        else this.stage?.resume();
    }

    protected step(delta: 1 | -1): void {
        this.stage?.step(delta);
    }

    protected setLoop(loop: boolean): void {
        this.loop.set(loop);
        this.stage?.setLoop(loop);
    }

    protected setShadow(visible: boolean): void {
        this.shadow.set(visible);
        this.stage?.setShadow(visible);
    }

    protected setOverlay(visible: boolean): void {
        this.overlay.set(visible);
        this.stage?.setOverlay(visible);
    }

    protected setSpeed(speed: number): void {
        this.speed.set(speed);
        this.stage?.setSpeed(speed);
    }

    protected setDirection(direction: Direction8): void {
        this.direction.set(direction);
        this.stage?.setDirection(direction);
    }

    /** Load every sheet of this variant and list the ones that mis-measure. */
    protected async checkAllSheets(): Promise<void> {
        const stage = this.stage;
        if (!stage) return;
        const pick = this.pick;
        this.sweep.set({ running: true, count: this.animations().length, bad: [] });
        await stage.loadAll();
        if (pick !== this.pick || this.destroyed) return;
        this.readDrawnRows(stage);
        const rows = this.animations();
        const bad: { name: string; check: SheetSizeCheck | null }[] = [];
        for (const row of rows) {
            const size = stage.sheetSize(row.name);
            const check = size ? checkSheetSize(row, size) : null;
            if (!check?.ok) bad.push({ name: row.name, check });
        }
        this.sweep.set({ running: false, count: rows.length, bad });
        this.missing.set(stage.missingFiles());
    }

    /**
     * Swap the dungeon leader to this species and coat: the O swap's own
     * event (`POKEMON_CHANGED`, which `DungeonScene` answers), with the spot
     * seed when it has one, then close so the floor has its input back.
     */
    protected useAsLeader(): void {
        const species = this.selected();
        const variantId = this.variantId();
        if (this.leaderBlock() !== null || !species || !variantId) return;
        EventBus.emit(AppEvents.POKEMON_CHANGED, {
            pokemonId: species.id,
            variantId,
            ...(this.hasSpots() ? { spots: this.spots() } : {}),
        });
        this.dialogRef.close();
    }

    /** Note the facings of every sheet that is in. */
    private readDrawnRows(stage: SpriteViewerStage): void {
        const manifest = this.manifest();
        const variant = this.variantId();
        if (!manifest || !variant) return;
        const rows = new Map(this.drawnRows());
        for (const { name } of this.animations()) {
            const drawn = stage.sheetDirections(name);
            if (drawn) rows.set(sheetId(manifest, variant, name), drawn);
        }
        this.drawnRows.set(rows);
    }

    private afterPlay(): void {
        const stage = this.stage;
        if (!stage) return;
        this.readDrawnRows(stage);
        const current = this.current();
        const size = current ? stage.sheetSize(current.name) : null;
        this.sheet.set(current && size ? checkSheetSize(current, size) : null);
        this.missing.set(stage.missingFiles());
        this.status.set({ kind: 'ready' });
    }

    private async boot(): Promise<void> {
        const host = this.stageHost()?.nativeElement;
        if (!host || this.destroyed) return;
        try {
            const factory = await this.loadStage();
            if (this.destroyed) return;
            const stage = await factory({
                parent: host,
                resolveUrl: rel => this.assets.getAssetUrl(rel),
                onFrame: state => this.frame.set(state),
            });
            if (this.destroyed) {
                stage.destroy();
                return;
            }
            this.stage = stage;
            stage.setLoop(this.loop());
            stage.setSpeed(this.speed());
            stage.setShadow(this.shadow());
            stage.setOverlay(this.overlay());
        } catch (error) {
            this.status.set({ kind: 'noStage', reason: String((error as Error)?.message ?? error) });
            return;
        }
        const first = this.species.find(s => s.id === FIRST_SPECIES) ?? this.species[0];
        if (first) await this.selectSpecies(first);
    }

}
