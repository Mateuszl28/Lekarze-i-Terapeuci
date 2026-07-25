import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Zdrowie kobiet i mężczyzn online",
  description: "Antykoncepcja, tabletka „dzień po”, zdrowie intymne oraz terapia testosteronem (TRT) — dyskretne konsultacje online w Lekarze i Terapeuci.",
  alternates: { canonical: "/dla-kobiet-i-mezczyzn" },
  openGraph: {
    title: "Zdrowie kobiet i mężczyzn online | Lekarze i Terapeuci",
    description: "Antykoncepcja, tabletka „dzień po”, zdrowie intymne i TRT — dyskretne konsultacje online.",
    url: "https://lekarzeiterapeuci.pl/dla-kobiet-i-mezczyzn",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
