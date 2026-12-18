import type { Metadata, Viewport } from "next";
import { StageShell } from "@/components/Stage";
import { Providers } from "@/components/wallet";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lucky Token: Let Luck Travel",
  description:
    "A traveling digital good-luck charm. Hold it for a while, then pass it to a friend with the luck it brought you and a blessing.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0e3d32" },
    { media: "(prefers-color-scheme: dark)", color: "#08201a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        {/* The two fonts every page uses first; they're served from this site (public/fonts). */}
        <link rel="preload" href="/fonts/nunito-normal-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/fraunces-normal-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        <Providers>
          <StageShell>{children}</StageShell>
        </Providers>
      </body>
    </html>
  );
}
