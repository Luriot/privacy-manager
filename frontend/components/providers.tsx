'use client';

import * as React from 'react';
import { ThemeProvider } from 'next-themes';
import { AuthProvider } from './auth-provider';
import { ToastProvider } from './toast';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <AuthProvider>
        <ToastProvider>{children}</ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
