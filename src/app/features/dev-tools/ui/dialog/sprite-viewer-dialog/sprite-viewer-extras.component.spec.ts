import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../../shared/enums/scenes';
import { DungeonLoaderService } from '../../../../dungeon/lib/dungeon-renderer/dungeon-loader.service';
import { DEV_DUNGEON_TILESETS } from '../../../lib/sprite-viewer/dev-tilesets';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PORTRAIT_SIZE } from '../../../../../shared/lib/sprites/spinda-spots/spinda-spots';
import type { SpotPortraitPixels } from '../../../../../shared/lib/portraits/spot-portrait';
import { SPRITE_VIEWER_PORTRAIT_RASTER, SpriteViewerLiveComponent, SpriteViewerPortraitsComponent } from './sprite-viewer-extras.component';

/**
 * The sprite viewer's Floor tab on a live floor: the dungeon tileset picker
 * lists EVERY dev tileset before anything is typed (owner 2026-12-14: it
 * showed the first 12 of 145), the search still narrows it, and the
 * particle list beside it stays capped.
 */

const PARTICLE_COUNT = 30;

async function mount(): Promise<HTMLElement> {
    const scene = signal<{ scene: { key: string } } | undefined>({ scene: { key: Scenes.Dungeon } });
    const particles = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({ key: `particle-${i}` }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ particles })));
    TestBed.configureTestingModule({
        imports: [SpriteViewerLiveComponent, TranslateModule.forRoot()],
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` } },
            { provide: SceneService, useValue: { currentScene: scene.asReadonly() } },
            { provide: DungeonLoaderService, useValue: { exists: async () => true } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(SpriteViewerLiveComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle();
    return fixture.nativeElement as HTMLElement;
}

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

const tilesetChips = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLButtonElement>('[data-testid="sprite-viewer-tilesets"] button')].map(b =>
        b.textContent?.trim(),
    );

async function search(root: HTMLElement, id: string, text: string): Promise<void> {
    const input = root.querySelector<HTMLInputElement>(`#${id}`);
    if (!input) throw new Error(`no ${id}`);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('the Floor tab tileset picker', () => {
    it('lists every dev dungeon tileset, in order, before anything is typed', async () => {
        const root = await mount();
        expect(DEV_DUNGEON_TILESETS.length).toBeGreaterThan(12);
        expect(tilesetChips(root)).toEqual([...DEV_DUNGEON_TILESETS]);
    });

    it('holds the chips in a group named by the search label, each one a button', async () => {
        const root = await mount();
        const group = root.querySelector<HTMLElement>('[data-testid="sprite-viewer-tilesets"]');
        expect(group?.getAttribute('role')).toBe('group');
        const labelId = group?.getAttribute('aria-labelledby') ?? '';
        expect(root.querySelector(`#${labelId}`)?.textContent?.trim()).toBe('Dungeon tileset: search');
        const chips = [...(group?.querySelectorAll('button') ?? [])];
        expect(chips.every(b => b.type === 'button' && b.hasAttribute('libgamebtn'))).toBe(true);
    });

    it('the search still narrows the list, case-insensitively, and clearing it brings them all back', async () => {
        const root = await mount();
        await search(root, 'sprite-viewer-tileset-search', 'buriedrelic');
        expect(tilesetChips(root)).toEqual(DEV_DUNGEON_TILESETS.filter(n => n.toLowerCase().includes('buriedrelic')));
        expect(tilesetChips(root).length).toBeGreaterThan(0);
        expect(tilesetChips(root).length).toBeLessThan(DEV_DUNGEON_TILESETS.length);
        await search(root, 'sprite-viewer-tileset-search', '');
        expect(tilesetChips(root)).toEqual([...DEV_DUNGEON_TILESETS]);
    });
});

describe('the Floor tab particle list', () => {
    it('stays capped at 12 rows, and the search finds one past the cap', async () => {
        const root = await mount();
        const rows = () => [...root.querySelectorAll('[data-testid="sprite-viewer-particles"] .name')].map(n => n.textContent?.trim());
        expect(rows()).toHaveLength(12);
        await search(root, 'sprite-viewer-particle-search', 'particle-29');
        expect(rows()).toEqual(['particle-29']);
    });
});

describe('the Portraits tab with a spot seed', () => {
    /** Spinda's light portrait fur, so the painter has something to paint on. */
    const FUR = [0xff, 0xe7, 0x9f, 0xff];
    const TRAITS = ['Normal', 'Happy'];

    async function portraits(seed: number | null) {
        const written: SpotPortraitPixels[] = [];
        const revoked: string[] = [];
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => void revoked.push(url));
        TestBed.configureTestingModule({
            imports: [SpriteViewerPortraitsComponent, TranslateModule.forRoot()],
            providers: [
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getTraitsForVariant: async () => ({ variantId: '0000', variant: { path: '0000', traits: TRAITS } }),
                        buildImageUrl: (id: string, _variant: unknown, trait: string) => `stock:${id}/${trait}`,
                    },
                },
                {
                    provide: SPRITE_VIEWER_PORTRAIT_RASTER,
                    useValue: {
                        read: async () => ({
                            pixels: new Uint8ClampedArray(Array.from({ length: PORTRAIT_SIZE ** 2 }, () => FUR).flat()),
                            width: PORTRAIT_SIZE,
                            height: PORTRAIT_SIZE,
                        }),
                        write: async (image: SpotPortraitPixels) => `painted:${written.push(image)}`,
                    },
                },
                { provide: TranslationService, useValue: enTranslation() },
            ],
        });
        const fixture = TestBed.createComponent(SpriteViewerPortraitsComponent);
        fixture.componentRef.setInput('speciesId', '0327');
        fixture.componentRef.setInput('spots', seed);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        await settle();
        const sources = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('img')].map(img => img.getAttribute('src'));
        return { fixture, written, revoked, sources };
    }

    it('shows the stock faces without one', async () => {
        const { sources, written } = await portraits(null);
        expect(sources()).toEqual(['stock:0327/Normal', 'stock:0327/Happy']);
        expect(written).toHaveLength(0);
    });

    it('paints every face from the seed, and frees them at the next seed and on close', async () => {
        const { fixture, sources, written, revoked } = await portraits(12345);
        expect([...sources()].sort()).toEqual(['painted:1', 'painted:2']);
        expect(revoked).toEqual([]);

        fixture.componentRef.setInput('spots', 0xdeadbeef);
        await settle();
        expect([...sources()].sort()).toEqual(['painted:3', 'painted:4']);
        expect([...revoked].sort()).toEqual(['painted:1', 'painted:2']);
        expect(written[2].pixels).not.toEqual(written[0].pixels);

        fixture.destroy();
        expect([...revoked].sort()).toEqual(['painted:1', 'painted:2', 'painted:3', 'painted:4']);
    });
});
