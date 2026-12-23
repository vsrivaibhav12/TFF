'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { createClient } from '@/lib/actions/clients';
import { ChevronDown } from 'lucide-react';
import { deriveStateFromGstin } from '@/lib/utils';
import { saveAskingAboutPan } from '@/components/clients/shared-pan';
import { useConfirm } from '@/components/ui/use-confirm';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Helper: coerces null/undefined/empty-string to '' so Zod unions don't fail with "Invalid input"
function optionalStr<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    (val) => (val === undefined || val === null || val === '') ? '' : String(val),
    z.union([z.literal(''), schema])
  ).optional();
}

// Re-declare schema for client-side validation
const formSchema = z.object({
  business_name: z.string().min(1, "Business name is required"),
  pan: z.string().optional(),
  gstin: z.string().optional(),
  category: z.string().optional(),
  industry: z.string().optional(),
  primary_contact_person: z.string().optional(),
  primary_contact_phone: z.string().optional(),
  primary_contact_email: optionalStr(z.string().email("Invalid email")),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  group_id: optionalStr(z.string()),
  notes: z.string().optional(),
});

export function ClientCreateForm({ groups, onSuccess, onCancel }: { groups: { id: string; name: string }[]; onSuccess?: (clientId?: string) => void; onCancel?: () => void }) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [ConfirmDialog, confirm] = useConfirm();

  const form = useForm<z.input<typeof formSchema>, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      business_name: '',
      group_id: '',
      notes: '',
    },
  });

  // Auto-derive state from GSTIN (first 2 characters)
  const handleGstinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.toUpperCase();
    form.setValue('gstin', val);
    const derived = deriveStateFromGstin(val);
    if (derived) form.setValue('state', derived);
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsSubmitting(true);
    const payload: any = { ...values };
    if (!payload.group_id || payload.group_id === '__unassigned__') payload.group_id = null;
    const result = await saveAskingAboutPan((separate_business) => createClient({ ...payload, separate_business }), confirm);
    setIsSubmitting(false);
    if (!result) return;

    if (result.success) {
      toast.success('Client created successfully');
      if (onSuccess) {
        onSuccess(result.data?.id);
      } else {
        router.push(`/admin/clients/${result.data?.id}`);
      }
    } else {
      toast.error(result.error);
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 max-w-3xl pb-24">
      <ConfirmDialog />
      {/* Essential fields */}
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="business_name">Business name *</Label>
          <Input id="business_name" {...form.register('business_name')} placeholder="e.g., Acme Corp Pvt Ltd" />
          {form.formState.errors.business_name && <span className="text-sm text-red-600">{form.formState.errors.business_name.message}</span>}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="pan">PAN</Label>
            <Input id="pan" {...form.register('pan')} onChange={(e) => form.setValue('pan', e.target.value.toUpperCase())} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="gstin">GSTIN</Label>
            <Input id="gstin" {...form.register('gstin')} onChange={handleGstinChange} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Primary contact person</Label>
          <Input {...form.register('primary_contact_person')} />
        </div>
        <div className="space-y-2">
          <Label>Primary contact email</Label>
          <Input type="email" {...form.register('primary_contact_email')} />
          {form.formState.errors.primary_contact_email && <span className="text-sm text-red-600">{form.formState.errors.primary_contact_email.message}</span>}
        </div>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-xs text-teal-700"
        onClick={() => setShowMore((p) => !p)}
      >
        {showMore ? 'Fewer options ▲' : 'More options ▼'}
        <ChevronDown className={`ml-1 h-4 w-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
      </Button>

      {showMore && (
        <div className="animate-in fade-in slide-in-from-top-2 duration-200 space-y-8">
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-slate-900 border-b border-slate-200 pb-2">Primary contact</h3>
            <div className="space-y-2">
              <Label>Phone</Label>
              <Input {...form.register('primary_contact_phone')} />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-slate-900 border-b border-slate-200 pb-2">Address</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>City</Label>
                <Input {...form.register('city')} />
              </div>
              <div className="space-y-2">
                <Label>State</Label>
                <Input {...form.register('state')} />
              </div>
              <div className="space-y-2">
                <Label>Pincode</Label>
                <Input {...form.register('pincode')} />
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-slate-900 border-b border-slate-200 pb-2">Engagement</h3>
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Group</Label>
                  <Select value={String(form.watch('group_id') ?? '')} onValueChange={(val) => form.setValue('group_id', val)}>
                    <SelectTrigger><SelectValue placeholder="No group" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unassigned__">No group</SelectItem>
                      {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2"><Label>Internal notes</Label><Textarea value={form.watch('notes') ?? ''} onChange={(e) => form.setValue('notes', e.target.value)} rows={3} /></div>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-end space-x-4">
        <Button variant="outline" type="button" onClick={() => onCancel ? onCancel() : router.back()}>Cancel</Button>
        <Button type="submit" disabled={isSubmitting} className="bg-teal-600 hover:bg-teal-700">
          {isSubmitting ? 'Saving...' : 'Save client'}
        </Button>
      </div>
    </form>
  );
}
