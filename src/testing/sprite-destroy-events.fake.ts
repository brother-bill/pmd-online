/**
 * Gives the fake scene's sprites Phaser's DESTROY event, in Phaser's order:
 * `destroy()` runs `preDestroy` (a Sprite drops its `anims`), then the
 * `once('destroy')` handlers, and only after them sets `active = false` and
 * clears `scene`. A `destroy()` from inside a handler is therefore NOT a
 * no-op in Phaser: `scene` is still set, so `preDestroy` runs again and
 * throws on the dropped `anims`. The fake throws the same error, so a layer
 * that destroys a body from that body's own destroy event fails here as it
 * does in the game (the Stadium's exit, e2e nightly 47459928541).
 */
export function withDestroyEvents(scene: { add: { sprite: (...args: never[]) => unknown } }): void {
    const make = scene.add.sprite.bind(scene.add) as (...args: unknown[]) => Record<string, unknown>;
    scene.add.sprite = ((...args: unknown[]) => {
        const sprite = make(...args);
        const handlers: (() => void)[] = [];
        const destroy = sprite['destroy'] as () => void;
        let state: 'live' | 'destroying' | 'gone' = 'live';
        Object.assign(sprite, {
            active: true,
            once(event: string, fn: () => void) {
                if (event === 'destroy') handlers.push(fn);
                return sprite;
            },
            destroy() {
                if (state === 'gone') return;
                if (state === 'destroying') throw new TypeError('Cannot read properties of undefined (reading \'destroy\')');
                state = 'destroying';
                for (const fn of handlers.splice(0)) fn();
                destroy.call(sprite);
                sprite['active'] = false;
                state = 'gone';
            },
        });
        return sprite;
    }) as never;
}
