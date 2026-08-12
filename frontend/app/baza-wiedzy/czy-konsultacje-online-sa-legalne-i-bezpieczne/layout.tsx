import type { Metadata } from "next";
import { knowledgeCards } from "@/app/data/knowledgeCards";
import JsonLd from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/schema";

// Metadane + dane strukturalne dla statycznej strony artykulu (page.tsx bywa
// komponentem klienckim i nie moze eksportowac metadata). Dane z knowledgeCards
// po slugu. Canonical wzgledny -> Next.js rozwinie wzgledem metadataBase.
const SLUG = "czy-konsultacje-online-sa-legalne-i-bezpieczne";
const article = knowledgeCards.find((a) => a.slug === SLUG);

export const metadata: Metadata = {
  title: article?.title ?? "Baza wiedzy",
  description: article?.description,
  alternates: { canonical: `/baza-wiedzy/${SLUG}` },
  openGraph: {
    title: article ? `${article.title} | Lekarze i Terapeuci` : undefined,
    description: article?.description,
    type: "article",
    url: `/baza-wiedzy/${SLUG}`,
    images: article?.image ? [{ url: article.image, width: 1200, height: 630, alt: article.title }] : undefined,
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {article && <JsonLd data={articleJsonLd(article)} />}
      {article && (
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "Strona główna", url: "/" },
            { name: "Baza wiedzy", url: "/baza-wiedzy" },
            { name: article.title, url: `/baza-wiedzy/${SLUG}` },
          ])}
        />
      )}
      {children}
    </>
  );
}
