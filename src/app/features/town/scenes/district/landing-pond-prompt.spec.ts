import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PierPeer } from '../../../fishing/lib/pier/pier-anglers';
import { LandingScene } from './landing.scene';
import { SOUTH_STATIONS } from './landing-stations';

/**
 * The pond's walk-up prompt says how many others are fishing there (doc 108
 * §3). Driven through the real `updatePrompt` and `visiblePeersIn` on a
 * prototype stand-in, so the count, the mutes and the refresh while the
 * player stands still are the scene's own.
 */

const PLAIN = 'Whiscash Pond';
const POND = { x: 252, y: 476 };

/** `fl` is where their lake is at: 0 closed, 1 to 6 open (doc 108 §5). */
const peer = (peerId: string, fl?: number, extra: Partial<PierPeer> = {}): PierPeer => ({
    peerId, name: `Team ${peerId}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0,
    ...(fl === undefined ? {} : { fl }), ...extra,
});

function text(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
    return String(row).replace(/\{\{(\w+)\}\}/g, (_, name: string) => params[name] ?? '');
}

function landing(options: { pondUnlocked?: boolean; company?: boolean } = {}) {
    let peers: readonly PierPeer[] = [];
    let muted: ReadonlySet<string> = new Set();
    const party = new Set<string>();
    const prompt = { words: '', visible: false, setText: (words: string) => ((prompt.words = words), prompt), setVisible: (on: boolean) => ((prompt.visible = on), prompt) };
    const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
        pondUnlocked: options.pondUnlocked ?? true,
        session: {
            selfId: 'me',
            hasCompany: () => options.company ?? true,
            townPeersKey: () => [peers],
            townPeersIn: (location: string) => peers.filter(p => p.location === location),
            isPartyPeer: (id: string) => party.has(id),
        },
        chatCapture: { mutesKey: () => muted, isMuted: (name: string) => muted.has(name) },
        storyText: text,
        player: { sprite: POND },
        interactPrompt: prompt,
        promptTargets: () => [{ key: 'pond', ...POND }],
        nearestExitTarget: () => null,
        exitSignFor: () => undefined,
        playerCard: { isOpen: () => false },
        cutsceneActive: false,
        interactionPrompt: (label: string) => label,
        announceExitPrompt: vi.fn(),
        followPrompt: vi.fn(),
    }) as unknown as { updatePrompt(): void; stationPromptLabel(station: (typeof SOUTH_STATIONS)[number]): string };
    return {
        scene,
        party,
        see: (...now: PierPeer[]) => void (peers = now),
        mute: (...names: string[]) => void (muted = new Set(names)),
        /** What the prompt reads after the next frame. */
        words: () => {
            scene.updatePrompt();
            expect(prompt.visible).toBe(true);
            return prompt.words;
        },
    };
}

describe("the Landing's pond prompt", () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;
    beforeEach(() => {
        balance.sharedPier = true;
    });
    afterEach(() => {
        balance.sharedPier = shipped;
    });

    it('keeps its own words with nobody fishing', () => {
        const h = landing();
        expect(h.words()).toBe(PLAIN);
    });

    it('says how many are fishing, whatever their line is doing', () => {
        const h = landing();
        h.see(peer('a', 1));
        expect(h.words()).toBe('Whiscash Pond · 1 fishing');
        h.see(peer('a', 1), peer('b', 3), peer('c', 6));
        expect(h.words()).toBe('Whiscash Pond · 3 fishing');
    });

    it('follows the count while the player stands there', () => {
        const h = landing();
        expect(h.words()).toBe(PLAIN);
        h.see(peer('a', 2));
        expect(h.words()).toBe('Whiscash Pond · 1 fishing');
        h.see(peer('a', 2), peer('b', 2));
        expect(h.words()).toBe('Whiscash Pond · 2 fishing');
        h.see(peer('a', 0), peer('b', 0));
        expect(h.words()).toBe(PLAIN);
    });

    it('does not count somebody on the beach who is not fishing, nor somebody elsewhere', () => {
        const h = landing();
        h.see(peer('older-game'), peer('walker', 0), peer('away', 2, { location: 'hub' }));
        expect(h.words()).toBe(PLAIN);
        h.see(peer('older-game'), peer('walker', 0), peer('angler', 2));
        expect(h.words()).toBe('Whiscash Pond · 1 fishing');
    });

    it('does not count a muted stranger, from the moment they are muted; a party member always counts', () => {
        const h = landing();
        h.see(peer('a', 2), peer('b', 2));
        expect(h.words()).toBe('Whiscash Pond · 2 fishing');
        h.mute('Team a');
        expect(h.words()).toBe('Whiscash Pond · 1 fishing');
        h.mute('Team a', 'Team b');
        expect(h.words()).toBe(PLAIN);
        h.party.add('a');
        h.see(peer('a', 2), peer('b', 2));
        expect(h.words()).toBe('Whiscash Pond · 1 fishing');
    });

    it('keeps its own words while the pond is shut to this player', () => {
        const h = landing({ pondUnlocked: false });
        h.see(peer('a', 2));
        expect(h.words()).toBe(PLAIN);
    });

    it('keeps its own words with the shared pier switched off, or with no company', () => {
        const alone = landing({ company: false });
        alone.see(peer('a', 2));
        expect(alone.words()).toBe(PLAIN);
        balance.sharedPier = false;
        const off = landing();
        off.see(peer('a', 2));
        expect(off.words()).toBe(PLAIN);
    });

    it("leaves the Landing's other counters alone", () => {
        const h = landing();
        h.see(peer('a', 2));
        const others = SOUTH_STATIONS.filter(station => station.key !== 'pond');
        expect(others.map(station => h.scene.stationPromptLabel(station))).toEqual(others.map(station => text(station.labelKey ?? '')));
    });

    it('is written in all three packs, with the count and the pond as each pack names it', () => {
        for (const pack of [en, es, ja]) {
            const { pondFishing, station } = pack.story.district.south;
            expect(pondFishing).toContain('{{n}}');
            expect(pondFishing.startsWith(station.pond)).toBe(true);
        }
    });
});
