import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { pressActivationKey } from '@singularity/ngx-ui';
import { PLANTING_GUIDE_DIALOG } from '../../../../../core/dialogs/planting-guide.dialog';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../../../shared/lib/motion/reduced-motion';
import { PlantingGuideDialogComponent } from './planting-guide-dialog.component';

const translation = {
    instant: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
};

describe('PlantingGuideDialogComponent', () => {
    let close: ReturnType<typeof vi.fn>;
    let openJournal: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        close = vi.fn();
        openJournal = vi.fn(async () => undefined);
        setReducedMotionOverride(true);
        await TestBed.configureTestingModule({
            imports: [PlantingGuideDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: TranslationService, useValue: translation },
                { provide: HANDBOOK, useValue: { openJournal } },
            ],
        }).compileComponents();
    });

    afterEach(() => {
        setReducedMotionOverride(undefined);
        TestBed.resetTestingModule();
    });

    function render(): HTMLElement {
        const fixture = TestBed.createComponent(PlantingGuideDialogComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    /** The guide's own buttons; the frame's header X is not one of them. */
    const buttons = (el: HTMLElement) => [
        ...el.querySelectorAll<HTMLButtonElement>('button:not([data-pmd-frame-close])'),
    ];
    const readMore = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.more')!;

    it('is the dialog its key names', () => {
        expect(PlantingGuideDialogComponent.dialogKey).toBe(PLANTING_GUIDE_DIALOG);
    });

    it('states the rules with the garden’s own numbers, and shows the time-lapse', () => {
        const el = render();
        const rules = [...el.querySelectorAll('.rules li')].map(li => li.textContent!.trim());
        expect(rules).toEqual([
            'story.home.garden.guide.rule.plant',
            `story.home.garden.guide.rule.grow {"hours":${BALANCE.gardenGrowth.growHours}}`,
            `story.home.garden.guide.rule.water {"hours":${BALANCE.gardenGrowth.wateredBoostHours}}`,
            'story.home.garden.guide.rule.watered',
            `story.home.garden.guide.rule.wilt {"days":${BALANCE.flowerWiltDays}}`,
        ]);
        expect(el.querySelector('h2.title')!.textContent).toContain('story.home.garden.guide.title');
        expect(el.querySelector('app-planting-timelapse .art')).not.toBeNull();
    });

    it('Read more closes the guide and opens the wiki at its flowers page', () => {
        const el = render();
        expect(readMore(el).textContent).toContain('story.home.garden.guide.more');
        readMore(el).click();
        expect(close).toHaveBeenCalledOnce();
        expect(openJournal).toHaveBeenCalledExactlyOnceWith('flowers');
    });

    it('presses every one of its buttons with Enter and with Space', () => {
        setReducedMotionOverride(false);
        const el = render();
        const own = buttons(el);
        // Read more, and the time-lapse's Pause.
        expect(own).toHaveLength(2);
        for (const button of own) {
            const clicked = vi.fn();
            button.addEventListener('click', clicked);
            expect(pressActivationKey(button, 'Enter')).toBe(true);
            expect(pressActivationKey(button, ' ')).toBe(true);
            expect(clicked).toHaveBeenCalledTimes(2);
            expect(button.hasAttribute('libgamebtn') || button.classList.contains('lib-game-btn')).toBe(true);
        }
        expect(openJournal).toHaveBeenCalledWith('flowers');
    });
});
