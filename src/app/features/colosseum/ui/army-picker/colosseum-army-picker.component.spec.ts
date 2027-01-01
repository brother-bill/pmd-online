import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitManifest } from '../../../../shared/lib/portraits/portrait-loader.service';
import { MovePreviewComponent } from '../../../../shared/components/move-details/move-preview.component';
import { ColosseumArmyPickerComponent } from './colosseum-army-picker.component';
import { FORME_MOVES } from '../../../../../testing/forme-move-cases';
import {
    ARMY_PICKER_CARD_COLUMNS,
    ARMY_PICKER_OFFER_COLUMNS,
    cardFit,
    cardNickname,
    cardPortrait,
    pickLimit,
    togglePick,
    type ArmyPickerCard,
    type ArmyPickerView,
} from './colosseum-army-picker.model';

/**
 * The army picker (doc 64 v2 §1.3) as the player meets it: a move's
 * details by focus and by pointer, the portrait or its "?", the picks held to
 * the input, the choices three to a row, and the focus on Confirm once the pick
 * is made. Rendered against the English
 * pack, so the words asserted are the words shipped.
 */

const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n']
            .map(base => join(process.cwd(), base, 'en.json'))
            .find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

/** Pikachu (0025) has a portrait; every other dex number has no manifest. */
const PIKACHU_MANIFEST: PortraitManifest = {
    id: '0025',
    default_variant: '0000',
    variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
};

const portraits = {
    getManifest: vi.fn(async (id: string) => (id === '0025' ? PIKACHU_MANIFEST : null)),
    preloadTraits: vi.fn(async () => undefined),
    buildImageUrl: vi.fn((id: string) => `blob:portrait-${id}`),
};

function card(id: string, species: string, moves: string[], extra: Partial<ArmyPickerCard> = {}): ArmyPickerCard {
    return { id, fighter: { species, level: 12, moves }, source: 'recruit', ...extra };
}

const OFFERS: ArmyPickerCard[] = [
    card('o0', 'Pikachu', ['Thunder Shock', 'Quick Attack', 'Growl', 'Tail Whip']),
    card('o1', 'Charmander', ['Ember', 'Scratch', 'Growl', 'Smokescreen']),
    card('o2', 'Squirtle', ['Water Gun', 'Tackle', 'Tail Whip', 'Withdraw']),
    card('o3', 'Bulbasaur', ['Vine Whip', 'Tackle', 'Growl', 'Leech Seed']),
    card('o4', 'Machop', ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy']),
    card('o5', 'Abra', ['Teleport']),
];

const OPPONENT: ArmyPickerCard[] = [
    card('b0', 'Rattata', ['Tackle', 'Quick Attack'], { count: 9, source: 'opponent' }),
    card('b1', 'Charizard', ['Flamethrower', 'Dragon Claw'], { count: 1, source: 'opponent', fighter: { species: 'Charizard', level: 30, moves: ['Flamethrower', 'Dragon Claw'], mega: 'Mega-X' } }),
];

const VIEW: ArmyPickerView = { mode: 'recruit', offers: OFFERS, opponent: OPPONENT };

const mounted: HTMLElement[] = [];

async function setup(view: ArmyPickerView = VIEW, opts: { picks?: number; busy?: boolean; army?: ArmyPickerCard[]; sheet?: boolean } = {}) {
    TestBed.configureTestingModule({
        imports: [ColosseumArmyPickerComponent, TranslateModule.forRoot()],
        providers: [{ provide: PortraitLoaderService, useValue: portraits }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN);
    translate.use('en');
    const fixture: ComponentFixture<ColosseumArmyPickerComponent> = TestBed.createComponent(ColosseumArmyPickerComponent);
    fixture.componentRef.setInput('view', view);
    fixture.componentRef.setInput('picks', opts.picks ?? 3);
    fixture.componentRef.setInput('busy', opts.busy ?? false);
    if (opts.army) fixture.componentRef.setInput('army', opts.army);
    fixture.componentRef.setInput('sheet', opts.sheet ?? false);
    const chosen: (readonly ArmyPickerCard[])[] = [];
    fixture.componentInstance.chosen.subscribe(cards => chosen.push(cards));
    // The HUD mounts the preview card beside the picker; so does this. (A
    // second createComponent drops the first root from the document, so
    // both are appended after.)
    const preview = TestBed.createComponent(MovePreviewComponent);
    document.body.appendChild(fixture.nativeElement);
    document.body.appendChild(preview.nativeElement);
    mounted.push(fixture.nativeElement, preview.nativeElement);
    preview.detectChanges();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const offer = (id: string) => el.querySelector<HTMLButtonElement>(`[data-testid="army-picker-offer-${id}"]`)!;
    const confirm = () => el.querySelector<HTMLButtonElement>('[data-testid="army-picker-confirm"]')!;
    const previewEl = preview.nativeElement as HTMLElement;
    const details = () => previewEl.querySelector<HTMLElement>('app-move-details')!;
    /** The move the preview card shows, or null while it is hidden. */
    const shown = () => (previewEl.hidden ? null : details().getAttribute('data-move'));
    const moveButton = (cardId: string, move: string) =>
        el.querySelector<HTMLButtonElement>(`[data-card="${cardId}"] button[data-move="${move}"]`)!;
    const click = (button: HTMLButtonElement) => {
        button.click();
        fixture.detectChanges();
    };
    const sync = () => {
        fixture.detectChanges();
        preview.detectChanges();
    };
    return { fixture, el, offer, confirm, details, shown, sync, moveButton, click, chosen };
}

describe('ColosseumArmyPickerComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        for (const el of mounted.splice(0)) el.remove();
    });

    it('is built from lib buttons in the strong focus scope: offers are card buttons, moves are game buttons', async () => {
        const { el, offer } = await setup();
        expect(el.querySelector('[data-testid="colosseum-army-picker"]')!.classList).toContain('lib-game-focus-strong');
        expect(offer('o0').classList).toContain('lib-game-btn');
        expect(offer('o0').getAttribute('data-variant')).toBe('card');
        expect(offer('o0').getAttribute('aria-pressed')).toBe('false');
        const moves = [...el.querySelectorAll<HTMLButtonElement>('button.move')];
        expect(moves.length).toBeGreaterThan(0);
        expect(moves.every(b => b.classList.contains('lib-game-btn'))).toBe(true);
        // No move button sits inside a card button: a button never nests in a button.
        expect(el.querySelector('button button')).toBeNull();
    });

    describe('a move shows its details in the preview card', () => {
        it.each(FORME_MOVES)('$move of a $forme is $type, and its fit is read by that type', async c => {
            const masked = card('o0', c.forme, [c.move]);
            const { sync, details, moveButton } = await setup({ mode: 'recruit', offers: [masked], opponent: OPPONENT });
            moveButton('o0', c.move).focus();
            sync();
            expect(details().querySelector('app-type-chip')!.textContent!.trim()).toBe(c.type);
            // One foe each type is strong against and the move's own is not.
            const weak = { Water: 'Charmander', Fire: 'Bulbasaur', Rock: 'Pidgey' }[c.type]!;
            const foe = card('b0', weak, ['Growl'], { source: 'opponent' });
            expect(cardFit(masked, [foe]).strong).toEqual([weak]);
            expect(cardFit(card('o0', c.species, [c.move]), [foe]).strong).toEqual([]);
        });

        it('on keyboard or pad focus, and the button is described by the card', async () => {
            const { sync, details, shown, moveButton } = await setup();
            const button = moveButton('o1', 'Ember');
            expect(shown()).toBeNull();
            button.focus();
            sync();
            expect(document.activeElement).toBe(button);
            expect(shown()).toBe('Ember');
            expect(details().querySelector('[data-field="name"]')!.textContent!.trim()).toBe('Ember');
            expect(button.getAttribute('aria-describedby')).toBe(details().id);
            expect(document.getElementById(details().id)).toBe(details());
            button.blur();
            sync();
            expect(shown()).toBeNull();
        });

        it('on a mouse pointing at it, the same card and the same description', async () => {
            const { sync, details, shown, moveButton } = await setup();
            const button = moveButton('b1', 'Flamethrower');
            button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
            sync();
            expect(shown()).toBe('Flamethrower');
            expect(details().querySelector('[data-field="power"] dd')!.textContent!.trim()).toBe('90');
            button.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
            sync();
            expect(shown()).toBeNull();
        });

        it('on a tap, until a tap elsewhere', async () => {
            const { sync, shown, moveButton, el } = await setup();
            const button = moveButton('o0', 'Growl');
            button.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
            button.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }));
            sync();
            expect(shown()).toBe('Growl');
            el.querySelector('.picker-title')!.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
            sync();
            expect(shown()).toBeNull();
        });

        it('every move button in every column points at the one card, beside its own move list', async () => {
            const { el, details } = await setup(VIEW, { army: [card('a0', 'Geodude', ['Rock Throw'], { source: 'starter' })] });
            const moves = [...el.querySelectorAll<HTMLButtonElement>('button.move')];
            expect(new Set(moves.map(b => b.getAttribute('aria-describedby')))).toEqual(new Set([details().id]));
            for (const column of ['army', 'offers', 'opponent']) {
                expect(el.querySelector(`[data-column="${column}"] button.move`)).not.toBeNull();
            }
            // The card stands beside the list the move is in, never over it.
            expect(moves.every(b => b.closest('[data-move-list]') !== null)).toBe(true);
        });

        it('marks the row Confirm is in, and only it, for the card to keep clear of', async () => {
            const { el } = await setup();
            const marked = [...el.querySelectorAll('[data-move-preview-avoid]')];
            expect(marked).toHaveLength(1);
            expect(marked[0]!.contains(el.querySelector('[data-testid="army-picker-confirm"]'))).toBe(true);
        });
    });

    describe('portraits', () => {
        it('shows the portrait found by dex number, and "?" where there is none', async () => {
            const { el, fixture } = await setup();
            const portraitOf = (id: string) => el.querySelector(`[data-card="${id}"] [data-testid="army-picker-portrait"]`)!;
            // The lookups land after the first paint, as they do over the network.
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(portraitOf('o0').querySelector('img')).not.toBeNull();
            });
            expect(portraitOf('o0').querySelector('img')!.getAttribute('src')).toBe('blob:portrait-0025');
            expect(portraitOf('o1').querySelector('img')).toBeNull();
            expect(portraitOf('o1').textContent!.trim()).toBe('?');
            expect(portraitOf('o1').getAttribute('aria-hidden')).toBe('true');
            expect(portraits.getManifest).toHaveBeenCalledWith('0004');
        });
    });

    it('labels each card with its types as chips, the level, the source, and the copies only above one', async () => {
        const { el } = await setup();
        const mega = el.querySelector('[data-card="b1"]')!;
        const types = mega.querySelector('[data-testid="army-picker-types"]')!;
        expect(types.getAttribute('role')).toBe('img');
        expect(types.getAttribute('aria-label')).toBe('Type: Fire / Dragon');
        expect(types.querySelectorAll('app-type-chip').length).toBe(2);
        expect(mega.querySelector('[data-testid="army-picker-level"]')!.textContent!.trim()).toBe('Lv 30');
        expect(mega.querySelector('[data-testid="army-picker-count"]')!.textContent!.trim()).toBe('');
        expect(mega.querySelector('[data-testid="army-picker-source"]')!.textContent!.trim()).toBe('Opponent');
        const rattata = el.querySelector('[data-card="b0"]')!;
        expect(rattata.querySelector('[data-testid="army-picker-count"]')!.textContent!.trim()).toBe('×9');
    });

    it('shows the army\'s own Pokémon as one of each, with no number, the starter labelled', async () => {
        const { el } = await setup(VIEW, { army: [card('a0', 'Geodude', ['Rock Throw'], { source: 'starter' })] });
        const geodude = el.querySelector('[data-card="a0"]')!;
        expect(geodude.querySelector('[data-testid="army-picker-count"]')!.textContent!.trim()).toBe('');
        expect(geodude.querySelector('[data-testid="army-picker-source"]')!.textContent!.trim()).toBe('Starter');
    });

    it('the starter screen: its own heading, an empty army, one pick from three, the opponent beside them', async () => {
        const starters = OFFERS.slice(0, 3).map(c => ({ ...c, source: 'starter' as const }));
        const { el, offer, confirm, click, chosen } = await setup({ mode: 'starter', offers: starters, opponent: OPPONENT }, { picks: 1 });
        expect(el.querySelector('[data-testid="colosseum-army-picker"]')!.getAttribute('data-mode')).toBe('starter');
        expect(el.querySelector('.picker-title')!.textContent!.trim()).toBe('Pick your starter');
        expect(el.querySelector('[data-column="army"]')!.textContent).toContain('No fighters yet.');
        expect(el.querySelector('[data-column="opponent"]')).not.toBeNull();
        expect([...el.querySelectorAll('[data-column="offers"] [data-testid="army-picker-source"]')].map(t => t.textContent!.trim())).toEqual([
            'Starter',
            'Starter',
            'Starter',
        ]);
        click(offer('o2'));
        click(confirm());
        expect(chosen.map(cards => cards.map(c => c.id))).toEqual([['o2']]);
    });

    describe('picks are bounded by the input', () => {
        it('with three picks allowed, a fourth is refused until one is unpicked', async () => {
            const { offer, click, confirm, chosen, el } = await setup();
            click(offer('o0'));
            click(offer('o2'));
            expect(confirm().getAttribute('aria-disabled')).toBe('true');
            click(offer('o4'));
            expect(['o0', 'o2', 'o4'].map(id => offer(id).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
            expect(offer('o1').getAttribute('aria-disabled')).toBe('true');
            click(offer('o1'));
            expect(offer('o1').getAttribute('aria-pressed')).toBe('false');
            expect(el.querySelector('[data-testid="army-picker-status"]')!.textContent!.trim()).toBe('Picked 3 of 3');

            click(offer('o2'));
            click(offer('o1'));
            expect(confirm().getAttribute('aria-disabled')).toBeNull();
            click(confirm());
            expect(chosen).toEqual([[OFFERS[0], OFFERS[1], OFFERS[4]]]);
        });

        it('one pick allowed is a radio set: a new card replaces the old', async () => {
            const view: ArmyPickerView = { mode: 'recruit', offers: OFFERS.slice(0, 3) };
            const { offer, click, confirm, chosen } = await setup(view, { picks: 1 });
            click(offer('o0'));
            click(offer('o2'));
            expect(offer('o0').getAttribute('aria-pressed')).toBe('false');
            expect(offer('o2').getAttribute('aria-pressed')).toBe('true');
            expect(offer('o1').getAttribute('aria-disabled')).toBeNull();
            click(confirm());
            expect(chosen).toEqual([[OFFERS[2]]]);
        });

        it('confirm emits nothing before the picks are made, and nothing at all while busy', async () => {
            const { offer, click, confirm, chosen, fixture } = await setup(VIEW, { picks: 2 });
            click(confirm());
            expect(chosen).toEqual([]);
            click(offer('o0'));
            click(offer('o1'));
            fixture.componentRef.setInput('busy', true);
            fixture.detectChanges();
            expect(confirm().getAttribute('aria-disabled')).toBe('true');
            expect(offer('o3').getAttribute('aria-disabled')).toBe('true');
            click(confirm());
            click(offer('o0'));
            expect(chosen).toEqual([]);
            expect(offer('o0').getAttribute('aria-pressed')).toBe('true');
        });

        it('a new view starts the picks over', async () => {
            const { offer, click, fixture } = await setup(VIEW, { picks: 1 });
            click(offer('o0'));
            fixture.componentRef.setInput('view', { mode: 'recruit', offers: OFFERS.slice(0, 3) });
            fixture.detectChanges();
            expect(offer('o0').getAttribute('aria-pressed')).toBe('false');
        });

        it('pickLimit floors the input and never passes the offers; togglePick never passes the limit', () => {
            expect(pickLimit(3, 6)).toBe(3);
            expect(pickLimit(9, 2)).toBe(2);
            expect(pickLimit(2.7, 6)).toBe(2);
            expect(pickLimit(-1, 6)).toBe(0);
            expect(pickLimit(Number.NaN, 6)).toBe(0);
            expect(togglePick(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
            expect(togglePick(['a'], 'b', 1)).toEqual(['b']);
            expect(togglePick(['a', 'b'], 'a', 2)).toEqual(['b']);
            expect(togglePick([], 'a', 0)).toEqual([]);
        });
    });

    describe('bring your own (doc 64 §15.4)', () => {
        const mine = (id: string, extra: Partial<ArmyPickerCard> = {}) =>
            card(id, 'Pikachu', ['Surf'], { source: 'own', own: { id, moves: ['Surf'] }, ...extra });
        const own = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[data-testid="army-picker-own"]');

        it('shows the button only when told to, only asks when pressed, and not while busy', async () => {
            const { fixture, el, click } = await setup();
            expect(own(el)).toBeNull();
            let asked = 0;
            fixture.componentInstance.ownRequested.subscribe(() => asked++);
            fixture.componentRef.setInput('own', { count: null, card: null });
            fixture.detectChanges();
            expect(own(el)!.textContent!.trim()).toBe('Bring your own');
            fixture.componentRef.setInput('own', { count: 0, card: null });
            fixture.detectChanges();
            expect(own(el)!.textContent).toContain('0 can come now');
            click(own(el)!);
            expect(asked).toBe(1);
            fixture.componentRef.setInput('busy', true);
            fixture.detectChanges();
            expect(own(el)!.getAttribute('aria-disabled')).toBe('true');
            click(own(el)!);
            expect(asked).toBe(1);
        });

        it('a card brought arrives picked and is confirmed; a new count leaves the picks alone; a card gone takes its pick', async () => {
            const { fixture, offer, confirm, click, chosen } = await setup(VIEW, { picks: 1 });
            const pressed = (id: string) => offer(id).getAttribute('aria-pressed');
            click(offer('o1'));
            const brought = mine('own:a');
            fixture.componentRef.setInput('own', { count: 1, card: brought });
            fixture.detectChanges();
            expect([pressed('o1'), pressed('own:a')]).toEqual(['false', 'true']);
            click(confirm());
            expect(chosen).toEqual([[brought]]);
            click(offer('o2'));
            fixture.componentRef.setInput('own', { count: 4, card: brought });
            fixture.detectChanges();
            expect([pressed('o2'), pressed('own:a')]).toEqual(['true', 'false']);
            click(offer('own:a'));
            fixture.componentRef.setInput('own', { count: 0, card: null });
            fixture.detectChanges();
            expect(offer('own:a')).toBeNull();
            expect(confirm().getAttribute('aria-disabled')).toBe('true');
        });

        it('reads its face from the looks it was copied with, and its name from its nickname', () => {
            const looks = { arrivedAs: { id: 'unownb', name: 'Unown-B' }, nickname: 'Bee' };
            const unown = mine('own:u', { fighter: { species: 'Unown', level: 12, moves: ['Hidden Power'], shiny: true }, own: { id: 'u', moves: ['Hidden Power'], ...looks } });
            expect(cardPortrait(unown)).toMatchObject({ species: 'Unown', shiny: true, arrivedAs: looks.arrivedAs });
            const spinda = mine('own:s', { fighter: { species: 'Spinda', level: 12, moves: [] }, own: { id: 's', moves: [], spotSeed: 77 } });
            expect(cardPortrait(spinda).spotSeed).toBe(77);
            expect(cardNickname(unown)).toBe('Bee');
            expect(cardNickname(spinda)).toBeNull();
            expect(cardNickname(OFFERS[0]!)).toBeNull();
        });
    });

    describe('says in words how a choice suits the next fight (doc 64 polish, finding 11)', () => {
        const foe = (species: string, moves: string[], mega?: string): ArmyPickerCard =>
            card(`foe:${species}`, species, moves, { source: 'opponent', fighter: { species, level: 12, moves, ...(mega ? { mega } : {}) } });
        const geodude = foe('Geodude', ['Tackle', 'Defense Curl']);
        const oddish = foe('Oddish', ['Absorb', 'Growth']);
        const rattata = foe('Rattata', ['Tackle', 'Tail Whip']);
        const squirtle = card('o0', 'Squirtle', ['Water Gun', 'Tackle', 'Withdraw']);

        it('strong: an attack of its own is super effective on the foe', () => {
            expect(cardFit(squirtle, [rattata, geodude])).toEqual({ strong: ['Geodude'], weak: [] });
        });

        it('weak: an attack of the foe\'s is super effective on it', () => {
            expect(cardFit(squirtle, [rattata, oddish])).toEqual({ strong: [], weak: ['Oddish'] });
        });

        it('both, on two foes or on the one', () => {
            expect(cardFit(squirtle, [oddish, geodude])).toEqual({ strong: ['Geodude'], weak: ['Oddish'] });
            const zapper = foe('Geodude', ['Thunder Punch']);
            expect(cardFit(squirtle, [zapper])).toEqual({ strong: ['Geodude'], weak: ['Geodude'] });
        });

        it('neither, and nothing with no foe known', () => {
            expect(cardFit(squirtle, [rattata])).toEqual({ strong: [], weak: [] });
            expect(cardFit(squirtle, [])).toEqual({ strong: [], weak: [] });
        });

        it('names two foes at most: the most super effective first, then the opponent\'s order', () => {
            const vulpix = foe('Vulpix', ['Ember']);
            const ponyta = foe('Ponyta', ['Ember']);
            // Water into Rock and Ground is super effective twice.
            expect(cardFit(squirtle, [vulpix, ponyta, geodude]).strong).toEqual(['Geodude', 'Vulpix']);
            const bellsprout = foe('Bellsprout', ['Vine Whip']);
            const pikachu = foe('Pikachu', ['Thunder Shock']);
            expect(cardFit(squirtle, [pikachu, oddish, bellsprout]).weak).toEqual(['Pikachu', 'Oddish']);
        });

        it('reads the attacks known, not the types worn, and no attack whose damage reads no type', () => {
            const gastly = foe('Gastly', ['Night Shade']);
            const abra = (moves: string[]) => card('o0', 'Abra', moves);
            // A Water type with no Water attack; a status move of the right type.
            expect(cardFit(card('o0', 'Squirtle', ['Tackle', 'Water Sport']), [geodude]).strong).toEqual([]);
            expect(cardFit(abra(['Teleport']), [gastly])).toEqual({ strong: [], weak: [] });
            expect(cardFit(abra(['Teleport']), [foe('Gastly', ['Shadow Ball'])]).weak).toEqual(['Gastly']);
            for (const move of ['Counter', 'Seismic Toss', 'Fissure']) {
                expect(cardFit(card('o0', 'Machop', [move]), [geodude, rattata]).strong).toEqual([]);
            }
        });

        it('a super effective half against a resisting half is neither, and a mega is met by its own types', () => {
            expect(cardFit(squirtle, [foe('Charizard', ['Scratch'])]).strong).toEqual(['Charizard']);
            // Mega Charizard X is Fire and Dragon: Water is ×1.4 and ×0.7.
            expect(cardFit(squirtle, [foe('Charizard', ['Scratch'], 'Mega-X')]).strong).toEqual([]);
        });

        const line = (el: HTMLElement, id: string, which: 'strong' | 'weak') =>
            el.querySelector(`[data-testid="army-picker-offer-${id}"] [data-testid="army-picker-${which}"]`)?.textContent!.trim() ?? null;

        it('is on each choice, inside its button and so in its accessible name, with no number in it', async () => {
            const offers = [squirtle, card('o1', 'Rattata', ['Tackle'], { source: 'defeated' })];
            const { el, offer, fixture } = await setup({ mode: 'recruit', offers, opponent: [oddish, geodude, foe('Vulpix', ['Ember'])] }, { picks: 1 });
            expect([line(el, 'o0', 'strong'), line(el, 'o0', 'weak')]).toEqual(['Strong against Geodude and Vulpix', 'Weak to Oddish']);
            expect([line(el, 'o1', 'strong'), line(el, 'o1', 'weak')]).toEqual([null, null]);
            // The name is the button's own content: nothing replaces it, and the lines are not hidden from it.
            expect(offer('o0').hasAttribute('aria-label') || offer('o0').hasAttribute('aria-labelledby')).toBe(false);
            const lines = [...el.querySelectorAll('.fit')];
            expect(lines.every(l => l.closest('[aria-hidden]') === null)).toBe(true);
            expect(lines.map(l => l.textContent).join(' ')).not.toMatch(/[\d%×]/);
            // The one brought from the roster says it too; the foes' own cards do not.
            fixture.componentRef.setInput('own', { count: 1, card: card('own:a', 'Pikachu', ['Surf'], { source: 'own' }) });
            fixture.detectChanges();
            expect(line(el, 'own:a', 'strong')).toBe('Strong against Geodude and Vulpix');
            expect(el.querySelector('[data-column="opponent"] .fit')).toBeNull();
        });

        it('says nothing while the next opponent is not revealed, and on a phone\'s sheet the same lines', async () => {
            const { el, fixture } = await setup({ mode: 'recruit', offers: [squirtle] }, { picks: 1 });
            expect(el.querySelector('.fit')).toBeNull();
            fixture.componentRef.setInput('view', { mode: 'recruit', offers: [squirtle], opponent: [geodude] });
            fixture.componentRef.setInput('sheet', true);
            fixture.detectChanges();
            expect(line(document.body, 'o0', 'strong')).toBe('Strong against Geodude');
        });
    });

    describe('making the pick moves focus to Confirm', () => {
        it('with one pick allowed, at once, and again when the pick is changed', async () => {
            const { offer, click, confirm } = await setup(VIEW, { picks: 1 });
            click(offer('o1'));
            expect(document.activeElement).toBe(confirm());
            offer('o3').focus();
            click(offer('o3'));
            expect(offer('o3').getAttribute('aria-pressed')).toBe('true');
            expect(document.activeElement).toBe(confirm());
        });

        it('not when a card is unpicked: focus stays on it', async () => {
            const { offer, click } = await setup(VIEW, { picks: 1 });
            click(offer('o1'));
            offer('o1').focus();
            click(offer('o1'));
            expect(offer('o1').getAttribute('aria-pressed')).toBe('false');
            expect(document.activeElement).toBe(offer('o1'));
        });

        it('with two picks allowed, on the second, and not on a card refused after it', async () => {
            const { offer, click, confirm } = await setup(VIEW, { picks: 2 });
            offer('o0').focus();
            click(offer('o0'));
            expect(document.activeElement).toBe(offer('o0'));
            click(offer('o1'));
            expect(document.activeElement).toBe(confirm());
            offer('o2').focus();
            click(offer('o2'));
            expect(offer('o2').getAttribute('aria-pressed')).toBe('false');
            expect(document.activeElement).toBe(offer('o2'));
        });
    });

    describe('the choices stand three to a row', () => {
        const EIGHT: ArmyPickerCard[] = [
            ...OFFERS.slice(0, 3),
            ...['Geodude', 'Onix', 'Vulpix', 'Zubat', 'Oddish'].map(s => card(`f:${s}`, s, ['Tackle', 'Growl'], { source: 'defeated' })),
        ];
        const grid = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="army-picker-offers"]')!;
        const region = (el: HTMLElement, name: string) => el.querySelector<HTMLElement>(`[data-region="${name}"] [data-pmd-scroll-region]`)!;

        it.each([
            { count: 3, view: { mode: 'starter', offers: EIGHT.slice(0, 3), opponent: OPPONENT } satisfies ArmyPickerView },
            { count: 8, view: { mode: 'recruit', offers: EIGHT, opponent: OPPONENT } satisfies ArmyPickerView },
        ])('$count choices: every card is in the one grid, in order, in three equal columns', async ({ count, view }) => {
            const { el } = await setup(view, { picks: 1 });
            expect(grid(el).style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
            const cards = [...grid(el).children].map(c => c.getAttribute('data-card'));
            expect(cards).toHaveLength(count);
            expect(cards).toEqual(view.offers.map(o => o.id));
            // Each with its moves under it, so none is out of the keyboard's way.
            expect([...grid(el).children].every(c => c.querySelector('button.head') && c.querySelector('button.move'))).toBe(true);
        });

        it('eight that do not fit scroll beside a scrollbar, with Confirm outside; what fits has none', async () => {
            const { el, fixture, confirm } = await setup({ mode: 'recruit', offers: EIGHT, opponent: OPPONENT }, { picks: 1 });
            const offers = region(el, 'offers');
            const bars = () => [...el.querySelectorAll<HTMLElement>('[role="scrollbar"]')];
            expect(offers.contains(grid(el))).toBe(true);
            expect(offers.contains(confirm())).toBe(false);
            expect(bars()).toEqual([]);
            // jsdom lays nothing out: three rows of cards in the room of two.
            Object.defineProperty(offers, 'clientHeight', { configurable: true, value: 560 });
            Object.defineProperty(offers, 'scrollHeight', { configurable: true, value: 840 });
            offers.dispatchEvent(new Event('scroll'));
            fixture.detectChanges();
            expect(bars().map(b => b.getAttribute('aria-controls'))).toEqual([offers.id]);
            // Every card is a stop, so the bar is not one more.
            expect(bars()[0]!.getAttribute('tabindex')).toBe('-1');
        });

        it('one brought from the roster is one more card in the grid, and its button stays outside what scrolls', async () => {
            const { el, fixture } = await setup({ mode: 'recruit', offers: EIGHT, opponent: OPPONENT }, { picks: 1 });
            fixture.componentRef.setInput('own', { count: 1, card: card('own:a', 'Pikachu', ['Surf'], { source: 'own' }) });
            fixture.detectChanges();
            expect([...grid(el).children].map(c => c.getAttribute('data-card'))).toEqual([...EIGHT.map(o => o.id), 'own:a']);
            const button = el.querySelector('[data-testid="army-picker-own"]')!;
            expect(button.closest('[data-column]')!.getAttribute('data-column')).toBe('offers');
            expect(region(el, 'offers').contains(button)).toBe(false);
        });

        it('the choices come first, then the next opponent and the army beside them', async () => {
            const { el } = await setup();
            const order = [...el.querySelectorAll('[data-column]')].map(c => c.getAttribute('data-column'));
            expect(order).toEqual(['offers', 'opponent', 'army']);
            expect([...region(el, 'sides').children].map(c => c.getAttribute('data-column'))).toEqual(['opponent', 'army']);
        });

        it('no opponent, no group', async () => {
            const { el } = await setup({ mode: 'recruit', offers: OFFERS });
            expect([...el.querySelectorAll('[data-column]')].map(c => c.getAttribute('data-column'))).toEqual(['offers', 'army']);
        });

        it('the numbers sit in the same fixed-width tracks down the choices, and down the side column', async () => {
            const { el } = await setup(VIEW, { army: [card('a0', 'Geodude', ['Rock Throw'], { source: 'starter' })] });
            const tracks = (selector: string) => [...el.querySelectorAll<HTMLElement>(`${selector} .card > .head`)].map(h => h.style.gridTemplateColumns);
            expect(tracks('[data-region="offers"]')).toEqual(OFFERS.map(() => ARMY_PICKER_OFFER_COLUMNS));
            expect(tracks('[data-region="sides"]')).toEqual([...OPPONENT, 'army'].map(() => ARMY_PICKER_CARD_COLUMNS));
            // Fixed widths, not content-sized; a choice is one Pokémon, so it has no copies.
            expect(ARMY_PICKER_CARD_COLUMNS.split(' ').slice(-2)).toEqual(['6ch', '4ch']);
            expect(ARMY_PICKER_OFFER_COLUMNS.split(' ').at(-1)).toBe('6ch');
        });
    });

    describe('on a phone held upright, a sheet under the canvas', () => {
        const ARMY = [card('a0', 'Geodude', ['Rock Throw'], { source: 'starter' })];
        const sheet = () => document.querySelector<HTMLElement>('.pmd-band-sheet-pane [data-testid="colosseum-army-picker"]');
        const inSheet = (id: string) => sheet()!.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;

        it('is drawn out of the host in one column: the choices, the next opponent, then the army', async () => {
            const { el } = await setup(VIEW, { picks: 1, army: ARMY, sheet: true });
            expect(el.querySelector('[data-testid="colosseum-army-picker"]')).toBeNull();
            const columns = sheet()!.querySelector<HTMLElement>('[data-testid="army-picker-columns"]')!;
            expect([...columns.children].map(c => c.getAttribute('data-column'))).toEqual(['offers', 'opponent', 'army']);
            expect(columns.style.gridTemplateColumns).toBe('');
            // Each group is still named by its own heading.
            for (const column of columns.children) {
                const heading = document.getElementById(column.getAttribute('aria-labelledby')!);
                expect(column.contains(heading)).toBe(true);
            }
            // Confirm is outside what scrolls, and there is no way back to press.
            expect(columns.contains(inSheet('army-picker-confirm'))).toBe(false);
            const others = [...sheet()!.querySelectorAll('button')].filter(b => !columns.contains(b));
            expect(others.map(b => b.textContent!.trim())).toEqual(['Confirm']);
            expect(sheet()!.hasAttribute('data-hud-obstacle')).toBe(true);
        });

        it('picks and confirms, and a pick outlives the phone being turned', async () => {
            const { fixture, chosen, click, offer } = await setup(VIEW, { picks: 1, sheet: true });
            click(inSheet('army-picker-offer-o2'));
            fixture.componentRef.setInput('sheet', false);
            fixture.detectChanges();
            expect(sheet()).toBeNull();
            expect(offer('o2').getAttribute('aria-pressed')).toBe('true');
            fixture.componentRef.setInput('sheet', true);
            fixture.detectChanges();
            expect(inSheet('army-picker-offer-o2').getAttribute('aria-pressed')).toBe('true');
            click(inSheet('army-picker-confirm'));
            expect(chosen).toEqual([[OFFERS[2]]]);
        });

        it('says over Confirm why the last press did nothing, and only there', async () => {
            const { fixture, el } = await setup(VIEW, { picks: 1, sheet: true });
            const refusal = () => document.querySelector('[data-testid="colosseum-refusal"]');
            expect(refusal()).toBeNull();
            fixture.componentRef.setInput('refusal', 'Not now.');
            fixture.detectChanges();
            expect(refusal()!.textContent).toBe('Not now.');
            expect(sheet()!.contains(refusal())).toBe(true);
            fixture.componentRef.setInput('sheet', false);
            fixture.detectChanges();
            expect(el.querySelector('[data-testid="colosseum-refusal"]')).toBeNull();
        });
    });
});
