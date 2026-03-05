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
          <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-6">
            <span className="font-semibold text-sm">Idea Agent</span>
            <Link href="/submit" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Submit Idea
            </Link>
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Dashboard
            </Link>
            <Link href="/approvals" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Approvals
            </Link>
            <Link href="/budget" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Budget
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
