import type { MetadataRoute } from "next";
import { conditions } from "@/app/data/conditions";

// sitemap.xml generowany natywnie przez Next.js (App Router).
// Obejmuje strony publiczne, jednostki chorobowe (/conditions) i bazę wiedzy.
const BASE = "https://lekarzeiterapeuci.pl";

const staticPaths = [
  "",
  "jak-to-dziala",
  "dla-kobiet-i-mezczyzn",
  "dla-lekarzy",
  "dla-firm",
  "dlaczego-warto-nam-zaufac",
  "baza-wiedzy",
  "polityka-prywatnosci",
  "polityka-cookies",
  "regulamin",
  "warunki-umowy",
];

const bazaWiedzy = [
  "czy-konsultacje-online-sa-legalne-i-bezpieczne",
  "czy-lekarz-online-moze-wystawic-recepte",
  "czy-moge-przedluzyc-stale-leki",
  "jak-sie-przygotowac-do-telekonsultacji",
  "jak-skonsultowac-wynik-badan",
  "jak-uzyskac-antykoncepcje-online",
  "jak-wyglada-platnosc-za-konsultacje",
  "kontynuacja-terapii-online",
  "wszystko-o-konsultacjach-online",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [];

  for (const p of staticPaths) {
    entries.push({
      url: p ? `${BASE}/${p}` : BASE,
      lastModified: now,
      changeFrequency: "weekly",
      priority: p === "" ? 1 : 0.7,
    });
  }
  for (const c of conditions) {
    entries.push({ url: `${BASE}/conditions/${c.slug}`, lastModified: now, changeFrequency: "monthly", priority: 0.6 });
  }
  for (const s of bazaWiedzy) {
    entries.push({ url: `${BASE}/baza-wiedzy/${s}`, lastModified: now, changeFrequency: "monthly", priority: 0.6 });
  }
  return entries;
}
