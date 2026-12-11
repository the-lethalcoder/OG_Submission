import type { Metadata } from "next";
import "./globals.css";
import { getSession } from "@/lib/auth";
import TopBar from "@/components/TopBar";

export const metadata: Metadata = {
  title: "OG_Submission — Sprint Video Submissions",
  description:
    "Lightweight sprint video submission portal with GMT+6 timing transparency and unified sequential playback.",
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
      <body className="min-h-screen flex flex-col">
        <TopBar initialSession={session} />
        <main className="flex-1 w-full">{children}</main>
      </body>
    </html>
  );
}
