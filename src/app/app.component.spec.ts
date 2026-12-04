import { AuthFlowHostService } from './core/services/auth/auth-flow-host.service';
// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { Router, RouterModule } from '@angular/router';
import { Component } from '@angular/core';
import { BOOT_SPLASH_ID, OWNS_BOOT_SPLASH } from './core/boot/boot-splash';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from './core/services/asset.service';
import { BOOT_WATCH_CLOCK, BootWatchService } from './core/services/boot-watch/boot-watch.service';
import { TEST_API_LOADER } from './features/dev-tools/services/debug-tools.service';
import { GardenService } from './features/home/services/garden.service';
import { SaveDatabaseFailureHostService } from './core/services/database/save-database-failure-host.service';

describe('AppComponent', () => {
    const mockAssetService = {
        getAssetUrl: vi.fn((path: string) => `/assets/${path}`),
    };

    const testApiLoader = vi.fn(() => new Promise<never>(() => undefined));

    const saveDatabaseFailureHost = { installHost: vi.fn() };

    beforeEach(async () => {
        testApiLoader.mockClear();
        saveDatabaseFailureHost.installHost.mockClear();
        await TestBed.configureTestingModule({
            imports: [AppComponent, RouterModule.forRoot([])],
            providers: [
                { provide: AuthFlowHostService, useValue: { installHost: vi.fn() } },
                // jsdom has no IndexedDB, so the real DatabaseService's open
                // fails (MissingAPIError) a moment after the component is
                // built. The real host would then open its failure dialog on
                // the next effect pass, whose TranslatePipe has no
                // TranslateStore here: an unhandled NG0201 whenever that
                // frame fired before teardown (pointer bump 47269851914).
                // The host's behavior is save-database-failure-host.service.spec.ts's.
                { provide: SaveDatabaseFailureHostService, useValue: saveDatabaseFailureHost },
                // The packs are initialised before bootstrap (provideGameLanguage),
                // not by the component; the test API still injects the service.
                { provide: TranslationService, useValue: {} },
                {
                    provide: AssetService,
                    useValue: mockAssetService,
                },
                // The boot watchdog reads the page's clock, which in a worker
                // that has run for a while is long past the 8s slow line.
                { provide: BOOT_WATCH_CLOCK, useValue: () => 0 },
                // A spec is a dev build, so the constructor's
                // `installTestApi()` loads the test API at once. The real
                // loader would fetch its ~1,000-module chunk for nothing
                // asserted here (the setup file would wait it out after each
                // test). Left in flight, that load once outlived this file and
                // emptied two test-api spec files (run 43561426986,
                // `background-chunk-loads.ts`). This one never lands.
                { provide: TEST_API_LOADER, useValue: testApiLoader },
            ],
        }).compileComponents();
    });

    it('should create the app component, asking for the test API in a dev build', () => {
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        const app = fixture.componentInstance;
        expect(app).toBeTruthy();
        expect(testApiLoader).toHaveBeenCalledTimes(1);
        expect((window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi).toBeUndefined();
    });

    it('starts the garden\'s half of a friend\'s water at boot, beside the home-visit host', () => {
        const start = vi.spyOn(TestBed.inject(GardenService), 'startVisitorWater');
        TestBed.createComponent(AppComponent);
        expect(start).toHaveBeenCalledTimes(1);
    });

    it('starts the garden\'s growth timer at boot, beside the visitor water (#4607)', () => {
        const start = vi.spyOn(TestBed.inject(GardenService), 'start');
        TestBed.createComponent(AppComponent);
        expect(start).toHaveBeenCalledTimes(1);
    });

    it('mounts the connection banner, the server notice, the boot notice and the update prompt, and starts the boot watch', () => {
        const handOver = vi.fn();
        (window as { __pmdBoot?: { handOver(): void } }).__pmdBoot = { handOver };
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        for (const tag of ['app-connection-banner', 'app-server-notice-banner', 'app-boot-notice', 'app-update-prompt']) {
            expect(root.querySelector(tag), tag).not.toBeNull();
        }
        // index.html's inline notice steps down for the app's own.
        expect(handOver).toHaveBeenCalledTimes(1);
        // A save database that will not open is put on screen from boot.
        expect(saveDatabaseFailureHost.installHost).toHaveBeenCalledTimes(1);
        expect(TestBed.inject(BootWatchService).phase()).toBe('quiet');
        delete (window as { __pmdBoot?: unknown }).__pmdBoot;
    });

    it(`should have as title 'pmd-online'`, () => {
        const fixture = TestBed.createComponent(AppComponent);
        const app = fixture.componentInstance;
        expect(app.title).toEqual('pmd-online');
    });

    /*
     * What `e2e/tests/app-loads.spec.ts` held before it was demoted: the tab
     * says "PMD Online" and the page mounts the app. Every cold-boot e2e spec
     * still waits for `app-root` and `__pmdTestApi` in `openApp`, so the load
     * itself stays proven there; the title is a static line of the shell.
     */
    it('ships an index.html titled PMD Online that mounts app-root', () => {
        // The rest of the title, and the static text before app-root that
        // outlives the bootstrap, are scripts/seo-head.mjs's rules.
        // Specs execute in Node, so reach `process` via globalThis — a bare
        // `process` fails the browser bundle step.
        const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const html = readFileSync(join(cwd, 'src/index.html'), 'utf8');
        expect(html).toMatch(/<title>PMD Online: [^<]+<\/title>/);
        expect(html).toMatch(/<app-root>[\s\S]*<\/app-root>/);
    });

    /*
     * PMD-ONLINE-1N (launch day 2026-12-02): "Failed to execute 'insertBefore'
     * on 'Node'" in Angular's renderer. Page translation rewrites the text
     * nodes Angular owns; the game has its own language picker. The static
     * pages (scripts/site-pages/core/layout.ts) carry neither opt-out and
     * stay translatable.
     */
    it('opts the app shell out of browser page translation, and only the app shell', () => {
        const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const doc = new DOMParser().parseFromString(readFileSync(join(cwd, 'src/index.html'), 'utf8'), 'text/html');
        expect(doc.documentElement.getAttribute('translate')).toBe('no');
        expect(doc.head.querySelector('meta[name="google"]')?.getAttribute('content')).toBe('notranslate');
        const layout = readFileSync(join(cwd, 'scripts/site-pages/core/layout.ts'), 'utf8');
        expect(layout).not.toMatch(/notranslate|translate="no"/);
    });

    /*
     * The pre-boot splash covers the page until the game's loading screen
     * retires it. A first page that is not the game would open under it and
     * stay there, so the app retires it for any route not flagged as owning it.
     */
    describe('pre-boot splash on route activation', () => {
        @Component({ template: '' })
        class PageStub {}

        function mountSplash(): HTMLElement {
            document.body.insertAdjacentHTML('beforeend', `<div id="${BOOT_SPLASH_ID}"></div>`);
            return document.getElementById(BOOT_SPLASH_ID)!;
        }

        afterEach(() => document.getElementById(BOOT_SPLASH_ID)?.remove());

        async function navigate(path: string): Promise<void> {
            const router = TestBed.inject(Router);
            router.resetConfig([
                { path: 'wiki', component: PageStub },
                { path: '', component: PageStub, data: { [OWNS_BOOT_SPLASH]: true } },
            ]);
            const fixture = TestBed.createComponent(AppComponent);
            fixture.detectChanges();
            await router.navigateByUrl(path);
            fixture.detectChanges();
        }

        it('retires it when the first page is not the game', async () => {
            const splash = mountSplash();
            await navigate('/wiki');
            expect(splash.classList.contains('retiring') || !splash.isConnected).toBe(true);
        });

        it('leaves it for the game, whose loading screen retires it', async () => {
            const splash = mountSplash();
            await navigate('/');
            expect(splash.isConnected).toBe(true);
            expect(splash.classList.contains('retiring')).toBe(false);
        });
    });
});
