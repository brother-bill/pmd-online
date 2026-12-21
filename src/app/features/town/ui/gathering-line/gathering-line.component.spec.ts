import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GatheringLineService } from '../../services/gathering-line.service';
import { GATHERING_LINE_KEY, GatheringLineComponent } from './gathering-line.component';

/**
 * What reaches the screen and the screen reader while the square's gate
 * waits (doc 66 §4). When the line is raised is the service's spec.
 */

const DELAY = BALANCE.sceneLoading.indicatorAfterMs;

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(res => (resolve = res));
    return { promise, resolve };
}

describe('GatheringLineComponent', () => {
    let line: GatheringLineService;
    let root: HTMLElement;
    let detect: () => void;

    beforeEach(async () => {
        vi.useFakeTimers();
        await TestBed.configureTestingModule({
            imports: [GatheringLineComponent],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => (key === GATHERING_LINE_KEY ? 'Gathering the party…' : key) } }],
        }).compileComponents();
        line = TestBed.inject(GatheringLineService);
        const fixture = TestBed.createComponent(GatheringLineComponent);
        root = fixture.nativeElement as HTMLElement;
        detect = () => fixture.detectChanges();
        detect();
    });

    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const regions = () => [...root.querySelectorAll('[role="status"]')];
    const spoken = () => regions().map(region => region.textContent?.trim() ?? '');

    it('keeps one empty status region in the page while nothing is pending', () => {
        // The region is there BEFORE the words, so their arrival is announced.
        expect(spoken()).toEqual(['']);
        expect(regions()[0].classList.contains('shown')).toBe(false);
    });

    it('shows the line while a wait is pending and clears it after', async () => {
        const wait = deferred();
        const held = line.during(wait.promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        detect();
        expect(spoken()).toEqual(['Gathering the party…']);
        expect(regions()[0].classList.contains('shown')).toBe(true);

        wait.resolve();
        await held;
        detect();
        expect(spoken()).toEqual(['']);
        expect(regions()[0].classList.contains('shown')).toBe(false);
    });

    it('is announced once: the words do not change while a second wait joins the first', async () => {
        const offers = deferred();
        const claim = deferred();
        const a = line.during(offers.promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        detect();
        const text = regions()[0].querySelector('.text');
        expect(text?.textContent).toBe('Gathering the party…');

        const b = line.during(claim.promise);
        offers.resolve();
        await a;
        detect();
        // The same node, the same words: a live region with nothing new says nothing again.
        expect(regions()).toHaveLength(1);
        expect(regions()[0].querySelector('.text')).toBe(text);
        expect(spoken()).toEqual(['Gathering the party…']);

        claim.resolve();
        await b;
        detect();
        expect(spoken()).toEqual(['']);
    });

    it('goes the moment the handoff starts', async () => {
        void line.during(deferred().promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        detect();
        expect(spoken()).toEqual(['Gathering the party…']);
        line.clear();
        detect();
        expect(spoken()).toEqual(['']);
    });
});
