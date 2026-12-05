import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider } from "@/lib/supabase/auth-provider";
import { SettingsProvider } from "@/lib/settings-context";
import { I18nProvider } from "@/lib/i18n";
import { ShortcutProvider } from "@/components/shortcuts/shortcut-provider";
import { ShortcutBindings } from "@/components/shortcuts/shortcut-bindings";
import { TitleBar } from "@/components/title-bar";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-sans",
});

export const metadata: Metadata = {
  title: "YaniMed",
  description: "YaniMed study assistant",
  appleWebApp: { capable: true, title: "YaniMed" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFAFA" },
    { media: "(prefers-color-scheme: dark)", color: "#0F121A" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={jakarta.variable}>
      {/* suppressHydrationWarning: next-themes writes the theme class before
          React hydrates, and browser extensions (Grammarly et al.) inject their
          own data-* attributes onto <body> pre-hydration. Both are expected
          diffs. Deliberately one level deep - it covers <body>'s own
          attributes only, so real mismatches deeper in the tree still warn. */}
      <body suppressHydrationWarning className="font-sans">
        <TitleBar />
        <AuthProvider>
          <ThemeProvider>
            <SettingsProvider>
              <I18nProvider>
                <Suspense fallback={children}>
                  <ShortcutProvider>
                    <ShortcutBindings />
                    {children}
                  </ShortcutProvider>
                </Suspense>
              </I18nProvider>
            </SettingsProvider>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
