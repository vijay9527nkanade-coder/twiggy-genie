import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Safe AI Food Ordering & MCP Server",
  description:
    "Allergen-safe, diet-aware food ordering agent powered by a remote Streamable HTTP MCP server.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#faf8f5] text-[#1c1917] font-sans selection:bg-orange-200 selection:text-orange-950">
        {children}
      </body>
    </html>
  );
}
