// Budowniki danych strukturalnych schema.org (JSON-LD) dla stron serwisu.
// Uzywane razem z komponentem <JsonLd data={...} />.

const BASE = "https://lekarzeiterapeuci.pl";

const PUBLISHER = {
  "@type": "Organization",
  name: "Lekarze i Terapeuci",
  logo: { "@type": "ImageObject", url: `${BASE}/logo.png` },
} as const;

// Mapowanie polskich nazw miesiecy (dopelniacz) -> numer. Obejmuje warianty bez
// polskich znakow, gdyby dane byly wpisane uproszczonym zapisem.
const PL_MONTHS: Record<string, number> = {
  stycznia: 1, lutego: 2, marca: 3, kwietnia: 4, maja: 5, czerwca: 6,
  lipca: 7, sierpnia: 8, wrzesnia: 9, "września": 9, pazdziernika: 10,
  "października": 10, listopada: 11, grudnia: 12,
};

// "15 stycznia 2025" -> "2025-01-15". Zwraca undefined, jesli nie da sie sparsowac.
export function plDateToISO(s?: string): string | undefined {
  if (!s) return undefined;
  const m = s.trim().match(/^(\d{1,2})\s+(\S+)\s+(\d{4})$/);
  if (!m) return undefined;
  const day = m[1].padStart(2, "0");
  const mon = PL_MONTHS[m[2].toLowerCase()];
  if (!mon) return undefined;
  return `${m[3]}-${String(mon).padStart(2, "0")}-${day}`;
}

// Zamienia sciezke wzgledna na absolutny URL wzgledem domeny produkcyjnej.
export function abs(path: string): string {
  if (path.startsWith("http")) return path;
  return `${BASE}${path.startsWith("/") ? "" : "/"}${path}`;
}

interface ArticleLike {
  title: string;
  description: string;
  image: string;
  slug: string;
  author?: string;
  publishedDate?: string;
}

export function articleJsonLd(a: ArticleLike) {
  const iso = plDateToISO(a.publishedDate);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description: a.description,
    image: [abs(a.image)],
    author: a.author ? { "@type": "Person", name: a.author } : PUBLISHER,
    publisher: PUBLISHER,
    ...(iso ? { datePublished: iso, dateModified: iso } : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": abs(`/baza-wiedzy/${a.slug}`) },
    inLanguage: "pl-PL",
  };
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: abs(it.url),
    })),
  };
}

export function faqJsonLd(faqs: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}
