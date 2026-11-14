import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { enableProdMode, isDevMode, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../../../environments/environment';
import { AssetService } from '../../../../core/services/asset.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';
import { AssetGalleryService } from '../../../../core/services/gallery/asset-gallery.service';
import { GardenService } from '../../../../core/services/home/garden.service';
import { HomeDeedsService } from '../../../../core/services/home/home-deeds.service';
import { HomeEditorStore } from '../../../../core/services/home/home-editor.store';
import { HomeVisitStore } from '../../../../core/services/home/home-visit.store';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { DebugMenuComponent } from './debug-menu.component';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const initialDebug = environment.debugHooks;
afterEach(() => {
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/**
 * Production, as the zone authoring spec reaches it: Angular's real
 * `enableProdMode`, with `ngDevMode` restored by `unstubAllGlobals`.
 */
function productionBuild(debugHooks: boolean): void {
    vi.stubGlobal('ngDevMode', true);
    enableProdMode();
    expect(isDevMode()).toBe(false);
    environment.debugHooks = debugHooks;
}

async function openMenu(admin: boolean) {
    const galleryOpen = signal(false);
    TestBed.configureTestingModule({
        imports: [DebugMenuComponent],
        providers: [
            { provide: InputDeviceService, useValue: { choose: (keyboard: string) => keyboard } },
            { provide: AssetService, useValue: { getBaseOverride: () => null, getAssetUrl: (key: string) => key } },
            { provide: AssetGalleryService, useValue: { open: galleryOpen, setOpen: (v: boolean) => galleryOpen.set(v) } },
            { provide: DebugToolsService, useValue: { canUseDebugTools: signal(admin), canUseSpriteViewer: signal(true) } },
            { provide: SceneService, useValue: { getCurrentScene: () => undefined } },
            // The sprite viewer's entry reads its label through it.
            { provide: TranslationService, useValue: keyEchoTranslation() },
            // The live Garden panel reads the layout and the garden's day as it mounts.
            { provide: GardenService, useValue: { debugRain: signal('seeded'), today: async () => '2026-11-04' } },
            { provide: HomeEditorStore, useValue: { rooms: signal([]) } },
            { provide: HomeVisitStore, useValue: { snapshot: signal(null) } },
            ...[SaveService, ProgressService, ProgressionService, StoryStateService, DatabaseService,
                HomeDeedsService].map(provide => ({ provide, useValue: {} })),
        ],
    });
    // The zone browser is a @defer dependency, which AOT leaves to resolve.
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(DebugMenuComponent);
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3' }));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('.debug-btn')];
    const zoneButton = () => buttons().find(b => b.textContent?.includes('Zone browser'));
    return { fixture, el, buttons, zoneButton, galleryOpen };
}

describe('debug menu: the zone browser gate', () => {
    it('is closed to a production admin under ?debug, though the menu opens', async () => {
        productionBuild(false);
        const { el, buttons, zoneButton } = await openMenu(true);
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        expect(buttons().length).toBeGreaterThan(0);
        expect(zoneButton()).toBeUndefined();
    });

    it('is open in the e2e build (debugHooks)', async () => {
        productionBuild(true);
        const { zoneButton } = await openMenu(false);
        expect(zoneButton()).toBeDefined();
    });

    it('is open in a dev build, and shares the column with the asset panels', async () => {
        const fetchMap = vi.fn<typeof fetch>(async () => new Response('', { status: 404 }));
        vi.stubGlobal('fetch', fetchMap);
        expect(isDevMode()).toBe(true);
        const { fixture, el, buttons, zoneButton, galleryOpen } = await openMenu(false);
        galleryOpen.set(true);
        zoneButton()!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelector('app-debug-zone-browser')).not.toBeNull();
        expect(galleryOpen()).toBe(false);

        buttons().find(b => b.textContent?.includes('Asset map'))!.click();
        fixture.detectChanges();
        expect(el.querySelector('app-debug-zone-browser')).toBeNull();
        expect(el.querySelector('app-debug-asset-map')).not.toBeNull();
    });
});

describe('debug menu: keys inside it', () => {
    it('keeps Tab and the walker keys in the menu, and lets F3 out to close it', async () => {
        const { fixture, el } = await openMenu(false);
        const heard: string[] = [];
        const listen = (event: KeyboardEvent) => heard.push(event.key);
        document.addEventListener('keydown', listen);
        try {
            const button = el.querySelector<HTMLButtonElement>('.debug-btn')!;
            for (const key of ['Tab', ' ', 'ArrowDown', 'F3']) {
                button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            }
            fixture.detectChanges();
            expect(heard).toEqual(['F3']);
            expect(el.querySelector('.debug-panel')).toBeNull();
        } finally {
            document.removeEventListener('keydown', listen);
        }
    });

    it('carries the sprite viewer entry, the one way into it', async () => {
        productionBuild(true);
        const { el } = await openMenu(false);
        expect(el.querySelector('app-sprite-viewer-entry [data-testid="open-sprite-viewer"]')?.textContent?.trim()).toBe(
            'spriteViewer.openFromMenu',
        );
    });

    it('carries the live Garden panel', async () => {
        const { el } = await openMenu(false);
        expect(el.querySelector('app-debug-garden-panel [role="group"][aria-label="Garden controls"]')).not.toBeNull();
    });
});
