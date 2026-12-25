import TaskSheetPage from '@/components/shell/pages/task-sheet-page';

export const dynamic = 'force-dynamic';

export default function AdminTaskSheetPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <TaskSheetPage {...props} rolePrefix="/admin" />;
}
