import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Regulamin",
  description: "Regulamin korzystania z platformy Lekarze i Terapeuci — zasady świadczenia usług telemedycznych online.",
  alternates: { canonical: "/regulamin" },
  openGraph: { title: "Regulamin | Lekarze i Terapeuci", url: "https://lekarzeiterapeuci.pl/regulamin" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
