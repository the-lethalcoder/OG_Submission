import type { Metadata } from "next";
import "./globals.css";
import { getSession } from "@/lib/auth";
import TopBar from "@/components/TopBar";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: "OG_Submission — Sprint Video Submissions",
  description:
    "Lightweight sprint video submission portal with timezone-accurate timing transparency and unified sequential playback.",
  icons: {
    icon: "/icon.svg",
  },
  openGraph: {
    title: "OG_Submission — Sprint Video Submissions",
    description:
      "Upload sprint videos, track submission timing transparency, and watch all clips sequentially in one link.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "OG_Submission — Sprint Video Submissions",
    description:
      "Upload sprint videos, track submission timing transparency, and watch all clips sequentially in one link.",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getSession();

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600;700&family=Google+Sans+Code:wght@400;500;600&display=swap"
        />
      </head>
      <body className="min-h-screen flex flex-col">
        <TopBar initialSession={session} />
        <main className="flex-1 w-full">{children}</main>
      </body>
    </html>
  );
}
