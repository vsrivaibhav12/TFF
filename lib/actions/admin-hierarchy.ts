"use server";

import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/require-role";
import { revalidatePath } from "next/cache";
import { ok, fail, type ActionResult } from "@/lib/actions/result";
import { writeAudit } from "@/lib/services/audit-service";

export async function promoteToAdminAction(userId: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole("admin");
    // Only a super admin promotes or demotes admins. (An admin passes every capability check, so a
    // capability here would protect nothing.)
    if (!me.is_prime_admin) return fail('Only a super admin can do this', 'FORBIDDEN');

    const sb = createClient();
    const { data: target } = await sb
      .from("users_profile")
      .select("role")
      .eq("id", userId)
      .maybeSingle();
    if (!target) return fail("User not found", "NOT_FOUND");
    if (target.role === "admin") return fail("Already an admin", "ALREADY_ADMIN");

    const { error } = await sb
      .from("users_profile")
      .update({ role: "admin", updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (error) return fail(error.message, "DB");

    await writeAudit({ action: 'admin.promote', entity_type: 'user', entity_id: userId, performed_by: me.id });
    revalidatePath("/admin/team");
    revalidatePath(`/admin/team/${userId}`);
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? "unknown", e?.code ?? "UNKNOWN");
  }
}

export async function demoteAdminAction(userId: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole("admin");
    // Only a super admin promotes or demotes admins. (An admin passes every capability check, so a
    // capability here would protect nothing.)
    if (!me.is_prime_admin) return fail('Only a super admin can do this', 'FORBIDDEN');

    const sb = createClient();
    const { data: target } = await sb
      .from("users_profile")
      .select("role, is_prime_admin")
      .eq("id", userId)
      .maybeSingle();
    if (!target) return fail("User not found", "NOT_FOUND");
    if (target.role !== "admin") return fail("User is not an admin", "NOT_ADMIN");
    if (target.is_prime_admin) return fail("Cannot demote the prime admin", "FORBIDDEN");

    const { error } = await sb
      .from("users_profile")
      .update({ role: "team", updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (error) return fail(error.message, "DB");

    await writeAudit({ action: 'admin.demote', entity_type: 'user', entity_id: userId, performed_by: me.id });
    revalidatePath("/admin/team");
    revalidatePath(`/admin/team/${userId}`);
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? "unknown", e?.code ?? "UNKNOWN");
  }
}
