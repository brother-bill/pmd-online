import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { pressActivationKey } from '@singularity/ngx-ui';
import { enInstant } from '../../../../../../../testing/en-pack';
import { STORY_QUESTS } from '../../../../../story/config/story-quests';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { SetOutDetailComponent, type SetOutSection } from './set-out-detail.component';
import type { GateDetail } from './gate-detail';
import type { GateWildlife } from './wildlife';
import { gateMaterials } from './materials';
import type { PlaceRequest } from './place-requests';

/**
 * The detail pane, less at once (#6365 item 2): the banner (kickers icon +
 * word), Why go, the at-a-glance line and the story quests with Take stay
 * open; Requests (with its count, in words, and the team's taken count
 * overall), Local wildlife, Materials (with its count) and Rules are
 * sections that open. Each header is a native button, so Enter and Space
 * press it (`pressActivationKey`, the browser's own rule) and the dialog's
 * pad A clicks it; every new place starts with all of them closed.
 */

const SECTIONS: readonly SetOutSection[] = ['requests', 'wildlife', 'materials', 'rules'];

function detail(overrides: Partial<GateDetail> = {}): GateDetail {
    return {
        kind: 'dungeon',
        placeId: 'tiny-woods',
        title: 'Tiny Woods',
        subtitle: 'The Hometown Wilds · Beginner band',
        regionId: 'the-hometown-wilds',
        kickers: [
            { key: 'story', text: 'Story' },
            { key: 'new', text: 'Not cleared yet' },
        ],
        glance: 'Recommended: Lv 5+ · Floors: Unknown until cleared · No level cap · Recruiting possible',
        wildFacts: [{ key: 'enemies', glyph: '⚔', label: 'Enemies', value: 'Lv 3–5' }],
        flags: [{ key: 'monster-house', glyph: '⌂', text: 'A Monster House may be hiding here' }],
        lines: [],
        rules: ['First clear: party capped to Lv 8'],
        storyQuests: [STORY_QUESTS[0]],
        partyCapNote: 'Party cap note',
        lead: { kind: 'why', heading: 'Why go', text: 'Someone is lost in the woods.' },
        ...overrides,
    };
}

const WILDLIFE: GateWildlife = {
    key: 'tiny-woods',
    heading: 'Local wildlife',
    tiers: [{ tier: 'common', label: 'Common', species: ['Pidgey'], hidden: false, hiddenLabel: '' }],
    note: '',
};

/** Twigs; Wool Tuft; Crystal Shard: one material in each band. */
const MATERIALS = gateMaterials(enInstant, 'en', ['ice'])!;

function request(id: string): PlaceRequest {
    return {
        id: `board:${id}`,
        title: `Rescue ${id}`,
        detail: 'B3F · difficulty ★',
        state: 'board',
        stateText: 'On the board',
        aria: `Rescue ${id}, B3F, On the board. Opens the board.`,
        boardTab: 'daily',
    };
}

describe('SetOutDetailComponent', () => {
    let fixture: ComponentFixture<SetOutDetailComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getManifest: async () => null,
                        preloadTraits: async () => undefined,
                        buildImageUrl: () => '',
                    },
                },
            ],
        });
        fixture = TestBed.createComponent(SetOutDetailComponent);
    });

    afterEach(() => TestBed.resetTestingModule());

    function render(inputs: Record<string, unknown>): HTMLElement {
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    function host(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function section(name: SetOutSection): HTMLElement | null {
        return host().querySelector<HTMLElement>(`[data-set-out-section="${name}"]`);
    }

    function header(name: SetOutSection): HTMLButtonElement {
        return section(name)!.querySelector<HTMLButtonElement>('button.lib-expansion-panel__header')!;
    }

    function body(name: SetOutSection): HTMLElement | null {
        return section(name)!.querySelector<HTMLElement>('[role="region"]');
    }

    function everything(): Record<string, unknown> {
        return { detail: detail(), wildlife: WILDLIFE, materials: MATERIALS, requestsShown: true, requests: [request('a'), request('b')] };
    }

    describe('what is open', () => {
        it('the banner, Why go, the at-a-glance line and the story quests with Take; four closed sections', () => {
            render(everything());
            expect(host().querySelector('.banner-title')!.textContent!.trim()).toBe('Tiny Woods');
            expect(host().querySelector('.banner-subtitle')!.textContent).toContain('Beginner band');
            expect(host().querySelector('.lead-text')!.textContent).toBe('Someone is lost in the woods.');
            expect(host().querySelector('[data-set-out-glance]')!.textContent!.trim()).toBe(detail().glance);
            expect(host().querySelectorAll('.quest')).toHaveLength(1);
            expect(host().querySelector('button.take-quests')).not.toBeNull();

            // The old tiles and chips are gone from the open part.
            expect(host().querySelector('.tiles')).toBeNull();
            expect(host().querySelector('.flags')).toBeNull();

            for (const name of SECTIONS) {
                expect(header(name).getAttribute('aria-expanded'), name).toBe('false');
                expect(body(name), name).toBeNull();
            }
            // Closed, nothing from inside a section is in the DOM.
            expect(host().querySelector('.place-requests')).toBeNull();
            expect(host().querySelector('app-set-out-wildlife')).toBeNull();
            expect(host().querySelector('app-set-out-materials')).toBeNull();
            expect(host().querySelector('.rules')).toBeNull();
            expect(host().textContent).not.toContain('Party cap note');
        });

        it('Choose Pit moves shows for the Pit and nothing else, and only asks the dialog', () => {
            const button = () => host().querySelector<HTMLButtonElement>('[data-set-out-pit-moves]');
            for (const kind of ['dungeon', 'raid', 'seeded', 'group', 'locked'] as const) {
                render({ detail: detail({ kind }) });
                expect(button(), kind).toBeNull();
            }
            render({ detail: detail({ kind: 'pit' }) });
            let asked = 0;
            fixture.componentInstance.openPitMoves.subscribe(() => asked++);
            expect(button()!.textContent!.trim()).toBe(enInstant('set_out.pit_moves.open'));
            button()!.click();
            expect(asked).toBe(1);
        });

        it('each kicker is an icon and a word; the icon is decoration', () => {
            render(everything());
            const kickers = [...host().querySelectorAll('.kicker')];
            expect(kickers.map(k => k.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['▤Story', '☆Not cleared yet']);
            for (const kicker of kickers) {
                const glyph = kicker.querySelector('.kicker-glyph')!;
                expect(glyph.getAttribute('aria-hidden')).toBe('true');
            }
        });

        it('the event panel stays open above the sections', () => {
            render({
                ...everything(),
                eventPanel: {
                    key: 'raid',
                    heading: 'Weekly raid',
                    status: 'On now',
                    timers: [],
                    next: null,
                    notes: [],
                    paragraphs: [],
                    wiki: { label: 'Read more', aria: 'Read more about raids', section: 'raids' },
                },
            });
            const event = host().querySelector('[data-set-out-event="raid"]')!;
            expect(event.textContent).toContain('On now');
            const order = [...host().querySelectorAll('[data-set-out-event], [data-set-out-section]')];
            expect(order[0]).toBe(event);
        });

        it('a section with nothing in it is left out', () => {
            render({
                detail: detail({ wildFacts: [], flags: [], rules: [], partyCapNote: null }),
                wildlife: null,
                materials: null,
                requestsShown: false,
            });
            for (const name of SECTIONS) expect(section(name), name).toBeNull();
        });
    });

    describe('the headers', () => {
        it('Requests says its count in its header, and in words for a screen reader', () => {
            render(everything());
            const title = header('requests').querySelector('lib-panel-title')!;
            expect(title.querySelector('.disclosure-count')!.textContent).toBe('(2)');
            expect(title.querySelector('.disclosure-count')!.getAttribute('aria-hidden')).toBe('true');
            expect(title.querySelector('.sr-only')!.textContent).toBe(
                enInstant('set_out.detail.section.requests_count_many', { count: 2 }),
            );
            expect(title.textContent).toContain(enInstant('set_out.detail.section.requests'));

            render({ requests: [request('a')] });
            expect(header('requests').querySelector('.sr-only')!.textContent).toBe(
                enInstant('set_out.detail.section.requests_count_one'),
            );
            render({ requests: [] });
            expect(header('requests').querySelector('.disclosure-count')!.textContent).toBe('(0)');
            expect(header('requests').querySelector('.sr-only')!.textContent).toBe(
                enInstant('set_out.detail.section.requests_count_none'),
            );
        });

        it('Requests (N) · M of 8 taken overall: the team\'s count, moved from the gate\'s header (#6365 item 2)', () => {
            render({ ...everything(), takenOverall: 3, takenMax: 8 });
            const title = header('requests').querySelector('lib-panel-title')!;
            const overall = title.querySelector('[data-set-out-taken-overall]')!;
            expect(overall.textContent!.trim()).toBe(enInstant('set_out.detail.section.requests_taken', { taken: 3, max: 8 }));
            expect(overall.textContent!.trim()).toBe('3 of 8 taken overall');
            // Visible and read: not hidden, and after the place's own count.
            expect(overall.closest('[aria-hidden="true"]')).toBeNull();
            const count = title.querySelector('.disclosure-count')!;
            expect(count.compareDocumentPosition(overall) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            // The same team count on a place with none of its own.
            render({ requests: [] });
            expect(header('requests').querySelector('[data-set-out-taken-overall]')!.textContent!.trim()).toBe('3 of 8 taken overall');
        });

        it('Materials says its count while closed, and in words for a screen reader', () => {
            render(everything());
            const title = header('materials').querySelector('lib-panel-title')!;
            expect(header('materials').getAttribute('aria-expanded')).toBe('false');
            expect(title.textContent).toContain('Materials');
            expect(title.querySelector('.disclosure-count')!.textContent).toBe('(3)');
            expect(title.querySelector('.disclosure-count')!.getAttribute('aria-hidden')).toBe('true');
            expect(title.querySelector('.sr-only')!.textContent).toBe('3 materials');

            render({ materials: gateMaterials(enInstant, 'en', ['steel']) });
            expect(title.querySelector('.disclosure-count')!.textContent).toBe('(2)');
        });

        it('the kind of place is one open line right over Materials, left out where there is none', () => {
            render({ ...everything(), placeKind: 'Kind of place: ice' });
            const line = host().querySelector('[data-set-out-place-kind]')!;
            expect(line.textContent).toBe('Kind of place: ice');
            expect(line.nextElementSibling!.getAttribute('data-set-out-section')).toBe('materials');
            render({ placeKind: '' });
            expect(host().querySelector('[data-set-out-place-kind]')).toBeNull();
        });

        it('Local wildlife and Rules are named by their headings', () => {
            render(everything());
            expect(header('wildlife').textContent!.trim()).toBe('Local wildlife');
            expect(header('rules').textContent!.trim()).toBe(enInstant('dungeon_select.info.rules_heading'));
        });

        it('every header is a native button tied to its body, so the ring and pad A reach it', () => {
            render(everything());
            for (const name of SECTIONS) {
                const button = header(name);
                expect(button.tagName).toBe('BUTTON');
                expect(button.type).toBe('button');
                expect(button.tabIndex).toBe(0);
                header(name).click();
                fixture.detectChanges();
                const region = body(name)!;
                expect(button.getAttribute('aria-controls')).toBe(region.id);
                expect(region.getAttribute('aria-labelledby')).toBe(button.id);
            }
        });
    });

    describe('opening and closing', () => {
        for (const key of ['Enter', ' '] as const) {
            it(`${key === ' ' ? 'Space' : 'Enter'} opens and closes each section`, () => {
                render(everything());
                for (const name of SECTIONS) {
                    expect(pressActivationKey(header(name), key), name).toBe(true);
                    fixture.detectChanges();
                    expect(header(name).getAttribute('aria-expanded'), name).toBe('true');
                    expect(body(name), name).not.toBeNull();

                    pressActivationKey(header(name), key);
                    fixture.detectChanges();
                    expect(header(name).getAttribute('aria-expanded'), name).toBe('false');
                    expect(body(name), name).toBeNull();
                }
            });
        }

        it('a click (a tap, or the dialog’s pad A) opens one section and leaves the others alone', () => {
            render(everything());
            header('rules').click();
            fixture.detectChanges();
            expect(header('rules').getAttribute('aria-expanded')).toBe('true');
            expect(header('requests').getAttribute('aria-expanded')).toBe('false');
            expect(header('wildlife').getAttribute('aria-expanded')).toBe('false');
        });

        it('open, each section shows what it holds', () => {
            const opened: PlaceRequest[] = [];
            render(everything());
            fixture.componentInstance.openRequest.subscribe(r => opened.push(r));
            for (const name of SECTIONS) header(name).click();
            fixture.detectChanges();

            const requests = [...body('requests')!.querySelectorAll<HTMLButtonElement>('button.request')];
            expect(requests).toHaveLength(2);
            requests[1].click();
            expect(opened.map(r => r.id)).toEqual(['board:b']);

            const wildlife = body('wildlife')!;
            expect(wildlife.querySelector('[data-fact="enemies"]')!.textContent).toContain('Lv 3–5');
            expect(wildlife.querySelector('app-set-out-wildlife .tier')).not.toBeNull();
            // The header names it; the list does not repeat the heading.
            expect(wildlife.querySelector('app-set-out-wildlife h4')).toBeNull();

            const bands = [...body('materials')!.querySelectorAll('.band')].map(band => {
                const list = band.querySelector('ul')!;
                // Each list is named by its band.
                const label = band.querySelector(`#${list.getAttribute('aria-labelledby')}`)!;
                return [label.textContent, [...list.querySelectorAll('.chip-name')].map(name => name.textContent)];
            });
            expect(bands).toEqual([
                ['Common', ['Twigs']],
                ['Less common', ['Wool Tuft']],
                ['Rare', ['Crystal Shard']],
            ]);
            // An icon each, as decoration: the name beside it is the words.
            const icons = [...body('materials')!.querySelectorAll('.chip app-item-icon')];
            expect(icons).toHaveLength(3);
            expect(icons.every(icon => icon.getAttribute('aria-hidden') === 'true' && icon.querySelector('img'))).toBe(true);

            const rules = body('rules')!;
            expect(rules.querySelector('[data-flag="monster-house"]')!.textContent).toContain('Monster House');
            expect(rules.querySelector('.rules')!.textContent).toContain('First clear: party capped to Lv 8');
            expect(rules.textContent).toContain('Party cap note');
        });

        it('with no board notices, Requests says so inside', () => {
            render({ ...everything(), requests: [] });
            header('requests').click();
            fixture.detectChanges();
            // Story quests are here, so the note speaks of the board only.
            expect(body('requests')!.textContent).toContain(enInstant('set_out.requests.none_board'));
        });
    });

    describe('state per place', () => {
        it('the same place, recomputed, keeps what the player opened; another place starts closed', () => {
            render(everything());
            header('rules').click();
            header('requests').click();
            fixture.detectChanges();

            // A tick or a refreshed request builds a new detail for the same place.
            render({ detail: detail({ glance: 'changed' }) });
            expect(header('rules').getAttribute('aria-expanded')).toBe('true');
            expect(header('requests').getAttribute('aria-expanded')).toBe('true');

            render({ detail: detail({ placeId: 'thunderwave-cave', title: 'Thunderwave Cave' }) });
            for (const name of SECTIONS) {
                expect(header(name).getAttribute('aria-expanded'), name).toBe('false');
                expect(body(name), name).toBeNull();
            }

            // And coming back to the first place starts it closed too.
            render({ detail: detail() });
            expect(header('rules').getAttribute('aria-expanded')).toBe('false');
        });

        it('a section closed by the player stays closed when its place is recomputed', () => {
            render(everything());
            header('wildlife').click();
            fixture.detectChanges();
            header('wildlife').click();
            fixture.detectChanges();
            render({ detail: detail({ glance: 'changed' }) });
            expect(header('wildlife').getAttribute('aria-expanded')).toBe('false');
        });
    });
});
