import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../testing/app-sources';
import { Scenes } from '../enums/scenes';
import {
    SCENE_REGISTRY,
    WORLD_SCENES,
    sceneClaimsEnter,
    sceneEscOpensMenu,
    sceneHasHubMenu,
} from './scene-registry';

/**
 * The registry is the one table two unrelated subsystems read, so the thing
 * worth testing about it is DRIFT — a scene that grows a behaviour and
 * forgets to say so here.
 *
 * `claimsEnter` is the newest of those, and it is the one with a keyboard
 * collision behind it. Owner, 2026-09-21: Enter with no menu open opens the
 * chat composer. The club binds Enter to "use what is in front of you" (and
 * the hub bound it to the dungeon gate until 2026-11-01); the chat widget
 * skips the key on any scene that says `claimsEnter`, so a scene that binds
 * `keydown-ENTER` without saying so gets BOTH — the gate and the composer,
 * off one press — and a scene that says so without binding it loses Enter
 * for nothing.
 *
 * The hub's row is the one with a regression behind it. Owner, 2026-11-01:
 * "when I press enter key in the hubworld plaza, it opens up the dungeon
 * gate map no matter where I am … it should not be accessible through enter
 * like that, since chat is managed by the enter key." The gate is
 * position-based (`gate-step-in.ts`) with an `[E]` / pad-X prompt where the
 * layout has no trigger rect, and the square's Enter is chat's. The tests at
 * the end hold that: no Enter binding of any Phaser shape in the hub, the
 * dungeon or a district, and the hub not claiming the key.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach `process` via globalThis — a bare one fails the bundle step (the
// same note ui-scale.config.spec.ts and the chat widget's spec carry).
const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

/**
 * Every scene source file that binds ENTER, and the scene it is.
 *
 * Hand-written on purpose: the scenes do not declare their own key
 * uniformly (the hub takes a `DistrictDescriptor`, the club a bare
 * `Scenes.Club`), so a scan cannot resolve file → key on its own. The test
 * below asserts this table is EXHAUSTIVE in both directions, which is the
 * part a scan can do and a human cannot be trusted to.
 */
const ENTER_BINDINGS: readonly { file: string; scene: Scenes }[] = [
    { file: 'features/rhythm/scenes/club.scene.ts', scene: Scenes.Club },
];

/**
 * Every shape a Phaser scene can take ENTER in: the keydown event, a `Key`
 * object by code, or a `Key` by name. The CALL, not the phrase — this file,
 * the registry and the widget all name the event in prose, and a comment is
 * not a binding.
 */
const ENTER_BINDING = /\.on\(\s*['"]keydown-ENTER['"]|KeyCodes\.ENTER\b|addKeys?\(\s*['"]ENTER['"]/;

/** Every .ts file under src/app, so a new scene cannot hide from the scan. */
function sourceFiles(dir: string): string[] {
    const app = join(appRoot, 'src/app');
    return appSourceFiles(join(app, dir), { extensions: ['.ts'] }).map(file => relative(app, file).split('\\').join('/'));
}

describe('scene registry — ENTER ownership is declared once', () => {
    it('lists every source file that binds ENTER', () => {
        const binding = sourceFiles('').filter(file =>
            ENTER_BINDING.test(appSourceText(join(appRoot, 'src/app', file))),
        );
        // Both directions: a new binder must be added here (and to the
        // registry), and a removed binding must not leave a stale claim.
        expect(binding.sort()).toEqual(ENTER_BINDINGS.map(e => e.file).sort());
    });

    it('marks exactly those scenes as claiming Enter', () => {
        for (const { file, scene } of ENTER_BINDINGS) {
            expect(sceneClaimsEnter(scene), `${file} binds Enter`).toBe(true);
        }
        const claimed = SCENE_REGISTRY.filter(entry => entry.claimsEnter).map(e => e.key);
        expect(claimed.sort()).toEqual(ENTER_BINDINGS.map(e => e.scene).sort());
    });

    it('leaves Enter to chat everywhere a player can talk from, bar the Stadium', () => {
        // The dungeon is the surface the owner's 2026-09-21 report is about,
        // the square is the 2026-11-01 one, and the districts are the ones a
        // new map lands on — none of them may quietly claim the key.
        //
        // The exception is named, not derived from the registry (that would
        // assert the table against itself): the Stadium, which became a
        // world scene the same day it joined the party's presence room and
        // kept the "use what is in front of you" binding it has always had.
        const claimants: readonly Scenes[] = [Scenes.Club];
        for (const key of WORLD_SCENES) {
            if (claimants.includes(key as Scenes)) continue;
            expect(sceneClaimsEnter(key), key).toBe(false);
        }
        for (const key of claimants) expect(sceneClaimsEnter(key), key).toBe(true);
    });

    it('treats an unregistered scene key as not claiming Enter', () => {
        // The safe default: chat opening is recoverable (Escape), a
        // swallowed keystroke on an unknown scene is not.
        expect(sceneClaimsEnter('SomeSceneThatDoesNotExist')).toBe(false);
        expect(sceneClaimsEnter('')).toBe(false);
    });

    it('gives the square no key that opens the dungeon gate from anywhere (owner 2026-11-01)', () => {
        // The gate's two doors are a position (`gate-step-in.ts`'s latch,
        // read off the walker each frame) and the `[E]` / pad-X walk-up
        // prompt. A key bound on the scene fires wherever the player stands,
        // which is the bug: Enter opened the world map from the far side of
        // the plaza, and Enter is chat's. So the hub's scene file carries no
        // Enter binding in any shape, its step-in carries no keyboard read
        // at all, and the registry leaves the key to chat there.
        const hub = readFileSync(join(appRoot, 'src/app/features/town/scenes/hub-world/hub-world.scene.ts'), 'utf8');
        expect(ENTER_BINDING.test(hub)).toBe(false);
        // The CALLS, not the word: the file's header names the keyboard as
        // one of the ways a walker moves, which is the point of it.
        const stepIn = readFileSync(join(appRoot, 'src/app/features/town/scenes/hub-world/gate-step-in.ts'), 'utf8');
        expect(/input\.keyboard|keydown-|KeyCodes\.|addKeys?\(/.test(stepIn)).toBe(false);
        expect(sceneClaimsEnter(Scenes.HubWorld)).toBe(false);
    });

    it('binds Enter in no dungeon or district scene either', () => {
        // The same stray binding, looked for where a player can also talk
        // from: the floor, and every outdoor map (the square included, as a
        // district since doc 32 §6 H4).
        for (const dir of ['features/dungeon/scenes', 'features/town/scenes/district', 'features/town/scenes/hub-world']) {
            const bound = sourceFiles(dir).filter(file =>
                ENTER_BINDING.test(appSourceText(join(appRoot, 'src/app', file))),
            );
            expect(bound, dir).toEqual([]);
        }
    });
});

/**
 * The Tab / START menu's mount list, the `claimsEnter` column's sibling and
 * the same kind of table: one place that says where a key does something, so
 * two components cannot each believe they own it.
 *
 * `HubMenuComponent` is mounted ONCE for the whole game now. Before that it
 * was mounted under the overlay's `HubWorldScene` case, which is why Tab
 * opened nothing in the districts, the Stadium, the plot or the house.
 */
describe('scene registry — where the Tab menu lives', () => {
    it('names every town-side scene', () => {
        const townSide: readonly Scenes[] = [
            Scenes.HubWorld,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
            Scenes.Club,
            Scenes.Restaurant,
            Scenes.Plot,
            Scenes.HomeRoom,
            Scenes.Zone,
            Scenes.GuildHall,
            Scenes.PostOffice,
            Scenes.RegionSaltlight,
            Scenes.RegionSkyreach,
            Scenes.RegionHalfturn,
            Scenes.RegionObservatory,
            Scenes.RegionHarrowfield,
            Scenes.RegionLastlight,
            Scenes.SetHideout,
            Scenes.SetTemporalSummit,
            Scenes.RegionEvensong,
        ];
        for (const key of townSide) expect(sceneHasHubMenu(key), key).toBe(true);
        const declared = SCENE_REGISTRY.filter(entry => entry.hubMenu).map(e => e.key);
        expect(declared.sort()).toEqual([...townSide].sort());
    });

    it('leaves the dungeon floor to its own ground menu', () => {
        // Both bind Tab. `dungeon-ground-menu.component.ts` is the floor's,
        // and two menus off one press is the collision this column prevents.
        expect(sceneHasHubMenu(Scenes.Dungeon)).toBe(false);
    });

    it('is a world scene wherever it appears', () => {
        // Not the same set (the dungeon is a world scene without a hub menu),
        // but nothing outside it: a pre-game scene has no bag, no team and no
        // leader to open a menu onto.
        for (const entry of SCENE_REGISTRY) {
            if (entry.hubMenu) expect(entry.world, entry.key).toBe(true);
        }
    });

    it('treats an unregistered scene key as having no menu', () => {
        // The opposite default to `sceneClaimsEnter`, and deliberately: this
        // one decides whether Tab is SWALLOWED, and a swallowed Tab on a
        // scene nobody declared is a keyboard trap (WCAG 2.1.2).
        expect(sceneHasHubMenu('SomeSceneThatDoesNotExist')).toBe(false);
        expect(sceneHasHubMenu(undefined)).toBe(false);
        expect(sceneHasHubMenu('')).toBe(false);
    });
});


/**
 * Escape opens the town menu on every town map (the square's Escape → audio
 * settings handler is gone; Settings is a row of the menu). It is the
 * game's one menu key, and Tab is the browser's (owner 2026-12-01). A scene
 * that binds Escape for something else must veto the menu whenever that
 * binding is live, so one press never both pauses the café (or acts on a
 * floor) and opens the menu over whatever comes next.
 */
describe('scene registry — where Escape opens the town menu', () => {
    /**
     * Every scene source that binds Escape, and the scene it is — the
     * `ENTER_BINDINGS` table's twin, and exhaustive in both directions the
     * same way. The café polls a key object rather than listening for the
     * event, so the scan matches both spellings. `vetoed` names the scene
     * hook that keeps the menu shut while the binding is live.
     */
    const ESC_BINDINGS: readonly { file: string; scene: Scenes; vetoed?: string }[] = [
        { file: 'features/restaurant/scenes/restaurant.scene.ts', scene: Scenes.Restaurant, vetoed: 'hubMenuAllowed' },
        { file: 'features/dungeon/scenes/dungeon.scene.ts', scene: Scenes.Dungeon },
        { file: 'features/colosseum/scenes/colosseum.scene.ts', scene: Scenes.Colosseum },
    ];

    it('opens it on every town map, the Stadium and the café included', () => {
        const opens: readonly Scenes[] = [
            Scenes.HubWorld,
            Scenes.HomeRoom,
            Scenes.Zone,
            Scenes.Plot,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
            Scenes.Club,
            Scenes.Restaurant,
            Scenes.GuildHall,
            Scenes.PostOffice,
            Scenes.RegionSaltlight,
            Scenes.RegionSkyreach,
            Scenes.RegionHalfturn,
            Scenes.RegionObservatory,
            Scenes.RegionHarrowfield,
            Scenes.RegionLastlight,
            Scenes.SetHideout,
            Scenes.SetTemporalSummit,
            Scenes.RegionEvensong,
        ];
        for (const key of opens) expect(sceneEscOpensMenu(key), key).toBe(true);
        const declared = SCENE_REGISTRY.filter(entry => entry.escOpensMenu).map(e => e.key);
        expect(declared.sort()).toEqual([...opens].sort());
        // Every scene with the menu opens it on Escape: one key for the game.
        const menus = SCENE_REGISTRY.filter(entry => entry.hubMenu).map(e => e.key);
        expect(menus.sort()).toEqual([...opens].sort());
    });

    it('is only declared on a scene that has the menu at all', () => {
        for (const entry of SCENE_REGISTRY) {
            if (entry.escOpensMenu) expect(entry.hubMenu, entry.key).toBe(true);
        }
        for (const key of [Scenes.Dungeon, Scenes.MainMenu, Scenes.Title, 'SomeSceneThatDoesNotExist', '', undefined]) {
            expect(sceneEscOpensMenu(key), String(key)).toBe(false);
        }
    });

    it('lists every scene source that binds Escape, and each that opens the menu on it vetoes the menu itself', () => {
        const bound = /\.on\(\s*['"]keydown-ESC['"]|KeyCodes\.ESC\b/;
        const binding = sourceFiles('').filter(file =>
            bound.test(appSourceText(join(appRoot, 'src/app', file))),
        );
        expect(binding.sort()).toEqual(ESC_BINDINGS.map(e => e.file).sort());
        for (const { file, scene, vetoed } of ESC_BINDINGS) {
            if (!vetoed) {
                expect(sceneEscOpensMenu(scene), `${file} binds Escape`).toBe(false);
                continue;
            }
            const source = appSourceText(join(appRoot, 'src/app', file));
            expect(source, `${file} vetoes the menu while its Escape is live`).toMatch(
                new RegExp(`override ${vetoed}\\(\\): boolean \\{\\s*return super\\.${vetoed}\\(\\) && !this\\.kitchen;`),
            );
        }
    });
});
