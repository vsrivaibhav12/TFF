'use client';

import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

/** A link that loads its page as soon as the pointer or keyboard is on it, so the click is close to instant. */
export function HoverLink(props: ComponentProps<typeof Link>) {
  const [near, setNear] = useState(false);
  const load = () => setNear(true);
  return <Link {...props} prefetch={near ? true : null} onMouseEnter={load} onFocus={load} onTouchStart={load} />;
}
