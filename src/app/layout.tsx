import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CFLabs OS — Food Lab Enquiry & Marketing Platform",
  description: "CosmIQ OS customer enquiry, lead capture, and marketing platform for food testing laboratories.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
