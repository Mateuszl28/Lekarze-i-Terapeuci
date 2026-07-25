import type { Metadata } from "next";
import { Inter } from "next/font/google";
import './globals.css';
import SkipLink from '@/components/SkipLink';
import PWARegistration from "@/components/PWARegistration";
import ScrollToTop from "@/components/ScrollToTop";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const OPIS = "Konsultacje lekarskie online, e-recepta, e-zwolnienie (L4), skierowania i kontynuacja leczenia — szybko, bezpiecznie i bez wychodzenia z domu.";

export const metadata: Metadata = {
  metadataBase: new URL("https://lekarzeiterapeuci.pl"),
  title: {
    default: "Lekarze i Terapeuci — konsultacje online, e-recepta, L4 bez wychodzenia z domu",
    template: "%s | Lekarze i Terapeuci",
  },
  description: OPIS,
  applicationName: "Lekarze i Terapeuci",
  manifest: "/manifest.json",
  icons: { icon: "/favicon.png" },
  robots: { index: true, follow: true },
  // Kanoniczny adres strony glownej. Wszystkie strony tresciowe nadpisuja go
  // wlasnym canonical (w swoich layout.tsx / generateMetadata), wiec ten wpis
  // dotyczy realnie tylko "/".
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "pl_PL",
    siteName: "Lekarze i Terapeuci",
    url: "https://lekarzeiterapeuci.pl",
    title: "Lekarze i Terapeuci — konsultacje online bez wychodzenia z domu",
    description: OPIS,
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Lekarze i Terapeuci — konsultacje online" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Lekarze i Terapeuci — konsultacje online",
    description: OPIS,
    images: ["/og-image.png"],
  },
};

// Dane strukturalne (schema.org) dla całego serwisu: organizacja medyczna + witryna.
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "MedicalOrganization",
      "@id": "https://lekarzeiterapeuci.pl/#organization",
      name: "Lekarze i Terapeuci",
      url: "https://lekarzeiterapeuci.pl",
      logo: "https://lekarzeiterapeuci.pl/logo.png",
      email: "biuro@lekarzeiterapeuci.pl",
      medicalSpecialty: ["PrimaryCare"],
      areaServed: "PL",
      availableService: [
        { "@type": "MedicalTherapy", name: "Konsultacja lekarska online" },
        { "@type": "MedicalTherapy", name: "e-Recepta online" },
        { "@type": "MedicalTherapy", name: "e-Zwolnienie (L4) online" },
      ],
    },
    {
      "@type": "WebSite",
      "@id": "https://lekarzeiterapeuci.pl/#website",
      url: "https://lekarzeiterapeuci.pl",
      name: "Lekarze i Terapeuci",
      inLanguage: "pl-PL",
      publisher: { "@id": "https://lekarzeiterapeuci.pl/#organization" },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </head>
      <body className={inter.className}>
        <ScrollToTop />
        <PWARegistration />
        <SkipLink />
        {children}
      </body>
    </html>
  );
}
