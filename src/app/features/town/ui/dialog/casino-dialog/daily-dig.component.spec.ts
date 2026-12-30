import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { coinPrizeForDayKey, hashString } from '@singularity/pmd-contracts';
import { DailyDigComponent } from './daily-dig.component';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { DAILY_DIG } from '../../../../../shared/config/daily-dig.config';
import { digSchedule, tierTargets } from '../../../../../shared/lib/minigames/whack-a-mole';
import { hearVisits } from '../../../../../../testing/heard-visits';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The Daily Dig's face, rendered against the REAL en.json — so a renamed or
 * dropped `story.daily.dig.*` key fails here as well as in
 * validate:story-keys, and the accessibility contract is asserted on the DOM
 * that ships.
 *
 * What replaced what: this file used to cover the daily COIN TOSS, whose
 * outcome the server rolled. The three properties it guarded there — refuse
 * offline rather than roll locally, a replay is a re-read, the day the
 * SERVER stamped is the one recorded — went with the claim call when the
 * daily became a skill round (see the file header of `daily-records.ts`).
 * The bounds that replaced them are in `daily-dig-record.spec.ts`; what is
 * left here is the round itself.
 *
 * The clock is faked down to `performance.now()` and
 * `requestAnimationFrame`, which is what makes a ten-second game testable in
 * milliseconds — and is only possible because the rules are in a machine
 * that takes the clock as an argument (`whack-a-mole.spec.ts`).
 */

beforeEach(() =>
    vi.useFakeTimers({
        toFake: [
            'setTimeout',
            'clearTimeout',
            'requestAnimationFrame',
            'cancelAnimationFrame',
            'performance',
        ],
    }),
);
afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
});

const DAY = '2026-09-11';
const POT = coinPrizeForDayKey(DAY)!;
const BOARD = digSchedule(hashString(`dig:${DAY}`));
const TARGETS = tierTargets(BOARD);

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

interface Harness {
    /** A row already stored for today, as `dailyDigResult` returns it. */
    played: { score: number; tier: string; itemId: string | null; money: number } | null;
    pay: boolean;
    pending: boolean;
}

function render(harness: Partial<Harness> = {}) {
    const recordDailyDig = vi.fn(
        async (_round: { dayKey: string; score: number; tier: string; itemId: string | null; money: number; at: string }) => ({
            record: {},
            pay: harness.pay ?? true,
        }),
    );
    // The pot rides the grant ledger, not addToBag: `pay` is true exactly
    // once per day, so a full bag would otherwise leave the prize nowhere to
    // go with the day already spent.
    const grant = vi.fn(async () => (harness.pending ? ('pending' as const) : ('bag' as const)));
    const drain = vi.fn(async () => undefined);
    const earnMoney = vi.fn(async () => 0);
    const markDirty = vi.fn();
    const hears = hearVisits();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DailyDigComponent],
        providers: [
            {
                provide: DailyCycleService,
                useValue: {
                    resolve: async () => ({
                        dayKey: DAY,
                        visitor: { species: 'Pikachu', dexNo: 25, shiny: false },
                        prize: POT,
                        source: 'local' as const,
                    }),
                },
            },
            {
                provide: TownRecordsService,
                useValue: {
                    dailyDigResult: async () => harness.played ?? null,
                    recordDailyDig,
                },
            },
            {
                provide: PortraitLoaderService,
                useValue: {
                    getManifest: async () => null,
                    preloadTraits: async () => undefined,
                    buildImageUrl: () => '',
                },
            },
            { provide: SaveService, useValue: { earnMoney } },
            { provide: ItemGrantService, useValue: { grant, drain } },
            { provide: SyncService, useValue: { markDirty } },
            hears.provider,
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(DailyDigComponent);
    fixture.detectChanges();
    return { fixture, recordDailyDig, grant, drain, earnMoney, markDirty, heard: hears.heard };
}

type Fixture = ReturnType<typeof render>['fixture'];

/** Let the component's own promises settle without moving the clock on. */
async function settle(fixture: Fixture): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
    }
}

async function advance(fixture: Fixture, ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
}

function text(fixture: Fixture, selector: string): string {
    return (
        (fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim() ?? ''
    );
}

function holes(fixture: Fixture): HTMLButtonElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.hole')];
}

function startButton(fixture: Fixture): HTMLButtonElement | null {
    return (
        [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button')]
            .find(button => button.textContent?.trim() === enText('story.daily.dig.start')) ?? null
    );
}

/** Start the round and leave the clock at exactly `atMs` into it. */
async function play(fixture: Fixture, atMs = 0): Promise<void> {
    startButton(fixture)!.click();
    await advance(fixture, DAILY_DIG.countdownMs);
    if (atMs > 0) await advance(fixture, atMs);
}

describe('DailyDigComponent — before the round', () => {
    it("advertises today's pot and what each band costs, in points", async () => {
        const { fixture } = render();
        await settle(fixture);
        expect(text(fixture, '.pot')).toContain(String(POT.money));
        const bands = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.bands li')];
        expect(bands).toHaveLength(3);
        // The promise made before the round: a whole number of points, drawn
        // from THIS board, not a fixed threshold that a thin day cannot meet.
        expect(bands[0].textContent).toContain(String(TARGETS[0].target));
        expect(startButton(fixture)).not.toBeNull();
    });

    it('never starts the clock on its own (SC 2.2.1: the limit begins on a press)', async () => {
        const { fixture } = render();
        await settle(fixture);
        // Ten seconds of wall clock with nobody pressing anything.
        await advance(fixture, DAILY_DIG.durationMs * 2);
        expect(startButton(fixture), 'the round is still waiting to be started').not.toBeNull();
        expect(text(fixture, '.clock')).toBe(
            enText('story.daily.dig.time').replace('{{s}}', '10.0'),
        );
    });

    it('is a real grid: nine labelled cells, arrows owned by @angular/aria', async () => {
        const { fixture } = render();
        await settle(fixture);
        const board = (fixture.nativeElement as HTMLElement).querySelector('.board')!;
        expect(board.getAttribute('role')).toBe('grid');
        expect(board.getAttribute('aria-label')).toBe(enText('story.daily.dig.board'));
        const cells = holes(fixture);
        expect(cells).toHaveLength(DAILY_DIG.holes);
        expect(cells[4].getAttribute('aria-label')).toBe(
            enText('story.daily.dig.hole.empty').replace('{{n}}', '5'),
        );
        for (const cell of cells) expect(cell.tagName).toBe('BUTTON');
    });

    it('opens on the spent state when today is already played, with nothing to press', async () => {
        const { fixture } = render({
            played: { score: 12, tier: 'silver', itemId: null, money: POT.money },
        });
        await settle(fixture);
        expect(text(fixture, '.notice')).toContain('12');
        expect(text(fixture, '.notice')).toContain(String(POT.money));
        expect(startButton(fixture), 'a spent day offers nothing to press').toBeNull();
    });
});

describe('DailyDigComponent — the round', () => {
    it('counts 3-2-1 down out loud before the clock moves', async () => {
        const { fixture } = render();
        await settle(fixture);
        startButton(fixture)!.click();
        await advance(fixture, 0);
        expect(text(fixture, '.notice')).toBe(
            enText('story.daily.dig.countdown').replace('{{n}}', '3'),
        );
        expect(text(fixture, '.clock')).toBe(
            enText('story.daily.dig.countdown').replace('{{n}}', '3'),
        );
        await advance(fixture, DAILY_DIG.countdownMs);
        expect(text(fixture, '.notice')).toBe(enText('story.daily.dig.go'));
    });

    it('raises the scheduled mole and scores a hit on it', async () => {
        const { fixture } = render();
        await settle(fixture);
        const first = BOARD.pops[0];
        await play(fixture, first.upMs + 50);

        const cell = holes(fixture)[first.hole];
        expect(cell.getAttribute('aria-label')).toBe(
            enText(`story.daily.dig.hole.${first.kind}`).replace('{{n}}', String(first.hole + 1)),
        );
        cell.click();
        fixture.detectChanges();
        expect(text(fixture, '.score')).not.toBe(
            enText('story.daily.dig.score').replace('{{score}}', '0'),
        );
    });

    it('scores nothing for an empty hole, and says nothing mid-round', async () => {
        const { fixture } = render();
        await settle(fixture);
        const first = BOARD.pops[0];
        await play(fixture, first.upMs + 50);
        // Some hole that is definitely not the one with a mole in it.
        const empty = holes(fixture).findIndex(
            cell => !cell.classList.contains('up'),
        );
        holes(fixture)[empty].click();
        fixture.detectChanges();
        expect(text(fixture, '.score')).toBe(
            enText('story.daily.dig.score').replace('{{score}}', '0'),
        );
        // A judgement announced every half second would bury the result.
        expect(text(fixture, '.notice')).toBe(enText('story.daily.dig.go'));
    });

    it('takes 1-9 as an accelerator, so a keyboard round is about the moles', async () => {
        const { fixture } = render();
        await settle(fixture);
        const first = BOARD.pops[0];
        await play(fixture, first.upMs + 50);
        (fixture.nativeElement as HTMLElement)
            .querySelector('.board')!
            .dispatchEvent(
                new KeyboardEvent('keydown', { key: String(first.hole + 1), bubbles: true }),
            );
        fixture.detectChanges();
        expect(text(fixture, '.score')).not.toBe(
            enText('story.daily.dig.score').replace('{{score}}', '0'),
        );
    });

    it('stops at the horn and announces the result in a live region', async () => {
        const { fixture } = render();
        await settle(fixture);
        await play(fixture, DAILY_DIG.durationMs + 100);
        await settle(fixture);

        const region = (fixture.nativeElement as HTMLElement).querySelector('.notice')!;
        expect(region.getAttribute('role')).toBe('status');
        expect(region.getAttribute('aria-live')).toBe('polite');
        expect(region.textContent).toContain(String(BOARD.pops.length));
        expect(startButton(fixture), 'the day is spent').toBeNull();
        expect(holes(fixture).some(cell => cell.classList.contains('up'))).toBe(false);
    });
});

describe('DailyDigComponent — what a round pays', () => {
    /** Play the whole board perfectly, whacking each mole as it comes up. */
    async function perfectRound(fixture: Fixture): Promise<void> {
        startButton(fixture)!.click();
        await advance(fixture, DAILY_DIG.countdownMs);
        let at = 0;
        for (const pop of BOARD.pops) {
            await advance(fixture, pop.upMs + 20 - at);
            at = pop.upMs + 20;
            holes(fixture)[pop.hole].click();
        }
        await advance(fixture, DAILY_DIG.durationMs - at + 100);
        await settle(fixture);
    }

    it('records the round before crediting it, and credits exactly once', async () => {
        const { fixture, recordDailyDig, grant, earnMoney, markDirty } = render();
        await settle(fixture);
        await perfectRound(fixture);

        expect(recordDailyDig).toHaveBeenCalledTimes(1);
        const round = recordDailyDig.mock.calls[0][0];
        expect(round.dayKey).toBe(DAY);
        expect(round.tier).toBe('gold');
        expect(round.score).toBeGreaterThanOrEqual(TARGETS[0].target);
        // The day key IS the grant id — the same pay-once bound, durable.
        expect(grant).toHaveBeenCalledWith(
            expect.objectContaining({ id: `dig:${DAY}`, itemId: POT.itemId, interactive: false }),
        );
        expect(earnMoney).toHaveBeenCalledExactlyOnceWith(POT.money);
        expect(markDirty).toHaveBeenCalled();
    });

    it('credits nothing when the record says the day was already paid', async () => {
        const { fixture, grant, earnMoney } = render({ pay: false });
        await settle(fixture);
        await perfectRound(fixture);
        expect(grant).not.toHaveBeenCalled();
        expect(earnMoney).not.toHaveBeenCalled();
    });

    it('still records a round that scored nothing — the day is spent either way', async () => {
        const { fixture, recordDailyDig, grant, earnMoney } = render({ pay: false });
        await settle(fixture);
        await play(fixture, DAILY_DIG.durationMs + 100);
        await settle(fixture);

        expect(recordDailyDig).toHaveBeenCalledWith(
            expect.objectContaining({ dayKey: DAY, score: 0, tier: 'none', itemId: null, money: 0 }),
        );
        expect(grant).not.toHaveBeenCalled();
        expect(earnMoney).not.toHaveBeenCalled();
    });

    it('offers room for a pending prize only after the round is over', async () => {
        const { fixture, drain } = render({ pending: true });
        await settle(fixture);
        startButton(fixture)!.click();
        await advance(fixture, DAILY_DIG.countdownMs + BOARD.pops[0].upMs + 20);
        expect(drain).not.toHaveBeenCalled();
        await perfectRoundTail(fixture);
        expect(drain).toHaveBeenCalledExactlyOnceWith({ interactive: true });
    });

    /** Finish a round already in progress, hitting whatever is left. */
    async function perfectRoundTail(fixture: Fixture): Promise<void> {
        let at = BOARD.pops[0].upMs + 20;
        for (const pop of BOARD.pops) {
            if (pop.upMs + 20 < at) {
                holes(fixture)[pop.hole].click();
                continue;
            }
            await advance(fixture, pop.upMs + 20 - at);
            at = pop.upMs + 20;
            holes(fixture)[pop.hole].click();
        }
        await advance(fixture, DAILY_DIG.durationMs - at + 100);
        await settle(fixture);
    }
});

describe('DailyDigComponent — the accessibility promises in the stylesheet', () => {
    // Source-level, because jsdom resolves neither the pane `zoom` nor a
    // media query into a used value. Both of these are claims the component
    // doc makes, and both are one careless edit from being false.
    // Same cwd dance as the en.json lookup above: specs run from the app
    // root locally and from the monorepo root in CI.
    const SOURCE = readFileSync(
        ['', 'apps/pmd-online']
            .map(prefix =>
                join(
                    process.cwd(),
                    prefix,
                    'src/app/features/town/ui/dialog/casino-dialog/daily-dig.component.ts',
                ),
            )
            .find(existsSync)!,
        'utf8',
    );

    it('keeps every hole size above the 24px target-size floor', () => {
        // The hole is one square sized by `--dig-cell`, which steps down as
        // the window gets shorter. 24 / MIN_UI_MAGNIFICATION (1.3) ≈ 18.5
        // authored px is the floor, so EVERY declared step has to clear it —
        // a future step added for some tiny window is exactly the edit this
        // is here to catch.
        const rule = /\.hole\s*\{([^}]*)\}/.exec(SOURCE);
        expect(rule, 'the hole must be styled as one rule').not.toBeNull();
        expect(rule![1]).toMatch(/width:\s*var\(--dig-cell\)/);
        expect(rule![1]).toMatch(/height:\s*var\(--dig-cell\)/);
        // Every authored px in the `--dig-cell` declaration — both clamp
        // bounds — has to clear the floor, so a future edit that widens the
        // range downwards fails here rather than shipping a 20px target.
        const declaration = /--dig-cell:([^;]*);/.exec(SOURCE);
        expect(declaration, 'no --dig-cell declaration found to audit').not.toBeNull();
        const lengths = [...declaration![1].matchAll(/(\d+)px/g)].map(m => Number(m[1]));
        expect(lengths.length).toBeGreaterThan(0);
        for (const length of lengths) expect(length).toBeGreaterThanOrEqual(24);
        // And the dvh it tracks must carry the pane-zoom correction, or the
        // whole thing is right at exactly one magnification.
        expect(declaration![1]).toMatch(/dvh\s*\*\s*var\(--ui-dialog-zoom-inv/);
    });

    it('drops the rise animation under prefers-reduced-motion', () => {
        expect(SOURCE).toMatch(
            /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.mole\s*\{\s*animation:\s*none;/,
        );
    });
});

describe('DailyDigComponent — the visit, for the player numbers', () => {
    it('is one round with no winner once the clock runs out', async () => {
        const { fixture, heard } = render();
        await settle(fixture);
        await play(fixture, DAILY_DIG.durationMs + 100);
        await settle(fixture);
        expect(heard).toEqual([]);
        fixture.destroy();
        expect(heard).toEqual([{ game: 'daily-dig', end: 'done', rounds: 1, players: 1 }]);
    });

    it('is left when the tab closes in the middle of the round', async () => {
        const { fixture, heard } = render();
        await settle(fixture);
        await play(fixture, 1_000);
        fixture.destroy();
        expect(heard).toEqual([{ game: 'daily-dig', end: 'left', rounds: 0, players: 1 }]);
    });

    it('is none when nothing was dug', async () => {
        const { fixture, heard } = render();
        await settle(fixture);
        fixture.destroy();
        expect(heard).toEqual([]);
    });
});
