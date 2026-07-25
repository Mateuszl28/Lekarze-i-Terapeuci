import type { Metadata } from "next";
import OnlineConsultationsClient from "./OnlineConsultationsClient";

export const metadata: Metadata = {
  title: "Wszystko o konsultacjach online",
  description: "Dowiedz się jak działają e-wizyty, recepty online i konsultacje ze specjalistami. Poznaj kompletny poradnik dla pacjenta.",
  keywords: ["e-wizyta", "konsultacje lekarskie", "e-recepta online", "recepta przez internet"],
  alternates: { canonical: "/baza-wiedzy/wszystko-o-konsultacjach-online" },
  openGraph: {
    title: "Wszystko o konsultacjach online | Lekarze i Terapeuci",
    description: "Kompletny poradnik: e-wizyty, e-recepty i konsultacje ze specjalistami.",
    type: "article",
    url: "/baza-wiedzy/wszystko-o-konsultacjach-online",
  },
};

export default function OnlineConsultationsPage() {
  return <OnlineConsultationsClient />;
}
