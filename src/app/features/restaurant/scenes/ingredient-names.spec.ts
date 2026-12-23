import { describe, expect, it } from 'vitest';
import type { Translate } from '../../../shared/lib/log-line/log-line';
import { enInstant, esInstant } from '../../../../testing/en-pack';
import { gridOf, initKitchen } from '../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenLayerContext } from './kitchen-layers';
import { ModifiersView } from './modifiers/modifiers-view';
import { StationPrompts } from './stations/prompts';
import { StationsView } from './stations/stations-view';

/**
 * The names the kitchen draws on the canvas, in the player's language: a
 * crate's word, the name over the faced crate, its "take" prompt and
 * Pelipper's restock line. The scene is a stand-in that takes any call; what
 * is read is the words each label ended up with.
 */

/** Anything the views call answers with itself. */
function anything(over: Record<string, unknown> = {}): never {
    const self: unknown = new Proxy(over, {
        get: (target, prop) => {
            if (prop in target) return target[prop as string];
            if (prop === Symbol.toPrimitive) return () => 0;
            return () => self;
        },
    });
    return self as never;
}

interface Label {
    text: string;
}

function context(state: KitchenState, t: Translate, compact = false) {
    const labels: Label[] = [];
    const said: { facing: string | null; prompt: string | null } = { facing: null, prompt: null };
    const textures = { exists: () => false };
    const ctx: KitchenLayerContext = {
        scene: anything({ inputDevice: { device: () => 'keyboard' }, textures, time: { now: 0 }, add: anything(), make: anything() }),
        grid: gridOf(state),
        layout: anything(),
        self: 0,
        reducedMotion: true,
        text: (_x, _y, text) => {
            const label: Record<string, unknown> = { text, displayWidth: text.length * 4, displayHeight: 8, visible: true, depth: 0 };
            const self = anything(label);
            label['setText'] = (next: string) => {
                label['text'] = next;
                return self;
            };
            labels.push(label as unknown as Label);
            return self;
        },
        storyText: (key, params) => t(key, params),
        submit: () => undefined,
        inputCaptured: () => false,
        compact: () => compact,
        glance: () => false,
        announceFacing: name => (said.facing = name),
        announcePrompt: prompt => (said.prompt = prompt),
    };
    return { ctx, said, words: () => labels.map(label => label.text.replace('\n', ' ')) };
}

/** A service whose crates hold the steak, the oran berry and the apple; in a run, day 1 cooks the steak alone. */
function service(run = false): KitchenState {
    const s = initKitchen({
        seed: 1,
        blueprintId: 'diner',
        menu: ['steak', 'oran_stew'],
        chefs: [{ peer: 'aaa', species: 'Pikachu' }],
        ...(run ? { run: {} } : {}),
    });
    s.phase = 'service';
    return s;
}

const crateOf = (s: KitchenState, item: string) =>
    gridOf(s).stations.find(station => station.kind === 'crate' && station.crate === item)!.c;

describe.each([
    ['es', esInstant, { steak: 'Filete', oran_berry: 'Baya Aranja', apple_red: 'Manzana' }],
    ['en', enInstant, { steak: 'Steak', oran_berry: 'Oran Berry', apple_red: 'Apple' }],
] as const)('ingredient names on the kitchen canvas (%s)', (lang, t, names) => {
    it("prints each crate's ingredient on its front", () => {
        const s = service();
        const { ctx, words } = context(s, t);
        new StationsView(ctx).render(s, s, 0, -1, null);
        expect(words()).toEqual(expect.arrayContaining(Object.values(names)));
    });

    it.each(['steak', 'oran_berry'] as const)('names the faced %s crate and what a press takes from it', item => {
        const s = service();
        const { ctx, said } = context(s, t, true);
        const target = crateOf(s, item);
        new StationsView(ctx).render(s, s, 0, target, null);
        new StationPrompts(ctx).render(s, { target, mode: 'hold', gripping: false });
        expect(said.facing).toBe(t('story.restaurant.station.crateOf', { item: names[item] }));
        expect(said.prompt).toContain(`${lang === 'es' ? 'coger' : 'take'} ${names[item]}`);
    });

    it('names what Pelipper brought', () => {
        const s = service(true);
        s.run!.day = 8;
        s.tick = 100;
        s.run!.today = { outages: [], spills: [], nextSpill: 0, short: 'oran_berry', restockAt: 99, restock: 5, request: '' };
        const { ctx, words } = context(s, t);
        new ModifiersView(ctx).render(s, s, 0);
        expect(words()).toContain(t('story.restaurant.day.restock', { item: names.oran_berry }));
    });
});
