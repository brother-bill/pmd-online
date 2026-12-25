import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { gameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import { nearestWithin } from './district-map';
import type { DistrictStationDef } from './district-stations';
import { NORTH_STATIONS } from '../../../features/town/scenes/district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../../../features/town/scenes/district/landing-stations';
import { SQUARE_STATIONS } from '../../../features/town/scenes/hub-world/square-stations';
import {
    InteractableRegistry,
    TALK_TO_KEY,
    cycleLineIndex,
    dailyLineIndex,
    interactableKey,
    isInteractableKey,
    pickTalkLine,
    resolveLabelParams,
    runInteractable,
    sitterInteractable,
} from './district-interactables';
import type {
    DistrictInteractable,
    InteractableHost,
    InteractableTalk,
} from './district-interactables';

/**
 * The shared layer under townsfolk and points of interest (#1887).
 *
 * `DistrictScene` holds an `InteractableRegistry` per visit, merges its
 * targets into the walk-up prompt, and routes any namespaced key to
 * `runInteractable` before `openStation`. Every DECISION in that path lives
 * in `district-interactables.ts`, so it is asserted here against stubs —
 * the scene itself injects a dozen services and is not stood up under jsdom
 * (see `district.scene.spec.ts`'s header for the same call).
 */

const RADIUS = BALANCE.walkUpPromptRadiusPx;

const TALK: InteractableTalk = {
    kind: 'talk',
    lines: ['story.test.a', 'story.test.b', 'story.test.c'],
};

function row(
    id: string,
    at: { x: number; y: number },
    response: DistrictInteractable['response'] = TALK,
): DistrictInteractable {
    return {
        key: interactableKey('npc', 'test-map', id),
        ...at,
        label: { key: TALK_TO_KEY, speciesParams: { name: 'Chatot' } },
        response,
    };
}

/** A host that records what the runner asked of the scene. */
function host(over: Partial<InteractableHost> = {}) {
    const calls: string[] = [];
    const busy: boolean[] = [];
    const subject: InteractableHost = {
        blocked: () => false,
        hasStation: key => key === 'shop',
        openStation: async key => {
            calls.push(`open:${key}`);
        },
        day: () => '2026-10-12',
        setBusy: value => {
            busy.push(value);
        },
        faceLeader: key => {
            calls.push(`face:${key}`);
            return () => calls.push(`unface:${key}`);
        },
        say: async lineKey => {
            calls.push(`say:${lineKey}`);
        },
        emote: (key, emoteId) => {
            calls.push(`emote:${key}:${emoteId}`);
        },
        ...over,
    };
    return { subject, calls, busy };
}

describe('the walk-up prompt: stations and interactables, nearest wins', () => {
    const station = { key: 'shop', x: 100, y: 100 };

    function nearest(player: { x: number; y: number }, registry: InteractableRegistry) {
        // `DistrictScene.promptTargets()` is exactly this concatenation, and
        // `updatePrompt` exactly this call.
        return nearestWithin(player.x, player.y, RADIUS, [station, ...registry.targets()]);
    }

    it('picks the interactable when it is the nearer of the two', () => {
        const registry = new InteractableRegistry();
        registry.add(row('chatot', { x: 120, y: 100 }));
        expect(nearest({ x: 118, y: 100 }, registry)?.key).toBe('npc:test-map:chatot');
    });

    it('picks the station when IT is the nearer, with the same radius for both', () => {
        const registry = new InteractableRegistry();
        registry.add(row('chatot', { x: 120, y: 100 }));
        expect(nearest({ x: 102, y: 100 }, registry)?.key).toBe('shop');
    });

    it('offers an interactable on its own, and nothing past the radius', () => {
        const registry = new InteractableRegistry();
        registry.add(row('far', { x: 1000, y: 1000 }));
        expect(nearest({ x: 1000 + RADIUS - 1, y: 1000 }, registry)?.key).toBe('npc:test-map:far');
        expect(nearest({ x: 1000 + RADIUS + 1, y: 1000 }, registry)).toBeNull();
    });
});

describe('namespacing: an interactable key is never a station key', () => {
    it('recognises both families and nothing else', () => {
        expect(isInteractableKey(interactableKey('npc', 'GuildGrounds', 'chatot'))).toBe(true);
        expect(isInteractableKey(interactableKey('poi', 'Landing', 'well'))).toBe(true);
        for (const key of ['shop', 'npc', 'npc:', 'npc:map', 'npc::id', 'poi:map:', 'sign:map:id']) {
            expect(isInteractableKey(key), key).toBe(false);
        }
    });

    it('holds every station on every town map outside the namespace', () => {
        // The scene routes on the KEY alone, so a station whose key looked
        // like an interactable's would never reach its `openStation` again.
        const tables: readonly (readonly DistrictStationDef[])[] = [
            NORTH_STATIONS,
            SOUTH_STATIONS,
            SQUARE_STATIONS,
        ];
        for (const station of tables.flat()) {
            expect(isInteractableKey(station.key), station.key).toBe(false);
        }
    });

    it('refuses to register a key outside the namespace', () => {
        const registry = new InteractableRegistry();
        expect(() => registry.add({ ...row('x', { x: 0, y: 0 }), key: 'shop' })).toThrow(/namespaced/);
        expect(registry.size).toBe(0);
    });

    it('does nothing for a station key handed to the runner', async () => {
        const registry = new InteractableRegistry();
        const { subject, calls } = host();
        expect(await runInteractable(registry, 'shop', subject)).toBe(false);
        expect(calls).toEqual([]);
    });
});

describe('the per-visit registry', () => {
    it('forgets its rows AND its talk counts when the visit is cleared', () => {
        const registry = new InteractableRegistry<{ id: number }>();
        const def = row('chatot', { x: 0, y: 0 });
        registry.add(def, { id: 1 });
        expect(registry.takeTalk(def.key)).toBe(0);
        expect(registry.takeTalk(def.key)).toBe(1);
        expect(registry.bodyOf(def.key)).toEqual({ id: 1 });
        registry.clear();
        expect(registry.size).toBe(0);
        expect(registry.targets()).toEqual([]);
        expect(registry.get(def.key)).toBeUndefined();
        registry.add(def);
        expect(registry.takeTalk(def.key)).toBe(0);
    });
});

describe('line picking is deterministic', () => {
    it('cycles through the lines in order, one per interaction, wrapping', () => {
        const picked = [0, 1, 2, 3, 4].map(talks =>
            pickTalkLine(TALK, { key: 'npc:m:a', talks, day: '2026-10-12' }),
        );
        expect(picked).toEqual([
            'story.test.a',
            'story.test.b',
            'story.test.c',
            'story.test.a',
            'story.test.b',
        ]);
        expect(cycleLineIndex(0, 0)).toBe(-1);
    });

    it('plays the same daily line all day, whoever asks and however often', () => {
        const daily: InteractableTalk = { ...TALK, pick: 'daily' };
        const first = pickTalkLine(daily, { key: 'npc:m:a', talks: 0, day: '2026-10-12' });
        for (let talks = 1; talks < 10; talks++) {
            expect(pickTalkLine(daily, { key: 'npc:m:a', talks, day: '2026-10-12' })).toBe(first);
        }
        // Pinned, so a change to the seed's spelling is a deliberate one:
        // every player in a party hears the same line from the same body.
        expect(['2026-10-12', '2026-10-13', '2026-10-14'].map(day =>
            dailyLineIndex('npc:m:a', day, 3),
        )).toEqual([0, 0, 1]);
        expect(dailyLineIndex('npc:m:a', '2026-10-12', 0)).toBe(-1);
    });

    it('moves the daily line across days and across speakers', () => {
        const days = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
        const byDay = new Set(days.map(day => dailyLineIndex('npc:m:a', day, 3)));
        expect(byDay.size).toBeGreaterThan(1);
        const bySpeaker = days.filter(
            day => dailyLineIndex('npc:m:a', day, 3) !== dailyLineIndex('npc:m:b', day, 3),
        );
        expect(bySpeaker.length).toBeGreaterThan(0);
        for (const day of days) {
            const index = dailyLineIndex('npc:m:a', day, 3);
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(3);
        }
    });

    it('never spends a gameplay RNG draw', () => {
        seedGameplayRng(1234);
        const expected = gameplayRng();
        seedGameplayRng(1234);
        const daily: InteractableTalk = { ...TALK, pick: 'daily' };
        for (let i = 0; i < 20; i++) {
            pickTalkLine(daily, { key: `npc:m:${i}`, talks: i, day: '2026-10-12' });
            pickTalkLine(TALK, { key: `npc:m:${i}`, talks: i, day: '2026-10-12' });
        }
        expect(gameplayRng()).toBe(expected);
    });

    it('picks nothing from a row with no lines', () => {
        expect(pickTalkLine({ kind: 'talk', lines: [] }, { key: 'npc:m:a', talks: 0, day: 'd' })).toBeNull();
        expect(pickTalkLine({ kind: 'talk', lines: [], pick: 'daily' }, { key: 'npc:m:a', talks: 0, day: 'd' })).toBeNull();
    });
});

describe('runInteractable', () => {
    it('does nothing at all while a dialog or a cutscene holds input', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('talker', { x: 0, y: 0 }));
        registry.add(row('emoter', { x: 0, y: 0 }, { kind: 'emote', emoteId: 'emoji.heart' }));
        registry.add(row('clerk', { x: 0, y: 0 }, { kind: 'service', station: 'shop' }));
        const { subject, calls, busy } = host({ blocked: () => true });
        for (const id of ['talker', 'emoter', 'clerk']) {
            expect(await runInteractable(registry, interactableKey('npc', 'test-map', id), subject)).toBe(false);
        }
        expect(calls).toEqual([]);
        expect(busy).toEqual([]);
        // …and a refused press does not use up a line.
        const open = host();
        await runInteractable(registry, 'npc:test-map:talker', open.subject);
        expect(open.calls).toContain('say:story.test.a');
    });

    it('a card row opens whose card the map says, and nothing on a map that has none or while input is held', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('mate', { x: 0, y: 0 }, { kind: 'card' }));
        const openCard = vi.fn(() => true);
        expect(await runInteractable(registry, 'npc:test-map:mate', host({ openCard }).subject)).toBe(true);
        expect(openCard).toHaveBeenCalledWith('npc:test-map:mate');
        expect(await runInteractable(registry, 'npc:test-map:mate', host().subject)).toBe(false);
        expect(await runInteractable(registry, 'npc:test-map:mate', host({ openCard, blocked: () => true }).subject)).toBe(false);
        expect(openCard).toHaveBeenCalledOnce();
    });

    it('talks: holds the scene busy, faces the leader, then turns back', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('chatot', { x: 0, y: 0 }));
        let busyDuringSay: boolean | undefined;
        const recorded = host();
        const { subject, calls, busy } = recorded;
        subject.say = async lineKey => {
            busyDuringSay = busy.at(-1);
            calls.push(`say:${lineKey}`);
        };
        expect(await runInteractable(registry, 'npc:test-map:chatot', subject)).toBe(true);
        expect(busyDuringSay).toBe(true);
        expect(calls).toEqual([
            'face:npc:test-map:chatot',
            'say:story.test.a',
            'unface:npc:test-map:chatot',
        ]);
        expect(busy).toEqual([true, false]);
        await runInteractable(registry, 'npc:test-map:chatot', subject);
        expect(calls).toContain('say:story.test.b');
    });

    it('turns back and lets go even when the dialog fails', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('chatot', { x: 0, y: 0 }));
        const { subject, calls, busy } = host({
            say: () => Promise.reject(new Error('dialog failed')),
        });
        await expect(runInteractable(registry, 'npc:test-map:chatot', subject)).rejects.toThrow();
        expect(calls).toEqual(['face:npc:test-map:chatot', 'unface:npc:test-map:chatot']);
        expect(busy).toEqual([true, false]);
    });

    it('leaves a body that opts out of facing alone', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('sleeper', { x: 0, y: 0 }, { ...TALK, faceSpeaker: false }));
        const faceLeader = vi.fn(() => null);
        const { subject } = host({ faceLeader });
        await runInteractable(registry, 'npc:test-map:sleeper', subject);
        expect(faceLeader).not.toHaveBeenCalled();
    });

    it('emotes on the scene stage, with the interactable as the speaker', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('emoter', { x: 0, y: 0 }, { kind: 'emote', emoteId: 'emoji.heart' }));
        const { subject, calls, busy } = host();
        expect(await runInteractable(registry, 'npc:test-map:emoter', subject)).toBe(true);
        expect(calls).toEqual(['emote:npc:test-map:emoter:emoji.heart']);
        expect(busy).toEqual([]);
    });

    it('opens an existing station on the same map, and never anything else', async () => {
        const registry = new InteractableRegistry();
        registry.add(row('clerk', { x: 0, y: 0 }, { kind: 'service', station: 'shop' }));
        registry.add(row('liar', { x: 0, y: 0 }, { kind: 'service', station: 'nowhere' }));
        const { subject, calls } = host();
        expect(await runInteractable(registry, 'npc:test-map:clerk', subject)).toBe(true);
        expect(await runInteractable(registry, 'npc:test-map:liar', subject)).toBe(false);
        expect(calls).toEqual(['open:shop']);
    });
});

describe('labels', () => {
    it('localises species params through the scene, and keeps plain params as they are', () => {
        const params = resolveLabelParams(
            { key: TALK_TO_KEY, params: { mood: 'calm' }, speciesParams: { name: 'Chatot' } },
            species => `<${species}>`,
        );
        expect(params).toEqual({ mood: 'calm', name: '<Chatot>' });
    });
});

describe('a station sitter that declares talk', () => {
    const table: DistrictStationDef = {
        key: 'yard-memory',
        anchor: 'yard-memory',
        x: 0,
        y: 0,
        table: true,
        sitter: { npcId: '0441', npcName: 'Chatot', dx: -24, dy: 8, facing: 'right' },
    };

    it('is no interactable without lines', () => {
        expect(sitterInteractable('GuildGrounds', table, { x: 10, y: 20 })).toBeNull();
    });

    it('becomes a namespaced talk target at its seat, with its own face', () => {
        const talking: DistrictStationDef = {
            ...table,
            sitter: { ...table.sitter!, talk: { lines: ['story.test.a'] } },
        };
        const def = sitterInteractable('GuildGrounds', talking, { x: 10, y: 20 });
        expect(def).toEqual({
            key: 'npc:GuildGrounds:yard-memory',
            x: 10,
            y: 20,
            label: { key: TALK_TO_KEY, speciesParams: { name: 'Chatot' } },
            response: {
                kind: 'talk',
                lines: ['story.test.a'],
                speaker: { species: 'Chatot', dexNo: 441 },
            },
        });
        expect(def!.key).not.toBe(talking.key);
    });

    it("the Play Yard's three sitters declare one, and nobody else in town does (#1887)", () => {
        const talking = [...NORTH_STATIONS, ...SOUTH_STATIONS, ...SQUARE_STATIONS]
            .filter(station => station.sitter?.talk)
            .map(station => station.key);
        expect(talking.sort()).toEqual(['yard-chess', 'yard-gummi', 'yard-memory']);
    });
});

describe('no new multiplayer channel', () => {
    it('imports nothing that can send a frame', () => {
        // Interactions are local: a talk, an emote over a townsfolk, or a
        // counter the player opens for themselves. So there is no channel
        // here, and nothing new for `parse.ts` to validate.
        const source = readFileSync(
            join(process.cwd(), 'src/app/core/scenes/district-kit/district-interactables.ts'),
            'utf8',
        );
        const imports = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1]);
        expect(imports.sort()).toEqual(['./district-stations', '@singularity/pmd-contracts']);
    });
});

const ANTHONY_CHOICE = {
    id: 'square-anthony-name', prompt: 'story.square.townsfolk.anthony-hater.1',
    options: [
        { key: 'no', label: 'story.square.townsfolk.anthony-hater.1-opt.no', reply: 'story.square.townsfolk.anthony-hater.reply.no' },
        { key: 'yes', label: 'story.square.townsfolk.anthony-hater.1-opt.yes', reply: 'story.square.townsfolk.anthony-hater.reply.yes' },
    ],
};

function choiceRow() {
    return row('anthony-hater', { x: 120, y: 100 }, {
        kind: 'talk', lines: [ANTHONY_CHOICE.prompt, 'story.test.grudge'], choice: ANTHONY_CHOICE,
    });
}

describe('an explicit walk-up choice', () => {
    it.each(['yes', 'no'])('records the actual %s result and speaks only that branch', async answer => {
        const registry = new InteractableRegistry();
        const def = choiceRow(); registry.add(def);
        const record = vi.fn(async () => true);
        const lines: string[] = [];
        const h = host({ say: async key => { lines.push(key); return { [ANTHONY_CHOICE.id]: answer }; },
            recordChoice: record });
        await runInteractable(registry, def.key, h.subject);
        expect(record).toHaveBeenCalledWith(ANTHONY_CHOICE.id, answer, expect.any(Function));
        expect(lines).toEqual([ANTHONY_CHOICE.prompt, ANTHONY_CHOICE.options.find(option => option.key === answer)!.reply]);
        expect(h.busy).toEqual([true, false]);
    });

    it.each<Record<string, string>>([{}, { 'square-anthony-name': 'unknown' }])('does not invent a result for %j', async result => {
        const registry = new InteractableRegistry(); const def = choiceRow(); registry.add(def);
        const record = vi.fn(async () => true);
        const say = vi.fn(async () => result);
        await runInteractable(registry, def.key, host({ say, recordChoice: record }).subject);
        expect(record).not.toHaveBeenCalled(); expect(say).toHaveBeenCalledTimes(1);
    });

    it('drops a held answer and its old finally after visit ownership changes', async () => {
        const registry = new InteractableRegistry(); const def = choiceRow(); registry.add(def);
        let active = true; let release!: (result: Record<string, string>) => void;
        const record = vi.fn(async () => true);
        const h = host({ ownsInteraction: () => () => active, recordChoice: record,
            say: () => new Promise(resolve => { release = resolve; }) });
        const old = runInteractable(registry, def.key, h.subject);
        active = false; registry.clear(); registry.add(choiceRow());
        release({ [ANTHONY_CHOICE.id]: 'yes' }); await old;
        expect(record).not.toHaveBeenCalled(); expect(h.busy).toEqual([true]);
        expect(h.calls).not.toContain(`unface:${def.key}`);
    });
});

it('does not deliver an old reply after a different definition replaces it during recording', async () => {
    const registry = new InteractableRegistry(); const def = choiceRow(); registry.add(def);
    let finish!: (recorded: boolean) => void;
    const record = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const say = vi.fn(async () => ({ [ANTHONY_CHOICE.id]: 'yes' }));
    const talking = runInteractable(registry, def.key, host({ say, recordChoice: record }).subject);
    await vi.waitFor(() => expect(record).toHaveBeenCalled());
    registry.add(choiceRow()); finish(true); await talking;
    expect(say).toHaveBeenCalledTimes(1);
});

it('finishes the matching reply when a story revision rebuilds the same authored definition', async () => {
    const registry = new InteractableRegistry(); const def = choiceRow(); registry.add(def);
    const h = host({ say: async key => { h.calls.push(key); return { [ANTHONY_CHOICE.id]: 'no' }; },
        recordChoice: async () => { registry.add({ ...def, response: { ...def.response } }); return true; } });
    await runInteractable(registry, def.key, h.subject);
    expect(h.calls).toContain(ANTHONY_CHOICE.options[0].reply);
    expect(h.busy).toEqual([true, false]);
});
