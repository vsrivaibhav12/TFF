import { z } from 'zod';

/** What a sheet sends to be saved: a few rows, each with the cells changed and what they showed before. */
const cell = z.union([z.string().max(2000), z.number(), z.null()]);
const edit = z.object({ columnId: z.string().min(1).max(60), seen: cell, value: cell });
const edits = z.array(edit).min(1).max(100).refine((l) => new Set(l.map((e) => e.columnId)).size === l.length, 'The same cell was sent twice');
export const sheetRowsSchema = z.array(z.object({ id: z.guid(), edits })).min(1).max(50);
