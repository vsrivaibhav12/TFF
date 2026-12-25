import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { listServiceCategories, listServices, listSubServices } from '@/lib/repositories/services';
import { listAllTemplateSteps, listTaskTemplates } from '@/lib/repositories/task-templates';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ServicesList } from '@/components/services/services-list';
import ServiceDialog from '@/components/services/service-dialog';
import { CategoryManager } from '@/components/services/category-dialog';


interface ServiceCategory {
  id: string;
  name: string;
  description?: string | null;
  display_order?: number | null;
}

interface Service {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category_id?: string | null;
}

interface SubService {
  id: string;
  code: string;
  name: string;
  service_id: string;
  frequency?: string | null;
  is_billable?: boolean;
  is_recurring?: boolean;
  requires_client_input?: boolean;
  is_active?: boolean;
  services?: { code?: string | null; name?: string | null } | null;
}

interface TaskTemplate {
  id: string;
  sub_service_id: string;
  title: string;
}

interface TaskTemplateStep {
  id: string;
  task_template_id: string;
  title: string;
}

export default async function ServicesPage() {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'services.view');
  const [categories, services, subServices, templates, steps] = await Promise.all([
    listServiceCategories(),
    listServices(),
    listSubServices(),
    listTaskTemplates(),
    listAllTemplateSteps(),
  ]);

  const templatesBySub: Record<string, TaskTemplate[]> = Object.fromEntries((subServices as SubService[]).map((ss) => [ss.id, []]));
  const stepsByTemplate: Record<string, TaskTemplateStep[]> = {};
  for (const t of templates as TaskTemplate[]) {
    if (!templatesBySub[t.sub_service_id]) continue;
    templatesBySub[t.sub_service_id].push(t);
    stepsByTemplate[t.id] = [];
  }
  for (const step of steps) stepsByTemplate[step.task_template_id]?.push(step);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Services catalogue"
        subtitle="Define what your firm offers. Each sub-service can have task templates — reusable work packages with ordered steps."
        actions={
          <>
            <CategoryManager categories={categories as ServiceCategory[]} />
            <ServiceDialog categories={categories as ServiceCategory[]}>
              <Button data-testid="new-service">New service</Button>
            </ServiceDialog>
          </>
        }
      />

      <ServicesList
        categories={categories as ServiceCategory[]}
        services={services as Service[]}
        subServices={subServices as SubService[]}
        templatesBySub={templatesBySub}
        stepsByTemplate={stepsByTemplate}
      />
    </div>
  );
}
