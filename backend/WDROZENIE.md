# Wdrożenie — instrukcja

Dokument opisuje **wymaganą kolejność** czynności. Pominięcie kroku 1 lub 4
kończy się awarią serwisu albo utratą dostępu do danych pacjentów.

---

## 0. Stan wyjściowy — zanim cokolwiek zrobisz

W historii repozytorium `recepty-backend` znajduje się plik `.env` (7 commitów,
m.in. `2e0bd30`). Repozytorium było publiczne. Ujawnione zostały:

| Sekret | Skutek ujawnienia |
|---|---|
| `STRIPE_SECRET_KEY` (`sk_live_…`) | dostęp do konta płatniczego: odczyt transakcji, zwroty, wypłaty |
| `STRIPE_WEBHOOK_SECRET` | możliwość podszycia się pod bramkę płatniczą |
| `PROASSIST_API_KEY` + `PROASSIST_USERNAME` | dostęp do systemu dokumentacji medycznej |
| `EMAIL_USER` / `EMAIL_PASS` | dostęp do skrzynki pocztowej placówki |
| `JWT_SECRET` | **podpisanie tokenu dowolnego użytkownika, w tym administratora** |

`ENCRYPTION_KEY` nie występuje w żadnej wersji `.env` — oznacza to, że dane
pacjentów były szyfrowane kluczem domyślnym `12345678901234567890123456789012`,
zapisanym w publicznym repozytorium. **Dane pacjentów należy traktować jako
niezaszyfrowane.** Decyzję o zgłoszeniu do UODO podejmuje administrator danych.

---

## 1. Rotacja sekretów  *(przed wszystkim innym)*

1. **Stripe** → Developers → API keys → **Roll** klucza `sk_live_…`.
   Przejrzeć historię płatności pod kątem nieautoryzowanych operacji.
2. **Gmail** → unieważnić hasło aplikacji, wygenerować nowe.
3. **ProAssist** → wystąpić o nowy klucz API.
4. Wygenerować nowe sekrety:
   ```
   openssl rand -hex 32     # JWT_SECRET
   openssl rand -hex 32     # JWT_REFRESH_SECRET
   openssl rand -hex 32     # ENCRYPTION_KEY
   openssl rand -hex 32     # PAYMENT_LINK_SECRET
   ```
5. Przełączyć oba repozytoria na **prywatne**.

Czyszczenie historii gita (`git filter-repo`) wykonać **po** rotacji — po niej
ujawnione wartości są już bezużyteczne, więc operacja przestaje być pilna.

---

## 2. Zmienne środowiskowe w Dokploy

Aplikacja **nie uruchomi się** bez trzech pierwszych — to zachowanie celowe
(`config/secrets.js`). Poprzednio brak zmiennej oznaczał cichy start na
wartości domyślnej z repozytorium.

| Zmienna | Wymagana | Uwagi |
|---|---|---|
| `JWT_SECRET` | tak | start przerwany bez niej |
| `JWT_REFRESH_SECRET` | tak | start przerwany bez niej |
| `ENCRYPTION_KEY` | tak | start przerwany bez niej |
| `MONGODB_URI` | tak | |
| `STRIPE_SECRET_KEY` | do płatności | bez niej płatności wyłączone |
| `STRIPE_WEBHOOK_SECRET` | **do płatności** | **bez niej żadne zamówienie nie zostanie oznaczone jako opłacone** |
| `PAYMENT_LINK_SECRET` | do przypomnień | bez niej linki ponowienia płatności wyłączone |
| `FRONTEND_URL` | tak | używana w adresach powrotnych z bramki |
| `EMAIL_HOST/PORT/USER/PASS` | do maili | |
| `PROASSIST_API_URL/USERNAME/API_KEY` | **do ProAssist** | bez `USERNAME` i `API_KEY` wizyty nie trafiają do ProAssist — czekają w kolejce (panel → zakładka **ProAssist**) i zostaną wysłane automatycznie po uzupełnieniu kluczy |
| `PUBLIC_API_URL` | **do przypomnień** | publiczny adres API. Bez niej linki w mailach wskazują na `localhost` i są martwe |
| `ENCRYPTION_KEY_PREVIOUS` | **tylko na czas migracji** | usunąć po kroku 4 |
| `BOOKING_LEAD_MINUTES` | nie | minimalne wyprzedzenie rezerwacji, domyślnie 30 |
| `PAYMENT_REMINDER_RETRY_MINUTES` | nie | pierwsze przypomnienie, domyślnie 60 |
| `PAYMENT_REMINDER_HELP_MINUTES` | nie | pytanie o powód, domyślnie 1440 (24 h) |
| `PAYMENT_REMINDER_FINAL_MINUTES` | nie | ostatnie przypomnienie, domyślnie 4320 (72 h) |
| `PAYMENT_REMINDER_MAX_AGE_DAYS` | nie | domyślnie 14 — chroni przed wysyłką do wszystkich historycznych zamówień przy pierwszym starcie |
| `CLINIC_LEGAL_NAME`, `CLINIC_ADDRESS`, `CLINIC_CONTACT_EMAIL`, `CLINIC_PHONE` | **tak** | dane w stopce maili. Bez nich wysyłane są wartości przykładowe (`ul. Przykładowa 1`) |
| `EMAIL_LOGO_URL` | nie | logo w nagłówku maili; bez niej używany jest napis tekstowy |

Frontend wymaga `NEXT_PUBLIC_API_URL` wskazującego na adres API.

---

## 3. Kopia bazy danych

```bash
mongodump --uri="$MONGODB_URI" --out=backup-$(date +%F-%H%M)
```

Kroki 4 i 5 modyfikują dane pacjentów i są nieodwracalne bez kopii.

---

## 4. Migracje  *(kolejność ma znaczenie)*

### 4a. Przeszyfrowanie danych pacjentów

Wykonać **przed** uruchomieniem nowego kodu z nowym `ENCRYPTION_KEY`.
Bez tego kroku dane istniejących pacjentów staną się nieczytelne.

```bash
# podgląd — nic nie zapisuje
ENCRYPTION_KEY=<nowy> \
ENCRYPTION_KEY_PREVIOUS=12345678901234567890123456789012 \
node migrate-reencrypt.js --dry-run

# wykonanie
ENCRYPTION_KEY=<nowy> \
ENCRYPTION_KEY_PREVIOUS=12345678901234567890123456789012 \
node migrate-reencrypt.js
```

Jeśli `ENCRYPTION_KEY` był już wcześniej ustawiony na inną wartość, podać ją
jako `ENCRYPTION_KEY_PREVIOUS` zamiast klucza domyślnego.

Skrypt przerywa pracę przy pierwszym rekordzie, którego nie potrafi odczytać —
nie zostawia bazy w stanie połowicznym. Jest idempotentny: ponowne uruchomienie
pomija rekordy już przeniesione.

Po weryfikacji poprawności odczytu **usunąć `ENCRYPTION_KEY_PREVIOUS`** ze
środowiska.

### 4b. Statusy płatności i numery zamówień

```bash
npm run migrate:payments -- --dry-run
npm run migrate:payments
```

Stara wartość `paymentStatus: 'unpaid'` nie należy już do słownika. **Bez tej
migracji każda próba zapisu istniejącego zgłoszenia zakończy się błędem
walidacji**, a więc serwis przestanie przyjmować zamówienia. Skrypt mapuje
`unpaid → created` i nadaje numery `LT-ROK-NNNNNN` istniejącym zamówieniom.

---

## 5. Konfiguracja webhooka Stripe

W panelu Stripe → Developers → Webhooks dodać endpoint:

```
https://<adres-api>/api/payments/webhook
```

Zdarzenia do subskrypcji:

- `checkout.session.completed` — **główne**; wcześniej nieobsługiwane, co było
  przyczyną tego, że opłacone zamówienia pozostawały nieopłacone w systemie
- `checkout.session.expired`
- `payment_intent.succeeded`
- `payment_intent.payment_failed`
- `charge.refunded`

Sekret podpisujący (`whsec_…`) wpisać jako `STRIPE_WEBHOOK_SECRET`.

---

## 6. Weryfikacja przed produkcją

```bash
npm test        # 73 testy, wszystkie muszą przejść
```

Na środowisku testowym, z `stripe listen --forward-to <api>/api/payments/webhook`:

1. Złożyć zgłoszenie → status **Oczekuje na płatność**, nadany numer `LT-…`
2. Zapłacić kartą `4242 4242 4242 4242` → przychodzi `checkout.session.completed`,
   status zmienia się na **Zapłacono**, przychodzi e-mail z potwierdzeniem
3. Przerwać płatność → status **Przerwana**, przycisk ponowienia tworzy nową sesję
4. Sprawdzić w panelu: filtry statusu, zakres dat, przełącznik transakcji testowych
5. Zastosować kod rabatowy → cena obniża się **jednokrotnie**
6. Spróbować zarezerwować godzinę, która minęła → odrzucone
7. Spróbować zrealizować zgłoszenie nieopłacone → odrzucone z komunikatem

---

## 7. Kolejność wdrożenia produkcyjnego

```
rotacja sekretów → repo prywatne → zmienne w Dokploy → kopia bazy
   → migracja 4a → migracja 4b → wdrożenie kodu → webhook → weryfikacja
```

Odwrócenie kolejności migracji i wdrożenia kodu powoduje przerwę w działaniu
serwisu.

---

## Znane ograniczenia

- Integracja **SuperVoIP nie istnieje** w kodzie — nie ma czego weryfikować.
  Numery telefonów lekarzy są przechowywane jawnie, bez warstwy maskowania.
  Obecnie żaden endpoint ich nie udostępnia, ale projekt nie przewiduje ochrony.
- Przepływ płatności był weryfikowany testami jednostkowymi i lokalnie na bazie
  w pamięci; **nie był uruchamiany przeciw rzeczywistemu API Stripe ani ProAssist**.
  Krok 6 jest z tego powodu obowiązkowy.
- Migracja Stripe → Przelewy24 nie została wykonana (odłożona na życzenie).
  Model danych ma pole `paymentProvider` przygotowane pod tę zmianę.
