import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSourceFiles, appSourceText } from '../../testing/app-sources';
import { Scenes } from '../shared/enums/scenes';
import { SceneCatalog } from '../core/scenes/scene-catalog';
import type { SceneClass } from '../core/scenes/scene-catalog';
import { GAME_SCENES, provideGameScenes, warmWorldScenes } from './game-scenes';
import { TestBed } from '@angular/core/testing';

/** Built by the game host before any handoff (`PhaserGameComponent.ngOnInit`). */
const FRONT_DOOR: readonly Scenes[] = [Scenes.Boot, Scenes.Preloader, Scenes.Intro, Scenes.Title, Scenes.MainMenu];

const appRoot = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');

function sources(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
}

describe('the scene catalog (shell/game-scenes.ts)', () => {
    // The dungeon's module graph takes seconds to load on a busy machine:
    // loaded here once, so no test's own time limit pays for it.
    beforeAll(async () => {
        const source = GAME_SCENES[Scenes.Dungeon];
        if (source && 'load' in source) await source.load();
    }, 60_000);

    it('holds every scene a handoff can name', () => {
        const missing = Object.values(Scenes).filter(key => !FRONT_DOOR.includes(key) && !(key in GAME_SCENES));
        expect(missing).toEqual([]);
    });

    it('leaves the front door to the game host', () => {
        expect(FRONT_DOOR.filter(key => key in GAME_SCENES)).toEqual([]);
    });

    it('gives a bundled scene at once and a lazy one as a promise', async () => {
        TestBed.configureTestingModule({ providers: [provideGameScenes()] });
        const catalog = TestBed.inject(SceneCatalog);
        catalog.register({ [Scenes.Club]: { scene: class {} as unknown as SceneClass } });
        expect(catalog.isLazy(Scenes.Club)).toBe(false);
        expect(catalog.resolve(Scenes.Club)).toBeTypeOf('function');
        // #4924: the dungeon is fetched at its door (and warmed at idle), not shipped at boot.
        expect(catalog.isLazy(Scenes.Dungeon)).toBe(true);
        const dungeon = catalog.resolve(Scenes.Dungeon);
        expect(dungeon).toBeInstanceOf(Promise);
        expect(await dungeon).toBeTypeOf('function');
        TestBed.resetTestingModule();
        expect(() => TestBed.inject(SceneCatalog).resolve(Scenes.Club)).toThrow(/not in the scene catalog/);
    });

    /**
     * No scene ships in the game chunk (2026-12-18: the boot closure was
     * over its 10 MiB cap, `scripts/boot-js.mjs`). The front door is the game
     * host's; everything past it is fetched at its door.
     */
    it('ships no scene on the boot path: every source is a loader', () => {
        const bundled = Object.entries(GAME_SCENES)
            .filter(([, source]) => !!source && 'scene' in source)
            .map(([key]) => key);
        expect(bundled).toEqual([]);
    });

    it('Play\'s scenes share one chunk, which the preloader warms', () => {
        const text = readFileSync(join(appRoot, 'shell/game-scenes.ts'), 'utf8');
        expect(text).toContain("const world = () => import('./world-scenes');");
        for (const name of ['HubWorld', 'DistrictNorth', 'DistrictSouth', 'Plot', 'PersonalityQuiz', 'BeachIntro']) {
            expect(text).toContain(`[Scenes.${name}]: { load: () => world().then(`);
        }
        const prefetched: Scenes[] = [];
        warmWorldScenes({ prefetch: key => { prefetched.push(key); return Promise.resolve(); } });
        expect(prefetched).toEqual([Scenes.HubWorld]);
        expect(readFileSync(join(appRoot, 'shell/scenes/preloader/preloader.scene.ts'), 'utf8'))
            .toContain('warmWorldScenes(this.sceneCatalog)');
    });

    /**
     * The world chunk stays its own: one static import of a world scene
     * from outside a scene file (a menu, a service, a dialog) would put the
     * square, its district plumbing and its cutscenes back on the boot path
     * (~1.1 MB on 2026-12-18). A type-only import is erased; a scene's own
     * base class is the other rule's business (below), and every scene is
     * behind a loader.
     */
    it('nothing outside a scene file imports a world scene by value', () => {
        const worldScene = /^import (?!type\b)[^;]*from '[^']*\/(hub-world|guild-grounds|landing|plot|beach-intro|personality-quiz)\.scene';/m;
        const offenders = sources(appRoot)
            .filter(file => !file.endsWith('.scene.ts') && !file.endsWith('shell/world-scenes.ts'))
            .filter(file => worldScene.test(appSourceText(file)))
            .map(file => file.slice(appRoot.length + 1));
        expect(offenders).toEqual([]);
    });

    /**
     * The dungeon's chunk stays its own (#4924): one static import of
     * `dungeon.scene.ts` from outside it would put the scene, its TurnEngine
     * and its builders back on the boot path. A type-only import is erased
     * and costs nothing; the catalog's `import()` is the one way in.
     */
    it('nothing outside the dungeon chunk imports dungeon.scene.ts by value', () => {
        const offenders = sources(appRoot)
            .filter(file => !file.endsWith('dungeon.scene.ts'))
            .filter(file => /^import (?!type\b)[^;]*from '[^']*\/dungeon\.scene';/m.test(appSourceText(file)))
            .map(file => file.slice(appRoot.length + 1));
        expect(offenders).toEqual([]);
        expect(readFileSync(join(appRoot, 'shell/game-scenes.ts'), 'utf8'))
            .toContain("import('../features/dungeon/scenes/dungeon.scene')");
    });

    /**
     * The same for the engine the scene builds. esbuild puts a FILE in a
     * chunk by static reachability, whatever tree-shaking keeps, and the
     * dungeon HUD (on the boot path) imports the turn-system barrel, so a
     * value re-export of `TurnEngine` there kept ~90 KB at boot.
     */
    it('the turn-system barrel re-exports TurnEngine as a type only', () => {
        const barrel = readFileSync(join(appRoot, 'features/dungeon/lib/turn-system/index.ts'), 'utf8')
            .replace(/\/\/[^\n]*/g, '');
        const valueExports = [...barrel.matchAll(/^export \{([^}]*)\} from '\.\/turn-engine';/gm)]
            .flatMap(match => match[1].split(',').map(name => name.trim()))
            .filter(name => name && !name.startsWith('type '));
        expect(valueExports).toEqual([]);
    });

    /**
     * The rule the catalog exists for. A scene that imports another scene's
     * class puts both in one import cycle the moment the other has a way
     * back, which every town scene does.
     */
    it('no scene imports another scene: a handoff names its target by key', () => {
        const sceneFiles = sources(appRoot).filter(file => file.endsWith('.scene.ts'));
        const offenders: string[] = [];
        for (const file of sceneFiles) {
            const text = appSourceText(file);
            // A base class is the one scene a scene may import (with its types).
            const imports = [...text.matchAll(/^import (?:type )?\{([^}]+)\} from '([^']+\.scene)';/gm)];
            for (const from of new Set(imports.map(match => match[2]))) {
                const names = imports.filter(match => match[2] === from)
                    .flatMap(match => match[1].split(',').map(name => name.replace(/^\s*type\s+/, '').trim()));
                if (!names.some(name => new RegExp(`extends ${name}\\b`).test(text))) {
                    offenders.push(`${file.slice(appRoot.length + 1)} ← ${from}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
