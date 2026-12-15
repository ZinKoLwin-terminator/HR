import { PERMISSION_ACTION_LABELS } from '../models/settings.models';

// Edit grants that need their View pair: editing data you cannot see is never granted. The same
// rule as the API's role-permission save, which refuses such a grant; the Permissions screen keeps
// the pairs together and the mock refuses the same way.

/** An Edit action and the View action it needs. */
export interface EditViewPair {
  edit: string;
  view: string;
}

export const EDIT_VIEW_PAIRS: readonly EditViewPair[] = [
  { edit: 'EditSensitive', view: 'ViewSensitive' },
  { edit: 'EditBank', view: 'ViewBank' },
  { edit: 'EditBlacklist', view: 'ViewBlacklist' },
];

/**
 * Labels of the API actions the screen has no column for (bank account, do-not-rehire list); the
 * others come from the screen's own labels.
 */
const EXTRA_LABELS: Readonly<Record<string, string>> = {
  ViewBank: 'View bank',
  EditBank: 'Edit bank',
  ViewBlacklist: 'View blacklist',
  EditBlacklist: 'Edit blacklist',
};

function label(action: string): string {
  return (
    (PERMISSION_ACTION_LABELS as Readonly<Record<string, string>>)[action] ??
    EXTRA_LABELS[action] ??
    action
  );
}

/** The View action an Edit action needs ("EditBank" → "ViewBank"), or null. */
export function viewNeededFor(action: string): string | null {
  return EDIT_VIEW_PAIRS.find((pair) => pair.edit === action)?.view ?? null;
}

/** The Edit action that needs this View action ("ViewBank" → "EditBank"), or null. */
export function editNeeding(action: string): string | null {
  return EDIT_VIEW_PAIRS.find((pair) => pair.view === action)?.edit ?? null;
}

/**
 * The first Edit grant of a module whose View pair is missing, or null when every pair holds. As
 * the API, a pair counts only when the module defines its View action (`moduleActions`; left out:
 * every pair counts).
 */
export function missingViewPair(
  actions: readonly string[],
  moduleActions?: readonly string[],
): EditViewPair | null {
  return (
    EDIT_VIEW_PAIRS.find(
      (p) =>
        actions.includes(p.edit) &&
        !actions.includes(p.view) &&
        (!moduleActions || moduleActions.includes(p.view)),
    ) ?? null
  );
}

/** "Employees: View sensitive is required to grant Edit sensitive." (the API's wording). */
export function missingViewPairMessage(moduleLabel: string, pair: EditViewPair): string {
  return `${moduleLabel}: ${label(pair.view)} is required to grant ${label(pair.edit)}.`;
}

/** "View sensitive is required." (the API's field error on the module). */
export function missingViewPairFieldMessage(pair: EditViewPair): string {
  return `${label(pair.view)} is required.`;
}
