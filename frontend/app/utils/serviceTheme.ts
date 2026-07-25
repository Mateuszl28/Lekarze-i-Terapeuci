// Kolor zamowienia = dokladnie ten sam kolor, ktory usluga ma na STRONIE GLOWNEJ.
// Zrodla prawdy (karty uslug):
//   - ServicesPanel.tsx      (siatka "cennik": e-Recepta, L4, Wyniki, Wizyta, Kontynuacja, Skierowanie)
//   - SpecializationsCards.tsx (Psychiatra, Leczenie otylosci, Psycholog/Terapeuta)
//   - ForWomanAndMen.tsx     (Tabletka "dzien po", Antykoncepcja, TRT)
//
// Trzymamy surowe hexy (color = mocny kolor przycisku/marki, bg = pastelowe tlo
// karty) i nakladamy je inline (style), zeby byly 1:1 jak na stronie glownej i
// niezalezne od czyszczenia klas Tailwinda.

export type ServiceTheme = {
  key: string;
  color: string; // mocny kolor marki (pasek akcentu, ikona)
  bg: string;    // pastelowe tlo (kolko ikony)
};

const T: Record<string, ServiceTheme> = {
  recepta:     { key: 'recepta',     color: '#138A56', bg: '#F6FBF8' }, // e-Recepta online (zielony)
  l4:          { key: 'l4',          color: '#0B3D3B', bg: '#F2F8FB' }, // L4 online (ciemna zielen)
  wyniki:      { key: 'wyniki',      color: '#D97706', bg: '#FDF8F6' }, // Omowienie wynikow badan (bursztyn)
  wizyta:      { key: 'wizyta',      color: '#138A56', bg: '#F2F8FB' }, // Wizyta lekarska (zielony)
  kontynuacja: { key: 'kontynuacja', color: '#4834D4', bg: '#F5F2FC' }, // Kontynuacja leczenia (indygo)
  skierowanie: { key: 'skierowanie', color: '#2563EB', bg: '#F4F6FB' }, // Skierowanie (niebieski)
  psychiatra:  { key: 'psychiatra',  color: '#9333EA', bg: '#F3F0FF' }, // Psychiatra (fiolet)
  otylosc:     { key: 'otylosc',     color: '#F97316', bg: '#FFF7ED' }, // Leczenie otylosci (pomaranczowy)
  psycholog:   { key: 'psycholog',   color: '#0D9488', bg: '#F0FDF4' }, // Psycholog/Terapeuta (morski)
  rozowy:      { key: 'rozowy',      color: '#E11D48', bg: '#FEF5F8' }, // Tabletka "dzien po", antykoncepcja (rozowy)
  trt:         { key: 'trt',         color: '#3B82F6', bg: '#EFF6FF' }, // TRT / testosteron (blekit)
  neutral:     { key: 'neutral',     color: '#475569', bg: '#F1F5F9' }, // brak dopasowania
};

const bezOgonkow = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

// Kolejnosc ma znaczenie - pierwsze trafione slowo kluczowe wygrywa.
const REGULY: Array<{ theme: ServiceTheme; slowa: string[] }> = [
  { theme: T.rozowy,      slowa: ['dzien po', 'antykoncep', 'ginekolog', 'ciaza'] },
  { theme: T.trt,         slowa: ['trt', 'testosteron'] },
  { theme: T.psychiatra,  slowa: ['psychiatr', 'psychiczn'] },
  { theme: T.psycholog,   slowa: ['psycholog', 'terapeut'] },
  { theme: T.otylosc,     slowa: ['otylos', 'odchudz', 'waga'] },
  { theme: T.kontynuacja, slowa: ['kontynuacja'] },
  { theme: T.skierowanie, slowa: ['skierowanie'] },
  { theme: T.wyniki,      slowa: ['wynik', 'omowienie', 'badan'] },
  { theme: T.l4,          slowa: ['l4', 'zwolnien', 'zla'] },
  { theme: T.recepta,     slowa: ['recepta'] },
  { theme: T.wizyta,      slowa: ['wizyta', 'konsultacj'] },
];

const WG_TYPU: Record<string, ServiceTheme> = {
  prescription: T.recepta,
  medical_leave: T.l4,
  consultation: T.wizyta,
  treatment_continuation: T.kontynuacja,
};

/**
 * Dobiera kolor zamowienia tak, jak wyglada dana usluga na stronie glownej.
 * Najpierw po nazwie uslugi (serviceType), a gdy jej brak/nie pasuje - po
 * ogolnym typie zgloszenia.
 */
export function serviceTheme(serviceType?: string | null, submissionType?: string | null): ServiceTheme {
  const s = bezOgonkow(String(serviceType || '').toLowerCase());
  if (s) {
    for (const r of REGULY) {
      if (r.slowa.some((w) => s.includes(w))) return r.theme;
    }
  }
  return WG_TYPU[String(submissionType || '')] || T.neutral;
}
