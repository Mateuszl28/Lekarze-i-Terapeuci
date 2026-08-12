import type { MetadataRoute } from "next";

// robots.txt generowany natywnie przez Next.js (App Router).
// Wpuszczamy roboty na tresci publiczne, blokujemy panele, konto i sciezki
// funkcjonalne (logowanie, zamowienie, platnosc), ktore nie powinny byc indeksowane.
export default function robots(): MetadataRoute.Robots {
  const base = "https://lekarzeiterapeuci.pl";
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/panel-lekarza",
        "/profile",
        "/orders",
        "/api/",
        "/wypelnij-formularz",
        "/add-medicine",
        "/login",
        "/register",
        "/reset-hasla",
        "/payment",
        "/consultation",
        "/medical-leave",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
