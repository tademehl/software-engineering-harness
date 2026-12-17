import type { ReactNode } from "react";
import "../design/components/gate.css";

export const metadata = { title: "Harbor, Thursday" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
