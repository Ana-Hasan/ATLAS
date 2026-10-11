import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AtlasClerkProvider } from "./clerk-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Atlas — System status",
  description: "Live health and readiness for the Atlas platform.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body><AtlasClerkProvider>{children}</AtlasClerkProvider></body>
    </html>
  );
}
