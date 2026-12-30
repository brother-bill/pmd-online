import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import { hearVisits } from '../../../../../../testing/heard-visits';
import { fakeCrashReports } from '../../../../../../testing/fake-crash-reports';
import {
    revealedClues,
    sentryDutyDef,
    sentryDutyMaxScore,
    sentryDutyReward,
    sentryDutySeed,
    type SentryDutyState,
} from '../../../lib/sentry-duty/sentry-duty';
import { SENTRY_DUTY_FOOTPRINT_PRINTS } from '../../../lib/sentry-duty/sentry-duty-footprints';
import {
    SENTRY_DUTY_GRANT_SOURCE,
    SENTRY_FOOTPRINTS,
    SENTRY_SILHOUETTES,
    SentryDutyDialogComponent,
    type SentryDutyOutcome,
} from './sentry-duty-dialog.component';

/**
 * Sentry Duty's dialog (doc 87 §5) against the REAL en.json and the REAL
 * `DialogService`, with the save, the grant ledger and the clock stood in.
 * What it is accountable for: the watch plays to the engine's rules with no
 * timer, every result lands in the one `role="status"` region with
 * Loudred's shout, one watch a day pays (recorded under `ticketDay`'s
 * `sentry-duty` key, through the grant paths with an explicit source) and
 * every later one is practice, and all three input worlds reach the cards.
 */

const DAY = '2026-12-13';
const HERO = 'hero-roster-id';
const ROSTER = ['Pikachu', 'Eevee', 'Bulbasaur', 'Charmander', 'Squirtle', 'Machop', 'Geodude', 'Psyduck'];

/** What the stand-in painter hands back: an inked PNG that names nobody. */
const INKED = 'data:image/png;base64,iVBORw0KGgo=';

/** What the stand-in footprint repaint hands back: a print that names nobody. */
const PRINTED = 'data:image/png;base64,UFJJTlQ=';

/** jsdom has no layout: give every element an offset parent so the roving nav sees the controls. */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

/** A town-records doc holding only the ticketDay map this dialog reads and writes. */
function townWith(ticketDay: PmdTownRecords['ticketDay']): PmdTownRecords {
    return {
        id: 'main',
        ticketDay,
        pendingRegistrations: [],
        pendingReleases: [],
        pendingRunReports: [],
        pendingPrizes: [],
    };
}

/** The deal the dialog will show for today's paid watch, computed independently. */
function todaysDeal(): SentryDutyState {
    return sentryDutyDef(ROSTER).init(sentryDutySeed(DAY, HERO), 1);
}

describe('Sentry Duty dialog', () => {
    let service: DialogService;
    let hears: ReturnType<typeof hearVisits>;
    let town: PmdTownRecords;
    let closed: SentryDutyOutcome | undefined | 'pending';
    let instance: SentryDutyDialogComponent;
    let restoreVisibility: () => void;
    let reduceMotion: ReturnType<typeof signal<boolean>>;
    /** The canvas painter stood in (jsdom has no canvas): species → its inked shape, or null for none. */
    let silhouettes: ReturnType<typeof vi.fn<(species: string) => Promise<string | null>>>;
    /** The footprint repaint stood in: CDN key → the repainted print, or null when it cannot be had. */
    let footprints: ReturnType<typeof vi.fn<(key: string) => Promise<string | null>>>;
    const save = {
        getProfile: vi.fn(async () => ({ id: 'main', heroRosterId: HERO })),
        getRoster: vi.fn(async () => ROSTER.map((species, index) => ({ id: `r${index}`, species }))),
        getTownRecords: vi.fn(async () => town),
        mutateTownRecords: vi.fn(
            async <T>(mutate: (current: PmdTownRecords) => { patch: Partial<PmdTownRecords>; result: T }) => {
                const { patch, result } = mutate(town);
                town = { ...town, ...patch };
                return result;
            },
        ),
        earnMoney: vi.fn(async (amount: number) => amount),
        awardRp: vi.fn(async () => ({ oldRp: 0, newRp: 0, crossed: [] })),
    };
    const grants = {
        grant: vi.fn(async () => 'bag' as const),
        drain: vi.fn(async () => []),
    };
    const sync = { markDirty: vi.fn() };

    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }

    /** Let the save reads and writes settle, then render. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 5; i++) await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 0));
        tick();
    }

    function pane(): HTMLElement {
        const element = document.querySelector<HTMLElement>('cdk-dialog-container');
        expect(element).not.toBeNull();
        return element!;
    }

    function text(selector: string): string {
        return pane().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    }

    function cards(): HTMLButtonElement[] {
        return [...pane().querySelectorAll<HTMLButtonElement>('button.choice')];
    }

    function card(species: string): HTMLButtonElement {
        const found = cards().find(button => button.querySelector('.choice-name')?.textContent?.trim() === species);
        expect(found, `no card for ${species}`).toBeTruthy();
        return found!;
    }

    function button(selector: string): HTMLButtonElement {
        const found = pane().querySelector<HTMLButtonElement>(selector);
        expect(found, selector).not.toBeNull();
        return found!;
    }

    async function open(): Promise<void> {
        closed = 'pending';
        const ref = service.open<SentryDutyDialogComponent, never, SentryDutyOutcome>(SentryDutyDialogComponent);
        instance = ref.componentInstance!;
        ref.closed.subscribe(value => {
            closed = value;
        });
        tick();
        await instance.ready;
        await settle();
    }

    async function startWatch(): Promise<void> {
        button('[data-sentry-start]').click();
        await settle();
    }

    /** Name every visitor right on the first clue. */
    async function playPerfect(deal: SentryDutyState): Promise<void> {
        for (const visitor of deal.visitors) {
            card(visitor.answer).click();
            tick();
        }
        await settle();
    }

    /** Name every visitor right, reading the answers off the dialog's own deal. */
    async function playOut(): Promise<void> {
        for (let i = 0; i < BALANCE.sentryDutyVisitors; i++) {
            const state = (instance as unknown as { state: () => SentryDutyState }).state();
            card(state.visitors[state.current].answer).click();
            tick();
        }
        await settle();
    }

    beforeEach(() => {
        hears = hearVisits();
        town = townWith({ dojo: { day: DAY, earned: 2 } });
        reduceMotion = signal(false);
        silhouettes = vi.fn(async () => INKED);
        footprints = vi.fn(async () => PRINTED);
        for (const fn of [...Object.values(save), ...Object.values(grants), sync.markDirty]) fn.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: HttpClient, useValue: {} },
                hears.provider,
                { provide: ServerClock, useValue: { gameDay: () => DAY } },
                { provide: SaveService, useValue: save },
                { provide: ItemGrantService, useValue: grants },
                { provide: SyncService, useValue: sync },
                { provide: UiSettingsService, useValue: { reduceMotion } },
                { provide: CrashReportService, useValue: fakeCrashReports() },
                { provide: SENTRY_SILHOUETTES, useValue: (species: string) => silhouettes(species) },
                { provide: SENTRY_FOOTPRINTS, useValue: (key: string) => footprints(key) },
            ],
        });
        service = TestBed.inject(DialogService);
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    describe('the visit, for the player numbers', () => {
        it('counts the watches stood, and none of them has a winner', async () => {
            await open();
            await startWatch();
            await playOut();
            button('[data-sentry-again]').click();
            await settle();
            await playOut();
            service.closeAll();
            tick();
            expect(hears.heard).toEqual([{ game: 'sentry-duty', end: 'done', rounds: 2, players: 1 }]);
        });

        it('is left when the player goes in the middle of a watch, and none when they said not now', async () => {
            await open();
            await startWatch();
            service.closeAll();
            tick();
            await open();
            service.closeAll();
            tick();
            expect(hears.heard).toEqual([{ game: 'sentry-duty', end: 'left', rounds: 0, players: 1 }]);
        });
    });

    describe('the offer', () => {
        it("opens on Sentret's offer and today's paid watch, with Start focused", async () => {
            await open();
            expect(text('.speaker')).toContain(enText('story.sentry_duty.sentret.offer'));
            expect(text('.rules')).toBe(enText('story.sentry_duty.ui.rules'));
            expect(text('.pay')).toBe(enText('story.sentry_duty.ui.paid'));
            expect(document.activeElement).toBe(button('[data-sentry-start]'));
            // Opening takes nothing: the day is only taken when the watch starts.
            expect(save.mutateTownRecords).not.toHaveBeenCalled();
        });

        it('closes with nothing when the player says not now', async () => {
            await open();
            const notNow = [...pane().querySelectorAll<HTMLButtonElement>('button')].find(
                candidate => candidate.textContent?.trim() === enText('story.sentry_duty.ui.not_now'),
            );
            expect(notNow).toBeTruthy();
            notNow!.click();
            tick();
            expect(closed).toBeUndefined();
            expect(town.ticketDay?.['sentry-duty']).toBeUndefined();
        });
    });

    describe('the watch', () => {
        it("deals today's seeded visitors, four cards, and announces the first", async () => {
            await open();
            await startWatch();
            const deal = todaysDeal();
            const first = deal.visitors[0];
            expect(cards().map(b => b.querySelector('.choice-name')?.textContent?.trim())).toEqual(first.choices);
            for (const c of cards()) {
                expect(c.hasAttribute('libgamebtn')).toBe(true);
                expect(c.getAttribute('variant')).toBe('card');
            }
            const status = pane().querySelector('[role="status"]')!;
            expect(status.textContent).toContain(enInstant('story.sentry_duty.ui.visitor', { visitor: 1, total: BALANCE.sentryDutyVisitors }));
            expect(pane().querySelectorAll('.clue')).toHaveLength(1);
            expect(document.activeElement).toBe(cards()[0]);
        });

        it('rules out a wrong name, keeps it focusable, and shows the next clue', async () => {
            await open();
            await startWatch();
            const first = todaysDeal().visitors[0];
            const wrong = first.choices.find(name => name !== first.answer)!;
            const target = card(wrong);
            target.focus();
            target.click();
            tick();
            expect(target.getAttribute('aria-disabled')).toBe('true');
            expect(target.getAttribute('aria-label')).toBe(enInstant('story.sentry_duty.cell.ruled_out', { species: wrong }));
            expect(document.activeElement).toBe(target);
            expect(pane().querySelectorAll('.clue')).toHaveLength(2);
            expect(text('[role="status"]')).toContain(enInstant('story.sentry_duty.result.wrong', { species: wrong }));

            // Pressing it again does nothing: no third clue.
            target.click();
            tick();
            expect(pane().querySelectorAll('.clue')).toHaveLength(2);
        });

        it("has Loudred shout each answer in its result line, with the points and the score", async () => {
            await open();
            await startWatch();
            const first = todaysDeal().visitors[0];
            card(first.answer).click();
            tick();
            const status = text('[role="status"]');
            expect(status).toContain(enInstant('story.sentry_duty.loudred.shout', { species: first.answer }));
            expect(status).toContain(enInstant('story.sentry_duty.result.points', { points: 3 }));
            expect(status).toContain(enInstant('story.sentry_duty.result.score', { score: 3, max: sentryDutyMaxScore() }));
            expect(status).toContain(enInstant('story.sentry_duty.ui.visitor', { visitor: 2, total: BALANCE.sentryDutyVisitors }));
        });

        it('pays nothing for the last choice standing', async () => {
            await open();
            await startWatch();
            const first = todaysDeal().visitors[0];
            for (const name of first.choices.filter(choice => choice !== first.answer)) {
                card(name).click();
                tick();
            }
            card(first.answer).click();
            tick();
            expect(text('[role="status"]')).toContain(enText('story.sentry_duty.result.none'));
        });

        it('runs on no clock: a visitor waits as long as the player thinks', async () => {
            await open();
            await startWatch();
            const before = text('.clues');
            await new Promise(resolve => setTimeout(resolve, 50));
            tick();
            expect(text('.clues')).toBe(before);
            expect(pane().querySelector('[role="timer"], progress, .timer')).toBeNull();
        });
    });

    describe('the daily reward', () => {
        it("takes today under ticketDay's sentry-duty key when the paid watch starts", async () => {
            await open();
            await startWatch();
            expect(town.ticketDay).toEqual({ dojo: { day: DAY, earned: 2 }, 'sentry-duty': { day: DAY, earned: 1 } });
            expect(grants.grant).not.toHaveBeenCalled();
        });

        it('pays a finished paid watch once, through the grant paths, with an explicit source', async () => {
            await open();
            await startWatch();
            const deal = todaysDeal();
            await playPerfect(deal);
            const reward = sentryDutyReward(sentryDutyMaxScore());
            expect(grants.grant).toHaveBeenCalledTimes(1);
            expect(grants.grant).toHaveBeenCalledWith({
                id: `sentry-duty:${DAY}`,
                itemId: reward.itemId,
                source: SENTRY_DUTY_GRANT_SOURCE,
                interactive: false,
            });
            expect(SENTRY_DUTY_GRANT_SOURCE).toBe('sentry');
            expect(enText('story.grant.from.sentry')).toBeTruthy();
            expect(save.earnMoney).toHaveBeenCalledWith(reward.poke);
            expect(save.awardRp).toHaveBeenCalledWith(reward.rankPoints);
            expect(sync.markDirty).toHaveBeenCalled();
            expect(text('.summary')).toContain(enInstant('story.sentry_duty.done.score', { score: sentryDutyMaxScore(), max: sentryDutyMaxScore() }));
            expect(text('.summary')).toContain(
                enInstant('story.sentry_duty.done.paid', { poke: reward.poke, item: getItemDef(reward.itemId)?.name ?? reward.itemId }),
            );
            expect(text('[role="status"]')).toContain(enText('story.sentry_duty.end.done'));
            expect(document.activeElement).toBe(button('[data-sentry-again]'));

            button('[data-sentry-again]').click();
            await settle();
            // The next watch is practice: a different deal, and no second claim.
            expect(text('[role="status"]')).toContain(enText('story.sentry_duty.ui.practice_start'));
            const practiceFirst = cards().map(b => b.querySelector('.choice-name')?.textContent?.trim());
            expect(save.mutateTownRecords).toHaveBeenCalledTimes(1);
            expect(practiceFirst).not.toEqual(deal.visitors[0].choices);
        });

        it('pays nothing for a practice watch, and says so up front', async () => {
            town = townWith({ 'sentry-duty': { day: DAY, earned: 1 } });
            await open();
            expect(text('.pay')).toBe(enText('story.sentry_duty.ui.practice'));
            expect(text('.speaker')).toContain(enText('story.sentry_duty.sentret.practice'));
            await startWatch();
            expect(save.mutateTownRecords).not.toHaveBeenCalled();
            await playOut();
            expect(grants.grant).not.toHaveBeenCalled();
            expect(save.earnMoney).not.toHaveBeenCalled();
            expect(save.awardRp).not.toHaveBeenCalled();
            expect(text('.summary')).toContain(enText('story.sentry_duty.done.practice'));
        });

        it('falls back to practice when another tab took the day first', async () => {
            await open();
            town = { ...town, ticketDay: { 'sentry-duty': { day: DAY, earned: 1 } } };
            await startWatch();
            expect(text('[role="status"]')).toContain(enText('story.sentry_duty.ui.practice_start'));
            await playOut();
            expect(grants.grant).not.toHaveBeenCalled();
            expect(text('.summary')).toContain(enText('story.sentry_duty.done.practice'));
        });
    });

    describe('input worlds and motion', () => {
        it('names a visitor with Enter and with Space on a focused card', async () => {
            await open();
            await startWatch();
            const deal = todaysDeal();
            expect(pressActivationKey(card(deal.visitors[0].answer), 'Enter')).toBe(true);
            tick();
            expect(text('[role="status"]')).toContain(enInstant('story.sentry_duty.loudred.shout', { species: deal.visitors[0].answer }));
            expect(pressActivationKey(card(deal.visitors[1].answer), ' ')).toBe(true);
            tick();
            expect(text('[role="status"]')).toContain(enInstant('story.sentry_duty.loudred.shout', { species: deal.visitors[1].answer }));
        });

        it('reaches the cards from a controller (d-pad + A)', async () => {
            await open();
            await startWatch();
            const pad = TestBed.inject(LibGamepadService);
            pad.setVirtualButton(LibGamepadButton.DPAD_RIGHT, true);
            pad.setVirtualButton(LibGamepadButton.DPAD_RIGHT, false);
            tick();
            expect(pane().contains(document.activeElement)).toBe(true);
            const clues = pane().querySelectorAll('.clue').length;
            const before = text('[role="status"]');
            pad.setVirtualButton(LibGamepadButton.A, true);
            pad.setVirtualButton(LibGamepadButton.A, false);
            tick();
            // A pressed whatever card the pad was on: a result line or a new clue.
            expect(text('[role="status"]') !== before || pane().querySelectorAll('.clue').length !== clues).toBe(true);
        });

        it('takes the day once when Start is pressed twice', async () => {
            await open();
            const start = button('[data-sentry-start]');
            start.click();
            start.click();
            await settle();
            expect(save.mutateTownRecords).toHaveBeenCalledTimes(1);
            expect(text('[role="status"]')).not.toContain(enText('story.sentry_duty.ui.practice_start'));
        });

        it('lets each visitor walk in, and skips the walk under reduced motion', async () => {
            await open();
            await startWatch();
            const firstShape = pane().querySelector('.visitor .walk-in');
            expect(firstShape).not.toBeNull();
            card(todaysDeal().visitors[0].answer).click();
            tick();
            // The next visitor is a new element, so its walk plays again.
            const secondShape = pane().querySelector('.visitor .walk-in');
            expect(secondShape).not.toBeNull();
            expect(secondShape).not.toBe(firstShape);
            reduceMotion.set(true);
            tick();
            expect(pane().querySelector('.visitor .walk-in')).toBeNull();
        });

        it("shows the silhouette's slot only beside the clue that carries it", async () => {
            await open();
            await startWatch();
            const state = (instance as unknown as { state: () => SentryDutyState }).state();
            expect(revealedClues(state).some(clue => clue.silhouette)).toBe(true);
            expect(pane().querySelector('.visitor')?.getAttribute('aria-hidden')).toBe('true');
        });
    });

    describe('the silhouette (owner 2026-12-19: a black square, and a drag showed the portrait)', () => {
        /** Every attribute value under the gate's visitor box. */
        function visitorAttributes(): string[] {
            const box = pane().querySelector('.visitor')!;
            return [box, ...box.querySelectorAll('*')].flatMap(node => [...node.attributes].map(attr => `${attr.name}=${attr.value}`));
        }

        it("draws each visitor's painted sprite shape, asked for by species, in the order they come", async () => {
            await open();
            await startWatch();
            const deal = todaysDeal();
            expect(silhouettes.mock.calls.map(([species]) => species)).toEqual([...new Set(deal.visitors.map(v => v.answer))]);
            const shape = pane().querySelector<HTMLImageElement>('.visitor img.silhouette');
            expect(shape).not.toBeNull();
            expect(shape!.getAttribute('src')).toBe(INKED);
            expect(pane().querySelector('.visitor .silhouette-blank')).toBeNull();
        });

        it('cannot be dragged, and no attribute names the species', async () => {
            await open();
            await startWatch();
            const shape = pane().querySelector<HTMLImageElement>('.visitor img.silhouette')!;
            expect(shape.getAttribute('draggable')).toBe('false');
            expect(shape.getAttribute('alt')).toBe('');
            expect(shape.hasAttribute('title')).toBe(false);
            // The whole pool, not just the answer: a choice named there would be a hint too.
            expect(visitorAttributes().length).toBeGreaterThan(0);
            for (const attribute of visitorAttributes()) {
                for (const species of ROSTER) expect(attribute.toLowerCase()).not.toContain(species.toLowerCase());
            }
        });

        it('keeps the blank shape for a visitor with no sprite', async () => {
            silhouettes = vi.fn(async () => null);
            await open();
            await startWatch();
            expect(pane().querySelector('.visitor .silhouette-blank')).not.toBeNull();
            expect(pane().querySelector('.visitor img')).toBeNull();
        });

        it('keeps the blank shape when the painter fails', async () => {
            silhouettes = vi.fn(async () => {
                throw new Error('atlas failed');
            });
            await open();
            await startWatch();
            expect(pane().querySelector('.visitor .silhouette-blank')).not.toBeNull();
        });
    });

    describe('the footprint (owner 2026-12-20: beside the silhouette, blanks for a visitor that leaves none)', () => {
        function currentState(): SentryDutyState {
            return (instance as unknown as { state: () => SentryDutyState }).state();
        }

        /** Name every visitor right until `species` is at the gate. */
        async function walkTo(species: string): Promise<void> {
            for (let i = 0; i < BALANCE.sentryDutyVisitors; i++) {
                const state = (instance as unknown as { state: () => SentryDutyState }).state();
                const answer = state.visitors[state.current].answer;
                if (answer === species) break;
                card(answer).click();
                tick();
            }
            await settle();
            const state = (instance as unknown as { state: () => SentryDutyState }).state();
            expect(state.visitors[state.current].answer).toBe(species);
        }

        it('draws the print on its sand card beside the silhouette, on the first clue', async () => {
            await open();
            await startWatch();
            await walkTo('Pikachu');
            const box = pane().querySelector('.footprint');
            expect(box).not.toBeNull();
            expect(box!.getAttribute('aria-hidden')).toBe('true');
            expect(box!.previousElementSibling?.classList.contains('visitor')).toBe(true);
            expect(pane().querySelectorAll('.clue')).toHaveLength(1);
            const print = box!.querySelector<HTMLImageElement>('.sand img.print');
            expect(print?.getAttribute('src')).toBe(PRINTED);
            expect(print?.getAttribute('alt')).toBe('');
            expect(print?.getAttribute('draggable')).toBe('false');
            expect(box!.querySelector('.sand.blank')).toBeNull();
            expect(text('.footprint-caption')).toBe(enText('story.sentry_duty.ui.footprint'));
        });

        it('asks for each visitor print once, by its CDN key, and never names the species or its number', async () => {
            await open();
            await startWatch();
            const deal = todaysDeal();
            const keys = deal.visitors.map(v => SENTRY_DUTY_FOOTPRINT_PRINTS[v.answer]).filter(Boolean);
            expect(footprints.mock.calls.map(([key]) => key)).toEqual(keys);
            await walkTo('Pikachu');
            const box = pane().querySelector('.footprint')!;
            const attributes = [box, ...box.querySelectorAll('*')].flatMap(node =>
                [...node.attributes].map(attr => `${attr.name}=${attr.value}`.toLowerCase()),
            );
            for (const attribute of attributes) {
                expect(attribute).not.toContain('0025');
                for (const species of ROSTER) expect(attribute).not.toContain(species.toLowerCase());
            }
        });

        it('shows the bare sand, captioned, for a visitor that leaves no footprint', async () => {
            await open();
            await startWatch();
            await walkTo('Geodude');
            expect(pane().querySelector('.footprint .sand.blank')).not.toBeNull();
            expect(pane().querySelector('.footprint img')).toBeNull();
            expect(text('.footprint-caption')).toBe(enText('story.sentry_duty.ui.no_footprint'));
        });

        it('gives a species with no card no slot at all', async () => {
            await open();
            await startWatch();
            await walkTo('Meowth');
            expect(pane().querySelector('.visitor img.silhouette')).not.toBeNull();
            expect(pane().querySelector('.footprint')).toBeNull();
        });

        it('shows no card, never the bare sand, while a print cannot be had', async () => {
            footprints = vi.fn(async () => null);
            await open();
            await startWatch();
            await walkTo('Pikachu');
            expect(pane().querySelector('.footprint')).toBeNull();
            // A miss is asked for once a visit, not on every deal.
            const asked = footprints.mock.calls.length;
            for (let state = currentState(); state.current < state.visitors.length; state = currentState()) {
                card(state.visitors[state.current].answer).click();
                tick();
            }
            await settle();
            button('[data-sentry-again]').click();
            await settle();
            const first = new Set(footprints.mock.calls.slice(0, asked).map(([key]) => key));
            expect(first.size).toBeGreaterThan(0);
            for (const [key] of footprints.mock.calls.slice(asked)) expect(first.has(key), key).toBe(false);
        });
    });
});
