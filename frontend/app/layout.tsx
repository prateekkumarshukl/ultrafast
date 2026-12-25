import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "UltraFast — Media Downloader",
  description: "Analyze and download authorized media with original quality and audio.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
