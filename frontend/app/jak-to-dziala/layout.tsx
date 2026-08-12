import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Jak to działa",
  description: "Zobacz, jak w kilku krokach umówić konsultację online, otrzymać e-receptę, e-zwolnienie (L4) lub skierowanie w Lekarze i Terapeuci.",
  alternates: { canonical: "/jak-to-dziala" },
  openGraph: {
    title: "Jak to działa | Lekarze i Terapeuci",
    description: "Zobacz, jak w kilku krokach umówić konsultację online, otrzymać e-receptę, e-zwolnienie (L4) lub skierowanie.",
    url: "https://lekarzeiterapeuci.pl/jak-to-dziala",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
