/**
 * Gives the fake scene's sprites Phaser's DESTROY event: `once('destroy')`
 * handlers that `destroy()` runs, then the `active = false` Phaser sets.
 *
 * Re-entry is Phaser's too. `GameObject.destroy` returns early only once
 * `scene` is cleared, which is its LAST step, after the DESTROY event; and
 * `Sprite.preDestroy` has already dropped `anims` before the event. So a
 * DESTROY handler that destroys the same sprite again runs `preDestroy` a
 * second time and throws on `this.anims.destroy()`. The fake throws the
 * same TypeError, or a spec would pass a handler the game crashes on
 * (zosma-party's Stadium test, nightly run 47459928541: the Guild Grounds'
 * shutdown threw there, and the handoff to the Stadium never finished).
 */
export function withDestroyEvents(scene: { add: { sprite: (...args: never[]) => unknown } }): void {
    const make = scene.add.sprite.bind(scene.add) as (...args: unknown[]) => Record<string, unknown>;
    scene.add.sprite = ((...args: unknown[]) => {
        const sprite = make(...args);
        const handlers: (() => void)[] = [];
        const destroy = sprite['destroy'] as () => void;
        let dying = false;
        Object.assign(sprite, {
            active: true,
            once(event: string, fn: () => void) {
                if (event === 'destroy') handlers.push(fn);
                return sprite;
            },
            destroy() {
                if (sprite['active'] === false) return;
                if (dying) throw new TypeError("Cannot read properties of undefined (reading 'destroy')");
                dying = true;
                for (const fn of handlers.splice(0)) fn();
                destroy.call(sprite);
                sprite['active'] = false;
            },
        });
        return sprite;
    }) as never;
}
