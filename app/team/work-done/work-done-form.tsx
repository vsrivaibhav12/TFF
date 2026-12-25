'use client';
import { useEffect, useState, useTransition, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { addWorkDoneAction } from '@/lib/actions/work-done';
import { formTimes, minutesBetween, workDoneFormSchema, type WorkDoneForm as WorkDoneFormValues, type WorkDoneFormInput } from '@/lib/validation/work-done-form';
import { nextStart } from '@/lib/services/work-done-days';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn, displayTaskName, todayIST } from '@/lib/utils';
import { toast } from 'sonner';

/** `start` is where the person's last entry today ended. The end is left empty: a guessed one gets saved by mistake. */
export default function WorkDoneForm({ clients, tasks, start = '09:00' }: { clients: any[]; tasks: any[]; start?: string }) {
  const [open, setOpen] = useState(false); // phones only: the form opens on request, so the day's list is not pushed down
  const router = useRouter();
  // Log work buttons elsewhere arrive with ?log=1 and expect the form, not a button to open it.
  const params = useSearchParams();
  const asked = params.get('log') === '1';
  // Log time beside a client on Home arrives with that client chosen; it can be changed like any other.
  const forClient = asked ? clients.find((c) => c.id === params.get('client'))?.id as string | undefined : undefined;
  useEffect(() => { if (asked) setOpen(true); }, [asked]);
  const blank = (from: string) => ({ work_date: todayIST(), start_time: from, end_time: '', duration_minutes: '' as unknown as number, note: '' });
  const [pending, startTransition] = useTransition();
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>(forClient);
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>();

  const form = useForm<WorkDoneFormInput, unknown, WorkDoneFormValues>({
    resolver: zodResolver(workDoneFormSchema),
    defaultValues: { ...blank(start), ...(forClient ? { client_id: forClient } : {}) },
  });

  const taskClientMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of tasks) {
      if (t.client_id) map[t.id] = t.client_id;
    }
    return map;
  }, [tasks]);

  const clientTaskMap = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const t of tasks) {
      if (t.client_id) {
        if (!map[t.client_id]) map[t.client_id] = [];
        map[t.client_id].push(t);
      }
    }
    return map;
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    if (!selectedClientId) return tasks;
    return clientTaskMap[selectedClientId] ?? [];
  }, [selectedClientId, clientTaskMap, tasks]);

  function computeMinutes() {
    const start = form.getValues('start_time');
    const end = form.getValues('end_time');
    if (start && end) {
      const mins = minutesBetween(start, end);
      if (mins > 0) form.setValue('duration_minutes', mins, { shouldValidate: form.formState.isSubmitted });
    }
  }

  function handleTaskChange(taskId: string) {
    setSelectedTaskId(taskId);
    form.setValue('task_id', taskId);
    const clientId = taskClientMap[taskId];
    if (clientId) {
      setSelectedClientId(clientId);
      form.setValue('client_id', clientId);
    }
  }

  function handleClientChange(clientId: string) {
    setSelectedClientId(clientId);
    form.setValue('client_id', clientId);
    // If current task doesn't belong to this client, clear it
    if (selectedTaskId && taskClientMap[selectedTaskId] !== clientId) {
      setSelectedTaskId(undefined);
      form.setValue('task_id', undefined);
    }
  }

  async function onSubmit(data: WorkDoneFormValues) {
    startTransition(async () => {
      const work_date = data.work_date;
      const { started_at, ended_at } = formTimes(data);
      const r = await addWorkDoneAction({
        client_id: data.client_id,
        task_id: data.task_id,
        work_date,
        duration_minutes: data.duration_minutes,
        note: data.note,
        started_at,
        ended_at,
      });
      if (r.success) {
        toast.success('Work log saved');
        setSelectedClientId(undefined);
        setSelectedTaskId(undefined);
        // The next entry carries on from this one.
        const saved = { started_at: started_at ?? null, ended_at: ended_at ?? null, duration_minutes: data.duration_minutes };
        form.reset(blank(work_date === todayIST() && started_at ? nextStart([saved], null) : start));
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <>
    <Button type="button" className="w-full md:w-auto xl:hidden" variant={open ? 'outline' : 'default'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide the form' : 'Log work'}</Button>
    <form onSubmit={form.handleSubmit(onSubmit)} className={cn('mt-3 space-y-4 tff-card tff-card-pad xl:mt-0 xl:block', !open && 'hidden')}>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Date</Label>
          <Input type="date" {...form.register('work_date')} />
        </div>
        <div className="space-y-2">
          <Label>Minutes</Label>
          <Input type="number" {...form.register('duration_minutes')} />
          {form.formState.errors.duration_minutes && <p role="alert" className="text-xs text-red-600">{form.formState.errors.duration_minutes.message}</p>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Start time</Label>
          <Input type="time" {...form.register('start_time')} onBlur={computeMinutes} />
        </div>
        <div className="space-y-2">
          <Label>End time</Label>
          <Input type="time" {...form.register('end_time')} onBlur={computeMinutes} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Client (optional)</Label>
          <SearchableSelect
            options={[
              { value: '__none__', label: 'No client', searchString: 'no client' },
              ...clients.map((c) => ({
                value: c.id,
                label: c.pan ? `${c.business_name} (${c.pan})` : c.business_name,
                searchString: `${c.business_name} ${c.pan ?? ''}`.toLowerCase(),
              })),
            ]}
            value={selectedClientId || '__none__'}
            onChange={(v) => handleClientChange(v === '__none__' ? '' : v)}
            placeholder="Select client"
            searchPlaceholder="Search by name or PAN..."
            className="w-full"
          />
        </div>
        <div className="space-y-2">
          <Label>Task (optional)</Label>
          <SearchableSelect
            options={[
              { value: '__none__', label: 'No task', searchString: 'no task' },
              ...filteredTasks.map((t) => ({
                value: t.id,
                label: displayTaskName(t),
                searchString: displayTaskName(t).toLowerCase(),
              })),
            ]}
            value={selectedTaskId || '__none__'}
            onChange={(v) => handleTaskChange(v === '__none__' ? '' : v)}
            placeholder={filteredTasks.length === 0 ? 'No tasks' : 'Select task'}
            searchPlaceholder="Search tasks..."
            className="w-full"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Note</Label>
        <Textarea {...form.register('note')} placeholder="Summarize your work..." />
        {form.formState.errors.note && <p role="alert" className="text-xs text-red-600">{form.formState.errors.note.message}</p>}
      </div>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? 'Saving...' : 'Log work'}
      </Button>
    </form>
    </>
  );
}
