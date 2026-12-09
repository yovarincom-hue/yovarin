'use client';

import { useEffect } from 'react';
import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes';

function ThemeFavicon() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!resolvedTheme) return;
    const favicon = resolvedTheme === 'dark' ? '/favicon-dark.svg' : '/favicon.svg';
    document.querySelectorAll('link[rel~="icon"]').forEach((link) => {
      link.setAttribute('href', favicon);
    });
  }, [resolvedTheme]);

  return null;
}

export default function ThemeProvider({ children }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange={false}
    >
      <ThemeFavicon />
      {children}
    </NextThemesProvider>
  );
}
