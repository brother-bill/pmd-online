import { Scene } from 'phaser';
import { inject } from '@angular/core';
import { Subject } from 'rxjs';
import { SceneService } from '../../../services/scene/scene.service';
import { InputService } from '../../../services/input/input-manager/input.service';

export class BaseScene extends Scene {
    protected readonly destroy$ = new Subject<void>();
    protected readonly sceneService = inject(SceneService);
    protected readonly inputService = inject(InputService);

    constructor(key: string) {
        super(key);
    }

    /**
     * The first method called when the Scene starts, before preload() and create().
     * Use it for scene setup that doesn't involve loading assets.
     */
    init(data?: any): void {
        console.log('Base Scene init');
        // Subscribe to scene events for lifecycle management
        this.events.once('shutdown', this.onShutdown, this);
        this.events.once('destroy', this.onDestroy, this);

        // Init services
        this.inputService.initialize(this);
        this.sceneService.setCurrentScene(this);
    }

    /**
     * Called after init() but before create().
     * Use it to load assets that the scene needs.
     */
    preload(): void {
        // Override in child classes
    }

    /**
     * Called after preload() is done.
     * Use it to add game objects and set up the scene.
     */
    create(): void {
        // Override in child classes
    }

    /**
     * Called when scene is shut down (but might be restarted).
     * Clean up things that might need to be re-initialized.
     * Called when scene.stop(), scene.start() or scene.switch()
     */
    protected onShutdown(): void {
        console.log('Base Scene onShutdown');
        // Signal all rxjs subscriptions to complete first
        this.destroy$.next();

        // Then cleanup input
        this.inputService.cleanup();

        // Finally notify that scene is no longer active
        console.log('Base Scene onShutdown setCurrentScene');
        this.sceneService.setCurrentScene(undefined);
    }

    /**
     * Called when scene is destroyed (won't be restarted).
     * Clean up everything.
     */
    protected onDestroy(): void {
        console.log('Base Scene onDestroy');
        // this.destroy$.next();
        this.destroy$.complete();

        this.events.off('shutdown', this.onShutdown, this);
        this.events.off('destroy', this.onDestroy, this);
    }
}
