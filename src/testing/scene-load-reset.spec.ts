import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('./phaser.mock')).phaserModuleMock());
import { BaseScene } from '../app/core/scenes/base/base.scene';
import { SceneService } from '../app/core/services/scene/scene.service';
import { InjectableService } from '../app/core/services/injectable/injectable.service';
import { SceneCatalog } from '../app/core/scenes/scene-catalog';
import { LoggerService } from '../app/core/services/logger/logger.service';
import { CrashReportService } from '../app/core/services/crash-report/crash-report.service';
import { AssetService } from '../app/core/services/asset.service';
import { DungeonLoaderService } from '../app/features/dungeon/lib/dungeon-renderer/dungeon-loader.service';
import { fakePhaserScene, makeSpriteManifest } from './phaser-scene.fake';

/** Real BaseScene readiness and shared loader, with a controlled missing COMPLETE. */
describe('cancelled PlotScene creation before reset', () => {
    it('settles pre-create/create after home takes ownership, before any later load completion', async () => {
        const injector = Injector.create({ providers: [
            { provide: SceneService, useValue: { setCurrentScene: () => {} } },
            { provide: InjectableService, useValue: {} },
            { provide: SceneCatalog, useValue: new SceneCatalog() },
            { provide: LoggerService, useValue: { info: () => {} } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            DungeonLoaderService,
        ] });
        const loader = injector.get(DungeonLoaderService);
        const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
        fake.deferLoads(true);
        let loadStarted!: () => void;
        const started = new Promise<void>(resolve => { loadStarted = resolve; });
        vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { loadStarted(); return fake.scene.load; });
        vi.spyOn(loader, 'exists').mockResolvedValue(true);
        class PlotVisit extends BaseScene {
            constructor() { super('PlotScene'); }
            shutdownNow(): void {
                // The shared emitter has no context argument; invoke the real
                // BaseScene handler before delivering shutdown to load owners.
                (this as unknown as { handleShutdown(): void }).handleShutdown();
                this.events.emit('shutdown');
            }
            protected override async onCreate(): Promise<void> {
                await loader.load(this, 'TinyWoods');
            }
            protected override cleanupScene(): void {}
        }
        const plot = runInInjectionContext(injector, () => new PlotVisit());
        let active = true;
        Object.assign(plot, {
            events: new Phaser.Events.EventEmitter(), load: fake.scene.load,
            textures: fake.scene.textures, scene: { key: 'PlotScene', isActive: () => active },
        });
        plot.init();
        plot.create();
        await started;
        expect(plot.debugLifecycleTasks).toEqual(['pre-create', 'create']);
        const settled = plot.settleDebugLifecycle();
        // HomeRoomScene takes over and Phaser stops the outgoing loader without COMPLETE.
        active = false;
        plot.shutdownNow();
        await settled;
        expect(plot.debugLifecycleTasks).toEqual([]);
        expect(loader.get('TinyWoods')).toBeUndefined();
        // Reset can now proceed; this same registered scene's next visit remains independent.
        active = true;
        plot.init();
        plot.create();
        expect(plot.debugLifecycleVisit).toBe(2);
        expect(plot.debugLifecycleTasks).toEqual(['pre-create', 'create']);
        plot.shutdownNow();
        await plot.settleDebugLifecycle();
        expect(plot.debugLifecycleTaskOwners).toEqual([]);
        fake.flush();
        expect(loader.get('TinyWoods')).toBeUndefined();
    });
});
