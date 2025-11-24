import type { Route } from '@angular/router';
import { PhaserGameComponent } from './core/components/phaser-game/phaser-game.component';

export const appRoutes: Route[] = [
    {
        path: '',
        component: PhaserGameComponent,
        canActivate: [],
    },
];
