import type { Metadata } from 'next';
import '@fontsource-variable/archivo';
import '@fontsource-variable/bodoni-moda';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: {
    default: 'Privacy Manager',
    template: '%s · Privacy Manager',
  },
  description: 'A private, self-hosted dashboard for removing your data from data brokers.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
