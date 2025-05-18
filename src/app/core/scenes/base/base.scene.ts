import { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { inject } from '@angular/core';
import { SceneService } from '../../services/scene/scene.service';
import { InjectableService } from '../../services/injectable/injectable.service';
import { Scenes } from '../../../shared/enums/scenes';
import { LoggerService } from '../../services/logger/logger.service';

export class BaseScene extends Scene {
    protected readonly shutdown$ = new Subject<void>();
    protected readonly destroy$ = new Subject<void>();
    protected readonly sceneService = inject(SceneService);
    protected readonly injectableService = inject(InjectableService);
    protected readonly logger = inject(LoggerService);

    constructor(config: string | Phaser.Types.Scenes.SettingsConfig) {
        super(config);
    }

    protected cleanupScene() {
        this.sound.stopAll();
        this.tweens.killAll();
        this.anims.pauseAll();
        this.time.removeAllEvents();
        this.children.removeAll(true); // remove game objects
    }

    init(data?: object): void {
        this.logger.info('INIT', data);
        this.sceneService.setCurrentScene(this);
        this.events.on(
            Phaser.Scenes.Events.SHUTDOWN,
            this.handleShutdown,
            this,
        );
        this.events.on(Phaser.Scenes.Events.DESTROY, this.handleDestroy, this);
        this.onInit(data);
    }

    preload(): void {
        this.logger.info('PRELOAD');
        this.onPreload();
    }

    create(data?: object): void {
        this.logger.info('CREATE');
        this.onCreate(data);
    }

    override update(time: number, delta: number): void {
        this.onUpdate(time, delta);
    }

    /**
     * Shutdown this Scene and send a shutdown event to all of its systems.
     * A Scene that has been shutdown will not run its update loop or render, but it does
     * not destroy any of its plugins or references. It is put into hibernation for later use.
     * If you don't ever plan to use this Scene again, then it should be destroyed instead
     * to free-up resources.
     *
     * Depending on the transition, the next scene will init before the current scene is actually shut down. ANNOYING!
     *
     **/
    private handleShutdown(): void {
        this.logger.info('SHUTDOWN');
        this.cleanupScene();
        this.shutdown$.next();
        this.onShutdown();
        this.events.off(
            Phaser.Scenes.Events.SHUTDOWN,
            this.handleShutdown,
            this,
        );
        this.events.off(Phaser.Scenes.Events.DESTROY, this.handleDestroy, this);
    }

    /**
     * Destroy this Scene and send a destroy event all of its systems.
     * A destroyed Scene cannot be restarted.
     * You should not call this directly, instead use `SceneManager.remove`.
     *
     **/
    private handleDestroy(): void {
        this.logger.info('DESTROY');
        this.cleanupScene();
        this.shutdown$.complete();
        this.destroy$.next();
        this.onDestroy();
        this.destroy$.complete();
        this.events.removeAllListeners();
    }

    protected addInjectableSceneIfNotExists<T extends Phaser.Scene>(
        key: Scenes,
        SceneClass: new (...args: any[]) => T,
        ...args: any[]
    ): Promise<string> {
        let targetScene = this.scene.get(key);
        if (!targetScene) {
            // Create the scene instance.
            targetScene = this.injectableService.createInjectableClass(
                SceneClass,
                args,
            );
            this.scene.add(key, targetScene);

            // Return a promise that resolves on the next update tick
            return new Promise<string>(resolve => {
                this.time.delayedCall(0, () => {
                    resolve(key);
                });
            });
        } else {
            // Scene already exists. If needed, you could check if it's already created.
            // For simplicity, assume it's ready:
            return Promise.resolve(key);
        }
    }

    // Protected methods for child scenes - updated to match parent signatures
    protected onInit(data?: object): void {}
    protected onPreload(): void {}
    protected onCreate(data?: object): void {}
    protected onUpdate(time: number, delta: number): void {}
    protected onShutdown(): void {}
    protected onDestroy(): void {}
}
