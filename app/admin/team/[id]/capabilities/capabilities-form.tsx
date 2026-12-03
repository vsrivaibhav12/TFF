'use client';
import { canGrantCapability } from '@/lib/auth/capability-grant';
import { useMemo, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { setUserCapabilityOverridesAction } from '@/lib/actions/staff-capabilities';
import { toast } from 'sonner';
import { Search, Check, AlertTriangle } from 'lucide-react';
import {
  ALWAYS_INCLUDED,
  CAPABILITY_AREAS,
  CAPABILITY_DETAILS,
  capabilityLabel,
  missingPrerequisites,
  type Capability,
} from '@/lib/auth/capabilities';

export default function CapabilitiesForm({
  userId,
  userName,
  all,
  granted,
  templateCaps,
  templateName,
  isSuperAdmin = false,
}: {
  userId: string;
  userName: string;
  all: string[];
  granted: string[];
  templateCaps: string[];
  /** The role the person was given, when there is one. */
  templateName?: string | null;
  /** Only a super admin can change super-admin-only capabilities. */
  isSuperAdmin?: boolean;
}) {
  const first = userName.split(' ')[0] || 'them';
  const [selected, setSelected] = useState<Set<string>>(new Set(granted));
  const [saved, setSaved] = useState<Set<string>>(new Set(granted));
  const [filter, setFilter] = useState('');
  const [pending, startTransition] = useTransition();
  const templateSet = useMemo(() => new Set(templateCaps), [templateCaps]);
  const known = useMemo(() => all.filter((c) => CAPABILITY_DETAILS[c as Capability]), [all]);

  function toggle(cap: string) {
    if (!canGrantCapability({ is_prime_admin: isSuperAdmin }, cap)) return;
    setSelected((s) => {
      const ns = new Set(s);
      if (ns.has(cap)) ns.delete(cap);
      else ns.add(cap);
      return ns;
    });
  }

  function save() {
    startTransition(async () => {
      const r = await setUserCapabilityOverridesAction({ user_id: userId, capabilities: [...selected] as Capability[] });
      if (r.success) {
        setSaved(new Set(selected));
        const g = (r as any).data?.granted ?? 0;
        const v = (r as any).data?.revoked ?? 0;
        toast.success(g === 0 && v === 0 ? 'Nothing changed' : `Saved: ${g} added, ${v} removed`);
      } else {
        toast.error(r.error);
      }
    });
  }

  const q = filter.trim().toLowerCase();
  const added = known.filter((c) => selected.has(c) && !saved.has(c));
  const removed = known.filter((c) => !selected.has(c) && saved.has(c));
  const dirty = added.length + removed.length > 0;

  return (
    <div className="space-y-6">
      <section className="tff-card tff-card-pad">
        <h2 className="tff-section-title">Always included</h2>
        <p className="text-sm text-slate-500">Every team member can do these. They are not listed below because nothing switches them off.</p>
        <ul className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {ALWAYS_INCLUDED.map((a) => (
            <li key={a.label} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden="true" />
              <span><span className="font-medium text-slate-900">{a.label}.</span> <span className="text-slate-500">{a.detail}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <div className="space-y-2">
        <p className="text-sm text-slate-600">
          {templateName
            ? <>{first} was given the <span className="font-medium text-slate-900">{templateName}</span> role. Items marked <Tag tone="role">From role</Tag> come with it. Switching one on or off here changes it for {first} only, and the role itself stays as it is.</>
            : <>{first} has no role set, so only what you switch on below applies.</>}
        </p>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search access, for example work done or leave" className="pl-9" data-testid="caps-filter" aria-label="Search access" />
          </div>
          <div className="whitespace-nowrap text-sm text-slate-500">{[...selected].filter((c) => known.includes(c)).length} of {known.length} switched on</div>
        </div>
      </div>

      <div className="space-y-6">
        {CAPABILITY_AREAS.map((area) => {
          const list = known.filter((c) => {
            const m = CAPABILITY_DETAILS[c as Capability];
            if (m.category !== area.key) return false;
            if (!q) return true;
            return [m.label, m.description, ...m.allows, m.category].some((t) => t.toLowerCase().includes(q));
          });
          if (list.length === 0) return null;
          const on = list.filter((c) => selected.has(c)).length;
          return (
            <section key={area.key} className="tff-card overflow-hidden">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{area.key}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">{area.blurb}</p>
                </div>
                <span className="whitespace-nowrap text-xs text-slate-500">{on} of {list.length} on</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {list.map((cap) => {
                  const meta = CAPABILITY_DETAILS[cap as Capability];
                  const fromRole = templateSet.has(cap);
                  const isOn = selected.has(cap);
                  const allowed = canGrantCapability({ is_prime_admin: isSuperAdmin }, cap);
                  const missing = isOn ? missingPrerequisites(selected, cap as Capability) : [];
                  return (
                    <li key={cap} className="flex items-start gap-3 px-4 py-3">
                      <Checkbox id={`cap-${cap}`} checked={isOn} onCheckedChange={() => toggle(cap)} disabled={!allowed} data-testid={`cap-${cap}`} className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <Label htmlFor={`cap-${cap}`} className="cursor-pointer text-sm font-medium text-slate-900">{meta.label}</Label>
                        <p className="mt-0.5 text-sm text-slate-600">{meta.description}</p>
                        <details className="mt-1 text-xs text-slate-600">
                          <summary className="cursor-pointer text-slate-500 hover:text-slate-900">What this changes</summary>
                          <div className="mt-1.5 space-y-1.5 border-l-2 border-slate-100 pl-3">
                            <div><p className="font-medium text-slate-700">With it, {first} can</p><ul className="list-disc pl-4">{meta.allows.map((a) => <li key={a}>{a}</li>)}</ul></div>
                            <p><span className="font-medium text-slate-700">Without it: </span>{meta.without}</p>
                          </div>
                        </details>
                        {!allowed && <p className="mt-1 text-xs text-amber-700">Only a super admin can change this.</p>}
                        {missing.length > 0 && (
                          <p className="mt-1 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Works best with {missing.map((m) => `"${capabilityLabel(m)}"`).join(' and ')}, which {missing.length > 1 ? 'are' : 'is'} off.</p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {fromRole && isOn && <Tag tone="role">From role</Tag>}
                        {!fromRole && isOn && <Tag tone="added">Added for {first}</Tag>}
                        {fromRole && !isOn && <Tag tone="removed">Removed for {first}</Tag>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-1 py-4 backdrop-blur">
        <div className="text-sm text-slate-600">
          {dirty ? (
            <>
              {added.length > 0 && <p><span className="font-medium text-green-700">Will switch on:</span> {added.map(capabilityLabel).join(', ')}</p>}
              {removed.length > 0 && <p><span className="font-medium text-red-700">Will switch off:</span> {removed.map(capabilityLabel).join(', ')}</p>}
            </>
          ) : <span className="text-slate-500">No unsaved changes. Every change is recorded in the audit log.</span>}
        </div>
        <Button onClick={save} disabled={pending || !dirty} data-testid="caps-save">{pending ? 'Saving' : `Save access for ${first}`}</Button>
      </div>
    </div>
  );
}

function Tag({ tone, children }: { tone: 'role' | 'added' | 'removed'; children: React.ReactNode }) {
  const cls = tone === 'role' ? 'bg-slate-100 text-slate-700' : tone === 'added' ? 'bg-teal-100 text-teal-800' : 'bg-red-100 text-red-700';
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}
