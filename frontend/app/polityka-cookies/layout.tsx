import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Polityka cookies",
  description: "Polityka plików cookies serwisu Lekarze i Terapeuci — jak używamy plików cookies.",
  alternates: { canonical: "/polityka-cookies" },
  openGraph: { title: "Polityka cookies | Lekarze i Terapeuci", url: "https://lekarzeiterapeuci.pl/polityka-cookies" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
