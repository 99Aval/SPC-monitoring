import { Archivo } from "next/font/google";

// One family, two roles: the width axis carries the display voice.
export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});
