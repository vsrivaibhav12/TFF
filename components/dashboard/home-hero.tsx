import type { ReactNode } from 'react';

/** The banner on both home pages: greeting, the day's counts, and the usual first steps. */
export function HomeHero({ greeting, dateLabel, counts, actions }: { greeting: string; dateLabel: string; counts: ReactNode; actions: ReactNode }) {
  return (
    <section className="tff-hero px-5 py-5 md:px-7 md:py-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-[13px]">{dateLabel}</p>
          <h1 className="mt-0.5 text-[1.375rem] font-semibold leading-tight tracking-[-0.025em] text-white md:text-[1.5625rem]">{greeting}. Here is your day.</h1>
          <div className="mt-3.5 flex flex-wrap gap-2">{counts}</div>
        </div>
        {actions}
      </div>
    </section>
  );
}
