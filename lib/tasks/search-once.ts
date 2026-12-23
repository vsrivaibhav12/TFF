import 'server-only';
import { cache } from 'react';
import { findTaskIds } from '@/lib/repositories/task-search';

/** The list, the total and the tab counts all need the same ids, so one request searches once. */
export const searchTaskIds = cache(findTaskIds);
