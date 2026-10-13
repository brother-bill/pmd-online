import type { Route } from '@angular/router';
import { PhaserGameComponent } from './core/components/phaser-game/phaser-game.component';
import { OWNS_BOOT_SPLASH } from './core/boot/boot-splash';

export const appRoutes: Route[] = [
    {
        path: 'wiki',
        title: 'Player Wiki | PMD Online',
        loadComponent: () => import('./features/wiki/wiki.component').then(m => m.WikiComponent),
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
