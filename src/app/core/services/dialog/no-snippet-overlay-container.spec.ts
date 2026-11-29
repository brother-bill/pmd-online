import { Dialog } from '@angular/cdk/dialog';
import { OverlayContainer } from '@angular/cdk/overlay';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoSnippetOverlayContainer, provideNoSnippetOverlayContainer } from './no-snippet-overlay-container';

@Component({ selector: 'app-probe-dialog', standalone: true, template: '<p>Your save could not be opened.</p>' })
class ProbeDialogComponent {}

describe('NoSnippetOverlayContainer', () => {
    afterEach(() => TestBed.inject(Dialog).closeAll());

    it('is the overlay container the app provides', () => {
        TestBed.configureTestingModule({ providers: [provideNoSnippetOverlayContainer()] });
        expect(TestBed.inject(OverlayContainer)).toBeInstanceOf(NoSnippetOverlayContainer);
    });

    it('marks the container a dialog opens in data-nosnippet', () => {
        TestBed.configureTestingModule({ providers: [provideNoSnippetOverlayContainer()] });
        TestBed.inject(Dialog).open(ProbeDialogComponent);
        const container = TestBed.inject(OverlayContainer).getContainerElement();
        expect(container.classList.contains('cdk-overlay-container')).toBe(true);
        expect(container.hasAttribute('data-nosnippet')).toBe(true);
        expect(container.textContent).toContain('Your save could not be opened.');
    });
});
