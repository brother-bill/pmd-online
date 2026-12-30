import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSourceFiles, appSourceText } from '../../testing/app-sources';

const appRoot = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');
const read = (file: string): string => readFileSync(join(appRoot, file), 'utf8');

/**
 * Where a world dialog (`shell/world-dialogs.ts`) is opened by key. Each file
 * runs only with a scene up, so its chunk has registered the dialog. A new
 * opener is added here once that is true of it; one that is not (a menu, the
 * HUD, a boot service) moves the dialog back to `app.config.ts`.
 */
const OPENERS: Readonly<Record<string, readonly string[]>> = {
    STORAGE_DIALOG: ['features/home/scenes/plot.scene.ts'],
    TABLE_DIALOG: ['features/home/scenes/plot.scene.ts'],
    CRAFTING_DIALOG: [
        'features/home/scenes/plot.scene.ts',
        // The rooms of a home, and of one that is visited: the plot opens both, and nothing else with a home in it.
        'features/home/ui/dialog/pack-room-dialog/pack-room-dialog.component.ts',
        'features/home/ui/dialog/pack-visit-dialog/pack-visit-dialog.component.ts',
    ],
    FRIEND_AREAS_DIALOG: ['features/home/scenes/plot.scene.ts'],
    SHOP_DIALOG: [
        'features/home/scenes/plot.scene.ts',
        // Sudowoodo's menu, itself opened only by the plot (the row below).
        'features/town/ui/dialog/wares-shop-dialog/wares-menu-dialog.component.ts',
    ],
    WARES_MENU_DIALOG: ['features/home/scenes/plot.scene.ts'],
    BULLETIN_BOARD_DIALOG: [
        // Set Out Exploring: raised by the square and the regions (`WorldMapService`).
        'features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts',
        'features/town/scenes/region/region.scene.ts',
    ],
    // A town map opens the card (`PlayerCardService`), and it is up only on one.
    GUILD_ROLL_DIALOG: ['features/town/ui/player-card/player-card.component.ts'],
    DISPLAY_NAME_DIALOG: ['features/town/scenes/hub-world/hub-world.scene.ts'],
    CREDITS_ROLL_DIALOG: ['features/dungeon/scenes/boss-floor.ts', 'shell/test-api/test-api.service.ts'],
};

describe('the dialogs opened by key', () => {
    const files = appSourceFiles(appRoot, { extensions: ['.ts'] }).map(file => ({
        path: file.slice(appRoot.length + 1).replaceAll('\\', '/'),
        text: appSourceText(file),
    }));
    const world = [...read('shell/world-dialogs.ts').matchAll(/^registerDialog\((\w+)\);$/gm)].map(match => match[1]);
    const keyed = files.flatMap(({ path, text }) => {
        const key = /^ {4}static readonly dialogKey = ([A-Z_]+_DIALOG);$/m.exec(text)?.[1];
        const component = /^export class (\w+DialogComponent)\b/m.exec(text)?.[1];
        return key && component ? [{ path, text, key, component }] : [];
    });

    it('finds them (the audit is not scanning a stub)', () => {
        expect(keyed.length).toBeGreaterThanOrEqual(15);
        expect(world.length).toBe(10);
    });

    it('each is registered once: provided at start-up, or with the world', () => {
        const wrong = keyed
            .map(({ component, text }) => ({
                component,
                places: Number(text.includes(`return provideDialog(${component}`)) + Number(world.includes(component)),
            }))
            .filter(({ places }) => places !== 1);
        expect(wrong).toEqual([]);
    });

    it('a world dialog is opened only from code that runs in a scene', () => {
        const opened = Object.fromEntries(
            keyed
                .filter(({ component }) => world.includes(component))
                .map(({ key }) => [
                    key,
                    files.filter(({ text }) => new RegExp(`openDialog\\(\\s*${key}\\b`).test(text)).map(({ path }) => path).sort(),
                ]),
        );
        // The doc comment that shows how to open one by key.
        opened['STORAGE_DIALOG'] = opened['STORAGE_DIALOG']?.filter(path => path !== 'core/services/dialog/dialog-key.ts');
        expect(opened).toEqual(OPENERS);
    });

    it('every chunk with one of those openers registers them', () => {
        expect(read('shell/world-scenes.ts')).toContain("import './world-dialogs';");
        const scenes = read('shell/game-scenes.ts');
        expect(scenes).toContain("withDialogs(import('../features/town/scenes/region/region.scene'))");
        expect(scenes).toContain("withDialogs(import('../features/dungeon/scenes/dungeon.scene'))");
    });
});
