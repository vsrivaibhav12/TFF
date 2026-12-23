// A pop-up window, dropdown or list that is open owns the keyboard: letters pick a name in it, Escape closes only it.
// (Hover cards are left out: they open by themselves as the mouse passes over a list.)
const OPEN = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"]';

/** Whether one is open, so page-wide shortcuts keep out of its way. */
export const popupOpen = (): boolean => document.querySelector(OPEN) !== null;
