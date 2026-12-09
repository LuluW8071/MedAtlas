import type { Metadata } from "next";
import { ThemeProvider, themeScript } from "@/components/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "MedAtlas | Clinical knowledge assistant",
  description: "Ask questions across your clinical knowledge base.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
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
