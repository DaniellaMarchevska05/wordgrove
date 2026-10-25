import type { Metadata } from "next";
import "./globals.css";
import "./silver.css";
import "./pippa.css";
import "./tutor.css";
export const metadata: Metadata = {
  title: "Wordgrove · Vocabulary practice with Pippa",
  description:
    "Save useful words and make time to remember them. Local vocabulary practice with a small companion.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
