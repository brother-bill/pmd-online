import type { Route } from '@angular/router';
import { PhaserGameComponent } from './core/components/phaser-game/phaser-game.component';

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
    },
];
