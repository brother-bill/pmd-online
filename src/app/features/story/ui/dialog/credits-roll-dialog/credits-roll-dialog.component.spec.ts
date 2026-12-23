import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CREDITS_ROLL_DIALOG, type CreditsRollData } from '../../../../../core/dialogs/credits-roll.dialog';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CREDITS_DATA } from '../../../../../shared/components/dialog/credits-dialog/credits-dialog.component';
import type { CreditsData } from '../../../../../shared/lib/credits/notice-credits';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { CreditsRollDialogComponent } from './credits-roll-dialog.component';

const NAMES: CreditsData = {
    notices: [],
    spriteArtists: { names: ['Audino', 'Zed'], unnamed: 0 },
    assetRoles: [],
};

const DATA: CreditsRollData = {
    acts: [
        {
            title: 'Act 2: The Toll',
            stills: [
                { image: 'feature/story/sealed-coast-clash.png', caption: 'The sky told the sea and the land to stop.' },
                { image: null, caption: 'Jirachi went home to sleep, and you waved.' },
            ],
        },
    ],
    vows: [
        { ordinal: 1, question: 'Would you still have come?', answer: 'Yes.' },
        { ordinal: 3, question: null, answer: 'Keep count for me.' },
    ],
    told: [
        { speaker: 'Pal', text: "So there's this beach." },
        { speaker: 'Pal', text: 'Face-down in the sand.' },
        { speaker: 'Pal', text: "It's got a bell in it." },
    ],
};

const tuning = BALANCE.creditsRoll;

describe('CreditsRollDialogComponent (doc 71 A4-6a)', () => {
    let dialogs: DialogService;
    let events: Subject<{ type: string; action: string }>;
    const reduceMotion = signal(false);

    /** Let the zoneless scheduler run: whenStable on the real clock, a few frames of the fake one. */
    async function stable(fake: boolean): Promise<void> {
        if (!fake) return TestBed.inject(ApplicationRef).whenStable();
        for (let frame = 0; frame < 5; frame++) await vi.advanceTimersByTimeAsync(20);
    }

    async function open(opts: { reduced?: boolean; fakeClock?: boolean } = {}) {
        if (opts.fakeClock) vi.useFakeTimers();
        reduceMotion.set(opts.reduced ?? false);
        events = new Subject();
        TestBed.configureTestingModule({
            providers: [
                provideDialog(CreditsRollDialogComponent),
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
                    },
                },
                { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => events } },
                { provide: CREDITS_DATA, useValue: NAMES },
                { provide: UiSettingsService, useValue: { reduceMotion } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            ],
        });
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
            return this.parentElement;
        });
        dialogs = TestBed.inject(DialogService);
        const ref = dialogs.openDialog(CREDITS_ROLL_DIALOG, { data: DATA });
        const fake = opts.fakeClock ?? false;
        await stable(fake);
        const host = document.querySelector<HTMLElement>('app-credits-roll-dialog')!;
        const component = ref.componentInstance as CreditsRollDialogComponent;
        const roll = host.querySelector<HTMLElement>('.roll')!;
        const settle = () => stable(fake);
        return { ref, host, component, roll, settle };
    }

    /** jsdom has no layout: give the roll a box and a content height. */
    function layout(roll: HTMLElement, content: number, box: number): void {
        Object.defineProperty(roll, 'scrollHeight', { configurable: true, get: () => content });
        Object.defineProperty(roll, 'clientHeight', { configurable: true, get: () => box });
        let top = 0;
        Object.defineProperty(roll, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => (top = value) });
    }

    const text = (host: HTMLElement, selector: string) => [...host.querySelectorAll(selector)].map(node => node.textContent?.trim());

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('rolls the stills on their paintings with the moment as caption, a missing painting as a dark panel', async () => {
        const { host } = await open();
        expect(text(host, '.act .heading')).toEqual(['Act 2: The Toll']);
        expect(text(host, '.still figcaption')).toEqual(DATA.acts[0]!.stills.map(still => still.caption));
        const images = [...host.querySelectorAll<HTMLImageElement>('.still img.painting')];
        expect(images.map(image => image.getAttribute('src'))).toEqual(['https://cdn.test/feature/story/sealed-coast-clash.png']);
        // Decorative: the caption says the moment.
        expect(images[0]!.getAttribute('alt')).toBe('');
        expect(host.querySelectorAll('.still .painting.blank')).toHaveLength(1);
    });

    it("reads the vows back in the player's own answers, each under its own label, a silent question left out", async () => {
        const { host } = await open();
        expect(text(host, '.vow-label')).toEqual(['story.creditsRoll.vow.1', 'story.creditsRoll.vow.3']);
        expect(text(host, '.vow-question')).toEqual(['Would you still have come?']);
        expect(text(host, '.vow-answer')).toEqual(['Yes.', 'Keep count for me.']);
    });

    it("puts the Partner's three lines between the blocks, each with who says it", async () => {
        const { host } = await open();
        const order = [...host.querySelectorAll('.panel')].map(panel => panel.classList[1]);
        expect(order).toEqual(['title-card', 'told', 'act', 'told', 'vows', 'told', 'names', 'end']);
        expect(text(host, '.told blockquote')).toEqual(DATA.told.map(line => line.text));
        expect(text(host, '.told figcaption')).toEqual(['Pal', 'Pal', 'Pal']);
    });

    it('ends on the generated name list, in English, and points to Settings for the rest', async () => {
        const { host } = await open();
        expect(text(host, '.names .heading')).toEqual(['story.settings.credits.spriteArtists']);
        expect(text(host, '.name-list li')).toEqual(['Audino', 'Zed']);
        expect(host.querySelector('.name-list')?.getAttribute('lang')).toBe('en');
        expect(text(host, '.end .more')).toEqual(['story.creditsRoll.more']);
    });

    it('scrolls after its hold on the title, stops while paused, and takes it on from where the player left it', async () => {
        const { component, roll, host, settle } = await open();
        layout(roll, 1000, 200);
        component.advance(tuning.startHoldMs);
        expect(roll.scrollTop).toBe(0);
        component.advance(1000);
        expect(roll.scrollTop).toBeCloseTo(tuning.scrollPxPerSec);

        host.querySelector<HTMLButtonElement>('.pause')!.click();
        await settle();
        expect(component.paused()).toBe(true);
        expect(host.querySelector('.pause')?.textContent?.trim()).toBe('story.creditsRoll.resume');
        component.advance(5000);
        expect(roll.scrollTop).toBeCloseTo(tuning.scrollPxPerSec);

        // The player scrolls the paused roll by hand; Resume goes on from there.
        roll.scrollTop = 300;
        host.querySelector<HTMLButtonElement>('.pause')!.click();
        await settle();
        component.advance(1000);
        expect(roll.scrollTop).toBeCloseTo(300 + tuning.scrollPxPerSec);
    });

    it('stops at its end: Pause goes and Continue takes focus, and Continue closes it back into the scene', async () => {
        const { component, roll, host, ref, settle } = await open();
        layout(roll, 260, 200);
        component.advance(tuning.startHoldMs + 10_000);
        await settle();
        expect(component.ended()).toBe(true);
        expect(roll.scrollTop).toBe(60);
        expect(host.querySelector('.pause')).toBeNull();
        const next = host.querySelector<HTMLButtonElement>('.continue')!;
        expect(next.textContent?.trim()).toBe('story.creditsRoll.continue');
        expect(document.activeElement).toBe(next);
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        next.click();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    it('opens on Pause, a plain button: Enter, Space, the pad A and a tap all press it', async () => {
        const { host } = await open();
        const pause = host.querySelector<HTMLButtonElement>('.pause')!;
        expect(pause.tagName).toBe('BUTTON');
        expect(pause.getAttribute('type')).toBe('button');
        expect(pause.hasAttribute('libgamebtn')).toBe(true);
        expect(pause.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(host.querySelectorAll('[cdkFocusInitial]')).toHaveLength(1);
    });

    describe('under Reduce motion', () => {
        it('pages instead of scrolling, one block a page, each held, with Previous and Next', async () => {
            const { host, component, roll, settle } = await open({ reduced: true, fakeClock: true });
            layout(roll, 1000, 200);
            expect(host.getAttribute('data-mode')).toBe('page');
            expect(host.querySelectorAll('.panel')).toHaveLength(1);
            expect(host.querySelector('.panel.title-card')).not.toBeNull();
            // Nothing slides.
            component.advance(60_000);
            expect(roll.scrollTop).toBe(0);

            await vi.advanceTimersByTimeAsync(tuning.pageHoldMs);
            await settle();
            expect(component.page()).toBe(1);
            expect(host.querySelector('.panel.told')).not.toBeNull();

            host.querySelectorAll<HTMLButtonElement>('.chev')[1]!.click();
            await settle();
            expect(host.querySelector('.panel.act')).not.toBeNull();
            host.querySelectorAll<HTMLButtonElement>('.chev')[0]!.click();
            await settle();
            expect(component.page()).toBe(1);
        });

        it('holds the page while paused, and stops on the last page with Continue', async () => {
            const { host, component, settle } = await open({ reduced: true, fakeClock: true });
            host.querySelector<HTMLButtonElement>('.pause')!.click();
            await settle();
            await vi.advanceTimersByTimeAsync(tuning.pageHoldMs * 3);
            expect(component.page()).toBe(0);

            host.querySelector<HTMLButtonElement>('.pause')!.click();
            await settle();
            await vi.advanceTimersByTimeAsync(tuning.pageHoldMs * 20);
            await settle();
            expect(component.ended()).toBe(true);
            expect(host.querySelector('.panel.end')).not.toBeNull();
            expect(host.querySelector('.pause')).toBeNull();
            expect(host.querySelectorAll<HTMLButtonElement>('.chev')[1]!.disabled).toBe(true);
            expect(host.querySelector('.continue')).not.toBeNull();
        });
    });
});
