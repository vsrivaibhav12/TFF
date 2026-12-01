'use client';

import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Opens the browser print dialog. The page hides its navigation when printing, so the payslip prints on its own, and "Save as PDF" works from the same dialog. */
export function PrintButton({ label = 'Print or save as PDF' }: { label?: string }) {
  return <Button type="button" variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> {label}</Button>;
}
