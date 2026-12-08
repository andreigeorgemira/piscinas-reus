import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans, Newsreader } from "next/font/google";
import "./globals.css";
import { getProductName } from "@/lib/env";
import { ThemeScript } from "./theme";

// The interface face: a grotesque with a little warmth in it, narrow enough
// that a dense table still fits at 13px.
const interfaceSans = Instrument_Sans({
  variable: "--font-interface",
  subsets: ["latin"],
});

// The display face, for page titles and the figures on a quote. Variable on
// optical size, so the same family serves a 26px title and a 48px headline.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  axes: ["opsz"],
});

// Codes and pasted CSV only, where a fixed width genuinely helps the eye.

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Every page sets its own title; the template is what turns "Tarifario"
  // into a browser tab a staff member with six tabs open can tell apart.
  // The company's own name is added by the layouts that can read it (the admin
  // panel); here, with no company in context, the default is the product's.
  title: {
    default: getProductName(),
    template: "%s",
  },
  description: "Tarifarios, presupuestos y firma del cliente.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      // ThemeScript stamps data-theme here before React hydrates, so the
      // server HTML and the client DOM differ by that one attribute on
      // purpose. This is the case the escape hatch is for; it covers this
      // element's attributes only, not the tree below it.
      suppressHydrationWarning
      className={`${interfaceSans.variable} ${newsreader.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans text-sm">
        <ThemeScript />
        {children}
      </body>
    </html>
  );
}
