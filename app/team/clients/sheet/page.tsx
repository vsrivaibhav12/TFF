import ClientSheetPage from '@/components/shell/pages/client-sheet-page';

export const dynamic = 'force-dynamic';

export default function TeamClientSheetPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ClientSheetPage {...props} rolePrefix="/team" />;
}
