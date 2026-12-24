import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { AssetService } from '../../../../../core/services/asset.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../../shared/enums/scenes';
import { AppEvents, EventBus } from '../../../../../shared/events';
import { PMD_DIRECTIONS } from '../../../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../../../shared/types/grid';
import type { PokemonManifest } from '../../../../../shared/types/sprite-manifest';
import type {
    SheetSize,
    SpriteViewerLoadResult,
    SpriteViewerStage,
    SpriteViewerStageOptions,
} from '../../../lib/sprite-viewer/sprite-viewer';
import { SPOT_GALLERY_SIZE } from '../../../lib/sprite-viewer/sprite-viewer';
import type { SpottedStill } from '../../../../../shared/lib/pokemon-sprite/spotted-atlas';
import { SPOT_SEED_MAX, isSpotSeed } from '../../../../../shared/lib/sprites/spot-seed';
import { SPRITE_VIEWER_STAGE_LOADER, SpriteViewerDialogComponent } from './sprite-viewer-dialog.component';

/**
 * The sprite viewer dialog over a fake stage: who may open it, what the
 * manifest puts in its animation list, the sheet-size flag and a 404 named.
 * The stage itself is the game's own sprite code (`sprite-viewer-stage.ts`)
 * and is never booted here.
 */

const MANIFEST: PokemonManifest = {
    id: '0025',
    name: 'Pikachu',
    default_variant: '0000',
    variants: {
        '0000': {
            metadata: { id: '0000', name: '0000', path: '0000' },
            animations: {
                Walk: {
                    frame_width: 32,
                    frame_height: 40,
                    frame_count: 4,
                    durations: [8, 10, 8, 10],
                    files: { Anim: { image: 'Walk-Anim.png', json: 'Walk-Anim.json' } },
                },
                Idle: {
                    frame_width: 24,
                    frame_height: 40,
                    frame_count: 3,
                    durations: [40, 2, 3],
                    files: { Anim: { image: 'Idle-Anim.png', json: 'Idle-Anim.json' } },
                },
            },
        },
        '0000/0001': {
            metadata: { id: '0000/0001', name: 'Shiny', path: '0000_0001' },
            animations: {},
        },
    },
};

/** Records what the dialog asks of the stage; sheets measure what `sheets` says. */
class FakeStage implements SpriteViewerStage {
    readonly calls: string[] = [];
    sheets: Record<string, SheetSize> = { Idle: { width: 72, height: 320 }, Walk: { width: 130, height: 320 } };
    loadResult: SpriteViewerLoadResult = { ok: true, manifest: MANIFEST, variantId: '0000' };
    destroyed = false;
    constructor(readonly options: SpriteViewerStageOptions) {}
    async loadSpecies(id: string): Promise<SpriteViewerLoadResult> {
        this.calls.push(`load ${id}`);
        return this.loadResult;
    }
    async switchVariant(id: string): Promise<boolean> {
        this.calls.push(`variant ${id}`);
        return true;
    }
    async setSpots(seed: number | null): Promise<boolean> {
        this.calls.push(`spots ${seed}`);
        return true;
    }
    readonly stills: (readonly number[])[] = [];
    spotStills(seeds: readonly number[]): readonly SpottedStill[] {
        this.stills.push(seeds);
        return seeds.map(seed => ({ seed, width: 1, height: 1, pixels: new Uint8ClampedArray(4) }));
    }
    async play(animation: string, direction: string): Promise<boolean> {
        this.calls.push(`play ${animation} ${direction}`);
        return true;
    }
    async loadAll(): Promise<void> {
        this.calls.push('loadAll');
    }
    setDirection(d: string): void { this.calls.push(`dir ${d}`); }
    setLoop(loop: boolean): void { this.calls.push(`loop ${loop}`); }
    setSpeed(speed: number): void { this.calls.push(`speed ${speed}`); }
    setShadow(on: boolean): void { this.calls.push(`shadow ${on}`); }
    setOverlay(on: boolean): void { this.calls.push(`overlay ${on}`); }
    pause(): void { this.calls.push('pause'); }
    resume(): void { this.calls.push('resume'); }
    step(delta: 1 | -1): void { this.calls.push(`step ${delta}`); }
    sheetSize(animation: string): SheetSize | null {
        return this.sheets[animation] ?? null;
    }
    drawn: Record<string, readonly Direction8[]> = {};
    sheetDirections(animation: string): readonly Direction8[] | null {
        return this.drawn[animation] ?? null;
    }
    missingFiles() {
        return this.loadResult.ok ? [] : this.loadResult.missing;
    }
    destroy(): void {
        this.destroyed = true;
    }
}

interface Mounted {
    root: HTMLElement;
    stage: () => FakeStage | null;
    loads: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    scene: ReturnType<typeof signal<{ scene: { key: string } } | undefined>>;
    destroy: () => void;
}

async function mount(opts: { allowed: boolean; configure?: (stage: FakeStage) => void }): Promise<Mounted> {
    let stage: FakeStage | null = null;
    const loads = vi.fn(async () => async (options: SpriteViewerStageOptions) => {
        stage = new FakeStage(options);
        opts.configure?.(stage);
        return stage;
    });
    const close = vi.fn();
    const scene = signal<{ scene: { key: string } } | undefined>(undefined);
    TestBed.configureTestingModule({
        imports: [SpriteViewerDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => opts.allowed } },
            { provide: SPRITE_VIEWER_STAGE_LOADER, useValue: loads },
            { provide: AssetService, useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` } },
            { provide: SceneService, useValue: { currentScene: scene.asReadonly() } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(SpriteViewerDialogComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle();
    return {
        root: fixture.nativeElement as HTMLElement,
        stage: () => stage,
        loads,
        close,
        scene,
        destroy: () => fixture.destroy(),
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

const byTestId = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) =>
    root.querySelector<T>(`[data-testid="${id}"]`);

/** The tabs beside the stage, by label. */
const tabButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-testid="sprite-viewer-tabs"] [role="tab"]')];

async function showTab(root: HTMLElement, label: string): Promise<void> {
    const tab = tabButtons(root).find(b => b.textContent?.includes(label));
    if (!tab) throw new Error(`no tab ${label}`);
    tab.click();
    await settle();
}

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('the sprite viewer gate', () => {
    it('a player who reaches the dialog gets the locked notice, and no stage is fetched or booted', async () => {
        const { root, loads, stage } = await mount({ allowed: false });
        expect(byTestId(root, 'sprite-viewer-locked')?.textContent).toContain('developer tool');
        expect(byTestId(root, 'sprite-viewer-stage')).toBeNull();
        expect(byTestId(root, 'sprite-viewer-animations')).toBeNull();
        expect(loads).not.toHaveBeenCalled();
        expect(stage()).toBeNull();
    });

    it('behind the gate: the stage boots on the CDN every sprite uses, and the first species loads', async () => {
        const { root, stage } = await mount({ allowed: true });
        expect(byTestId(root, 'sprite-viewer-locked')).toBeNull();
        expect(stage()?.options.resolveUrl('sprites/0025/manifest.json')).toBe(
            'https://cdn.test/sprites/0025/manifest.json',
        );
        expect(stage()?.calls).toContain('load 0025');
    });
});

describe('the manifest becomes the animation list', () => {
    it('one button per declared animation, with its frame count, and Idle plays first', async () => {
        const { root, stage } = await mount({ allowed: true });
        const buttons = [...byTestId(root, 'sprite-viewer-animations')!.querySelectorAll('button')];
        expect(buttons.map(b => b.textContent?.trim())).toEqual(['Walk (4)', 'Idle (3)']);
        expect(stage()?.calls).toContain('play Idle down');
        expect(byTestId(root, 'sprite-viewer-anim-Idle')?.getAttribute('aria-pressed')).toBe('true');
        await showTab(root, 'Numbers');
        expect(byTestId(root, 'sprite-viewer-stats')?.textContent).toContain('24 x 40 px');
        expect(byTestId(root, 'sprite-viewer-stats')?.textContent).toContain('45 ticks, 750 ms');
    });

    it('lists the variants, and a pick switches the stage to it', async () => {
        const { root, stage } = await mount({ allowed: true });
        await showTab(root, 'Variants');
        expect(byTestId(root, 'sprite-viewer-variant-0000')?.textContent?.trim()).toBe('Base');
        byTestId(root, 'sprite-viewer-variant-0000/0001')!.click();
        await settle();
        expect(stage()?.calls).toContain('variant 0000/0001');
    });

    it('the transport drives the stage: direction, step, loop, speed, overlay', async () => {
        const { root, stage } = await mount({ allowed: true });
        byTestId(root, 'sprite-viewer-dir-up-left')!.click();
        byTestId(root, 'sprite-viewer-step-forward')!.click();
        await showTab(root, 'Playback');
        byTestId(root, 'sprite-viewer-loop')!.click();
        byTestId(root, 'sprite-viewer-speed-0.25')!.click();
        byTestId(root, 'sprite-viewer-overlay')!.click();
        await settle();
        expect(stage()?.calls).toEqual(
            expect.arrayContaining(['dir up-left', 'step 1', 'loop false', 'speed 0.25', 'overlay true']),
        );
        expect(byTestId(root, 'sprite-viewer-dir-up-left')?.getAttribute('aria-label')).toBe('Up left');
        expect(byTestId(root, 'sprite-viewer-overlay')?.getAttribute('aria-pressed')).toBe('true');
    });
});

/**
 * Owner 2026-11-14: the lists were below the stage and had to be scrolled to.
 * Everything to choose from is a tab beside the stage now, each named with
 * how many it holds, and switching tabs never takes the stage away.
 */
describe('the tabs beside the stage', () => {
    it('names every tab, Animations first and open, with the counts that say there is more', async () => {
        const { root } = await mount({ allowed: true });
        expect(tabButtons(root).map(b => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
            'Animations 2',
            'Variants 2',
            'Species 1026',
            'Playback',
            'Numbers',
            'Portraits',
            'Floor',
        ]);
        expect(tabButtons(root)[0].getAttribute('aria-selected')).toBe('true');
    });

    it('the stage and its frame and direction controls stay on every tab', async () => {
        const { root } = await mount({ allowed: true });
        for (const label of ['Variants', 'Species', 'Playback', 'Numbers', 'Animations']) {
            await showTab(root, label);
            for (const id of ['sprite-viewer-stage', 'sprite-viewer-play', 'sprite-viewer-dir-down']) {
                expect(byTestId(root, id), `${label}: ${id}`).not.toBeNull();
            }
        }
    });
});

describe('the sheet-size check', () => {
    it('a sheet of frame x frames x directions reads as expected', async () => {
        const { root } = await mount({ allowed: true });
        await showTab(root, 'Numbers');
        expect(byTestId(root, 'sprite-viewer-sheet')?.textContent).toContain('72 x 320 px, as expected');
    });

    it('counts the rows the loaded sheet draws, not the ones a manifest leaves out (Farigiraf)', async () => {
        const idle = MANIFEST.variants['0000'].animations['Idle'];
        const manifest: PokemonManifest = {
            ...MANIFEST,
            variants: { '0000': { ...MANIFEST.variants['0000'], animations: {
                Idle: { ...idle, available_directions: PMD_DIRECTIONS.filter(d => d !== 'left' && d !== 'right') },
            } } },
        };
        const { root } = await mount({
            allowed: true,
            configure: stage => {
                stage.loadResult = { ok: true, manifest, variantId: '0000' };
                stage.drawn = { Idle: PMD_DIRECTIONS };
            },
        });
        await showTab(root, 'Numbers');
        expect(byTestId(root, 'sprite-viewer-sheet')?.textContent).toContain('72 x 320 px, as expected');
    });

    it('a sheet that does not measure up is flagged with what it should be', async () => {
        const { root } = await mount({ allowed: true });
        byTestId(root, 'sprite-viewer-anim-Walk')!.click();
        await settle();
        await showTab(root, 'Numbers');
        expect(byTestId(root, 'sprite-viewer-sheet')?.textContent).toContain('130 x 320 px, expected 128 x 320');
    });

    it('"Check every sheet" loads them all and lists the ones that are off', async () => {
        const { root, stage } = await mount({ allowed: true });
        await showTab(root, 'Numbers');
        byTestId(root, 'sprite-viewer-check-all')!.click();
        await settle();
        expect(stage()?.calls).toContain('loadAll');
        const sweep = byTestId(root, 'sprite-viewer-sweep')?.textContent ?? '';
        expect(sweep).toContain('1 of 2 sheets do not match');
        expect(sweep).toContain('Walk: 130 x 320, expected 128 x 320');
    });
});

describe('loading and missing files', () => {
    it('a species with no manifest names the file that 404d', async () => {
        const { root } = await mount({
            allowed: true,
            configure: stage => {
                stage.loadResult = {
                    ok: false,
                    missing: [{ url: 'https://cdn.test/sprites/0025/manifest.json', status: 404 }],
                };
            },
        });
        expect(byTestId(root, 'sprite-viewer-missing')?.textContent).toContain('404: sprites/0025/manifest.json');
        expect(byTestId(root, 'sprite-viewer-status')?.textContent?.trim()).toBe('#0025 Pikachu');
        expect(byTestId(root, 'sprite-viewer-animations')).toBeNull();
        await showTab(root, 'Playback');
        expect(byTestId<HTMLButtonElement>(root, 'sprite-viewer-use-leader')?.disabled).toBe(true);
    });
});

describe('Use as leader', () => {
    it('is off outside a dungeon, and says why', async () => {
        const { root } = await mount({ allowed: true });
        await showTab(root, 'Playback');
        const button = byTestId<HTMLButtonElement>(root, 'sprite-viewer-use-leader')!;
        expect(button.disabled).toBe(true);
        expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toContain(
            'Enter a dungeon first',
        );
    });

    it("in a dungeon it raises the O swap's event with the species and coat, and closes", async () => {
        const { root, scene, close } = await mount({ allowed: true });
        scene.set({ scene: { key: Scenes.Dungeon } });
        await settle();
        await showTab(root, 'Playback');
        const swaps: unknown[] = [];
        const listener = (data: unknown) => swaps.push(data);
        EventBus.on(AppEvents.POKEMON_CHANGED, listener);
        const button = byTestId<HTMLButtonElement>(root, 'sprite-viewer-use-leader')!;
        expect(button.disabled).toBe(false);
        button.click();
        expect(swaps).toEqual([{ pokemonId: '0025', variantId: '0000' }]);
        expect(close).toHaveBeenCalled();
        EventBus.off(AppEvents.POKEMON_CHANGED, listener);
    });
});

/** Owner 2026-12-22: "how do I test the different forms of spinda?" */
describe('the Spots tab (Spinda)', () => {
    /** Search for the species and pick it, as a player would. */
    async function pickSpecies(root: HTMLElement, dex: string): Promise<void> {
        await showTab(root, 'Species');
        const search = byTestId<HTMLInputElement>(root, 'sprite-viewer-search')!;
        search.value = dex;
        search.dispatchEvent(new Event('input'));
        await settle();
        byTestId(root, `sprite-viewer-species-${dex}`)!.click();
        await settle();
    }
    async function onSpinda() {
        const mounted = await mount({ allowed: true });
        await pickSpecies(mounted.root, '0327');
        await showTab(mounted.root, 'Spots');
        return mounted;
    }
    async function type(root: HTMLElement, text: string): Promise<void> {
        const field = byTestId<HTMLInputElement>(root, 'sprite-viewer-seed')!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
        byTestId(root, 'sprite-viewer-seed-show')!.click();
        await settle();
    }
    const spotCalls = (stage: FakeStage | null) => (stage?.calls ?? []).filter(call => call.startsWith('spots '));
    const tiles = (root: HTMLElement) => [...byTestId(root, 'sprite-viewer-gallery')!.querySelectorAll('button')];

    it('is there for Spinda only, and leaving Spinda drops the seed and the tab', async () => {
        const { root } = await onSpinda();
        expect(byTestId(root, 'sprite-viewer-spots')?.getAttribute('role')).toBe('group');
        await type(root, '5');
        await pickSpecies(root, '0025');
        expect(tabButtons(root).some(b => b.textContent?.includes('Spots'))).toBe(false);
        await pickSpecies(root, '0327');
        await showTab(root, 'Spots');
        expect(byTestId(root, 'sprite-viewer-spots-current')?.textContent).toContain('stock spots');
        expect(byTestId(root, 'sprite-viewer-spots-stock')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('stepping off Spinda with the tab open shows Animations instead', async () => {
        const { root } = await onSpinda();
        byTestId(root, 'sprite-viewer-next-species')!.click();
        await settle();
        expect(byTestId(root, 'sprite-viewer-spots')).toBeNull();
        expect(byTestId(root, 'sprite-viewer-animations')).not.toBeNull();
    });

    it('a typed seed reaches the stage, decimal or hex, and Stock takes it off', async () => {
        const { root, stage } = await onSpinda();
        await type(root, '1234');
        await type(root, '0xDEADBEEF');
        expect(byTestId(root, 'sprite-viewer-spots-current')?.textContent).toContain('3735928559 (0xDEADBEEF)');
        byTestId(root, 'sprite-viewer-spots-stock')!.click();
        await settle();
        expect(spotCalls(stage())).toEqual(['spots 1234', 'spots 3735928559', 'spots null']);
    });

    it('a bad value says so on the field, and never reaches the stage', async () => {
        const { root, stage } = await onSpinda();
        for (const bad of ['0', '4294967296', 'ff', '-1', '']) {
            await type(root, bad);
            const field = byTestId<HTMLInputElement>(root, 'sprite-viewer-seed')!;
            expect(field.getAttribute('aria-invalid'), bad).toBe('true');
            expect(field.value).toBe(bad);
            const described = field.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent);
            expect(described.join(' '), bad).toContain('Not a spot seed');
        }
        expect(spotCalls(stage())).toEqual([]);
        await type(root, '7');
        expect(byTestId(root, 'sprite-viewer-seed')?.hasAttribute('aria-invalid')).toBe(false);
        expect(byTestId(root, 'sprite-viewer-seed-error')?.textContent?.trim()).toBe('');
    });

    it('next and previous step the seed and wrap, and Random rolls one', async () => {
        const { root, stage } = await onSpinda();
        for (const step of ['next', 'next', 'prev', 'prev', 'next']) {
            byTestId(root, `sprite-viewer-spots-${step}`)!.click();
            await settle();
        }
        expect(spotCalls(stage())).toEqual(['spots 1', 'spots 2', 'spots 1', `spots ${SPOT_SEED_MAX}`, 'spots 1']);
        byTestId(root, 'sprite-viewer-spots-random')!.click();
        await settle();
        expect(isSpotSeed(Number(spotCalls(stage()).at(-1)!.slice('spots '.length)))).toBe(true);
    });

    it('the gallery holds 24 seeds, a press selects one, and a new coat paints the same seeds again', async () => {
        const { root, stage } = await onSpinda();
        expect(SPOT_GALLERY_SIZE).toBe(24);
        expect(tiles(root)).toHaveLength(24);
        const seeds = stage()!.stills.at(-1)!;
        expect(new Set(seeds).size).toBe(24);
        tiles(root)[3].click();
        await settle();
        expect(spotCalls(stage())).toEqual([`spots ${seeds[3]}`]);
        expect(tiles(root).map(b => b.getAttribute('aria-pressed')).indexOf('true')).toBe(3);

        await showTab(root, 'Variants');
        byTestId(root, 'sprite-viewer-variant-0000/0001')!.click();
        await settle();
        expect(stage()!.stills.at(-1)).toEqual(seeds);
        await showTab(root, 'Spots');
        byTestId(root, 'sprite-viewer-gallery-roll')!.click();
        await settle();
        expect(stage()!.stills.at(-1)).not.toEqual(seeds);
    });

    it('Use as leader carries the seed, and null for the stock spots', async () => {
        const { root, scene } = await onSpinda();
        scene.set({ scene: { key: Scenes.Dungeon } });
        const swaps: unknown[] = [];
        const listener = (data: unknown) => swaps.push(data);
        EventBus.on(AppEvents.POKEMON_CHANGED, listener);
        const use = async () => {
            await showTab(root, 'Playback');
            byTestId(root, 'sprite-viewer-use-leader')!.click();
        };
        await use();
        await showTab(root, 'Spots');
        await type(root, '99');
        await use();
        expect(swaps).toEqual([
            { pokemonId: '0327', variantId: '0000', spots: null },
            { pokemonId: '0327', variantId: '0000', spots: 99 },
        ]);
        EventBus.off(AppEvents.POKEMON_CHANGED, listener);
    });
});

describe('teardown', () => {
    it('closing the dialog destroys the stage', async () => {
        const { stage, destroy } = await mount({ allowed: true });
        destroy();
        expect(stage()?.destroyed).toBe(true);
    });
});
