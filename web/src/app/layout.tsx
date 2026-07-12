import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Autonomous Business Idea Agent",
  description: "INGEST pipeline for business idea extraction",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen bg-background`}>
        <nav className="border-b bg-white">
          <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-4 sm:gap-6 overflow-x-auto whitespace-nowrap">
            <span className="font-semibold text-sm shrink-0">Idea Agent</span>
            <Link href="/submit" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Submit Idea
            </Link>
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Dashboard
            </Link>
            <Link href="/approvals" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Approvals
            </Link>
            <Link href="/library" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Library
            </Link>
            <Link href="/knowledge" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Knowledge
            </Link>
            <Link href="/budget" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Budget
            </Link>
            <Link href="/health" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Health
            </Link>
            <Link href="/help" className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0 py-4">
              Help
            </Link>
          </div>
        </nav>
        <main className="max-w-6xl mx-auto px-4 py-8">
          {children}
        </main>
      </body>
    </html>
  );
}
