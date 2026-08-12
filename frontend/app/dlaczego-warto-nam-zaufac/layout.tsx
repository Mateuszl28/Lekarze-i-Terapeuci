import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dlaczego warto nam zaufać",
  description: "Bezpieczeństwo danych, wykwalifikowani lekarze i przejrzyste zasady — poznaj powody, dla których pacjenci wybierają Lekarze i Terapeuci.",
  alternates: { canonical: "/dlaczego-warto-nam-zaufac" },
  openGraph: {
    title: "Dlaczego warto nam zaufać | Lekarze i Terapeuci",
    description: "Bezpieczeństwo danych, wykwalifikowani lekarze i przejrzyste zasady konsultacji online.",
    url: "https://lekarzeiterapeuci.pl/dlaczego-warto-nam-zaufac",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
