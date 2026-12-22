import { ChangeDetectionStrategy, Component, DestroyRef, InjectionToken, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../../core/services/asset.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../../shared/enums/scenes';
import { AppEvents, EventBus } from '../../../../../shared/events';
import type { Direction8 } from '../../../../../shared/types/grid';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitVariant } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { browserSpotPortraitRaster, paintSpotPortraitUrl, spotPortraitCoat } from '../../../../../shared/lib/portraits/spot-portrait';
import type { SpotPortraitRaster } from '../../../../../shared/lib/portraits/spot-portrait';
import { DungeonLoaderService } from '../../../../dungeon/lib/dungeon-renderer/dungeon-loader.service';
import { DEV_DUNGEON_TILESETS } from '../../../lib/sprite-viewer/dev-tilesets';

/**
 * How many particles a filter lists at once (the particle manifest runs to
 * hundreds). The dungeon tilesets are not capped: all of
 * `DEV_DUNGEON_TILESETS` is listed in a scroll area of its own (owner
 * 2026-12-14: with the first 12 only, a tileset had to be searched for).
 */
const PARTICLE_LIST_LIMIT = 12;

/** The canvas half of a painted portrait; a spec, whose jsdom has no canvas, provides its own. */
export const SPRITE_VIEWER_PORTRAIT_RASTER = new InjectionToken<SpotPortraitRaster>('SPRITE_VIEWER_PORTRAIT_RASTER', {
    providedIn: 'root',
    factory: () => browserSpotPortraitRaster,
});

/**
 * The species' portraits (emotions) for the variant on the stage: what the
 * old `?debug` Pokémon picker showed beside its sprite, kept when the two
 * became one tool (owner 2026-11-14). Read through `PortraitLoaderService`,
 * which falls back to the base variant's portraits, and says which it used.
 *
 * With a spot seed (Spinda) every face is painted from it, by the painter the
 * game's own portraits use. Those URLs are this component's: they are revoked
 * when the next seed's faces are in, and when it closes.
 */
@Component({
    selector: 'app-sprite-viewer-portraits',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TranslatePipe],
    template: `
        <h3 class="section-title">{{ 'spriteViewer.portraits.title' | translate: { count: traits().length } }}</h3>
        @if (loading()) {
            <p class="note" role="status">{{ 'spriteViewer.portraits.loading' | translate }}</p>
        } @else if (traits().length === 0) {
            <p class="note">{{ 'spriteViewer.portraits.none' | translate }}</p>
        } @else {
            <ul class="portraits" data-testid="sprite-viewer-portraits">
                @for (trait of traits(); track trait) {
                    <li>
                        <img [src]="url(trait)" [alt]="trait" width="40" height="40" loading="lazy" />
                        <span>{{ trait }}</span>
                    </li>
                }
            </ul>
            @if (fromVariant(); as v) {
                <p class="note">{{ 'spriteViewer.portraits.from' | translate: { variant: v } }}</p>
            }
        }
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: 4px; }
            .section-title { font-size: 0.9375rem; line-height: 1.3; margin: 8px 0 2px; color: var(--pmd-gold); }
            .note { font-size: 0.8125rem; line-height: 1.35; margin: 0; }
            .portraits { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 4px; }
            .portraits li { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 0.75rem; line-height: 1.2; text-align: center; word-break: break-word; }
            .portraits img { image-rendering: pixelated; background: #2b3550; }
        `,
    ],
})
export class SpriteViewerPortraitsComponent {
    private readonly portraits = inject(PortraitLoaderService);

    readonly speciesId = input.required<string>();
    readonly variantId = input<string | null>(null);
    /** The spot seed the faces are painted from, null for the stock spots. */
    readonly spots = input<number | null>(null);
    private readonly raster = inject(SPRITE_VIEWER_PORTRAIT_RASTER);
    /** The painted face of each trait, as an object URL. */
    private readonly painted = signal<ReadonlyMap<string, string>>(new Map());
    private paint = 0;

    protected readonly loading = signal(false);
    private readonly variant = signal<PortraitVariant | null>(null);
    private readonly resolvedVariant = signal<string | null>(null);
    protected readonly traits = computed(() => this.variant()?.traits ?? []);
    /** The portrait variant used, when it is not the coat on the stage (a fallback). */
    protected readonly fromVariant = computed(() => {
        const used = this.resolvedVariant();
        return used && used !== (this.variantId() ?? '0000') ? used : null;
    });
    private pick = 0;

    constructor() {
        effect(() => {
            const id = this.speciesId();
            const variantId = this.variantId() ?? undefined;
            untracked(() => void this.load(id, variantId));
        });
        effect(() => {
            const variant = this.variant();
            const seed = this.spots();
            untracked(() => void this.paintFaces(variant, seed));
        });
        inject(DestroyRef).onDestroy(() => {
            this.paint++;
            this.showPainted(new Map());
        });
    }

    protected url(trait: string): string {
        const painted = this.painted().get(trait);
        if (painted) return painted;
        const variant = this.variant();
        return variant ? this.portraits.buildImageUrl(this.speciesId(), variant, trait) : '';
    }

    /** Paint every face of `variant` from `seed`; the last faces stay up until these are in. */
    private async paintFaces(variant: PortraitVariant | null, seed: number | null): Promise<void> {
        const paint = ++this.paint;
        const faces = new Map<string, string>();
        if (variant && seed !== null) {
            const form = variant.path.split(/[/_]/)[0];
            const coat = spotPortraitCoat(variant.path, form && form !== '0000' ? form : null);
            await Promise.all(variant.traits.map(async emotion => {
                const stockUrl = this.portraits.buildImageUrl(this.speciesId(), variant, emotion);
                // A face that cannot be painted shows the stock one, as in the game.
                const url = await paintSpotPortraitUrl(seed, { stockUrl, emotion, coat }, this.raster).catch(() => null);
                if (url) faces.set(emotion, url);
            }));
        }
        if (paint === this.paint) this.showPainted(faces);
        else revokeAll(faces);
    }

    /** Show `faces` and free the ones they replace. */
    private showPainted(faces: ReadonlyMap<string, string>): void {
        const old = this.painted();
        this.painted.set(faces);
        revokeAll(old);
    }

    private async load(id: string, variantId: string | undefined): Promise<void> {
        const pick = ++this.pick;
        this.loading.set(true);
        try {
            const { variantId: used, variant } = await this.portraits.getTraitsForVariant(id, variantId);
            if (pick !== this.pick) return;
            this.variant.set(variant);
            this.resolvedVariant.set(used);
        } catch {
            if (pick !== this.pick) return;
            this.variant.set(null);
            this.resolvedVariant.set(null);
        } finally {
            if (pick === this.pick) this.loading.set(false);
        }
    }
}

function revokeAll(faces: ReadonlyMap<string, string>): void {
    for (const url of faces.values()) URL.revokeObjectURL(url);
}

/**
 * What the viewer can do to the LIVE dungeon floor (owner 2026-11-14: one
 * sprite tool, so what the old `?debug` Pokémon picker did here moved in):
 * play the animation on the leader, play any particle on the leader, and put
 * the floor on another dungeon tileset. Off a floor it says so and lists
 * nothing. The leader swap itself is the viewer's "Use as leader".
 */
@Component({
    selector: 'app-sprite-viewer-live',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, TranslatePipe],
    template: `
        <h3 class="section-title">{{ 'spriteViewer.live.title' | translate }}</h3>
        @if (!inDungeon()) {
            <p class="note">{{ 'spriteViewer.live.notInDungeon' | translate }}</p>
        } @else {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                data-testid="sprite-viewer-live-play"
                [disabled]="!animation()"
                (click)="playOnLeader()">
                {{ 'spriteViewer.live.play' | translate: { animation: animation() ?? '' } }}
            </button>

            <label class="field-label" for="sprite-viewer-particle-search">{{ 'spriteViewer.live.particles' | translate: { count: particles().length } }}</label>
            <input
                id="sprite-viewer-particle-search"
                type="search"
                class="search"
                [value]="particleQuery()"
                (input)="particleQuery.set($any($event.target).value)" />
            <ul class="rows" data-testid="sprite-viewer-particles">
                @for (key of shownParticles(); track key) {
                    <li>
                        <span class="name">{{ key }}</span>
                        <button type="button" libGameBtn variant="secondary" (click)="particle(key, 'once')">{{ 'spriteViewer.live.once' | translate }}</button>
                        <button type="button" libGameBtn variant="secondary" (click)="particle(key, 'for')">{{ 'spriteViewer.live.timed' | translate }}</button>
                        <button type="button" libGameBtn variant="secondary" (click)="particle(key, 'to')">{{ 'spriteViewer.live.toward' | translate }}</button>
                    </li>
                } @empty {
                    <li class="note">{{ 'spriteViewer.live.noParticles' | translate }}</li>
                }
            </ul>

            <label id="sprite-viewer-tileset-label" class="field-label" for="sprite-viewer-tileset-search">{{ 'spriteViewer.live.tileset' | translate }}</label>
            <input
                id="sprite-viewer-tileset-search"
                type="search"
                class="search"
                [value]="tilesetQuery()"
                (input)="tilesetQuery.set($any($event.target).value)" />
            <div class="chips tileset-chips" role="group" aria-labelledby="sprite-viewer-tileset-label" data-testid="sprite-viewer-tilesets">
                @for (name of shownTilesets(); track name) {
                    <button type="button" libGameBtn variant="secondary" (click)="applyTileset(name)">{{ name }}</button>
                }
            </div>
            <p class="note" role="status">{{ tilesetStatus() }}</p>
        }
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: 4px; }
            .section-title { font-size: 0.9375rem; line-height: 1.3; margin: 8px 0 2px; color: var(--pmd-gold); }
            .note, .field-label { font-size: 0.8125rem; line-height: 1.35; margin: 0; }
            .field-label { margin-top: 6px; }
            .search { font: inherit; font-size: 0.875rem; line-height: 1.3; padding: 6px 8px; width: 100%; box-sizing: border-box; }
            .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
            .rows li { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
            .rows .name { flex: 1 1 8em; font-size: 0.8125rem; line-height: 1.3; word-break: break-all; }
            .chips { display: flex; flex-wrap: wrap; gap: 4px; }
            /* Every tileset is listed, so the chips scroll in a box of their
               own. Each chip is a button, so Tab and the pad reach every one
               and the browser scrolls the focused chip into view; the inset
               keeps the game focus ring inside the clipped box. */
            .tileset-chips { max-height: 14rem; overflow-y: auto; align-content: flex-start; padding: 3px; }
        `,
    ],
})
export class SpriteViewerLiveComponent {
    private readonly scenes = inject(SceneService);
    private readonly assets = inject(AssetService);
    private readonly tilesets = inject(DungeonLoaderService);
    private readonly translations = inject(TranslationService);

    readonly animation = input<string | null>(null);
    readonly direction = input<Direction8>('down');

    protected readonly inDungeon = computed(() => this.scenes.currentScene()?.scene.key === Scenes.Dungeon);
    protected readonly particles = signal<readonly string[]>([]);
    protected readonly particleQuery = signal('');
    protected readonly shownParticles = computed(() => {
        const q = this.particleQuery().trim().toLowerCase();
        return this.particles().filter(key => !q || key.toLowerCase().includes(q)).slice(0, PARTICLE_LIST_LIMIT);
    });
    protected readonly tilesetQuery = signal('');
    protected readonly shownTilesets = computed(() => {
        const q = this.tilesetQuery().trim().toLowerCase();
        return DEV_DUNGEON_TILESETS.filter(name => !q || name.toLowerCase().includes(q));
    });
    /** What the last tileset pick did, as an i18n key and its name. */
    private readonly tileset = signal<{ key: string; name: string } | null>(null);
    protected readonly tilesetStatus = computed(() => {
        const state = this.tileset();
        if (!state) return '';
        return this.tr(state.key, { name: state.name });
    });
    private particlesAsked = false;

    constructor() {
        effect(() => {
            if (!this.inDungeon() || this.particlesAsked) return;
            this.particlesAsked = true;
            untracked(() => void this.loadParticles());
        });
    }

    private readonly tr = (key: string, params?: Record<string, unknown>): string =>
        this.translations.instant(key, params) as string;

    /** The animation on the stage, played by the live leader (the old picker's preview). */
    protected playOnLeader(): void {
        const animationName = this.animation();
        if (!animationName || !this.inDungeon()) return;
        EventBus.emit(AppEvents.PLAY_ANIMATION, { animationName, direction: this.direction() });
    }

    /** A particle on the leader: once, for two seconds, or three tiles toward the facing. */
    protected particle(key: string, mode: 'once' | 'for' | 'to'): void {
        if (!this.inDungeon()) return;
        const direction = this.direction();
        if (mode === 'once') EventBus.emit(AppEvents.PLAY_PARTICLE, { key, mode, direction });
        else if (mode === 'for') EventBus.emit(AppEvents.PLAY_PARTICLE, { key, mode, durationMs: 2000, direction });
        else EventBus.emit(AppEvents.PLAY_PARTICLE, { key, mode, distanceTiles: 3, direction });
    }

    /** Put the floor on another tileset, once the CDN says it is there. */
    protected async applyTileset(name: string): Promise<void> {
        this.tileset.set({ key: 'spriteViewer.live.tilesetChecking', name });
        const ok = await this.tilesets.exists(name);
        if (!ok) {
            this.tileset.set({ key: 'spriteViewer.live.tilesetMissing', name });
            return;
        }
        EventBus.emit(AppEvents.DUNGEON_CHANGED, { mapName: name });
        this.tileset.set({ key: 'spriteViewer.live.tilesetApplied', name });
    }

    private async loadParticles(): Promise<void> {
        try {
            const res = await fetch(this.assets.getAssetUrl('particle/manifest.json'));
            const body = (await res.json()) as { particles?: { key?: unknown }[] };
            this.particles.set(
                (body.particles ?? []).map(p => p.key).filter((key): key is string => typeof key === 'string'),
            );
        } catch {
            this.particles.set([]);
        }
    }
}
