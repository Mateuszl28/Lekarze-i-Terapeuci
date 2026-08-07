# Lekarze i Terapeuci

Platforma teleporad: konsultacje online, e-recepty, zwolnienia lekarskie
oraz panel administracyjny z modułem partnerów i rozliczeń.

## Struktura

```
backend/    Node.js · Express · MongoDB (Mongoose)
frontend/   Next.js (App Router) · React · Tailwind CSS
```

## Uruchomienie

### Backend

```bash
cd backend
npm install
cp .env.example .env      # uzupełnić wartości
npm start
```

Aplikacja nie wystartuje bez `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`
i `MONGODB_URI` — jest to zachowanie celowe, wymuszone w `config/secrets.js`.

Sekrety generować poleceniem `openssl rand -hex 32`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Wymaga zmiennej `NEXT_PUBLIC_API_URL` wskazującej na adres backendu.

### Środowisko deweloperskie bez zewnętrznej bazy

```bash
cd backend
node dev-local.js --demo
```

Uruchamia bazę w pamięci, generuje sekrety na czas sesji i wypełnia ją danymi
przykładowymi.

## Testy

```bash
cd backend
npm test
```

## Uwagi wdrożeniowe

- **Płatności.** Cennik jest wyliczany po stronie serwera (`services/pricing.js`);
  kwota przesłana przez przeglądarkę jest ignorowana. Zaksięgowanie płatności
  następuje wyłącznie na podstawie zdarzenia z bramki, z weryfikacją podpisu —
  bez zmiennej `STRIPE_WEBHOOK_SECRET` żadne zamówienie nie zostanie oznaczone
  jako opłacone.
- **ProAssist.** Wizyta powstaje w ProAssist po zaksięgowaniu płatności. Nieudana
  wysyłka nie przepada: zgłoszenie trafia do kolejki i jest ponawiane w rosnących
  odstępach (`services/proassistRetryService.js`), a przypisanie lekarza próbuje
  wysyłki od razu. Stan integracji — co i dlaczego nie trafiło do ProAssist — jest
  w panelu administratora w zakładce **ProAssist**, razem z ręcznym ponowieniem.
  Bez `PROASSIST_USERNAME` i `PROASSIST_API_KEY` zgłoszenia się kolejkują, ale nie
  są wysyłane.
- **Dane pacjentów** są szyfrowane algorytmem AES-256-GCM. Zmiana
  `ENCRYPTION_KEY` wymaga uruchomienia migracji `migrate-reencrypt.js` — bez niej
  istniejące dane staną się nieczytelne.
- **Role.** `administrator`, `sales` (handlowiec), `doctor`, `user`. Rola
  handlowca ma celowo ograniczony zakres danych: bez numeru PESEL, telefonu
  i informacji o rodzaju świadczenia.
- **Obraz kontenera** startuje w trybie produkcyjnym (`index.js`). Wariant
  demonstracyjny wymaga jawnego wskazania polecenia i działa wyłącznie na bazie
  lokalnej lub o nazwie deklarującej przeznaczenie.
