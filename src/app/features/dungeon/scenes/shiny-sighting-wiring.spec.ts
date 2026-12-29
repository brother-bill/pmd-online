import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { ShinySightings } from '../lib/shiny-sighting';
import { SHINY_SIGHTING_SFX } from '../config/shiny-sighting-sfx.config';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { BALANCE } from '../../../shared/config/balance.config';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * The scene's half of a shiny foe's first sight (owner 2026-12-06; a shiny
 * boss since 2026-12-19, held until its intro is over), driven
 * through the prototype over a stand-in as `boss-recruit-roll-wiring.spec.ts`
 * does: the log line, the sound and the sparkle, once per shiny per floor,
 * off what `visibleEnemies()` (Z-targeting's rule) says the leader can see,
 * and only at the leader's prompt. A wild one out of sight is heard first
 * (owner 2026-12-25): the sound and a line that says neither who nor where.
 * The stand-in records what the sparkle
 * draws (`shiny-sparkle.spec.ts` owns its shape): its stars, its tweens, and
 * a later wave held until the spec runs it.
 */

interface StandInEnemy {
    id: string;
    speciesName: string;
    isPlayer: false;
    isAlly: boolean;
    isShiny: boolean;
    isBoss: boolean;
    isPassive: boolean;
    coatDraw?: number;
    stats: { hp: number };
    cinematicTarget: () => { x: number; y: number; displayHeight: number } | null;
}

function enemy(id: string, extra: Partial<StandInEnemy> = {}): StandInEnemy {
    return {
        id,
        speciesName: 'Pikachu',
        isPlayer: false,
        isAlly: false,
        isShiny: false,
        isBoss: false,
        isPassive: false,
        stats: { hp: 30 },
        cinematicTarget: () => ({ x: 10, y: 20, displayHeight: 30 }),
        ...extra,
    };
}

const HEARD: [string, undefined] = ['dungeon.log.floor.shiny-nearby', undefined];
/** Long enough for the last chime to have rung out. */
const LATER = SHINY_SIGHTING_SFX.lengthMs;

function floor(enemies: StandInEnemy[], floorNumber = 3) {
    const messages: [string, Record<string, unknown> | undefined][] = [];
    const play = vi.fn(async () => undefined);
    let board = enemies;
    let visible: StandInEnemy[] = [];
    let prompt = true;
    let bossIntroDone = false;
    const visibleEnemies = vi.fn(() => visible);
    const stars: string[] = [];
    const tweens: Record<string, unknown>[] = [];
    const counters: Record<string, unknown>[] = [];
    const laterWaves: (() => void)[] = [];
    const glyph = (): unknown => {
        const api: Record<string, unknown> = { active: true, destroy: () => undefined };
        for (const method of ['setOrigin', 'setScale', 'setDepth', 'setAlpha', 'setPosition', 'setText']) {
            api[method] = () => api;
        }
        return api;
    };
    const time = { now: 0, delayedCall: (_ms: number, fn: () => void) => void laterWaves.push(fn) };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        sys: { isActive: () => true },
        add: { text: (_x: number, _y: number, text: string) => (stars.push(text), glyph()) },
        tweens: {
            add: (config: Record<string, unknown>) => void tweens.push(config),
            addCounter: (config: Record<string, unknown>) => void counters.push(config),
        },
        time,
        shinyChimedAt: -Infinity,
        run: { runSeed: () => 77, coatSalt: () => 5 },
        player: {},
        turnEngine: { playerAcceptsActions: () => prompt, getAllEnemies: () => board.filter(e => e.stats.hp > 0) },
        // The list the floor began with: a later spawn is on the engine's only
        enemies,
        shinySightings: new ShinySightings(),
        dungeonTurnStore: {
            floorNumber: () => floorNumber,
            addMessage: (key: string, params?: Record<string, unknown>) => void messages.push([key, params]),
        },
        battleSfx: { play },
        visibleEnemies,
    });
    Object.defineProperty(scene, 'bossIntroDone', { get: () => bossIntroDone });
    const frame = () => (scene as unknown as { watchShinySightings(): void }).watchShinySightings();
    return {
        scene,
        frame,
        messages,
        play,
        stars,
        tweens,
        counters,
        laterWaves,
        visibleEnemies,
        wait: (ms: number) => void (time.now += ms),
        stand: (list: StandInEnemy[]) => void (board = list),
        see: (list: StandInEnemy[]) => void (visible = list),
        prompt: (open: boolean) => void (prompt = open),
        introOver: () => void (bossIntroDone = true),
        sightings: () => (scene as unknown as { shinySightings: ShinySightings }).shinySightings,
    };
}

describe('DungeonScene — a wild shiny\'s first sight', () => {
    afterEach(() => setReducedMotionOverride(undefined));

    it('a floor with no shiny never asks who the leader can see', () => {
        const f = floor([enemy('a'), enemy('b')]);
        f.see([enemy('a')]);
        f.frame();
        expect(f.visibleEnemies).not.toHaveBeenCalled();
        expect(f.play).not.toHaveBeenCalled();
    });

    it('the first frame a shiny is in sight: the sound and the sparkle, once', () => {
        const shiny = enemy('s', { isShiny: true, speciesName: 'Eevee' });
        const f = floor([enemy('a'), shiny]);
        f.see([shiny]);
        f.frame();
        // "✨ A shiny Eevee appeared!", the name in the foe's color
        expect(f.messages).toEqual([
            ['dungeon.log.floor.shiny-sighted', { name: { ref: 'foe', name: 'Eevee' } }],
        ]);
        expect(f.play).toHaveBeenCalledExactlyOnceWith(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
        // The first ring bursts off the body at once
        expect(f.stars).toEqual(Array(BALANCE.shinySighting.stars).fill('✦'));

        // In and out of view for the rest of the floor: nothing more
        f.see([]);
        f.frame();
        f.see([shiny]);
        f.frame();
        expect(f.messages).toHaveLength(1);
        expect(f.play).toHaveBeenCalledOnce();
        expect(f.stars).toHaveLength(BALANCE.shinySighting.stars);
    });

    it('the sparkle reads the live body: a later wave over a fainted one draws nothing', () => {
        const shiny = enemy('s', { isShiny: true });
        const f = floor([shiny]);
        f.see([shiny]);
        f.frame();
        const first = f.stars.length;
        expect(f.laterWaves.length).toBeGreaterThan(0);
        shiny.stats.hp = 0;
        for (const wave of f.laterWaves) wave();
        expect(f.stars).toHaveLength(first);
    });

    it('under the player\'s reduced-motion choice: one still glint, nothing flying', () => {
        setReducedMotionOverride(true);
        const shiny = enemy('s', { isShiny: true });
        const f = floor([shiny]);
        f.see([shiny]);
        f.frame();
        expect(f.stars).toEqual(['✦']);
        expect(f.tweens).toEqual([]);
        expect(f.counters).toHaveLength(1);
        // The sound is the same either way
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('waits for the leader\'s prompt: nothing under the floor card or a cutscene', () => {
        const shiny = enemy('s', { isShiny: true });
        const f = floor([shiny]);
        f.see([shiny]);
        f.prompt(false);
        f.frame();
        expect(f.play).not.toHaveBeenCalled();
        expect(f.messages).toEqual([]);
        expect(f.sightings().hasSeen('s')).toBe(false);
        f.prompt(true);
        f.frame();
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('a shopkeeper and a shiny teammate are not news', () => {
        const others = [
            enemy('keeper', { isShiny: true, isPassive: true }),
            enemy('pal', { isShiny: true, isAlly: true }),
        ];
        const f = floor(others);
        f.see(others);
        f.frame();
        expect(f.visibleEnemies).not.toHaveBeenCalled();
        expect(f.play).not.toHaveBeenCalled();
    });
});

describe('DungeonScene — a wild shiny is heard before it is seen', () => {
    it('on the floor and out of sight: the sound and one line, no name and no sparkle, once', () => {
        const f = floor([enemy('a'), enemy('s', { isShiny: true, speciesName: 'Eevee' })]);
        f.frame();
        f.wait(LATER);
        f.frame();
        expect(f.messages).toEqual([HEARD]);
        expect(f.play).toHaveBeenCalledExactlyOnceWith(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
        expect(f.stars).toEqual([]);
        expect(f.sightings().hasSeen('s')).toBe(false);
    });

    it('then its first sight is what it always was, with its own sound', () => {
        const shiny = enemy('s', { isShiny: true });
        const f = floor([shiny]);
        f.frame();
        f.wait(LATER);
        f.see([shiny]);
        f.frame();
        expect(f.messages.map(([key]) => key)).toEqual(['dungeon.log.floor.shiny-nearby', 'dungeon.log.floor.shiny-sighted']);
        expect(f.play).toHaveBeenCalledTimes(2);
        expect(f.stars).toHaveLength(BALANCE.shinySighting.stars);
    });

    it('seen while the first sound still rings: the line and the sparkle, no second sound', () => {
        const shiny = enemy('s', { isShiny: true });
        const f = floor([shiny]);
        f.frame();
        f.wait(LATER - 1);
        f.see([shiny]);
        f.frame();
        expect(f.messages).toHaveLength(2);
        expect(f.stars).toHaveLength(BALANCE.shinySighting.stars);
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('two at once are one sound and one line; a later spawn is heard on its own', () => {
        const wild = [enemy('s', { isShiny: true }), enemy('t', { isShiny: true })];
        const f = floor(wild);
        f.frame();
        expect(f.messages).toEqual([HEARD]);
        expect(f.play).toHaveBeenCalledOnce();

        f.wait(LATER);
        f.stand([...wild, enemy('enemy-r2-9', { isShiny: true })]);
        f.frame();
        expect(f.messages).toEqual([HEARD, HEARD]);
        expect(f.play).toHaveBeenCalledTimes(2);
    });

    it('one in view and one not, in the same frame: both lines, one sound', () => {
        const near = enemy('s', { isShiny: true });
        const f = floor([near, enemy('t', { isShiny: true })]);
        f.see([near]);
        f.frame();
        expect(f.messages.map(([key]) => key)).toEqual(['dungeon.log.floor.shiny-sighted', 'dungeon.log.floor.shiny-nearby']);
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('a boss, a mini boss and a robbed Kecleon keep their first sight and are not heard', () => {
        const f = floor([
            enemy('boss-0', { isShiny: true, isBoss: true }),
            enemy('boss-pit-mini-10', { isShiny: true, isBoss: true }),
            enemy('kecleon-shopkeeper', { isShiny: true }),
            enemy('kecleon-thief-hunter-0-12', { isShiny: true }),
        ]);
        f.introOver();
        f.frame();
        expect(f.messages).toEqual([]);
        expect(f.play).not.toHaveBeenCalled();
    });

    it('a reload of the floor is quiet about it, and hears a new one', () => {
        const shiny = () => enemy('enemy-3', { isShiny: true, coatDraw: 3 });
        floor([shiny()]).frame();

        const reloaded = floor([shiny()]);
        reloaded.frame();
        expect(reloaded.messages).toEqual([]);
        expect(reloaded.play).not.toHaveBeenCalled();
        reloaded.stand([shiny(), enemy('enemy-r8-1', { isShiny: true, coatDraw: 8 })]);
        reloaded.frame();
        expect(reloaded.messages).toEqual([HEARD]);
        expect(reloaded.play).toHaveBeenCalledOnce();
    });

    it('one already seen before the reload is not heard after it', () => {
        const shiny = enemy('enemy-3', { isShiny: true, coatDraw: 3 });
        const f = floor([shiny]);
        f.see([shiny]);
        f.frame();
        const reloaded = floor([shiny]);
        reloaded.frame();
        expect(reloaded.messages).toEqual([]);
    });

    it('the same draw on the next floor is another Pokémon', () => {
        const shiny = () => enemy('enemy-3', { isShiny: true, coatDraw: 3 });
        floor([shiny()]).frame();
        const next = floor([shiny()], 4);
        next.frame();
        expect(next.messages).toEqual([HEARD]);
    });
});

describe('DungeonScene — who the leader can see', () => {
    it('reads the engine\'s board, so a spawn after a knockout is seen too', () => {
        const f = floor([]);
        const late = { ...enemy('enemy-r2-9', { isShiny: true }), position: { x: 5, y: 4 } };
        f.stand([late]);
        Object.assign(f.scene, {
            visibleEnemies: (DungeonScene.prototype as unknown as { visibleEnemies(): StandInEnemy[] }).visibleEnemies,
            player: { currentGridPosition: { x: 4, y: 4 } },
            roomIndexAt: () => 0,
        });
        Object.assign((f.scene as unknown as { turnEngine: object }).turnEngine, { visibleArea: () => null });
        f.frame();
        expect(f.messages.map(([key]) => key)).toEqual(['dungeon.log.floor.shiny-sighted']);
    });
});

describe('DungeonScene — a shiny boss is announced as the fight opens', () => {
    afterEach(() => setReducedMotionOverride(undefined));

    it('held under its intro, then the wild shiny\'s cue, once', () => {
        const boss = enemy('boss-0', { isShiny: true, isBoss: true, speciesName: 'Groudon' });
        const f = floor([boss]);
        f.see([boss]);
        // On the board and in sight, but its intro is still playing
        f.frame();
        expect(f.play).not.toHaveBeenCalled();
        expect(f.sightings().hasSeen('boss-0')).toBe(false);

        f.introOver();
        f.frame();
        expect(f.messages).toEqual([
            ['dungeon.log.floor.shiny-sighted', { name: { ref: 'foe', name: 'Groudon' } }],
        ]);
        expect(f.play).toHaveBeenCalledExactlyOnceWith(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
        expect(f.stars).toEqual(Array(BALANCE.shinySighting.stars).fill('✦'));

        f.frame();
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('a wild shiny in sight is not held by a boss intro', () => {
        const boss = enemy('boss-0', { isShiny: true, isBoss: true });
        const wild = enemy('enemy-1', { isShiny: true });
        const f = floor([boss, wild]);
        f.see([boss, wild]);
        f.frame();
        expect(f.messages.map(([, params]) => params)).toEqual([{ name: { ref: 'foe', name: 'Pikachu' } }]);
        expect(f.sightings().hasSeen('enemy-1')).toBe(true);
        expect(f.sightings().hasSeen('boss-0')).toBe(false);
    });

    it('a mini boss of the Pit has no intro to wait for', () => {
        const mini = enemy('boss-pit-mini-10', { isShiny: true, isBoss: true });
        const f = floor([mini]);
        f.see([mini]);
        f.frame();
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('its next forme is the same Pokémon: no second cue', () => {
        const boss = enemy('boss-0', { isShiny: true, isBoss: true });
        const f = floor([boss]);
        f.introOver();
        f.see([boss]);
        f.frame();
        const next = enemy('boss-0-forme-1', { isShiny: true, isBoss: true });
        boss.stats.hp = 0;
        f.stand([next]);
        f.see([next]);
        f.frame();
        expect(f.play).toHaveBeenCalledOnce();
    });

    it('a plain boss gets nothing, and never asks who is in sight', () => {
        const boss = enemy('boss-0', { isBoss: true });
        const f = floor([boss]);
        f.introOver();
        f.see([boss]);
        f.frame();
        expect(f.visibleEnemies).not.toHaveBeenCalled();
        expect(f.play).not.toHaveBeenCalled();
    });
});

describe('DungeonScene — a shiny that joins', () => {
    afterEach(() => setReducedMotionOverride(undefined));

    /** `offerWildRecruit` over a stand-in: the roster has room, the player says yes. */
    function recruiting(entry: { shiny?: boolean; partySlot: number }, placement: 'party' | 'storage') {
        const f = floor([]);
        const body = { ...enemy('ally-1', { isAlly: true }) };
        Object.assign(f.scene, {
            saveService: { canAddToRoster: async () => true, getRosterEntry: async () => undefined, addToRoster: async () => ({ id: 'r1', ...entry }) },
            run: { isPit: () => false },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            mayFieldLocalAllies: () => true,
            askRecruitSlot: async () => null,
            wildRecruitPrompt: () => ({}),
            dialogService: { confirm: async () => true },
            placeWildRecruit: async () => placement,
            entityGrid: { getAt: (at: { x: number; y: number }) => (at.x === 3 && at.y === 4 && placement === 'party' ? body : undefined) },
        });
        const offer = () =>
            (f.scene as unknown as {
                offerWildRecruit(r: { species: string; level: number; moves: string[]; position: { x: number; y: number }; shiny?: boolean }): Promise<string | null>;
            }).offerWildRecruit({ species: 'Eevee', level: 5, moves: ['Tackle'], position: { x: 3, y: 4 }, shiny: entry.shiny });
        return { ...f, offer, body };
    }

    it('stands up on the floor: the sound, and the sparkle off its body', async () => {
        const f = recruiting({ shiny: true, partySlot: 1 }, 'party');
        await expect(f.offer()).resolves.toBe('party');
        expect(f.play).toHaveBeenCalledExactlyOnceWith(SHINY_SIGHTING_SFX.key, { volume: SHINY_SIGHTING_SFX.volume });
        expect(f.stars).toEqual(Array(BALANCE.shinySighting.stars).fill('✦'));
    });

    it('goes to storage (or the party for later): the sound, with no body to sparkle off', async () => {
        const f = recruiting({ shiny: true, partySlot: -1 }, 'storage');
        await expect(f.offer()).resolves.toBe('storage');
        expect(f.play).toHaveBeenCalledOnce();
        expect(f.stars).toEqual([]);
    });

    it('under reduced motion: the still glint over the new teammate', async () => {
        setReducedMotionOverride(true);
        const f = recruiting({ shiny: true, partySlot: 1 }, 'party');
        await f.offer();
        expect(f.stars).toEqual(['✦']);
        expect(f.tweens).toEqual([]);
    });

    it('a plain recruit gets neither', async () => {
        const f = recruiting({ partySlot: 1 }, 'party');
        await expect(f.offer()).resolves.toBe('party');
        expect(f.play).not.toHaveBeenCalled();
        expect(f.stars).toEqual([]);
    });
});
