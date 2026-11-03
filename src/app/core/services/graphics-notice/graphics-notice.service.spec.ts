import { TestBed } from '@angular/core/testing';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../dialog/dialog.service';
import { GRAPHICS_NOTICE_SEEN_KEY, GraphicsNoticeService } from './graphics-notice.service';
import { GraphicsNoticeDialogComponent } from '../../../shared/components/dialog/graphics-notice-dialog/graphics-notice-dialog.component';
import { enTranslation } from '../../../../testing/fakes/translation';

const GPU = { canvasFallback: false, rendererName: 'ANGLE (NVIDIA GeForce RTX 3070)' };
const CPU = { canvasFallback: false, rendererName: 'Google SwiftShader' };

describe('GraphicsNoticeService', () => {
    let open: ReturnType<typeof vi.fn>;
    const initialUrl = window.location.href;

    beforeEach(() => {
        open = vi.fn();
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }] });
    });

    afterEach(() => window.history.replaceState({}, '', initialUrl));

    const service = () => TestBed.inject(GraphicsNoticeService);

    it('opens once per browser, remembered across a new session', () => {
        expect(service().showOnce(GPU)).toBe(true);
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toBe(GraphicsNoticeDialogComponent);
        expect(open.mock.calls[0][1]).toEqual({ data: { software: false } });
        expect(localStorage.getItem(GRAPHICS_NOTICE_SEEN_KEY)).toBe('1');

        expect(service().showOnce(GPU)).toBe(false);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }] });
        expect(service().showOnce(GPU)).toBe(false); // a new page load, same browser
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('words it for a CPU-drawn renderer when it looks like one', () => {
        service().showOnce(CPU);
        expect(open.mock.calls[0][1]).toEqual({ data: { software: true } });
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
            expect(service().showOnce(GPU)).toBe(true);
            expect(service().showOnce(GPU)).toBe(false);
        } finally {
            get.mockRestore();
            set.mockRestore();
        }
    });
});

describe('GraphicsNoticeDialogComponent', () => {
    function render(software: boolean) {
        const close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: enTranslation() },
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: { software } },
            ],
        });
        const fixture = TestBed.createComponent(GraphicsNoticeDialogComponent);
        fixture.detectChanges();
        return { root: fixture.nativeElement as HTMLElement, close };
    }

    it('says how to turn acceleration on in Chrome/Edge and Firefox, and closes on its one button', () => {
        const { root, close } = render(false);
        const text = root.textContent ?? '';
        expect(text).toContain('Turn on graphics acceleration');
        expect(text).toContain('Use graphics acceleration when available');
        expect(text).toContain('Firefox');
        expect(root.querySelector('.warn')).toBeNull();
        // Its own button; the frame's header X is the dialog-wide Close.
        const buttons = root.querySelectorAll<HTMLButtonElement>('button:not([data-pmd-frame-close])');
        expect(buttons).toHaveLength(1);
        buttons[0].click();
        expect(close).toHaveBeenCalled();
    });

    it('says it plainly when the renderer looks CPU-drawn', () => {
        const { root } = render(true);
        expect(root.querySelector('.warn')?.textContent).toContain('without your graphics card');
    });
});
