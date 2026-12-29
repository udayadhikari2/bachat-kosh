import type { Metadata, Viewport } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";
import { NextAuthProvider } from "@/components/providers/NextAuthProvider";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { PwaManager } from "@/components/pwa/PwaManager";
import { Toaster } from "react-hot-toast";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#059669" },
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export async function generateMetadata(): Promise<Metadata> {
  let orgName = "Hamro Bachat";
  let hasCustomLogo = false;
  let version = 0;

  try {
    await connectDB();
    const org = (await Organization.findOne({ isActive: { $ne: false } })
      .sort({ createdAt: 1 })
      .select("name logoUrl updatedAt")
      .lean()) as { name?: string; logoUrl?: string; updatedAt?: Date } | null;
    if (org?.name) orgName = org.name;
    if (org?.logoUrl) {
      hasCustomLogo = true;
      version = org.updatedAt ? new Date(org.updatedAt).getTime() : 1;
    }
  } catch {
    // Graceful default fallback during build
  }

  const iconUrl = hasCustomLogo ? `/api/branding/icon?v=${version}` : null;

  return {
    title: `${orgName} | Community Finance Management`,
    description:
      "Fast, transparent, and auditable finance management system for Nepali mutual funds and community savings cooperatives.",
    applicationName: orgName,
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: orgName,
    },
    icons: iconUrl
      ? {
          icon: [
            { url: `${iconUrl}&size=192`, sizes: "192x192" },
            { url: `${iconUrl}&size=512`, sizes: "512x512" },
          ],
          apple: [{ url: `${iconUrl}&size=180`, sizes: "180x180" }],
        }
      : {
          icon: [
            { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
            { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
          ],
          apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
        },
  };
}

const themeInitScript = `
(function() {
  try {
    var t = localStorage.getItem('hamro-bachat-theme');
    if (t === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body
        className={`${inter.variable} ${outfit.variable} antialiased font-sans bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 min-h-full flex flex-col transition-colors duration-150`}
      >
        <ThemeProvider>
          <NextAuthProvider>
            <QueryProvider>
              {children}
              <PwaManager />
              <Toaster
                position="top-right"
                toastOptions={{
                  duration: 3500,
                  className:
                    "!bg-white !text-slate-900 !border !border-slate-200 !shadow-lg dark:!bg-slate-900 dark:!text-slate-100 dark:!border-slate-800 !text-sm !font-medium !rounded-xl",
                }}
              />
            </QueryProvider>
          </NextAuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
