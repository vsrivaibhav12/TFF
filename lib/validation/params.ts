import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.guid() });

export function parseParams<T extends z.ZodTypeAny>(
  params: unknown,
  schema: T
): z.infer<T> {
  const result = schema.safeParse(params);
  if (!result.success) {
    throw new Error(`Invalid route parameter: ${result.error.issues[0]?.message}`);
  }
  return result.data;
}
