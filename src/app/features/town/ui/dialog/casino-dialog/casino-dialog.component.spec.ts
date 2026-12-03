import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../../testing/fakes/translation';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasinoService } from '../../../services/casino.service';
import type { CasinoSnapshot } from '../../../services/casino.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { blackjackRound } from '../../../../../shared/lib/minigames/casino';
import { CasinoDialogComponent } from './casino-dialog.component';
import { DailyDigComponent } from './daily-dig.component';

/**
 * The owner, 2026-09-29: "blackjack immediately begins when talking to
 * meowth which stops you from going to other tabs." These open the REAL
 * dialog through `DialogService`, the way Meowth's station does; only the
 * Dig is a stand-in (it has its own spec, and six services of its own).
 */
@Component({ selector: 'app-daily-dig', template: '<p class="dig-stub">dig</p>' })
class DigStub {}

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    document.querySelectorAll('.cdk-overlay-container').forEach(el => el.remove());
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
});

async function open(state: CasinoSnapshot) {
    const start = vi.fn(async () => ({ ...state, ok: true }));
    const act = vi.fn(async () => ({ ...state, ok: true }));
    const snapshot = vi.fn(async () => state);
    TestBed.configureTestingModule({
        providers: [
            { provide: CasinoService, useValue: { snapshot, start, act } },
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                },
            },
        ],
    });
    TestBed.overrideComponent(CasinoDialogComponent, {
        remove: { imports: [DailyDigComponent] },
        add: { imports: [DigStub] },
    });
    // jsdom has no layout: without a client rect the CDK's first-tabbable
    // autofocus sees nothing visible and parks focus on the container.
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(
        () => [new DOMRect(0, 0, 1, 1)] as unknown as DOMRectList,
    );
    TestBed.inject(DialogService).open(CasinoDialogComponent);
    const app = TestBed.inject(ApplicationRef);
    await app.whenStable();
    const pane = document.querySelector<HTMLElement>('.pmd-dialog-pane')!;
    const tab = (key: string) =>
        [...pane.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(el =>
            el.textContent?.includes(`tab.${key}`),
        )!;
    const choose = async (key: string) => {
        tab(key).click();
        await app.whenStable();
    };
    const commands = () =>
        [...pane.querySelectorAll<HTMLButtonElement>('.frame-foot .actions button')].map(b =>
            b.textContent!.trim().replace('story.casino.', '').replace(/ \{.*\}$/, ''),
        );
    return { pane, tab, choose, commands, start, act, snapshot };
}

describe('opening Meowth’s counter', () => {
    it('deals nothing: an empty felt, Deal waiting, and focus on the tab strip', async () => {
        const { pane, tab, commands, start, act } = await open({ money: 5_000, round: null });
        expect(tab('blackjack').getAttribute('aria-selected')).toBe('true');
        expect(document.activeElement).toBe(tab('blackjack'));
        expect(pane.querySelectorAll('app-casino-card')).toHaveLength(0);
        expect(pane.querySelector('.idle')).not.toBeNull();
        expect(commands()).toEqual(['deal']);
        expect(start).not.toHaveBeenCalled();
        expect(act).not.toHaveBeenCalled();
    });

    it('switches freely between every tab before a hand is dealt', async () => {
        const { pane, tab, choose, commands, start } = await open({ money: 5_000, round: null });
        await choose('coin');
        expect(tab('coin').getAttribute('aria-selected')).toBe('true');
        expect(commands()).toEqual(['bet-heads', 'bet-tails']);
        expect(pane.textContent).not.toContain('resume-other');
        await choose('dig');
        expect(pane.querySelector('.dig-stub')).not.toBeNull();
        expect(pane.querySelector('app-casino-table')).toBeNull();
        await choose('blackjack');
        expect(commands()).toEqual(['deal']);
        expect(pane.querySelectorAll('app-casino-card')).toHaveLength(0);
        expect(start).not.toHaveBeenCalled();
    });

    it('gives each paid tab its own table, so a stake set on one does not follow to the other', async () => {
        const { pane, choose } = await open({ money: 5_000, round: null });
        pane.querySelectorAll<HTMLButtonElement>('.quick button')[1].click(); // 1,000
        await TestBed.inject(ApplicationRef).whenStable();
        expect(pane.querySelector('.bet label')!.textContent).toContain('1,000');
        await choose('coin');
        expect(pane.querySelector('.bet label')!.textContent).toContain('"amount":"100"');
    });

    it('keeps today’s rule for a paid hand in progress: it resumes, and the coin waits for it', async () => {
        const round = blackjackRound(1, 100, [10, 8, 7, 9, 2]);
        expect(round.outcome).toBeUndefined();
        const { pane, choose, commands, start } = await open({ money: 900, round });
        expect(commands()).toEqual(['hit', 'stand', 'double', 'split']);
        expect(pane.querySelectorAll('app-casino-card').length).toBeGreaterThan(0);
        expect(pane.querySelector('.bet')).toBeNull();
        // Leaving the tab is allowed and costs nothing; the coin refuses a
        // second wager while the first is unfinished (doc 34).
        await choose('coin');
        expect(pane.textContent).toContain('resume-other');
        expect(commands()).toEqual([]);
        await choose('blackjack');
        expect(commands()).toEqual(['hit', 'stand', 'double', 'split']);
        expect(start).not.toHaveBeenCalled();
    });
});
