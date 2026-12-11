import type { Metadata } from "next";
import "./globals.css";
import { getSession } from "@/lib/auth";
import TopBar from "@/components/TopBar";

export const metadata: Metadata = {
  title: "OG_Submission — Sprint Video Submissions",
  description:
    "Lightweight sprint video submission portal with timezone-accurate timing transparency and unified sequential playback.",
  icons: {
    icon: "/icon.svg",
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
