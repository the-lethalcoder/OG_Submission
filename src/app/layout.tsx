import type { Metadata } from "next";
import "./globals.css";
import { getSession } from "@/lib/auth";
import TopBar from "@/components/TopBar";

function getMetadataBase(): URL {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit && !explicit.includes("localhost")) {
    return new URL(explicit);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  if (process.env.VERCEL_URL) {
    return new URL(`https://${process.env.VERCEL_URL}`);
  }
  return new URL(explicit || "http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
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
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("og-theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();`,
          }}
        />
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
