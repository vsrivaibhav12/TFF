import { Suspense } from 'react';
import Image from 'next/image';
import LoginForm from './login-form';

export const metadata = {
  manifest: '/portal.webmanifest',
  title: 'Sign in — The Fiscal Fulcrum',
};
// The title bar of the installed app takes this colour: the page's own background, so the window reads as one piece.
export const viewport = { themeColor: '#F6F7F9' };

export default function LoginPage() {
  return (
    <main className="min-h-screen flex">
      {/* Left side - brand only */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-5/12 flex-col justify-center items-center bg-gradient-to-br from-teal-500 via-teal-600 to-teal-800 text-white p-12 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-white/5 rounded-full translate-y-1/2 -translate-x-1/2" />

        <div className="relative z-10 flex flex-col items-center text-center">
          <div className="flex items-center gap-3 mb-6">
            <Image src="/logo.png" width={200} height={40} className="h-10 w-auto object-contain" alt="The Fiscal Fulcrum" priority />
            <div>
              <div className="text-lg font-bold tracking-tight">The Fiscal Fulcrum</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right side - form */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-slate-50/50">
        <div className="w-full max-w-sm">
          {/* Mobile logo */}
          <div className="lg:hidden text-center mb-8">
            <div className="inline-flex items-center gap-2">
              <Image src="/logo.png" width={160} height={32} className="h-8 w-auto object-contain" alt="The Fiscal Fulcrum" priority />
              <span className="text-lg font-bold text-slate-900">The Fiscal Fulcrum</span>
            </div>
          </div>

          <div className="mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h1>
            <p className="text-sm text-slate-500 mt-1.5">
              Sign in to access your portal
            </p>
          </div>

          <Suspense>
            <LoginForm />
          </Suspense>

          <p className="mt-6 text-center text-xs text-slate-500">
            Authorised users only. All sessions are logged and monitored.
          </p>
        </div>
      </div>
    </main>
  );
}
