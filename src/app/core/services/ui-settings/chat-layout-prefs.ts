/**
 * The chat panel's saved layout (#6128): the one every floating panel keeps
 * (`shared/lib/floating-panel/panel-layout.ts`). Absent means the default
 * docked panel.
 */
export {
    PANEL_LAYOUT_MAX_EM as CHAT_LAYOUT_MAX_EM,
    parsePanelLayout as parseChatLayout,
    type PanelLayout as ChatLayout,
} from '../../../shared/lib/floating-panel/panel-layout';
