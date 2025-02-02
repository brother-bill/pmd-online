export interface MenuOption {
    label: string;
    description?: string; // Shown in the description box when hovered.
    action?: () => void; // Called when the option is confirmed.
    submenu?: MenuOption[]; // If provided, this option drills down to a nested menu.
}
