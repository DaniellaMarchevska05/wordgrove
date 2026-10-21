import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Wordgrove · A little practice. A growing world.",
  description:
    "Your private vocabulary garden. Collect words, practice daily, and grow with Sprout.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
