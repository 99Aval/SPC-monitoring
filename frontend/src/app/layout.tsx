import type { Metadata, Viewport } from "next";
import { archivo } from "@/lib/fonts";
import { ThemeProvider } from "@/components/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "SolarSPC-ML · Process control for solar PV manufacturing",
  description:
    "Statistical process control and defect-risk prediction for solar cell manufacturing lines.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a1124" },
    { media: "(prefers-color-scheme: light)", color: "#eef1f7" },
  ],
};

// Applied before paint so the stored theme never flashes. Dark is the default.
const themeScript = `try{var t=localStorage.getItem("spc-theme");if(t!=="light")document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={archivo.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
