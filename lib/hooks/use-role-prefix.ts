'use client';

import { usePathname } from 'next/navigation';

export function useRolePrefix(): string {
  const pathname = usePathname();
  if (pathname?.startsWith('/admin')) return '/admin';
  if (pathname?.startsWith('/team')) return '/team';
  return '/team';
}
