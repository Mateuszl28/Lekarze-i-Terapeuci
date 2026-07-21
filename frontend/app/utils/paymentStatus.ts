// Jedno miejsce definiujace, jak status platnosci jest nazywany i kolorowany.
// Wczesniej panel w ogole nie pokazywal statusu platnosci, a etykiety statusow
// zgloszen byly kopiowane w kilku komponentach.

export type PaymentStatus =
  | "created"
  | "pending"
  | "paid"
  | "failed"
  | "abandoned"
  | "expired"
  | "refunded";

export interface PaymentStatusMeta {
  label: string;
  description: string;
  badge: string;
  dot: string;
}

export const PAYMENT_STATUS_META: Record<PaymentStatus, PaymentStatusMeta> = {
  paid: {
    label: "Zapłacono",
    description: "Płatność potwierdzona przez bramkę płatniczą.",
    badge: "bg-green-100 text-green-800 border-green-200",
    dot: "bg-green-500",
  },
  pending: {
    label: "Oczekuje na płatność",
    description: "Klient został przekierowany do bramki, wynik jeszcze nie wrócił.",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
  },
  created: {
    label: "Nierozpoczęta",
    description: "Zgłoszenie zapisane, klient nie przeszedł jeszcze do płatności.",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
  },
  failed: {
    label: "Niezapłacono",
    description: "Bramka odrzuciła płatność.",
    badge: "bg-red-100 text-red-800 border-red-200",
    dot: "bg-red-500",
  },
  abandoned: {
    label: "Przerwana",
    description: "Klient zrezygnował w trakcie płatności.",
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    dot: "bg-orange-500",
  },
  expired: {
    label: "Wygasła",
    description: "Sesja płatności wygasła bez rozstrzygnięcia.",
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    dot: "bg-orange-400",
  },
  refunded: {
    label: "Zwrócono",
    description: "Środki zostały zwrócone klientowi.",
    badge: "bg-purple-100 text-purple-800 border-purple-200",
    dot: "bg-purple-500",
  },
};

const FALLBACK: PaymentStatusMeta = {
  label: "Nieznany",
  description: "Status nierozpoznany.",
  badge: "bg-gray-100 text-gray-700 border-gray-200",
  dot: "bg-gray-400",
};

export function paymentStatusMeta(status?: string | null): PaymentStatusMeta {
  if (!status) return FALLBACK;
  return PAYMENT_STATUS_META[status as PaymentStatus] ?? FALLBACK;
}

/** Kwoty przychodza z backendu w groszach. */
export function formatAmount(grosze?: number | null): string {
  if (grosze === null || grosze === undefined) return "—";
  return (grosze / 100).toLocaleString("pl-PL", {
    style: "currency",
    currency: "PLN",
  });
}

// Stany, w ktorych zamowienie czeka na pieniadze - pacjent powinien wtedy
// widziec przycisk dokonczenia platnosci. Trzymane w jednym miejscu, zeby
// dodanie nowego stanu nie wymagalo poprawiania warunkow w kilku plikach.
export const UNPAID_STATUSES: string[] = [
  "created",
  "pending",
  "failed",
  "abandoned",
  "expired",
];

// Presety filtrow dla panelu handlowca.
export const PAYMENT_FILTER_PRESETS: { key: string; label: string; value: string }[] = [
  { key: "paid", label: "Zapłacone", value: "paid" },
  { key: "pending", label: "Oczekujące", value: "pending" },
  { key: "unfinished", label: "Przerwane i nieudane", value: "failed,abandoned,expired" },
  { key: "refunded", label: "Zwrócone", value: "refunded" },
  { key: "all", label: "Wszystkie", value: "" },
];
