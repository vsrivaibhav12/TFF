'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { setAutoCreateAction } from '@/lib/actions/recurring-tasks';

export function AutoCreateSwitch({ id, name, on, disabled }: { id: string; name: string; on: boolean; disabled: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [pending, start] = useTransition();
  return (
    <Switch
      checked={value}
      disabled={disabled || pending}
      aria-label={`Create ${name} tasks automatically`}
      onCheckedChange={(next) => {
        setValue(next);
        start(async () => {
          const r = await setAutoCreateAction({ sub_service_id: id, on: next });
          if (!r.success) { setValue(!next); toast.error(r.error); return; }
          toast.success(next ? `${name} tasks will be created automatically` : `${name} tasks will no longer be created automatically`);
          router.refresh();
        });
      }}
    />
  );
}
