import type { Metadata, Viewport } from "next";
import { Cairo, Caveat } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const caveat = Caveat({
  variable: "--font-caveat",
  subsets: ["latin"],
  weight: ["500", "700"],
});

export const metadata: Metadata = {
  title: "سبورة | Saboura — معلمك الذكي اللي بيرسم وهو بيشرح",
  description:
    "AI tutor that draws while it explains: labelled diagrams, step-by-step math and graphs on a live whiteboard, with voice narration. Arabic & English. اشرحلي أي حاجة على سبورة حية.",
  keywords: ["AI tutor", "whiteboard", "سبورة", "معلم ذكاء اصطناعي", "education", "drawing tutor"],
  openGraph: {
    title: "سبورة | Saboura — AI Whiteboard Tutor",
    description: "The AI tutor that draws while it explains. In Arabic & English.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#059669",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body className={`${cairo.variable} ${caveat.variable} antialiased bg-background text-foreground`}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
