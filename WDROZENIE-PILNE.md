# Wdrożenie — instrukcja krok po kroku

Do wykonania na serwerze produkcyjnym `212.132.124.0` (host `home-8335369`).
Nie wymaga znajomości projektu. Całość zajmuje kilka minut.

Naprawia trzy rzeczy zgłoszone przez klienta:

1. zamówienia kończące się komunikatem „błąd serwera, spróbuj później",
2. wizyty niewidoczne w ProAssist wśród umówionych,
3. niedziałające kody handlowców — a przez nie brak przypisania pacjenta
   do handlowca i zamrożony obrót w panelu.

---

## 1. Wejść na serwer

```bash
ssh root@212.132.124.0
cd <katalog-projektu>        # tam, gdzie leży docker-compose.yml
```

## 2. Pobrać kod

```bash
git pull
```

Powinny dojść cztery commity, najnowszy `06fc520`. Sprawdzenie:

```bash
git log --oneline -4
```

## 3. Uzupełnić `.env` — NAJWAŻNIEJSZY KROK

Bez tego zamówienia nadal nie będą działać. Wartości pochodzą z panelu PayU
(Moje sklepy → punkt płatności).

```
PAYMENT_PROVIDER=payu
PAYU_CLIENT_ID=
PAYU_CLIENT_SECRET=
PAYU_POS_ID=
PAYU_MD5_KEY=
PAYU_ENV=production
```

Sprawdzić też, czy istnieją — bez nich wizyty nie trafią do ProAssist:

```
PROASSIST_USERNAME=
PROASSIST_API_KEY=
```

Kontrola, czego brakuje:

```bash
grep -E 'PAYU_|PROASSIST_|PAYMENT_PROVIDER' .env
```

## 4. Przebudować i uruchomić

```bash
docker compose up -d --build
```

## 5. Sprawdzić logi

```bash
docker compose logs --tail=80 api
```

Szukać:

| Linia w logu | Znaczenie |
|---|---|
| `Kolejka ponowien ProAssist uruchomiona` | poprawka wstała |
| `ProAssist: uzupelniono stan synchronizacji — N zakolejkowanych` | zaległe zamówienia wciągnięte do wysyłki |
| `ProAssist: brak PROASSIST_USERNAME / PROASSIST_API_KEY` | brakuje kluczy ProAssist |
| `Nie utworzono platnosci - brak skonfigurowanej bramki` | krok 3 niewykonany lub niepełny |

## 6. W panelu PayU

Ustawić adres powiadomień:

```
https://api.lekarzeiterapeuci.pl/api/payments/payu/notify
```

Bez tego płatności przejdą, ale zamówienia nie oznaczą się jako opłacone —
i tym samym nie trafią do ProAssist.

## 7. Testy (opcjonalnie, zalecane)

```bash
docker compose exec api npm test
```

---

## Weryfikacja z zewnątrz

Działa bez logowania na serwer, z dowolnego komputera:

```bash
curl -o /dev/null -w "%{http_code}\n" \
  https://api.lekarzeiterapeuci.pl/api/patient/proassist/queue
```

- **404** — stary kod, wdrożenie nie doszło
- **401** — nowy kod działa (401 = endpoint istnieje i wymaga logowania)

Potem złożyć jedno testowe zamówienie i sprawdzić w panelu administratora,
zakładka **ProAssist**: pusta tabela oznacza, że wszystko opłacone ma wizytę.
Cokolwiek w niej jest, ma przy sobie wypisaną przyczynę.

---

## Gdyby coś poszło źle

Powrót do poprzedniej wersji:

```bash
git log --oneline -6          # znaleźć commit sprzed zmian
git checkout ba39615
docker compose up -d --build
```

Dane w bazie nie są ruszane — zmiany dotyczą wyłącznie kodu i konfiguracji.
Jedyne nowe pole w bazie (`proassistSync` na zgłoszeniach) jest opcjonalne
i starszy kod je zignoruje.
