import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import { ThemeProvider, themeScript } from "@/components/theme-provider";
import "./globals.css";

const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });

export const metadata: Metadata = {
  title: "MedAtlas",
  description: "Look up conditions and treatments, and book appointments.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={instrument.variable} suppressHydrationWarning>
      <head>
        {/* Stops the Dark Reader extension recolouring the page and breaking hydration; we have our own dark theme. */}
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
