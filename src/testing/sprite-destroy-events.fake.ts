/**
 * Gives the fake scene's sprites Phaser's DESTROY event: `once('destroy')`
 * handlers that `destroy()` runs, then the `active = false` Phaser sets.
 */
export function withDestroyEvents(scene: { add: { sprite: (...args: never[]) => unknown } }): void {
    const make = scene.add.sprite.bind(scene.add) as (...args: unknown[]) => Record<string, unknown>;
    scene.add.sprite = ((...args: unknown[]) => {
        const sprite = make(...args);
        const handlers: (() => void)[] = [];
        const destroy = sprite['destroy'] as () => void;
        Object.assign(sprite, {
            active: true,
            once(event: string, fn: () => void) {
                if (event === 'destroy') handlers.push(fn);
                return sprite;
            },
            destroy() {
                if (sprite['active'] === false) return;
                for (const fn of handlers.splice(0)) fn();
                destroy.call(sprite);
                sprite['active'] = false;
            },
        });
        return sprite;
    }) as never;
}
