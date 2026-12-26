import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';

import { keyEchoTranslation } from '../../../../testing/fakes/translation';
import type { GhostGuild } from '../../multiplayer/lib/town-peers';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { PierAngler, PierPeer } from '../lib/pier/pier-anglers';
import { PIER_PLACES } from '../lib/pier/pier-places';
import { LakeSpeechService, type LakeBubble } from '../services/lake-speech.service';
import { PIER_GUILD_MARKS } from '../services/pier-guild-marks';
import { PierService } from '../services/pier.service';
import { LakesideLabelsComponent } from './lakeside-labels.component';

/** The labels over the anglers (doc 108 §4): their words, and where each frame puts them. */

const MAGIKARP = { species: 'Magikarp', tier: 'common', shiny: false } as const;
const angler = (arrival: number, extra: Partial<Omit<PierAngler, 'peer'>> & { peer?: Partial<PierPeer> } = {}): PierAngler => {
    const { peer, ...rest } = extra;
    return {
        arrival, party: false, phase: 'rest', held: null, heldUntil: 0, place: PIER_PLACES[arrival], ...rest,
        peer: { peerId: `w${arrival}`, name: `Team ${arrival}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, ...peer },
    };
};

@Component({ selector: 'app-test-emblem', template: 'E' })
class TestEmblemComponent {
    readonly emblem = input<unknown>();
}

const LAYER = { width: 400, height: 300 };
/** What jsdom does not lay out: the layer, and every label at one size. */
function layOut(zoom = 1): void {
    const size = (element: HTMLElement, side: 'width' | 'height') =>
        !element.classList.contains('label') ? LAYER[side] : side === 'width' ? 80 : element.classList.contains('said') ? 40 : 20;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return size(this, 'width'); });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return size(this, 'height'); });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.getAttribute('aria-hidden') === 'true') return new DOMRect(100, 50, LAYER.width * zoom, LAYER.height * zoom);
        const at = (this as HTMLElement).dataset?.['box']?.split(',').map(Number);
        return at ? new DOMRect(at[0], at[1], at[2], at[3]) : new DOMRect(0, 0, 0, 0);
    });
}

function setup(anglers: readonly PierAngler[], options: { bubbles?: Record<string, LakeBubble>; speaking?: number[]; guild?: GhostGuild; inWorld?: boolean; zoom?: number } = {}) {
    layOut(options.zoom);
    const pier = signal(anglers);
    const bubbles = signal<ReadonlyMap<string, LakeBubble>>(new Map(Object.entries(options.bubbles ?? {})));
    TestBed.configureTestingModule({
        providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: PierService, useValue: { anglers: pier } },
            { provide: LakeSpeechService, useValue: { bubbles, speaking: signal(new Set(options.speaking ?? [])) } },
            { provide: PartySessionService, useValue: { isPartyPeer: (id: string) => id.startsWith('p'), inWorld: () => options.inWorld ?? true, partyTag: () => null } },
            { provide: PIER_GUILD_MARKS, useValue: { of: () => options.guild ?? null, emblem: TestEmblemComponent } },
        ],
    });
    const fixture = TestBed.createComponent(LakesideLabelsComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const part = (id: string, kind: 'name' | 'said') => el.querySelector<HTMLElement>(`.${kind}[data-id="${id}"]`);
    const words = (id: string, kind: 'name' | 'said' = 'name') => part(id, kind)?.textContent?.replace(/\s+/g, ' ').trim();
    /** One drawn frame, with these heads in the picture. */
    const frame = (heads: Record<string, [number, number]>) => {
        fixture.componentInstance.place(visit => Object.entries(heads).forEach(([id, [x, y]]) => visit(id, x, y)));
        fixture.detectChanges();
    };
    const spot = (id: string, kind: 'name' | 'said' = 'name') => {
        const element = part(id, kind)!;
        return element.style.visibility === 'visible' ? element.style.transform.match(/-?[\d.]+/g)!.map(Number) : null;
    };
    return { fixture, el, pier, bubbles, part, words, frame, spot };
}

describe('LakesideLabelsComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('is hidden from a screen reader', () => {
        expect(setup([angler(0)]).el.getAttribute('aria-hidden')).toBe('true');
    });

    it('names an angler in the town’s own words, with a ✨ for a shiny one', () => {
        const h = setup([angler(0, { peer: { shiny: 1 } }), angler(1, { party: true, peer: { peerId: 'p1' } })]);
        expect(h.words('0')).toBe('Team 0 ✨');
        expect(h.words('1')).toBe('Team 1 · story.party.tag.yours');
    });

    it('puts the Guild’s emblem and tag by the name, as in town', () => {
        const emblem = { shape: 'shield' } as unknown as GhostGuild['emblem'];
        const h = setup([angler(0)], { guild: { tag: 'ACE', emblem, note: 'Guildmate' } });
        expect(h.words('0')).toBe('E Team 0 [ACE] · Guildmate');
        expect(h.part('0', 'name')!.querySelector('app-test-emblem')).not.toBeNull();
    });

    it('names a held catch under its angler, one with no sprite too, and a shiny one with a ✨', () => {
        const h = setup([angler(0, { held: MAGIKARP }), angler(1, { held: { ...MAGIKARP, species: 'No Such Sprite', shiny: true } })]);
        const lines = (id: string) => [...h.part(id, 'name')!.querySelectorAll('.line')].map(line => line.textContent!.trim());
        expect(lines('0')).toEqual(['Team 0', 'Magikarp']);
        expect(lines('1')).toEqual(['Team 1', 'No Such Sprite ✨']);
    });

    it('shows a line, or a face, over the speaker, and yours over you with no name', () => {
        const h = setup([angler(0), angler(1)], { bubbles: { 0: { text: 'Hello' }, 1: { text: 'Happy', face: 'happy.png' }, self: { text: 'Mine' } } });
        expect(h.words('0', 'said')).toBe('Hello');
        expect(h.words('1', 'said')).toBe('');
        expect(h.part('1', 'said')!.querySelector('img')!.getAttribute('src')).toBe('happy.png');
        expect(h.words('self', 'said')).toBe('Mine');
        expect(h.part('self', 'name')).toBeNull();
    });

    it('hangs each over its head on every frame, and hides one whose angler is out of the picture', () => {
        const h = setup([angler(0), angler(1)]);
        expect(h.spot('0')).toBeNull();
        h.frame({ 0: [0.5, 0.5] });
        expect(h.spot('0')).toEqual([160, 128]);
        expect(h.spot('1')).toBeNull();
        h.frame({ 1: [0.25, 0.5] });
        expect(h.spot('0')).toBeNull();
        expect(h.spot('1')).toEqual([60, 128]);
    });

    it('stands the name over the bubble, and points a slid bubble’s tail back at the speaker', () => {
        const h = setup([angler(0)], { bubbles: { 0: { text: 'Hello' } } });
        h.frame({ 0: [0.5, 0.5] });
        const [, said] = h.spot('0', 'said')!;
        expect(h.spot('0')![1]).toBeLessThan(said);
        const slid = () => (h.fixture.componentInstance as unknown as { shifts(): ReadonlyMap<string, number> }).shifts();
        expect(slid().size).toBe(0);
        // The head is 8 px in, and the bubble's middle at 4 + 40.
        h.frame({ 0: [0.02, 0.5] });
        expect(h.spot('0', 'said')![0]).toBe(4);
        expect(slid().get('0')).toBe(36);
    });

    it('keeps clear of what stands over the lake, read through the pane’s zoom', () => {
        const h = setup([angler(0)], { zoom: 3 });
        const cast = document.createElement('div');
        cast.setAttribute('data-screen-notice-avoid', '');
        // The layer starts at 100, 50: over the name's usual place, 160 to 240 across and 128 to 148 down.
        cast.dataset['box'] = [100 + 150 * 3, 50 + 120 * 3, 100 * 3, 40 * 3].join(',');
        h.el.parentElement!.append(cast);
        h.frame({ 0: [0.5, 0.5] });
        expect(h.spot('0')).toEqual([160, 120 - 2 - 20]);
        cast.remove();
        h.frame({ 0: [0.5, 0.5] });
        expect(h.spot('0')).toEqual([160, 128]);
    });

    it('takes a muted angler’s name and bubble down at once', () => {
        const h = setup([angler(0), angler(1)], { bubbles: { 0: { text: 'Hello' } } });
        h.pier.set([angler(1)]);
        h.fixture.detectChanges();
        expect([h.part('0', 'name'), h.part('0', 'said')]).toEqual([null, null]);
        expect(h.words('1')).toBe('Team 1');
    });
});
