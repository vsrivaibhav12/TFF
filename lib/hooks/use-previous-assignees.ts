'use client';

import { useEffect, useState } from 'react';
import { getPreviousAssigneesAction } from '@/lib/actions/previous-assignees';
import type { PreviousAssignee } from '@/lib/services/previous-assignee';

const NONE: Record<string, PreviousAssignee> = {};

/** Last period's person for each client. Empty until a service and period are chosen, and if the lookup fails. */
export function usePreviousAssignees(subServiceId: string, periodKey: string, clientIds: string[]): Record<string, PreviousAssignee> {
  const [found, setFound] = useState<{ key: string; people: Record<string, PreviousAssignee> }>({ key: '', people: NONE });
  const ids = [...clientIds].sort().join(',');
  const key = subServiceId && periodKey && ids ? `${subServiceId}|${periodKey}|${ids}` : '';

  useEffect(() => {
    if (!key) return;
    let current = true;
    getPreviousAssigneesAction({ sub_service_id: subServiceId, period_key: periodKey, client_ids: ids.split(',') })
      .then((r) => { if (current) setFound({ key, people: r.success ? r.data : NONE }); })
      .catch(() => { if (current) setFound({ key, people: NONE }); });
    return () => { current = false; };
  }, [key, subServiceId, periodKey, ids]);

  // An answer for an earlier choice is never shown against the current one.
  return found.key === key ? found.people : NONE;
}
