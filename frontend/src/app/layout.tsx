import type { Metadata } from "next";
import localFont from "next/font/local";
import "./fonts/subsets.css";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import QueryProvider from "@/components/QueryProvider";
import { ToastProvider } from "@/components/ToastProvider";
import { StagingTestDate } from "@/components/StagingTestDate";
import { STAGING_CLOCK_SCRIPT } from "@/lib/api";

/*
 * The faces are committed under ./fonts instead of coming from next/font/google, which downloads
 * them from Google Fonts during `next build` — so a Google Fonts hiccup failed CI and could fail
 * a release. The files are the ones Google served, byte for byte (./fonts/README.md).
 *
 * Google serves each family as several files, one per subset, told apart by unicode-range; only
 * the latin one is preloaded, the rest are fetched by a page that has one of their characters
 * (Cyrillic, latin-ext accents, …). next/font/local takes ONE unicode-range per call, and names
 * the family after the variable it is assigned to, so the same split is written in two halves:
 *   - the call below declares the latin file: preloaded, with the variable the CSS reads;
 *   - its `fallback` names two families in ./fonts/subsets.css — "… Subsets", the other subset
 *     files, and "… Fallback", the metric-matched local face next/font/google generated (copied
 *     exactly, so the text measures the same while the real face loads). `adjustFontFallback` is
 *     off because next/font would otherwise insert its own fallback ahead of the subsets, and that
 *     local face would catch the Cyrillic and the accents before the real files could.
 * Weights are listed one by one rather than as a range because Google declared one face per
 * weight, so a weight in between still snaps to the nearest one, as it did. The `fallback` names
 * take SINGLE quotes: Turbopack pastes them unescaped into a double-quoted JS string, and double
 * quotes there fail the build.
 */
const geistSans = localFont({
  src: "./fonts/geist-latin.woff2",
  weight: "100 900",
  variable: "--font-geist-sans",
  adjustFontFallback: false,
  fallback: ["'Geist Subsets'", "'Geist Fallback'"],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const plusJakarta = localFont({
  src: [
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "400" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "500" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "600" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "700" },
    { path: "./fonts/plus-jakarta-sans-latin.woff2", weight: "800" },
  ],
  variable: "--font-plus-jakarta",
  adjustFontFallback: false,
  fallback: ["'Plus Jakarta Sans Subsets'", "'Plus Jakarta Sans Fallback'"],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

/**
 * The rounded display face, used ONLY on the roadmap (`.rmap` in globals.css).
 *
 * It is doing real work rather than decoration: the roadmap is a game-shaped screen — a path
 * of chunky circles a student taps through — and Plus Jakarta's flat terminals make those
 * numerals read as a data table rather than as steps on a trail. Three weights only, so the
 * extra face costs about 30 KB and is loaded on one route.
 */
const baloo = localFont({
  src: [
    { path: "./fonts/baloo-2-latin.woff2", weight: "600" },
    { path: "./fonts/baloo-2-latin.woff2", weight: "700" },
    { path: "./fonts/baloo-2-latin.woff2", weight: "800" },
  ],
  variable: "--font-baloo",
  adjustFontFallback: false,
  fallback: ["'Baloo 2 Subsets'", "'Baloo 2 Fallback'"],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

/**
 * The consoles' monospace face — question IDs, ticket codes, phone numbers in tables (the
 * redesign's `--ms-font-mono`). Not preloaded: no student page sets anything in it, so they
 * should not pay for the file; a console page fetches it the first time a code is on screen.
 */
const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  weight: "100 900",
  variable: "--font-geist-mono",
  preload: false,
  adjustFontFallback: false,
  fallback: ["'Geist Mono Subsets'", "'Geist Mono Fallback'"],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

/**
 * lc-up's face, for the admin console only (console-uz/PLAN.md, 2026-12-02: "Font: Inter"). `globals.css` reads
 * `--font-inter` inside `[data-ms-temp="admin"]` and nowhere else, so the student app and the builder keep Geist.
 * Inter's own static builds, one file per weight, each with every script it has (./fonts/README.md), so unlike the
 * faces above there is no `unicode-range` and no "… Subsets" half. Not preloaded: no student page sets text in it,
 * so only a console page fetches it. The metric-matched Arial fallback is next/font's own (`adjustFontFallback`).
 */
const inter = localFont({
  src: [
    { path: "./fonts/inter-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/inter-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/inter-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/inter-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-inter",
  preload: false,
  adjustFontFallback: "Arial",
  fallback: ["system-ui", "Arial", "sans-serif"],
});

/** Set only when building the test copy beside prod (shared/frontend.env.production there); empty on prod. */
const STAGING_LABEL = (process.env.NEXT_PUBLIC_STAGING_LABEL || "").trim();
/** The test copy's toolbox and time machine: "1" only in the copy's build. */
const STAGING_TOOLBOX = process.env.NEXT_PUBLIC_STAGING_TOOLBOX === "1";

export const metadata: Metadata = {
  title: "MasterSAT",
  description: "MasterSAT - Advanced SAT Preparation Platform",
  icons: {
    icon: "/images/logo.png",
    apple: "/images/logo.png",
  },
};

import Script from "next/script";
import "katex/dist/katex.min.css";

const STALE_CHUNK_RELOAD = `window.addEventListener("error",function(e){var t=e.target,u=t&&(t.src||t.href);if(!u||String(u).indexOf("/_next/static/")<0)return;try{var k="mastersat:stale-build-reload-at",n=Date.now();if(n-Number(sessionStorage.getItem(k)||0)<30000)return;sessionStorage.setItem(k,String(n))}catch(x){return}location.reload()},true);`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The font variables go on <html>, not <body>. Tailwind declares its @theme tokens on :root,
    // and a custom property resolves its var() where it is declared: with --font-geist-sans only
    // on <body>, `--font-sans: var(--font-geist-sans), …` resolved to nothing, and every
    // var(--font-sans) silently fell back to inheriting whatever surrounded it.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${plusJakarta.variable} ${baloo.variable} ${geistMono.variable} ${inter.variable}`}
    >
      <head>
        {/* The test copy only: moves `Date` to the time machine's test date. Plain (no async/defer) and first, so it
            runs before any other script reads the time. */}
        {STAGING_TOOLBOX ? (
          // eslint-disable-next-line @next/next/no-sync-scripts -- it must block: the page's own scripts read the clock
          <script src={STAGING_CLOCK_SCRIPT} />
        ) : null}
        {/* Runs before any chunk: when a page from an older release asks for a /_next/static
            file the new release no longer has, React never starts, so no error boundary can
            catch it. Reload once (same guard as lib/staleBuild.ts) to fetch the current page. */}
        <script dangerouslySetInnerHTML={{ __html: STALE_CHUNK_RELOAD }} />
      </head>
      <body className="antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <QueryProvider>
            <ToastProvider>
              {children}
            </ToastProvider>
          </QueryProvider>
        </ThemeProvider>
        <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" />
        {STAGING_LABEL ? (
          // The test copy beside prod says so on every page, so nobody takes it for the real site.
          <div
            role="note"
            style={{
              position: "fixed", left: 8, bottom: 8, zIndex: 2147483647, pointerEvents: "none",
              background: "#facc15", color: "#111827", font: "600 12px/1.4 system-ui, sans-serif",
              padding: "4px 10px", borderRadius: 4, border: "1px solid #a16207",
            }}
          >
            {STAGING_LABEL}
            {STAGING_TOOLBOX ? <StagingTestDate /> : null}
          </div>
        ) : null}
      </body>
    </html>
  );
}
