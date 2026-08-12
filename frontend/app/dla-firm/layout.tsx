import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Telemedycyna dla firm",
  description: "Opieka zdrowotna online dla pracowników — pakiety telemedyczne dla firm. Sprawdź ofertę współpracy B2B z Lekarze i Terapeuci.",
  alternates: { canonical: "/dla-firm" },
  openGraph: {
    title: "Telemedycyna dla firm | Lekarze i Terapeuci",
    description: "Opieka zdrowotna online dla pracowników — pakiety telemedyczne i oferta współpracy B2B.",
    url: "https://lekarzeiterapeuci.pl/dla-firm",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
