import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dla lekarzy — dołącz do zespołu",
  description: "Prowadź konsultacje online w elastycznych godzinach. Dołącz do zespołu lekarzy i terapeutów współpracujących z platformą Lekarze i Terapeuci.",
  alternates: { canonical: "/dla-lekarzy" },
  openGraph: {
    title: "Dla lekarzy — dołącz do zespołu | Lekarze i Terapeuci",
    description: "Prowadź konsultacje online w elastycznych godzinach. Dołącz do zespołu lekarzy i terapeutów.",
    url: "https://lekarzeiterapeuci.pl/dla-lekarzy",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
