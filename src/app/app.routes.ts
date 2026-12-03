import type { Route } from '@angular/router';
import { PhaserGameComponent } from './shell/phaser-game/phaser-game.component';
import { OWNS_BOOT_SPLASH } from './core/boot/boot-splash';
import { matchStaticPage } from './shell/static-page-handoff/static-page-paths';
import { loadPmdDex } from './shared/lib/pokemon-data/pmd-generations';

export const appRoutes: Route[] = [
    {
        // The static pages beside the game (#5123): only a worker from before
        // them, or a path nginx has no file for, ever brings the game here.
        matcher: matchStaticPage,
        loadComponent: () => import('./shell/static-page-handoff/static-page-handoff.component')
            .then(m => m.StaticPageHandoffComponent),
    },
    {
        path: 'wiki',
        title: 'Player Wiki | PMD Online',
        // The wiki's tables read the Pokémon dex as their module loads, so
        // the dex chunk is in first (PMD-04: it is not on the boot path).
        loadComponent: () => loadPmdDex()
            .then(() => import('./features/wiki/wiki.component'))
            .then(m => m.WikiComponent),
    },
    {
        path: '',
        component: PhaserGameComponent,
        canActivate: [],
        // Its loading screen retires the pre-boot splash; any other first
        // page has AppComponent do it (boot-splash.ts).
        data: { [OWNS_BOOT_SPLASH]: true },
    },
];
