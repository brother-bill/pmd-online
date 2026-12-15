import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitManifest } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf } from '../../../../../../shared/lib/portraits/species-portrait';
import { SetOutFooterComponent } from './set-out-footer.component';
import type { SettingOutMember } from './setting-out';
import type { JoinablePartyRun } from './party-runs';

/**
 * The footer's party strip draws each member's OWN face (owner report
 * 2026-12-10: a shiny Groudon showed the plain Groudon portrait under a ✨).
 */
describe('SetOutFooterComponent faces', () => {
    const variant = (path: string) => ({ id: path, path, traits: ['Normal'] });
    let manifests: Record<string, PortraitManifest>;

    beforeEach(() => {
        manifests = {
            '0383': {
                id: '0383',
                default_variant: '0000',
                variants: { '0000': variant('0000'), '0000/0001': variant('0000/0001') },
            },
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getManifest: async (dexId: string) => manifests[dexId] ?? null,
                        preloadTraits: async () => undefined,
                        buildImageUrl: (dexId: string, found: { path: string }, trait: string) =>
                            `portraits/${dexId}/${found.path}/${trait}.png`,
                    },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    function member(shiny: boolean): SettingOutMember {
        return {
            id: 'g',
            species: 'Groudon',
            shiny,
            portrait: portraitOf({ species: 'Groudon', shiny }),
            name: '',
            level: 50,
            levelText: 'Lv 50',
            state: 'leader',
            stateText: 'Leader',
            goes: true,
            ariaLabel: 'Groudon',
        };
    }

    async function face(members: SettingOutMember[]): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(SetOutFooterComponent);
        fixture.componentRef.setInput('members', members);
        for (let i = 0; i < 6; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('.member app-pokemon-icon') as HTMLElement;
    }

    it("draws a shiny leader with its shiny portrait, the ✨ beside it", async () => {
        const icon = await face([member(true)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/0001/Normal.png');
        expect(icon.querySelector('.shiny')).not.toBeNull();
    });

    it('draws a plain leader with the plain portrait and no ✨', async () => {
        const icon = await face([member(false)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/Normal.png');
        expect(icon.querySelector('.shiny')).toBeNull();
    });

    it('falls back to the plain portrait under the ✨ only when the species has no recolor', async () => {
        manifests['0383'] = { id: '0383', default_variant: '0000', variants: { '0000': variant('0000') } };
        const icon = await face([member(true)]);
        expect(icon.querySelector('img')!.getAttribute('src')).toBe('portraits/0383/0000/Normal.png');
        expect(icon.querySelector('.shiny')).not.toBeNull();
    });
});

/**
 * One line for setting out (#6365 item 2): the faces, then the bag and the
 * place's first rule; the under-level warning right beside Enter!.
 */
describe('SetOutFooterComponent layout', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: PortraitLoaderService,
                    useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    const MEMBER: SettingOutMember = {
        id: 'a',
        species: 'Turtwig',
        shiny: false,
        portrait: portraitOf({ species: 'Turtwig', shiny: false }),
        name: '',
        level: 6,
        levelText: 'Lv 6',
        state: 'leader',
        stateText: 'Leader',
        goes: true,
        ariaLabel: 'Turtwig, Lv 6, Leader',
    };

    function render(inputs: Record<string, unknown>): HTMLElement {
        const fixture = TestBed.createComponent(SetOutFooterComponent);
        fixture.componentRef.setInput('members', [MEMBER, { ...MEMBER, id: 'b', species: 'Bulbasaur', ariaLabel: 'Bulbasaur' }]);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    /** The setting-out line's parts, in DOM order, by role. */
    function lineParts(host: HTMLElement): string[] {
        const line = host.querySelector('[data-set-out-line]')!;
        return [...line.children].map(child => {
            if (child.classList.contains('heading-label')) return 'label';
            if (child.classList.contains('members')) return 'faces';
            if (child.classList.contains('carry')) return 'carry';
            return child.className;
        });
    }

    it.each<{ name: string; bag: string; rule: string; parts: string[]; carry: string[] }>([
        { name: 'bag and rule', bag: '3/24 items', rule: 'Level cap 8', parts: ['label', 'faces', 'carry'], carry: ['bag', 'sep', 'rule'] },
        { name: 'bag only', bag: '3/24 items', rule: '', parts: ['label', 'faces', 'carry'], carry: ['bag'] },
        { name: 'rule only', bag: '', rule: 'Level cap 8', parts: ['label', 'faces', 'carry'], carry: ['rule'] },
        { name: 'neither', bag: '', rule: '', parts: ['label', 'faces'], carry: [] },
    ])('one line, the faces first, then $name', ({ bag, rule, parts, carry }) => {
        const host = render({ bagSummary: bag, ruleLine: rule });
        expect(lineParts(host)).toEqual(parts);
        const carried = host.querySelector('[data-set-out-carry]');
        expect(carried ? [...carried.children].map(child => child.className) : []).toEqual(carry);
        // No second heading line above the faces any more.
        expect(host.querySelector('p.heading')).toBeNull();
        expect(host.querySelectorAll('.member')).toHaveLength(2);
    });

    it('the under-level warning sits right beside Enter!, which it describes', () => {
        const host = render({ enterLabel: 'Tiny Woods', warning: 'Your team is under the recommended level' });
        const enter = host.querySelector<HTMLButtonElement>('[data-set-out-enter]')!;
        const warning = host.querySelector<HTMLElement>('.under-level')!;
        expect(warning.parentElement).toBe(enter.parentElement);
        expect(enter.previousElementSibling).toBe(warning);
        expect(enter.getAttribute('aria-describedby')).toBe(warning.id);
        // Not in the setting-out line.
        expect(host.querySelector('[data-set-out-line] .under-level')).toBeNull();
    });

    it('no warning: nothing beside Enter! but the other actions, and Enter! describes nothing', () => {
        const host = render({ enterLabel: 'Tiny Woods' });
        expect(host.querySelector('.under-level')).toBeNull();
        const enter = host.querySelector<HTMLButtonElement>('[data-set-out-enter]')!;
        expect(enter.hasAttribute('aria-describedby')).toBe(false);
        expect(enter.previousElementSibling!.classList).toContain('play-together');
    });

    it('compact (a short pane): the same one line, marked so it never wraps', () => {
        const host = render({ compact: true, bagSummary: '3/24 items', ruleLine: 'Level cap 8' });
        expect(host.hasAttribute('data-compact')).toBe(true);
        expect(lineParts(host)).toEqual(['label', 'faces', 'carry']);
        expect(render({ compact: false }).hasAttribute('data-compact')).toBe(false);
    });
});

/**
 * Join (doc 50 §7a.5, #6463): one secondary button per party run in
 * progress, beside Play Together, and none while there is none.
 */
describe('SetOutFooterComponent Join', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: PortraitLoaderService,
                    useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    function run(dungeonId: string | null, label: string): JoinablePartyRun {
        return { dungeonId, place: null, floor: 3, members: ['Ana'], label, ariaLabel: `${label}, a run in progress with Ana` };
    }

    function render(runs: readonly JoinablePartyRun[]) {
        const fixture = TestBed.createComponent(SetOutFooterComponent);
        fixture.componentRef.setInput('joinRuns', runs);
        fixture.componentRef.setInput('enterLabel', 'Tiny Woods');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return { fixture, host, joins: () => [...host.querySelectorAll<HTMLButtonElement>('[data-set-out-join]')] };
    }

    it('no Join without a party run', () => {
        const { joins } = render([]);
        expect(joins()).toEqual([]);
    });

    it('one secondary libGameBtn per run, right after Play Together and before Enter!, in DOM order', () => {
        const { host, joins } = render([run('tiny-woods', 'Join Ana in Tiny Woods B3F'), run(null, 'Join your party')]);
        const buttons = joins();
        expect(buttons.map(b => b.textContent!.trim())).toEqual(['Join Ana in Tiny Woods B3F', 'Join your party']);
        for (const button of buttons) {
            expect(button.type).toBe('button');
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.getAttribute('variant')).toBe('secondary');
            expect(button.hasAttribute('tabindex')).toBe(false);
        }
        const actions = [...host.querySelectorAll<HTMLButtonElement>('.actions button')];
        const playTogether = actions.findIndex(b => b.classList.contains('play-together'));
        expect(actions.slice(playTogether + 1, playTogether + 3)).toEqual(buttons);
        expect(actions[playTogether + 3].hasAttribute('data-set-out-enter')).toBe(true);
    });

    it("each button's accessible name starts with its visible words (WCAG 2.5.3)", () => {
        const { joins } = render([run('tiny-woods', 'Join Ana in Tiny Woods B3F')]);
        const [button] = joins();
        expect(button.getAttribute('aria-label')).toBe('Join Ana in Tiny Woods B3F, a run in progress with Ana');
        expect(button.getAttribute('aria-label')!.startsWith(button.textContent!.trim())).toBe(true);
    });

    it("a press emits that run's dungeon, null for a party too old to name it", () => {
        const { fixture, joins } = render([run('tiny-woods', 'Join Ana'), run(null, 'Join your party')]);
        const emitted: (string | null)[] = [];
        fixture.componentInstance.joinRun.subscribe(id => emitted.push(id));
        joins()[0].click();
        joins()[1].click();
        expect(emitted).toEqual(['tiny-woods', null]);
    });
});
