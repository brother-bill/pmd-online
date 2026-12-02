import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    InjectionToken,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { LibGameButtonDirective, copyText } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { AssetService } from '../../../../../core/services/asset.service';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { CosmeticNudgesService } from '../../../services/cosmetics-preview/cosmetic-nudges.service';
import { allPokemonList } from '../../../../../shared/config/pokemon.config';
import { wardrobeKey } from '../../../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS } from '../../../../../shared/lib/sprites/accessory-pose';
import type { AccessoryDefinition, AccessorySlot, SnapPoint } from '../../../../../shared/lib/sprites/accessory-pose';
import type { Direction8 } from '../../../../../shared/types/grid';
import type { PokemonManifest } from '../../../../../shared/types/sprite-manifest';
import { filterSpecies, spriteViewerSpecies, spriteViewerVariants } from '../../../lib/sprite-viewer/sprite-viewer';
import type { SpriteViewerSpecies, SpriteViewerVariant } from '../../../lib/sprite-viewer/sprite-viewer';
import {
    COSMETIC_ANIMATIONS,
    COSMETIC_FACINGS,
    COSMETIC_GROUNDS,
    COSMETIC_SWEEP_PER_ROW,
    DEFAULT_COSMETIC_ANIMATIONS,
    DEFAULT_COSMETIC_PICK,
    NUDGE_KEYS,
    cosmeticLayout,
    cosmeticsBySlot,
    nudgeSpeciesKey,
    nudgedDefinition,
    pickedDefinitions,
    stepPick,
    sweepPage,
    sweepPages,
} from '../../../lib/cosmetics-preview/cosmetics-preview';
import type {
    CosmeticCellReport,
    CosmeticColumn,
    CosmeticGround,
    CosmeticPick,
    CosmeticStageMissing,
    CosmeticSweepMode,
    CosmeticsPreviewStage,
    CosmeticsPreviewStageFactory,
} from '../../../lib/cosmetics-preview/cosmetics-preview';

/**
 * Fetches the Phaser stage (`cosmetics-preview-stage.ts`) as its own chunk. A
 * token so a spec stands a fake stage in and never boots Phaser.
 */
export const COSMETICS_PREVIEW_STAGE_LOADER = new InjectionToken<() => Promise<CosmeticsPreviewStageFactory>>(
    'COSMETICS_PREVIEW_STAGE_LOADER',
    {
        providedIn: 'root',
        factory: () => async () =>
            (await import('../../../lib/cosmetics-preview/cosmetics-preview-stage')).createCosmeticsPreviewStage,
    },
);

/** The species the page opens on: Pikachu, the sprite viewer's own first pick. */
const FIRST_SPECIES = '0025';
/** Species results per page of the search. */
const SPECIES_PAGE = 12;

const FACING_LABELS: Readonly<Record<Direction8, string>> = {
    down: 'Down',
    'down-right': 'Down-right',
    right: 'Right',
    'up-right': 'Up-right',
    up: 'Up',
    'up-left': 'Up-left',
    left: 'Left',
    'down-left': 'Down-left',
};
const FACING_ARROWS: Readonly<Record<Direction8, string>> = {
    down: '↓',
    'down-right': '↘',
    right: '→',
    'up-right': '↗',
    up: '↑',
    'up-left': '↖',
    left: '←',
    'down-left': '↙',
};
const SLOT_LABELS: Readonly<Record<AccessorySlot, string>> = { hat: 'Hat', face: 'Face (glasses)', neck: 'Neck' };

type PageMode = 'facings' | 'sweep';

type PreviewStatus =
    | { kind: 'booting' }
    | { kind: 'loading'; what: string }
    | { kind: 'ready' }
    | { kind: 'noStage'; reason: string };

/** One row of the per-facing readout. */
interface FacingRow {
    readonly facing: Direction8;
    readonly rendered: boolean;
    readonly scale: number;
    readonly pieces: readonly {
        readonly id: string;
        readonly slot: AccessorySlot;
        readonly visible: boolean;
        readonly anchor: SnapPoint | null;
        readonly at: SnapPoint | null;
        readonly nudge: { dx: number; dy: number } | null;
    }[];
}

/**
 * Dev tools → Pokémon → Cosmetics preview (owner, 2026-12-02: "a lot of the
 * limb spots for pokemon dont work for certain cosmetics … a piplup with
 * glasses [facing] down looks fine, but then when looking to the side, its
 * far above its eyes"). Any species, coat and form, any piece in each slot,
 * all eight facings side by side for each chosen animation, at 1x and at a
 * large zoom, on a light and a dark ground. Sweep mode lays one outfit over
 * a page of species, or one species in a page of pieces, for one facing.
 *
 * The drawing is the game's own (`cosmetics-preview-stage.ts`: a
 * `PMDAnimationDriver` body and a `PokemonAccessoryRig`), so what shows here
 * is what a player sees in 2D. Anchors draws the SpriteCollab dot each piece
 * rides and where its pivot lands. The arrows nudge the selected slot's
 * offset for this species and facing; nudges live in this browser
 * (`CosmeticNudgesService`) and Export downloads and copies them.
 *
 * Behind `DebugToolsService.canUseDevTools`, and a lazy chunk
 * (`openCosmeticsPreview`). Keyboard and pad come from `DialogService`;
 * Nudge with arrows, once pressed, owns the arrows and the d-pad
 * (`data-pmd-arrow-owner`) until it is pressed again.
 */
@Component({
    selector: 'app-cosmetics-preview-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Cosmetics preview">
            <div class="head" pmdDialogHeader>
                <h2 class="title">Cosmetics preview</h2>
            </div>

            @if (!allowed) {
                <p class="locked" role="status" data-testid="cosmetics-locked">
                    This is a developer tool. Open it from Dev tools.
                </p>
            } @else {
                <section class="top" aria-label="Preview">
                    <div class="toolbar">
                        <div class="row" role="group" aria-label="Mode">
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-mode-facings"
                                [attr.aria-pressed]="mode() === 'facings'" (click)="mode.set('facings')">Eight facings</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-mode-sweep"
                                [attr.aria-pressed]="mode() === 'sweep'" (click)="mode.set('sweep')">Sweep</button>
                        </div>
                    </div>
                    <div class="toolbar">
                        <div class="row" role="group" aria-label="Slot">
                            @for (slot of slots; track slot) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-testid]="'cosmetics-slot-' + slot"
                                    [attr.aria-pressed]="slot === activeSlot()" (click)="activeSlot.set(slot)">
                                    {{ slotLabel(slot) }}: {{ pieceName(pick()[slot]) }}
                                </button>
                            }
                        </div>
                        <div class="row">
                            <button type="button" libGameBtn class="nudge" data-testid="cosmetics-nudge-arrows"
                                aria-describedby="cosmetics-nudge-hint"
                                [attr.data-pmd-arrow-owner]="nudging() ? '' : null"
                                [attr.aria-pressed]="nudging()"
                                (click)="nudging.set(!nudging())"
                                (keydown)="onNudgeKey($event)">
                                {{ nudging() ? 'Arrows nudge: on' : 'Nudge with arrows' }}
                            </button>
                            @for (k of nudgeButtons; track k.key) {
                                <button type="button" libGameBtn variant="secondary" [attr.aria-label]="k.label"
                                    [attr.data-testid]="'cosmetics-nudge-' + k.key" (click)="nudge(k.key)">
                                    <span aria-hidden="true">{{ k.glyph }}</span>
                                </button>
                            }
                        </div>
                    </div>
                    <p class="note" data-testid="cosmetics-nudge-target">
                        {{ slotLabel(activeSlot()) }} on {{ selected()?.name }}, facing {{ facingLabel(facing()) }}:
                        {{ nudgeText() }}
                        @if (!pick()[activeSlot()]) { (nothing worn in this slot) }
                    </p>
                    <div class="facings" role="group" [style.--stage-w.px]="stageCssWidth()" [attr.aria-label]="mode() === 'facings' ? 'Facing to nudge' : 'Facing to sweep'">
                        @for (f of facings; track f) {
                            <button type="button" libGameBtn variant="secondary" class="facing"
                                [attr.data-testid]="'cosmetics-pick-facing-' + f" [attr.aria-label]="facingLabel(f)"
                                [attr.aria-pressed]="facing() === f" (click)="facing.set(f)">
                                <span aria-hidden="true">{{ arrow(f) }}</span>
                            </button>
                        }
                    </div>
                    <div class="stage-box" #stageBox>
                        <div class="stage" #stageHost data-testid="cosmetics-stage" [style.--stage-w.px]="stageCssWidth()"></div>
                    </div>
                    <p class="note" role="status" data-testid="cosmetics-status">{{ statusText() }}</p>
                    @if (missing().length > 0) {
                        <p class="note flag" role="alert">
                            Could not draw: {{ missingText() }}
                        </p>
                    }
                </section>

                <div class="columns">
                    <section class="column" aria-label="Pokémon">
                        <h3 class="section-title">Pokémon</h3>
                        <div class="species-nav">
                            <button type="button" libGameBtn variant="secondary" aria-label="Previous species"
                                data-testid="cosmetics-prev-species" (click)="stepSpecies(-1)">◀</button>
                            <span class="current" aria-live="polite" data-testid="cosmetics-current-species">
                                @if (selected(); as s) { #{{ dexLabel(s) }} {{ s.name }} }
                            </span>
                            <button type="button" libGameBtn variant="secondary" aria-label="Next species"
                                data-testid="cosmetics-next-species" (click)="stepSpecies(1)">▶</button>
                        </div>
                        <label class="note" for="cosmetics-search">Search by name or dex number</label>
                        <input id="cosmetics-search" type="search" class="search" data-testid="cosmetics-search"
                            aria-describedby="cosmetics-results" [value]="query()"
                            (input)="setQuery($any($event.target).value)" />
                        <p class="note" id="cosmetics-results" aria-live="polite">
                            {{ results().length }} found · page {{ page() + 1 }} of {{ pages() }}
                        </p>
                        <ul class="results">
                            @for (s of pageRows(); track s.id) {
                                <li>
                                    <button type="button" libGameBtn variant="secondary" class="wide"
                                        [attr.data-testid]="'cosmetics-species-' + s.id"
                                        [attr.aria-pressed]="selected()?.id === s.id" (click)="selectSpecies(s)">
                                        #{{ dexLabel(s) }} {{ s.name }}
                                        @if (!s.spriteFolder) { <span class="note">(no sprite)</span> }
                                    </button>
                                </li>
                            } @empty {
                                <li class="note">No species matches.</li>
                            }
                        </ul>
                        @if (pages() > 1) {
                            <div class="row">
                                <button type="button" libGameBtn variant="secondary" [disabled]="page() === 0"
                                    (click)="turnPage(-1)">Previous page</button>
                                <button type="button" libGameBtn variant="secondary" [disabled]="page() >= pages() - 1"
                                    (click)="turnPage(1)">Next page</button>
                            </div>
                        }
                        @if (variants().length > 1) {
                            <h3 class="section-title">Coat and form</h3>
                            <div class="row">
                                @for (v of variants(); track v.id) {
                                    <button type="button" libGameBtn variant="secondary"
                                        [attr.data-testid]="'cosmetics-variant-' + v.id"
                                        [attr.aria-pressed]="variantId() === v.id" (click)="selectVariant(v)">
                                        {{ v.label ?? 'Base' }}
                                    </button>
                                }
                            </div>
                        }
                    </section>
                    <section class="column" aria-label="Wearing and nudges">
                        <h3 class="section-title">{{ slotLabel(activeSlot()) }}: {{ pieceName(pick()[activeSlot()]) }}</h3>
                        <div class="row">
                            <button type="button" libGameBtn variant="secondary" [attr.aria-label]="'Previous ' + slotLabel(activeSlot())"
                                (click)="stepPiece(-1)">◀</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-piece-none"
                                [attr.aria-pressed]="!pick()[activeSlot()]" (click)="wear(activeSlot(), undefined)">None</button>
                            <button type="button" libGameBtn variant="secondary" [attr.aria-label]="'Next ' + slotLabel(activeSlot())"
                                (click)="stepPiece(1)">▶</button>
                        </div>
                        <div class="chips" [attr.aria-label]="slotLabel(activeSlot()) + ' pieces'" role="group">
                            @for (def of piecesInSlot(); track def.id) {
                                <button type="button" libGameBtn variant="secondary" class="chip"
                                    [attr.data-testid]="'cosmetics-piece-' + def.id"
                                    [attr.aria-pressed]="pick()[def.slot] === def.id" (click)="wear(def.slot, def.id)">
                                    {{ pieceName(def.id) }}
                                </button>
                            }
                        </div>
                        <h3 class="section-title">Nudges</h3>
                        <p class="note" id="cosmetics-nudge-hint">
                            Press it, then the arrow keys or the d-pad move the piece one art pixel; press it again to walk the page.
                            Nudges are kept in this browser for each species, slot and facing.
                        </p>
                        <div class="row">
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-nudge-reset"
                                [disabled]="!currentNudge()" (click)="resetNudge()">Reset this facing</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-export"
                                (click)="exportNudges()">Export ({{ nudges.count() }})</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-clear"
                                [disabled]="nudges.count() === 0" (click)="clearNudges()">Clear all nudges</button>
                        </div>
                        @if (exportStatus()) {
                            <p class="note" role="status" data-testid="cosmetics-export-status">{{ exportStatus() }}</p>
                        }
                    </section>
                    <section class="column" aria-label="What to show">
                        <h3 class="section-title">Animations</h3>
                        <div class="row" role="group" aria-label="Animations">
                            @for (a of allAnimations; track a) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-testid]="'cosmetics-anim-' + a"
                                    [attr.aria-pressed]="animations().includes(a)" (click)="toggleAnimation(a)">{{ a }}</button>
                            }
                        </div>
                        @if (mode() === 'sweep') {
                            <p class="note">A sweep shows the first one on: {{ animations()[0] }}.</p>
                        }

                        <h3 class="section-title">View</h3>
                        <div class="row">
                            @for (g of allGrounds; track g) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-testid]="'cosmetics-ground-' + g"
                                    [attr.aria-pressed]="grounds().includes(g)" (click)="toggleGround(g)">
                                    {{ g === 'light' ? 'Light ground' : 'Dark ground' }}
                                </button>
                            }
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-anchors"
                                [attr.aria-pressed]="anchors()" (click)="setAnchors(!anchors())">Anchors</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-play"
                                [attr.aria-pressed]="playing()" (click)="setPlaying(!playing())">
                                {{ playing() ? 'Pause' : 'Play' }}
                            </button>
                        </div>
                        @if (anchors()) {
                            <ul class="legend">
                                <li><span class="swatch dot" aria-hidden="true"></span>The SpriteCollab dot the piece rides (head or body)</li>
                                <li><span class="swatch pivot" aria-hidden="true"></span>Where the piece's pivot lands: the dot plus its offset</li>
                            </ul>
                        }

                        @if (mode() === 'sweep') {
                            <h3 class="section-title">Sweep</h3>
                            <div class="row" role="group" aria-label="Sweep">
                                <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-sweep-species"
                                    [attr.aria-pressed]="sweepMode() === 'species'" (click)="setSweepMode('species')">
                                    This outfit on every species
                                </button>
                                <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-sweep-pieces"
                                    [attr.aria-pressed]="sweepMode() === 'pieces'" (click)="setSweepMode('pieces')">
                                    This species in every piece
                                </button>
                            </div>
                            <p class="note">
                                {{ sweepMode() === 'species' ? 'The species the search finds, with a sprite.' : 'Every piece of the slot picked below.' }}
                                Facing: {{ facingLabel(facing()) }}.
                            </p>
                            <div class="row">
                                <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-sweep-prev"
                                    (click)="turnSweep(-1)">Previous</button>
                                <span class="note" aria-live="polite" data-testid="cosmetics-sweep-page">
                                    Page {{ sweep().page + 1 }} of {{ sweepPageCount() }}
                                </span>
                                <button type="button" libGameBtn variant="secondary" data-testid="cosmetics-sweep-next"
                                    (click)="turnSweep(1)">Next</button>
                            </div>
                        }
                    </section>
                </div>

                @if (mode() === 'facings') {
                    <h3 class="section-title">Each facing ({{ animations()[0] }}, zoomed)</h3>
                    <table class="readout" data-testid="cosmetics-readout">
                        <thead>
                            <tr><th scope="col">Facing</th><th scope="col">Piece</th><th scope="col">Dot</th><th scope="col">Pivot at</th><th scope="col">Nudge</th></tr>
                        </thead>
                        <tbody>
                            @for (row of facingRows(); track row.facing) {
                                <tr [attr.data-testid]="'cosmetics-facing-' + row.facing"
                                    [attr.data-rendered]="row.rendered"
                                    [attr.data-visible-pieces]="visibleCount(row)">
                                    <th scope="row">{{ facingLabel(row.facing) }} ({{ row.rendered ? '×' + row.scale : 'loading' }})</th>
                                    @if (row.pieces.length === 0) {
                                        <td colspan="4">nothing worn</td>
                                    } @else {
                                        <td>
                                            @for (p of row.pieces; track p.id) {
                                                <div>{{ pieceName(p.id) }}{{ p.visible ? '' : ' (hidden)' }}</div>
                                            }
                                        </td>
                                        <td>@for (p of row.pieces; track p.id) { <div>{{ pointText(p.anchor) }}</div> }</td>
                                        <td>@for (p of row.pieces; track p.id) { <div>{{ pointText(p.at) }}</div> }</td>
                                        <td>@for (p of row.pieces; track p.id) { <div>{{ p.nudge ? p.nudge.dx + ', ' + p.nudge.dy : '·' }}</div> }</td>
                                    }
                                </tr>
                            }
                        </tbody>
                    </table>
                }

                <h3 class="section-title">How placement works</h3>
                <ul class="notes">
                    <li>Each piece rides one SpriteCollab Offsets dot of the body: black (head) for hats and glasses, green (body) for neck pieces. The dot is per species, per facing and per frame, read from the sheet's Offsets data.</li>
                    <li>On top of the dot, each piece adds its own offset, per facing (accessories.config.ts). It is the same for every species: there is no per-species table yet, and that is what the nudges are for.</li>
                    <li>3D camp: the billboards draw the body only. No cosmetic is drawn in 3D today, so there is nothing to preview there yet.</li>
                </ul>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
                width: min(1240px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
            }
            .head { display: flex; align-items: center; gap: 8px; }
            .locked, .note, .legend, .notes, .readout { font-size: 0.8125rem; line-height: 1.35; margin: 0; }
            .top { display: flex; flex-direction: column; gap: 6px; }
            .toolbar { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
            .columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; margin-top: 6px; }
            @media (max-aspect-ratio: 1/1) {
                .columns { grid-template-columns: 1fr; }
            }
            .column { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
            .row, .chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
            .chip { font-size: 0.75rem; line-height: 1.2; }
            .section-title { font-size: 0.9375rem; line-height: 1.3; margin: 8px 0 2px; color: var(--pmd-gold); }
            .species-nav { display: flex; align-items: center; gap: 6px; }
            .species-nav .current { flex: 1; text-align: center; font-size: 0.875rem; line-height: 1.3; }
            .search { font: inherit; font-size: 0.875rem; line-height: 1.3; padding: 6px 8px; width: 100%; box-sizing: border-box; }
            .results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
            .wide { width: 100%; text-align: left; font-size: 0.8125rem; line-height: 1.25; }
            /* One button per canvas column: in Eight facings the eight canvas columns are equal and the row is the canvas's width. */
            .facings { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 2px; width: var(--stage-w, 768px); max-width: 100%; }
            .facing { min-height: 32px; padding: 4px; font-size: 1rem; line-height: 1; }
            /* The canvas at a whole multiple of its own pixels, never smaller:
               a nearest-neighbor shrink drops whole pixel columns, which is the
               one thing a placement check cannot have. A pane narrower than the
               canvas scrolls it sideways instead. */
            .stage-box { max-width: 100%; overflow-x: auto; }
            .stage { width: max-content; background: #11151f; border: 2px solid #4a5a7a; border-radius: 4px; line-height: 0; }
            .stage ::ng-deep canvas { width: var(--stage-w) !important; height: auto !important; image-rendering: pixelated; display: block; }
            .flag { color: var(--pmd-warn); }
            .legend, .notes { padding-left: 18px; }
            .legend { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 2px; }
            .swatch { display: inline-block; width: 10px; height: 10px; margin-right: 4px; border: 1px solid #fff; vertical-align: middle; }
            .swatch.dot { background: #ff3dcb; }
            .swatch.pivot { background: #22e0ff; }
            .readout { border-collapse: collapse; width: 100%; }
            .readout th, .readout td { text-align: left; padding: 2px 6px; border-bottom: 1px solid rgba(255, 255, 255, 0.15); vertical-align: top; }
            .readout thead th { color: var(--pmd-gold); }
        `,
    ],
})
export class CosmeticsPreviewDialogComponent {
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);
    private readonly loadStage = inject(COSMETICS_PREVIEW_STAGE_LOADER);
    private readonly translations = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly nudges = inject(CosmeticNudgesService);

    /** The gate, read once: a closed one renders the notice and boots nothing. */
    protected readonly allowed = this.tools.canUseDevTools();

    protected readonly facings = COSMETIC_FACINGS;
    protected readonly slots = ACCESSORY_SLOTS;
    protected readonly allAnimations = COSMETIC_ANIMATIONS;
    protected readonly allGrounds = COSMETIC_GROUNDS;
    protected readonly nudgeButtons = [
        { key: 'ArrowLeft', glyph: '←', label: 'Nudge left' },
        { key: 'ArrowUp', glyph: '↑', label: 'Nudge up' },
        { key: 'ArrowDown', glyph: '↓', label: 'Nudge down' },
        { key: 'ArrowRight', glyph: '→', label: 'Nudge right' },
    ] as const;
    private readonly bySlot = cosmeticsBySlot();

    protected readonly mode = signal<PageMode>('facings');

    private readonly species = spriteViewerSpecies(allPokemonList);
    protected readonly query = signal('');
    protected readonly page = signal(0);
    protected readonly results = computed(() => filterSpecies(this.species, this.query()));
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.results().length / SPECIES_PAGE)));
    protected readonly pageRows = computed(() => {
        const start = this.page() * SPECIES_PAGE;
        return this.results().slice(start, start + SPECIES_PAGE);
    });

    protected readonly selected = signal<SpriteViewerSpecies | null>(null);
    protected readonly manifest = signal<PokemonManifest | null>(null);
    protected readonly variantId = signal<string | null>(null);
    protected readonly variants = computed<SpriteViewerVariant[]>(() => {
        const manifest = this.manifest();
        return manifest ? spriteViewerVariants(manifest) : [];
    });
    private readonly variant = computed(() => this.variants().find(v => v.id === this.variantId()) ?? null);
    /** Whose nudges the arrows write: the species, and its form when it draws a body of its own. */
    protected readonly speciesKey = computed(() => {
        const species = this.selected();
        return species ? nudgeSpeciesKey(species.id, this.variant()) : null;
    });

    protected readonly pick = signal<CosmeticPick>(DEFAULT_COSMETIC_PICK);
    protected readonly activeSlot = signal<AccessorySlot>('hat');
    protected readonly piecesInSlot = computed(() => this.bySlot[this.activeSlot()]);
    protected readonly animations = signal<readonly string[]>([...DEFAULT_COSMETIC_ANIMATIONS]);
    protected readonly grounds = signal<readonly CosmeticGround[]>([...COSMETIC_GROUNDS]);
    protected readonly anchors = signal(false);
    protected readonly playing = signal(true);
    protected readonly facing = signal<Direction8>('right');
    protected readonly nudging = signal(false);
    protected readonly exportStatus = signal<string | null>(null);

    protected readonly sweepMode = signal<CosmeticSweepMode>('species');
    private readonly sweepIndex = signal(0);
    /** What a sweep lays out: species with a sprite (the search's), or the active slot's pieces. */
    private readonly sweepEntries = computed<readonly (SpriteViewerSpecies | AccessoryDefinition)[]>(() =>
        this.sweepMode() === 'species' ? this.results().filter(s => s.spriteFolder) : this.bySlot[this.activeSlot()],
    );
    protected readonly sweep = computed(() => sweepPage(this.sweepEntries(), this.sweepIndex()));
    protected readonly sweepPageCount = computed(() => sweepPages(this.sweepEntries().length));

    protected readonly status = signal<PreviewStatus>({ kind: 'booting' });
    protected readonly missing = signal<readonly CosmeticStageMissing[]>([]);
    private readonly reports = signal<readonly CosmeticCellReport[]>([]);

    /** The species' worn pieces with ITS nudges folded in, for one facing's column. */
    private outfitFor(speciesKey: string, pieces: readonly AccessoryDefinition[]): AccessoryDefinition[] {
        return pieces.map(def => nudgedDefinition(def, this.nudges.nudges()[speciesKey]?.[def.slot]));
    }

    /** The canvas's columns, for the mode. */
    protected readonly columns = computed<readonly CosmeticColumn[]>(() => {
        const species = this.selected();
        const worn = pickedDefinitions(this.pick());
        if (this.mode() === 'facings') {
            const key = this.speciesKey();
            if (!species || !key || !this.manifest()) return [];
            const outfit = this.outfitFor(key, worn);
            return COSMETIC_FACINGS.map(direction => ({
                key: direction,
                species: species.id,
                variantId: this.variantId(),
                direction,
                cosmetics: outfit,
                label: FACING_LABELS[direction].toLowerCase(),
                selected: direction === this.facing(),
            }));
        }
        const direction = this.facing();
        return this.sweep().rows.map(entry => {
            if ('slot' in entry) {
                const key = this.speciesKey() ?? '';
                return {
                    key: `piece:${entry.id}`,
                    species: species?.id ?? FIRST_SPECIES,
                    variantId: this.variantId(),
                    direction,
                    cosmetics: this.outfitFor(key, [entry]),
                    label: entry.id,
                    selected: false,
                };
            }
            return {
                key: `species:${entry.id}`,
                species: entry.id,
                variantId: null,
                direction,
                cosmetics: this.outfitFor(entry.id, worn),
                label: entry.name,
                selected: false,
            };
        });
    });

    protected readonly layout = computed(() =>
        cosmeticLayout(this.columns(), {
            animations: this.mode() === 'facings' ? this.animations() : this.animations().slice(0, 1),
            grounds: this.grounds(),
            perRow: this.mode() === 'facings' ? COSMETIC_FACINGS.length : COSMETIC_SWEEP_PER_ROW,
        }),
    );

    /** The readout: each facing's first-animation zoomed cell, on the first ground shown. */
    protected readonly facingRows = computed<readonly FacingRow[]>(() => {
        const animation = this.animations()[0];
        const reports = this.reports();
        const key = this.speciesKey();
        return COSMETIC_FACINGS.map(facing => {
            const report = reports.find(r => r.column === facing && r.animation === animation && r.zoom === 'fit');
            return {
                facing,
                rendered: !!report?.rendered,
                scale: report?.scale ?? 1,
                pieces: (report?.pieces ?? []).map(p => {
                    const nudge = key ? this.nudges.nudges()[key]?.[p.slot]?.[facing] : undefined;
                    return { ...p, nudge: nudge ? { dx: nudge.dx, dy: nudge.dy } : null };
                }),
            };
        });
    });

    protected readonly currentNudge = computed(() => {
        const key = this.speciesKey();
        return key ? this.nudges.nudges()[key]?.[this.activeSlot()]?.[this.facing()] ?? null : null;
    });

    private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');
    private readonly stageBox = viewChild<ElementRef<HTMLElement>>('stageBox');
    /** The room the stage has, in CSS px, kept by a ResizeObserver. */
    private readonly boxWidth = signal(0);
    /**
     * The canvas's CSS width: its own width times the largest whole number
     * that fits the room, and never less than once (the box scrolls then).
     */
    protected readonly stageCssWidth = computed(() => {
        const width = this.layout().width;
        return width * Math.max(1, Math.floor(this.boxWidth() / width));
    });
    private readonly stage = signal<CosmeticsPreviewStage | null>(null);
    private destroyed = false;
    private pickToken = 0;
    private renderToken = 0;

    constructor() {
        this.destroyRef.onDestroy(() => {
            this.destroyed = true;
            this.stage()?.destroy();
        });
        if (!this.allowed) return;
        // Whatever changes the canvas (species, coat, outfit, a nudge, the
        // mode, a sweep page) redraws it. The stage drops a render a newer
        // one overtook.
        effect(() => {
            const stage = this.stage();
            const layout = this.layout();
            if (!stage) return;
            untracked(() => void this.draw(stage, layout));
        });
        afterNextRender(() => {
            this.watchRoom();
            void this.boot();
        });
    }

    private watchRoom(): void {
        const box = this.stageBox()?.nativeElement;
        if (!box) return;
        this.boxWidth.set(box.clientWidth);
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => this.boxWidth.set(box.clientWidth));
        observer.observe(box);
        this.destroyRef.onDestroy(() => observer.disconnect());
    }

    protected statusText(): string {
        const status = this.status();
        switch (status.kind) {
            case 'booting': return 'Starting the preview…';
            case 'loading': return `Loading ${status.what}…`;
            case 'noStage': return `The preview could not start: ${status.reason}`;
            case 'ready': {
                const s = this.selected();
                if (this.mode() === 'sweep') {
                    return `Sweep: ${this.sweep().rows.length} on this page, facing ${FACING_LABELS[this.facing()].toLowerCase()}.`;
                }
                return s ? `#${this.dexLabel(s)} ${s.name}: ${this.animations().join(', ')}, eight facings.` : '';
            }
        }
    }

    protected missingText(): string {
        return this.missing().map(m => `#${m.species} (${m.reason})`).join(', ');
    }

    protected dexLabel(species: SpriteViewerSpecies): string {
        return String(species.dex).padStart(4, '0');
    }

    protected facingLabel(facing: Direction8): string {
        return FACING_LABELS[facing];
    }

    protected arrow(facing: Direction8): string {
        return FACING_ARROWS[facing];
    }

    protected slotLabel(slot: AccessorySlot): string {
        return SLOT_LABELS[slot];
    }

    /** A piece's wardrobe name, or its id when the pack has none; "none" for an empty slot. */
    protected pieceName(id: string | undefined): string {
        if (!id) return 'none';
        const key = wardrobeKey(id);
        const name = this.translations.instant(key) as string;
        return name && name !== key ? name : id;
    }

    protected pointText(point: SnapPoint | null): string {
        return point ? `${round(point.x)}, ${round(point.y)}` : 'none';
    }

    protected visibleCount(row: FacingRow): number {
        return row.pieces.filter(p => p.visible).length;
    }

    protected nudgeText(): string {
        const nudge = this.currentNudge();
        return nudge ? `moved ${nudge.dx}, ${nudge.dy} art px` : 'not nudged';
    }

    protected setQuery(query: string): void {
        this.query.set(query);
        this.page.set(0);
        this.sweepIndex.set(0);
    }

    protected turnPage(delta: number): void {
        this.page.set(Math.min(this.pages() - 1, Math.max(0, this.page() + delta)));
    }

    protected stepSpecies(delta: number): void {
        const list = this.species.filter(s => s.spriteFolder);
        const at = list.findIndex(s => s.id === this.selected()?.id);
        const next = list[(Math.max(0, at) + delta + list.length) % list.length];
        if (next) void this.selectSpecies(next);
    }

    protected async selectSpecies(species: SpriteViewerSpecies): Promise<void> {
        const stage = this.stage();
        if (!stage) return;
        const token = ++this.pickToken;
        this.selected.set(species);
        this.manifest.set(null);
        this.variantId.set(null);
        this.missing.set([]);
        this.status.set({ kind: 'loading', what: species.name });
        const manifest = await stage.manifest(species.id);
        if (token !== this.pickToken || this.destroyed) return;
        if (!manifest) {
            this.missing.set([{ species: species.id, reason: 'no manifest' }]);
            this.status.set({ kind: 'ready' });
            return;
        }
        this.manifest.set(manifest);
        this.variantId.set(spriteViewerVariants(manifest)[0]?.id ?? null);
    }

    protected selectVariant(variant: SpriteViewerVariant): void {
        this.variantId.set(variant.id);
    }

    protected toggleAnimation(name: string): void {
        const now = this.animations();
        if (now.includes(name)) {
            if (now.length > 1) this.animations.set(now.filter(a => a !== name));
            return;
        }
        this.animations.set(COSMETIC_ANIMATIONS.filter(a => a === name || now.includes(a)));
    }

    protected toggleGround(ground: CosmeticGround): void {
        const now = this.grounds();
        if (now.includes(ground)) {
            if (now.length > 1) this.grounds.set(now.filter(g => g !== ground));
            return;
        }
        this.grounds.set(COSMETIC_GROUNDS.filter(g => g === ground || now.includes(g)));
    }

    protected setAnchors(on: boolean): void {
        this.anchors.set(on);
        this.stage()?.setAnchors(on);
    }

    protected setPlaying(on: boolean): void {
        this.playing.set(on);
        this.stage()?.setPlaying(on);
    }

    protected setSweepMode(mode: CosmeticSweepMode): void {
        this.sweepMode.set(mode);
        this.sweepIndex.set(0);
    }

    protected turnSweep(delta: 1 | -1): void {
        this.sweepIndex.set(this.sweep().page + delta);
    }

    protected wear(slot: AccessorySlot, id: string | undefined): void {
        const next: Partial<Record<AccessorySlot, string>> = { ...this.pick() };
        if (id) next[slot] = id;
        else delete next[slot];
        this.pick.set(next);
    }

    protected stepPiece(step: 1 | -1): void {
        const slot = this.activeSlot();
        this.wear(slot, stepPick(slot, this.pick()[slot], step));
    }

    /** One art pixel for the active slot, this species and the selected facing. */
    protected nudge(key: string): void {
        const delta = NUDGE_KEYS[key];
        const species = this.speciesKey();
        if (!delta || !species) return;
        const slot = this.activeSlot();
        this.nudges.nudge(species, slot, this.facing(), delta, this.pick()[slot]);
        this.exportStatus.set(null);
    }

    /** While armed, the arrows (and the d-pad, forwarded by `DialogService`) nudge. */
    protected onNudgeKey(event: KeyboardEvent): void {
        if (!this.nudging() || !NUDGE_KEYS[event.key]) return;
        event.preventDefault();
        event.stopPropagation();
        this.nudge(event.key);
    }

    protected resetNudge(): void {
        const species = this.speciesKey();
        if (species) this.nudges.reset(species, this.activeSlot(), this.facing());
    }

    protected clearNudges(): void {
        this.nudges.clearAll();
        this.exportStatus.set('Every nudge cleared.');
    }

    /** Every nudge as data: downloaded, and copied for the operator (the Music page's Export). */
    protected async exportNudges(): Promise<void> {
        const names = new Map(this.species.map(s => [s.id, s.name]));
        const data = this.nudges.exportData(id => names.get(id) ?? null);
        const json = JSON.stringify(data, null, 2);
        try {
            const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'pmd-cosmetic-nudges.json';
            link.click();
            URL.revokeObjectURL(url);
        } catch {
            /* no download in this browser: the clipboard still has it */
        }
        const copied = await copyText(json, document);
        this.exportStatus.set(
            `Exported ${data.rows.length} nudge${data.rows.length === 1 ? '' : 's'} ` +
                (copied ? '(downloaded and copied).' : '(downloaded; the clipboard refused).'),
        );
    }

    private async draw(stage: CosmeticsPreviewStage, layout: ReturnType<typeof cosmeticLayout>): Promise<void> {
        if (layout.cells.length === 0) return;
        const token = ++this.renderToken;
        this.status.set({ kind: 'loading', what: this.mode() === 'sweep' ? 'the sweep page' : 'the sprites' });
        const missing = await stage.render(layout);
        if (token !== this.renderToken || this.destroyed) return;
        this.missing.set(missing);
        this.status.set({ kind: 'ready' });
    }

    private async boot(): Promise<void> {
        const host = this.stageHost()?.nativeElement;
        if (!host || this.destroyed) return;
        let stage: CosmeticsPreviewStage;
        try {
            const factory = await this.loadStage();
            if (this.destroyed) return;
            stage = await factory({
                parent: host,
                resolveUrl: rel => this.assets.getAssetUrl(rel),
                onReport: cells => this.reports.set(cells),
            });
        } catch (error) {
            this.status.set({ kind: 'noStage', reason: String((error as Error)?.message ?? error) });
            return;
        }
        if (this.destroyed) {
            stage.destroy();
            return;
        }
        stage.setAnchors(this.anchors());
        stage.setPlaying(this.playing());
        this.stage.set(stage);
        const first = this.species.find(s => s.id === FIRST_SPECIES) ?? this.species[0];
        if (first) await this.selectSpecies(first);
    }
}

function round(n: number): string {
    return String(Math.round(n * 10) / 10);
}
