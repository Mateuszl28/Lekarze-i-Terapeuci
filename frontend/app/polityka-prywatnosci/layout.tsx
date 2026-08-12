import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Polityka prywatności",
  description: "Polityka prywatności Lekarze i Terapeuci — jak przetwarzamy i chronimy Twoje dane osobowe.",
  alternates: { canonical: "/polityka-prywatnosci" },
  openGraph: { title: "Polityka prywatności | Lekarze i Terapeuci", url: "https://lekarzeiterapeuci.pl/polityka-prywatnosci" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
