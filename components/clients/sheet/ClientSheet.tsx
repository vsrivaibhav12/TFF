'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { ColumnDialog } from '@/components/sheet/ColumnDialog';
import { LIBRARY_API, withColumn } from '@/components/sheet/library-api';
import { Sheet } from '@/components/sheet/Sheet';
import { cellApi } from '@/components/sheet/use-saving';
import { Button } from '@/components/ui/button';
import { saveClientSheetAction } from '@/lib/actions/client-sheet';
import { CLIENT_FIELD, CLIENT_IMPORT, CLIENT_LAYOUT, clientColumns, clientFieldProblem } from '@/lib/services/client-sheet';
import type { PlannedCell } from '@/lib/services/sheet/clipboard';
import type { SheetView } from '@/lib/services/sheet/layout';
import { readOwnId, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import type { TrackerColumn } from '@/lib/services/tracker-rules';
import { useDockActions } from '@/lib/state/dock-state';
import { useRegisterDockList } from '@/lib/state/dock-list';

export interface ClientSheetProps { rows: SheetRecord[]; readAt: number; custom: TrackerColumn[]; people: Option[]; views: SheetView[]; canEdit: boolean; years: string[]; meId: string; isAdmin: boolean; today: string }

const API = cellApi<SheetRecord>(saveClientSheetAction);
const NOUN = { one: 'client', many: 'clients' };
const SEARCH_IN = ['client', 'group', 'pan', 'gstin', 'contact', 'phone', 'email'];
const SCOPES: Array<[string, string]> = [['client', 'Once for each client'], ['client_year', 'Every financial year']];
const idOf = (id: string) => readOwnId(id)?.columnId ?? id;
const nameOf = (r: SheetRecord) => String(r.values.client ?? 'this client');
const check = (cells: PlannedCell[]) => cells.map((c) => (c.error || !CLIENT_FIELD[c.columnId] ? c : { ...c, error: clientFieldProblem(c.columnId, c.value) ?? undefined }));

export default function ClientSheet({ rows, custom: given, people, canEdit, years, ...rest }: ClientSheetProps) {
  const router = useRouter();
  const { push } = useDockActions();
  const [custom, setCustom] = React.useState(given);
  const columns = React.useMemo(() => clientColumns(custom, people, canEdit, years), [custom, people, canEdit, years]);
  useRegisterDockList(React.useMemo(() => rows.map((r) => r.id), [rows]));
  const open = (r: SheetRecord) => push({ type: 'client', id: r.id });

  return (
    <Sheet {...rest} rows={rows} people={people} columns={columns} api={API} canChange={canEdit} onSaved={() => router.refresh()}
      label="Clients" noun={NOUN} scope="client_sheet" layoutRules={CLIENT_LAYOUT} viewHint="Missing phone numbers" viewNote="Each person still sees only the clients they may see."
      memory={`tff-client-sheet:${rest.meId}`} searchIn={SEARCH_IN} searchHint="Name, PAN, GSTIN or phone" nameOf={nameOf} titleOf={(r) => [nameOf(r), String(r.values.pan ?? '')]}
      check={check} importing={{ rules: CLIENT_IMPORT, about: 'Lines are matched to clients by PAN, and by name if the file has it. No client is ever created: use Bulk import for that.' }}
      own={{
        columns: custom, idOf,
        dialog: (edit, _all, close, closed) => (
          <ColumnDialog column={edit === 'new' ? null : custom.find((c) => c.id === idOf(edit.id)) ?? null} usable={null} scopes={SCOPES} api={LIBRARY_API}
            about="It joins the library that trackers use too. Everyone who can see a client sees it. Keep passwords and PINs in the credentials vault." onClose={close} onClosed={closed} onSaved={(c) => setCustom((l) => withColumn(l, c))} />
        ),
      }}
      onOpen={open} actions={(current) => <Button size="sm" variant="outline" disabled={!current} onClick={() => { if (current) open(current); }}><ExternalLink className="mr-1 h-4 w-4" />Open client</Button>}
      help="Names, groups, PANs and GSTINs follow Tally." fileName="clients" />
  );
}
