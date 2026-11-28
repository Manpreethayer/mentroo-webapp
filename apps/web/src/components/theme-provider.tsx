'use client';

import { ThemeProvider as NextThemes } from 'next-themes';

/** Light, dark, or follow the system. Stored per device; applied as `class="dark"` on <html>. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  );
}
