import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Warunki umowy",
  description: "Warunki umowy o świadczenie usług telemedycznych w Lekarze i Terapeuci.",
  alternates: { canonical: "/warunki-umowy" },
  openGraph: { title: "Warunki umowy | Lekarze i Terapeuci", url: "https://lekarzeiterapeuci.pl/warunki-umowy" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
