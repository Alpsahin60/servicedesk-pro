import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Jede Seite wird pro Anfrage gerendert, damit der Nonce der Content-Security-Policy (proxy.ts) angewendet wird.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // Jede Seite setzt ihren eigenen Titel (WCAG 2.4.2), der Zusatz kommt aus der Vorlage.
  title: { default: "ServiceDesk Pro", template: "%s – ServiceDesk Pro" },
  description: "Enterprise IT Ticket System",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground selection:bg-brand selection:text-white">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
