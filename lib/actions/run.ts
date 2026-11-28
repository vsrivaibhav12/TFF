// Helpers shared by server actions. Not a 'use server' file: these are plain functions the actions call.
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { ok, fail, ServiceError, type ActionResult } from '@/lib/actions/result';

/** Run an action body: convert service errors into a result, revalidate pages on success. */
export async function guarded<T>(fn: () => Promise<T>, paths: string[] = []): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    for (const p of paths) revalidatePath(p);
    return ok(data);
  } catch (e: unknown) {
    if (e instanceof ServiceError) return fail(e.message, e.code);
    return fail('Something went wrong', 'UNKNOWN');
  }
}

/** Validate input with Zod, throwing a ServiceError with the first problem. */
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new ServiceError(r.error.errors[0]?.message ?? 'Invalid input', 'VALIDATION');
  return r.data;
}

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');
export const uuid = z.string().uuid();
