// Renderuje blok danych strukturalnych (schema.org) jako <script type="application/ld+json">.
// Komponent serwerowy — dziala w dowolnym miejscu drzewa; Google odczytuje JSON-LD
// niezaleznie od pozycji w DOM.
export default function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
