import { OPEN_OVERLAY_POPOVERS } from '../../app/core/services/fullscreen/fullscreen.service';

export interface FakeTopLayer {
    /** The open popovers, the one painted last at the end. */
    hosts(): HTMLElement[];
    undo(): void;
}

/**
 * The browser's top layer, which jsdom does not have: a popover shown last is
 * painted last, and hiding, moving or removing one takes it out. CDK opens
 * its overlays as popovers once `showPopover` exists. Call `undo` after the
 * test.
 */
export function fakePopoverTopLayer(): FakeTopLayer {
    const layer: HTMLElement[] = [];
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    const leave = (host: HTMLElement) => {
        if (layer.includes(host)) layer.splice(layer.indexOf(host), 1);
    };
    const hosts = () => layer.filter(host => host.isConnected);
    proto['showPopover'] = function (this: HTMLElement) {
        if (layer.includes(this)) throw new DOMException('already open', 'InvalidStateError');
        layer.push(this);
    };
    proto['hidePopover'] = function (this: HTMLElement) {
        leave(this);
        if (this.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    };
    // A node taken out of the page, or moved in it, leaves the top layer.
    const before = Element.prototype.before;
    Element.prototype.before = function (this: Element, ...nodes: (Node | string)[]) {
        for (const node of nodes) if (node instanceof HTMLElement) leave(node);
        before.apply(this, nodes);
    };
    // jsdom does not know `:popover-open`. Document order, as a real query answers.
    const query = document.querySelectorAll.bind(document);
    document.querySelectorAll = ((selector: string) =>
        selector === OPEN_OVERLAY_POPOVERS
            ? [...query('.cdk-overlay-popover')].filter(host => layer.includes(host as HTMLElement))
            : query(selector)) as typeof document.querySelectorAll;
    return {
        hosts,
        undo: () => {
            delete proto['showPopover'];
            delete proto['hidePopover'];
            Element.prototype.before = before;
            delete (document as unknown as Record<string, unknown>)['querySelectorAll'];
        },
    };
}
