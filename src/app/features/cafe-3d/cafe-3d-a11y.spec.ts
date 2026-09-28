import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/cafe-3d')))!;
const VIEW = readFileSync(join(APP_ROOT, 'src/app/features/cafe-3d/cafe-3d-view.component.ts'), 'utf8');
const GROUNDS = readFileSync(join(APP_ROOT, 'src/app/core/scenes/district/guild-grounds-stations.ts'), 'utf8');
const FACADE = readFileSync(join(APP_ROOT, 'src/app/core/scenes/district/restaurant-facade.ts'), 'utf8');

describe('Café 3D accessibility audit (doc 48 C3D-8)', () => {
    it('gives a screen reader the scene description, keyboard shortcuts and input matrix', () => {
        expect(VIEW).toContain('role="img"');
        expect(VIEW).toContain('aria-keyshortcuts="W A S D ArrowUp ArrowLeft ArrowDown ArrowRight Space Enter Q E R C Escape"');
        expect(VIEW).toContain('aria-describedby="cafe3d-controls cafe3d-target cafe3d-cues"');
        expect(VIEW).toContain('role="group" [attr.aria-label]="t(\'story.restaurant.cafe3d.move\')"');
        expect(VIEW).toContain('(click)="tapMove(1)"');
        expect(VIEW).toContain('(lostpointercapture)="touchStop($event)"');
        expect(VIEW).toContain('(pointerdown)="touchWorkDown($event)"');
        expect(VIEW).toContain('(click)="tapWork($event)"');
        expect(VIEW).toContain("t('story.restaurant.cafe3d.work')");
    });

    it('keeps camera zoom and kitchen interaction distinct', () => {
        expect(VIEW).toContain('isCafe3dWorkKey(event.key)');
        expect(VIEW).toContain('this.workInput.press(\'keyboard\')');
        expect(VIEW).toContain('this.workInput.setHeld(\'gamepad\', x)');
        expect(VIEW).toContain('isCafe3dInteractKey(event.key)');
        expect(VIEW).toContain("return key.toLowerCase() === 'enter';");
        expect(VIEW).not.toContain("event.key.toLowerCase() === 'e'");
    });

    it('keeps controls readable and reachable at the pane zoom', () => {
        expect(VIEW).toContain('overflow: hidden;');
        expect(VIEW).toContain('min-height: calc(132px * var(--ui-dialog-zoom-inv, 0.3333));');
        expect(VIEW).toContain('flex-wrap: wrap;');
        expect(VIEW).toContain('min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));');
        expect(VIEW).toContain('min-width: calc(90px * var(--ui-dialog-zoom-inv, 0.3333));');
        expect(VIEW).toContain('background: #101722; border: 2px solid #fff;');
        expect(VIEW).not.toMatch(/\.dpad\s*\{[^}]*opacity:/s);
    });

    it('draws the deck rule with a colour, not the 9-slice border-image token (UI audit #6)', () => {
        // --pmd-menu-border is url(...) 8: in a border shorthand the whole
        // declaration is dropped and the line disappears once the CDN asset
        // loads. White at 0.5 over --hud-panel-bg is >= 4.4:1 (WCAG 1.4.11).
        const deck = VIEW.match(/\.deck\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(deck).toContain('background: var(--hud-panel-bg');
        expect(deck).toContain('border-top: 1px solid rgba(255, 255, 255, 0.5);');
        const withoutComments = VIEW.replace(/\/\*[\s\S]*?\*\//g, '');
        expect(withoutComments).not.toMatch(/border(?:-[a-z]+)?:[^;]*var\(--pmd-menu-border/);
    });

    it('is a full-view surface whose panels are not dialogs (owner playtest 2026-09-27)', () => {
        // The chrome — modal role, name, focus trap, Escape and B — is
        // Cafe3dOverlayComponent's (FullViewComponent); the view opens its
        // lobby, day card, results, pause and yes/no as FullViewPanels.
        expect(VIEW).not.toContain('app-pmd-dialog-frame');
        expect(VIEW).not.toContain('DialogRef');
        expect(VIEW).not.toMatch(/this\.dialogs\.(open|confirm)\(/);
        expect(VIEW).toContain('readonly leave = output<void>();');
        // Escape pauses a solo service and otherwise falls through to leave.
        expect(VIEW).toContain('if (!this.canPause()) return;');
    });

    it('retains the complete 2D door and facade when the 3D door is available', () => {
        expect(GROUNDS).toContain("key: 'restaurant'");
        expect(GROUNDS).toContain("key: 'restaurant-3d'");
        expect(FACADE).toContain('const cafe3dDoor');
        expect(FACADE).toContain('for (const entry of [door, cafe3dDoor])');
    });
});
