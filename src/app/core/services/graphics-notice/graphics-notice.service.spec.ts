import { TestBed } from '@angular/core/testing';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { Platform } from '@angular/cdk/platform';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../dialog/dialog.service';
import { GRAPHICS_NOTICE_SEEN_KEY, GraphicsNoticeService } from './graphics-notice.service';
import { GraphicsNoticeDialogComponent } from '../../../shared/components/dialog/graphics-notice-dialog/graphics-notice-dialog.component';
import { enTranslation } from '../../../../testing/fakes/translation';
import type { GraphicsBrowser } from '../../../shared/lib/rendering/graphics-advice';

const GPU = { canvasFallback: false, rendererName: 'ANGLE (NVIDIA GeForce RTX 3070)' };
const CPU = { canvasFallback: false, rendererName: 'Google SwiftShader' };
const UNKNOWN = { canvasFallback: false, rendererName: null };
const NO_WEBGL = { canvasFallback: true, rendererName: null };

/** CDK's flags for a desktop Chrome and an iPhone (the full matrix: graphics-advice.spec.ts). */
const CHROME = { IOS: false, ANDROID: false, SAFARI: false, WEBKIT: false, BLINK: true, FIREFOX: false };
const IPHONE = { IOS: true, ANDROID: false, SAFARI: true, WEBKIT: true, BLINK: false, FIREFOX: false };

describe('GraphicsNoticeService', () => {
    let open: ReturnType<typeof vi.fn>;
    const initialUrl = window.location.href;

    function configure(platform: object = CHROME): void {
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogService, useValue: { open } },
                { provide: Platform, useValue: platform },
            ],
        });
    }

    beforeEach(() => {
        open = vi.fn();
        configure();
    });

    afterEach(() => window.history.replaceState({}, '', initialUrl));

    const service = () => TestBed.inject(GraphicsNoticeService);

    it('opens once per browser, remembered across a new session', () => {
        expect(service().showOnce(UNKNOWN)).toBe(true);
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toBe(GraphicsNoticeDialogComponent);
        expect(open.mock.calls[0][1]).toEqual({ data: { browser: 'chrome', software: false } });
        expect(localStorage.getItem(GRAPHICS_NOTICE_SEEN_KEY)).toBe('1');

        expect(service().showOnce(UNKNOWN)).toBe(false);
        TestBed.resetTestingModule();
        configure();
        expect(service().showOnce(CPU)).toBe(false); // a new page load, same browser
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('words it for a CPU-drawn renderer when it looks like one', () => {
        service().showOnce(CPU);
        expect(open.mock.calls[0][1]).toEqual({ data: { browser: 'chrome', software: true } });
    });

    it('stays shut, and unmarked, where the graphics chip is drawing', () => {
        expect(service().showOnce(GPU)).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(localStorage.getItem(GRAPHICS_NOTICE_SEEN_KEY)).toBeNull();
        // The day acceleration goes off, it still comes.
        expect(service().showOnce(CPU)).toBe(true);
    });

    it('never shows on an iPhone whose WebGL works, and gives iOS steps when it does not', () => {
        TestBed.resetTestingModule();
        configure(IPHONE);
        expect(service().advice({ canvasFallback: false, rendererName: 'Apple GPU' })).toBeNull();
        expect(service().showOnce(UNKNOWN)).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(service().showOnce(NO_WEBGL)).toBe(true);
        expect(open.mock.calls[0][1]).toEqual({ data: { browser: 'ios', software: true } });
    });

    it('stays out of a ?title=0 load (e2e, captures, probes skip the front door)', () => {
        window.history.replaceState({}, '', '/?title=0');
        expect(service().showOnce(CPU)).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(localStorage.getItem(GRAPHICS_NOTICE_SEEN_KEY)).toBeNull();
    });

    it('still shows once in a session whose storage refuses reads and writes', () => {
        const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        try {
            expect(service().showOnce(CPU)).toBe(true);
            expect(service().showOnce(CPU)).toBe(false);
        } finally {
            get.mockRestore();
            set.mockRestore();
        }
    });
});

describe('GraphicsNoticeDialogComponent', () => {
    function render(browser: GraphicsBrowser, software: boolean) {
        const close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: enTranslation() },
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: { browser, software } },
            ],
        });
        const fixture = TestBed.createComponent(GraphicsNoticeDialogComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const steps = [...root.querySelectorAll('.steps li')].map(li => li.textContent?.trim() ?? '');
        return { root, close, steps, text: root.textContent ?? '' };
    }

    it('says how to turn acceleration on in Chrome, and closes on its one button', () => {
        const { root, close, steps, text } = render('chrome', false);
        expect(text).toContain('Turn on graphics acceleration');
        expect(steps[0]).toMatch(/^Chrome: .*Use graphics acceleration when available/);
        expect(text).not.toContain('Firefox');
        expect(text).not.toContain('Edge');
        expect(root.querySelector('.warn')).toBeNull();
        // Its own button; the frame's header X is the dialog-wide Close.
        const buttons = root.querySelectorAll<HTMLButtonElement>('button:not([data-pmd-frame-close])');
        expect(buttons).toHaveLength(1);
        buttons[0].click();
        expect(close).toHaveBeenCalled();
    });

    it("gives Edge and Firefox each their own browser's steps", () => {
        expect(render('edge', false).steps[0]).toMatch(/^Edge: Settings → System and performance/);
        TestBed.resetTestingModule();
        const firefox = render('firefox', false);
        expect(firefox.steps[0]).toMatch(/^Firefox: /);
        expect(firefox.text).not.toContain('Chrome');
    });

    it('gives an iPhone iOS steps and nothing about Chrome, Firefox or a switch to turn on', () => {
        const { root, steps, text } = render('ios', true);
        expect(root.querySelector('h2')?.textContent).toContain('Graphics chip not in use');
        expect(text).toContain('iPhone');
        expect(text).toMatch(/Lockdown Mode/);
        expect(text).toMatch(/Low Power Mode/);
        expect(text).toMatch(/Software Update/);
        expect(steps).toHaveLength(4);
        expect(text).not.toMatch(/Chrome|Firefox|Edge|Turn on graphics acceleration/);
    });

    it('gives macOS Safari and Android their own steps', () => {
        const mac = render('safari', true);
        expect(mac.text).toMatch(/System Settings/);
        expect(mac.text).not.toMatch(/Firefox|Edge/);
        TestBed.resetTestingModule();
        const android = render('android', true);
        expect(android.text).toMatch(/Battery Saver/);
        expect(android.text).toMatch(/Android System WebView/);
        expect(android.text).not.toMatch(/Firefox|Edge|Lockdown/);
    });

    it('says it plainly when the renderer looks CPU-drawn', () => {
        const { root } = render('chrome', true);
        expect(root.querySelector('.warn')?.textContent).toContain('without your graphics card');
    });
});
