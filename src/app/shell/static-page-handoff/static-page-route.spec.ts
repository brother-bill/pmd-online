import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Route } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appRoutes } from '../../app.routes';
import { StaticPageHandoffComponent } from './static-page-handoff.component';
import { matchStaticPage } from './static-page-paths';

/**
 * The app's routes send a static page's path (#5123) to the handoff, and
 * only those: `/`, `/wiki` and `/wiki/` stay the game's and the wiki's, and
 * any other path is redirected to the game.
 * The real route table, each component swapped for a named stub so no
 * Phaser boots: the matching is the router's own.
 */

@Component({ selector: 'app-stub-handoff', template: 'handoff' })
class HandoffStub {}
@Component({ selector: 'app-stub-wiki', template: 'wiki' })
class WikiStub {}
@Component({ selector: 'app-stub-game', template: 'game' })
class GameStub {}

function stubbed(route: Route): Route {
    if (route.redirectTo !== undefined) return route;
    const { loadComponent: _load, component: _component, ...rest } = route;
    const component = route.matcher ? HandoffStub : route.path === 'wiki' ? WikiStub : GameStub;
    return { ...rest, component };
}

describe('app routes: the static page handoff', () => {
    it('is one route, its matcher is the static page list, and its component is a lazy chunk', async () => {
        const handoffs = appRoutes.filter(route => route.matcher);
        expect(handoffs).toHaveLength(1);
        expect(handoffs[0].matcher).toBe(matchStaticPage);
        expect(handoffs[0].component).toBeUndefined();
        await expect(handoffs[0].loadComponent?.()).resolves.toBe(StaticPageHandoffComponent);
    });

    it.each([
        ['/about/', 'handoff'], ['/about', 'handoff'], ['/guide/first-dungeon/', 'handoff'],
        ['/wiki/contents/', 'handoff'], ['/wiki/moves/tackle/', 'handoff'],
        ['/es/', 'handoff'], ['/ja/wiki/contents/', 'handoff'],
        // No '/wiki/' row: the first URL reaches the router through Location,
        // which strips the trailing slash, so a player's /wiki/ arrives as
        // /wiki (a navigateByUrl('/wiki/') never matched the wiki route).
        ['/wiki', 'wiki'], ['/wiki#flowers', 'wiki'], ['/wiki?auth=signed_in', 'wiki'],
        ['/', 'game'], ['/?dev', 'game'],
    ])('%s opens the %s', async (url, page) => {
        TestBed.configureTestingModule({ providers: [provideRouter(appRoutes.map(stubbed))] });
        const harness = await RouterTestingHarness.create();
        await harness.navigateByUrl(url);
        expect(harness.routeNativeElement?.textContent).toBe(page);
    });

    // Junk paths from the field (NG04002, 2026-12-06): a pasted space, a
    // pasted sentence, a zero-width space. Each opens the game's front door
    // instead of throwing, and keeps its query, so '?dev' still means dev.
    it.each([
        ['/aboutus', '/'], ['/%20wiki', '/'], ['/%20cheat%20save%20file', '/'],
        ['/%E2%80%8B', '/'], ['/a/b/c', '/'], ['/oops?dev', '/?dev='],
    ])('%s opens the game at %s', async (url, landed) => {
        TestBed.configureTestingModule({ providers: [provideRouter(appRoutes.map(stubbed))] });
        const harness = await RouterTestingHarness.create();
        await harness.navigateByUrl(url);
        expect(harness.routeNativeElement?.textContent).toBe('game');
        expect(TestBed.inject(Router).url).toBe(landed);
    });

    it('sends every other path to the game, as the last route', () => {
        expect(appRoutes.at(-1)).toEqual({ path: '**', redirectTo: '' });
    });
});
