import { TestBed } from '@angular/core/testing';
import { FullscreenService, OPEN_OVERLAY_POPOVERS } from './fullscreen.service';

/**
 * The Fullscreen API, as a browser has it: `requestFullscreen` on the root
 * element, `fullscreenElement` and `exitFullscreen` on the document, and a
 * `fullscreenchange` after each change. jsdom has none of it, so the stand-in
 * is put on the page for each test and taken off again.
 */
type RootWithApi = HTMLElement & { requestFullscreen?: () => Promise<void> };
type DocWithApi = Document & { exitFullscreen?: () => Promise<void> };

let inFullscreen: Element | null = null;

function stubBrowser(options: { api?: boolean; enabled?: boolean; refuse?: boolean } = {}): void {
    const { api = true, enabled = true, refuse = false } = options;
    const root = document.documentElement as RootWithApi;
    const doc = document as DocWithApi;
    if (api) {
        root.requestFullscreen = vi.fn(async () => {
            if (refuse) throw new TypeError('Permissions check failed');
            inFullscreen = root;
            document.dispatchEvent(new Event('fullscreenchange'));
        });
        doc.exitFullscreen = vi.fn(async () => {
            inFullscreen = null;
            document.dispatchEvent(new Event('fullscreenchange'));
        });
    }
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => enabled });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => inFullscreen });
}

function service(): FullscreenService {
    return TestBed.inject(FullscreenService);
}

describe('FullscreenService', () => {
    beforeEach(() => {
        inFullscreen = null;
        TestBed.configureTestingModule({});
    });

    afterEach(() => {
        // Own properties the stub added; deleting them shows jsdom's page again.
        delete (document.documentElement as Partial<HTMLElement>).requestFullscreen;
        const doc = document as { -readonly [K in keyof Document]?: Document[K] };
        delete doc.exitFullscreen;
        delete doc.fullscreenEnabled;
        delete doc.fullscreenElement;
        vi.restoreAllMocks();
    });

    describe('how an install opened the game', () => {
        /** jsdom has no matchMedia: the stand-in answers only the display-mode query given. */
        function stubMatchMedia(matchMedia: (query: string) => { matches: boolean }): void {
            Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });
        }

        function displayMode(mode: 'browser' | 'standalone' | 'fullscreen', iosStandalone = false): void {
            stubMatchMedia(query => ({ matches: query === `(display-mode: ${mode})` }));
            Object.defineProperty(window.navigator, 'standalone', { configurable: true, get: () => iosStandalone });
        }

        afterEach(() => {
            delete (window as { matchMedia?: unknown }).matchMedia;
            delete (window.navigator as { standalone?: boolean }).standalone;
        });

        it('reads a browser tab as neither', () => {
            displayMode('browser');
            expect(service().installedFullScreen).toBe(false);
            expect(service().installedStandalone).toBe(false);
        });

        it("reads Android's full-screen install (the manifest's display_override)", () => {
            displayMode('fullscreen');
            expect(service().installedFullScreen).toBe(true);
            expect(service().installedStandalone).toBe(false);
        });

        it('reads a standalone install, and the iPhone Home Screen flag', () => {
            displayMode('standalone');
            expect(service().installedStandalone).toBe(true);
            displayMode('browser', true);
            expect(service().installedStandalone).toBe(true);
        });

        it('reads neither where matchMedia throws', () => {
            stubMatchMedia(() => {
                throw new Error('no media queries');
            });
            expect(service().installedFullScreen).toBe(false);
            expect(service().installedStandalone).toBe(false);
        });
    });

    it('is not supported where the page cannot go full screen (iPhone Safari), and a toggle does nothing', async () => {
        stubBrowser({ api: false });
        expect(service().supported).toBe(false);
        await expect(service().toggle()).resolves.toBe(false);
    });

    it('is not supported where the browser has turned full screen off', () => {
        stubBrowser({ enabled: false });
        expect(service().supported).toBe(false);
    });

    it('is supported where the page can go full screen', () => {
        stubBrowser();
        expect(service().supported).toBe(true);
    });

    it('enters full screen on a toggle, and reports it', async () => {
        stubBrowser();
        const fullscreen = service();
        fullscreen.start();
        await expect(fullscreen.toggle()).resolves.toBe(true);
        expect((document.documentElement as RootWithApi).requestFullscreen).toHaveBeenCalledOnce();
        expect(fullscreen.active()).toBe(true);
    });

    it('leaves full screen on the next toggle', async () => {
        stubBrowser();
        const fullscreen = service();
        await fullscreen.toggle();
        await expect(fullscreen.toggle()).resolves.toBe(true);
        expect((document as DocWithApi).exitFullscreen).toHaveBeenCalledOnce();
        expect(fullscreen.active()).toBe(false);
    });

    it('stays as it was when the browser refuses (a controller press), says so, and does not throw', async () => {
        stubBrowser({ refuse: true });
        const fullscreen = service();
        await expect(fullscreen.toggle()).resolves.toBe(false);
        expect(fullscreen.active()).toBe(false);
    });

    it('follows Escape, which the browser answers without a call here', () => {
        stubBrowser();
        const fullscreen = service();
        fullscreen.start();
        inFullscreen = document.documentElement;
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(fullscreen.active()).toBe(true);
        inFullscreen = null;
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(fullscreen.active()).toBe(false);
    });

    it('starts from the state the page is already in', () => {
        stubBrowser();
        inFullscreen = document.documentElement;
        const fullscreen = service();
        fullscreen.start();
        expect(fullscreen.active()).toBe(true);
    });

    it('listens to fullscreenchange once, however often it is started', () => {
        stubBrowser();
        const add = vi.spyOn(document, 'addEventListener');
        const fullscreen = service();
        fullscreen.start();
        fullscreen.start();
        const changes = add.mock.calls.filter(([type]) => type === 'fullscreenchange');
        expect(changes).toHaveLength(1);
    });

    describe('open dialogs (top-layer popovers)', () => {
        /** A popover as CDK shows a dialog: in the page, with a button in it, recording its calls. */
        function popover(name: string, calls: string[]): HTMLElement {
            const element = document.createElement('div');
            const button = document.createElement('button');
            element.append(button);
            document.body.append(element);
            Object.assign(element, {
                hidePopover: () => {
                    calls.push(`hide ${name}`);
                    // As a browser does: focus inside a popover leaves it when it hides.
                    if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
                },
                showPopover: () => calls.push(`show ${name}`),
            });
            return element;
        }

        function stubOpen(popovers: HTMLElement[]): void {
            const query = document.querySelectorAll.bind(document);
            vi.spyOn(document, 'querySelectorAll').mockImplementation(((selector: string) =>
                selector === OPEN_OVERLAY_POPOVERS ? (popovers as unknown as NodeListOf<Element>) : query(selector)) as typeof document.querySelectorAll);
        }

        afterEach(() => document.body.replaceChildren());

        it('raises each open dialog above the page on entering, in the order they were opened', async () => {
            stubBrowser();
            const calls: string[] = [];
            stubOpen([popover('settings', calls), popover('confirm', calls)]);
            const fullscreen = service();
            fullscreen.start();
            await fullscreen.toggle();
            expect(calls).toEqual(['hide settings', 'show settings', 'hide confirm', 'show confirm']);
        });

        it('gives focus back to the control that had it', async () => {
            stubBrowser();
            const settings = popover('settings', []);
            stubOpen([settings]);
            const row = settings.querySelector('button')!;
            row.focus();
            const fullscreen = service();
            fullscreen.start();
            await fullscreen.toggle();
            expect(document.activeElement).toBe(row);
        });

        it('leaves them alone on leaving full screen', async () => {
            stubBrowser();
            const calls: string[] = [];
            stubOpen([popover('settings', calls)]);
            const fullscreen = service();
            fullscreen.start();
            await fullscreen.toggle();
            calls.length = 0;
            await fullscreen.toggle();
            expect(calls).toEqual([]);
        });

        it('does nothing where the browser has no Popover API', async () => {
            stubBrowser();
            const query = document.querySelectorAll.bind(document);
            vi.spyOn(document, 'querySelectorAll').mockImplementation(((selector: string) => {
                if (selector === OPEN_OVERLAY_POPOVERS) throw new SyntaxError('unknown pseudo-class');
                return query(selector);
            }) as typeof document.querySelectorAll);
            const fullscreen = service();
            fullscreen.start();
            await expect(fullscreen.toggle()).resolves.toBe(true);
            expect(fullscreen.active()).toBe(true);
        });
    });
});
