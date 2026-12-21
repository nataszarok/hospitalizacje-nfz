import type { Metadata } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import "@mantine/core/styles.css";
import "./globals.css";
import "../styles/portal.css";
import { DataPrefetch } from "@/components/portal/DataPrefetch";
import { SiteFooter } from "@/components/portal/SiteFooter";
import { SiteHeader } from "@/components/portal/SiteHeader";
import { pageMetadata } from "@/lib/pageMetadata";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { ColorSchemeScript, MantineProvider, mantineHtmlProps } from "@mantine/core";

// Krój tekstu (font zmienny, wszystkie grubości): zmienna --font-body.
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--font-body",
});

// Krój tytułów portalu (lekki, ciasny): zmienna --font-display.
const interTight = Inter_Tight({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-display",
});

// Domyślne metadane i podgląd linku (baner marki); strony nadpisują je przez `pageMetadata`.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata({
    title: SITE_NAME,
    description: "Portal o publicznej ochronie zdrowia: hospitalizacje, szpitale publiczne, wyceny JGP i artykuły na podstawie danych NFZ.",
    path: "/",
  }),
  // Bez adresu kanonicznego w układzie: strona bez własnych metadanych (np. 404) nie może wskazywać strony głównej.
  alternates: undefined,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // `data-scroll-behavior`: płynne przewijanie tylko do kotwic na stronie, zmiana strony bez animacji.
    <html lang="pl" data-scroll-behavior="smooth" {...mantineHtmlProps}>
      <head><ColorSchemeScript defaultColorScheme="auto" /></head>
      <body className={`${inter.className} ${inter.variable} ${interTight.variable}`} suppressHydrationWarning>
        <MantineProvider
          defaultColorScheme="auto"
          theme={{
            fontFamily: inter.style.fontFamily,
            headings: { fontFamily: interTight.style.fontFamily, fontWeight: "400" },
            // Kolor interfejsu = zieleń portalu (--color-primary); niebieski zostaje dla danych na wykresach.
            colors: { dark: ["#D5E2DF", "#A3B7B3", "#879D99", "#5E7470", "#3D524F", "#2A3B39", "#1E2C2A", "#172322", "#111A19", "#0B1312"], atlas: ["#E9F6F2", "#D3EDE6", "#A6DBCD", "#75C8B3", "#4DB79E", "#2AA58A", "#0F937F", "#087F75", "#076B63", "#055850"] },
            primaryColor: "atlas",
            primaryShade: 7,
            // Tryb nocny Mantine (kontrolki): szarości z rodziny „grafit z zielenią”, jak tokeny nocne w globals.css.
          }}
        >
          <div className="atlas-portal">
            <SiteHeader />
            <DataPrefetch />
            {children}
            <SiteFooter />
          </div>
        </MantineProvider>
      </body>
    </html>
  );
}
