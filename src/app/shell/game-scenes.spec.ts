import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Scenes } from '../shared/enums/scenes';
import { SceneCatalog } from '../core/scenes/scene-catalog';
import { GAME_SCENES, provideGameScenes } from './game-scenes';
import { TestBed } from '@angular/core/testing';

/** Built by the game host before any handoff (`PhaserGameComponent.ngOnInit`). */
const FRONT_DOOR: readonly Scenes[] = [Scenes.Boot, Scenes.Preloader, Scenes.Intro, Scenes.Title, Scenes.MainMenu];

const appRoot = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sources(path);
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
    });
}

describe('the scene catalog (shell/game-scenes.ts)', () => {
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
        expect(catalog.isLazy(Scenes.HubWorld)).toBe(false);
        expect(catalog.resolve(Scenes.HubWorld)).toBeTypeOf('function');
        expect(catalog.isLazy(Scenes.Club)).toBe(true);
        TestBed.resetTestingModule();
        expect(() => TestBed.inject(SceneCatalog).resolve(Scenes.Club)).toThrow(/not in the scene catalog/);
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
            const text = readFileSync(file, 'utf8');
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
