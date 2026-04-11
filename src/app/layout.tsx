import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal PM",
  description: "Marcel's personal project manager",
  applicationName: "Personal PM",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Personal PM",
  },
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#0C447C",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className="min-h-dvh">
        <main className="mx-auto max-w-[480px] min-h-dvh">
          {children}
        </main>
      </body>
    </html>
  );
}
