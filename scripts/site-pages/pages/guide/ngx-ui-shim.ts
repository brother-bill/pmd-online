/**
 * Lets the guide load the game's control bindings in plain Node (#5123).
 *
 * `input-bindings.config.ts` and `controls-labels.ts` take one value from
 * `@singularity/ngx-ui`: `LibGamepadButton`, the W3C standard mapping's
 * button indices. The package's root export is the whole Angular library
 * (decorators, components), which Node cannot run, while the table itself is
 * plain data in one file with no imports (`lib-gamepad.types.ts`). So, for
 * those modules and this page's own, and for nothing else, the bare
 * specifier resolves to that file.
 *
 * A module evaluated after this one is resolved with the hook in place,
 * which a static import beside it is not (a module graph is resolved before
 * any of it runs). So `page.ts` and the spec reach `controls.ts` with
 * `loadControls()` below, never with a static import.
 *
 * It lives here and not in `scripts/ts-extension-resolver.mjs` because a
 * page ticket never edits outside its folder. If a second page needs the
 * bindings, the mapping belongs in that resolver's `SOURCES` instead.
 */
import { registerHooks } from 'node:module';

const NGX_UI = '@singularity/ngx-ui';

/** The file that defines `LibGamepadButton`, with no imports of its own. */
const GAMEPAD_TABLE = new URL('../../../../libs/kit/ngx-ui/src/lib/services/gamepad/lib-gamepad.types.ts', import.meta.url).href;

/** The modules whose `@singularity/ngx-ui` import is redirected: they take only `LibGamepadButton` from it. */
const PARENTS = [
    new URL('../../../../src/app/shared/config/input-bindings.config.ts', import.meta.url).href,
    new URL('../../../../src/app/shared/lib/controls-labels/controls-labels.ts', import.meta.url).href,
    new URL('./controls.ts', import.meta.url).href,
];

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === NGX_UI && context.parentURL && PARENTS.includes(context.parentURL)) {
            return nextResolve(GAMEPAD_TABLE, context);
        }
        return nextResolve(specifier, context);
    },
});

/** `controls.ts`, loaded once the hook above is registered. */
export function loadControls(): Promise<typeof import('./controls.ts')> {
    return import('./controls.ts');
}
