# Struktura prowizyjna handlowców — specyfikacja etapu

> Dokument opisuje przyszły etap rozbudowy. **Nie zawiera kodu** i nie jest jeszcze
> gotowy do realizacji — patrz sekcja „Pytania blokujące", która musi zostać
> rozstrzygnięta przed rozpoczęciem prac.
>
> Źródło: `struktura-prowizyjna-schemat.jpeg` (schemat przekazany przez klienta).

---

## 1. Cel

Wielopoziomowa struktura prowizyjna (model sieciowy) dla handlowców pozyskujących
placówki (apteki, stacje benzynowe, sklepy). System ma **automatycznie naliczać**
prowizje na podstawie obrotu placówek i hierarchii, oraz udostępniać każdemu
poziomowi podgląd własnej struktury i obrotu.

To jest „kolejny etap" zapowiedziany w pierwotnym zleceniu (obsługa aptek, sieci
aptek, handlowców, sieci handlowców). Jest **niezależny** od dotychczasowych prac
i wymaga własnego modelu danych.

---

## 2. Struktura trzypoziomowa

| Poziom | Podmiot | Prowizja |
|---|---|---|
| **1 — Dyrektor** | Przedstawiciel handlowy najwyższego szczebla | 5% od obrotu **całej** swojej struktury + 0,25–0,5% od obrotu każdego swojego Przedstawiciela (poziom 2) |
| **2 — Przedstawiciel** | Zatrudniany przez Dyrektora (min. 3 aktywnych) | Brak prowizji od obrotu placówek. Wynagrodzenie = stała umowa wewnętrzna z Dyrektorem (poza systemem) |
| **3 — Placówka** | Apteka / stacja / sklep, pozyskiwana przez Przedstawiciela | 5% od własnego obrotu netto |

### Zabezpieczenie przed „pasywnym zarabianiem"
Dyrektor otrzymuje prowizję 5% od struktury **tylko** gdy jednocześnie:
- ma **min. 3 aktywnych** Przedstawicieli (poziom 2), **oraz**
- sam wygenerował **min. 5000 zł obrotu miesięcznie** (z własnych placówek/działań).

Niespełnienie warunków → **blokada** prowizji ze struktury do czasu ich spełnienia.

### Zasady kluczowe (ze schematu)
- Prowizje liczone od obrotu **netto**.
- **Brak podwójnego** wypłacania tej samej prowizji.
- Naliczanie i (wg schematu) wypłata — **automatyczne**, cyklicznie (np. raz w miesiącu).
- Każdy poziom widzi swoją strukturę i obrót **w czasie rzeczywistym**.

### Przykład ze schematu
- Łączny obrót struktury Dyrektora: 1 000 000 zł
- Prowizja placówek (5%): wypłacana bezpośrednio placówkom
- Prowizja Dyrektora (5%): 50 000 zł
- Dyrektor ma 5 Przedstawicieli, każdy wygenerował 200 000 zł
- Dyrektor dodatkowo: 5 × (200 000 × 0,25–0,5%) = od 2 500 do 5 000 zł

---

## 3. Pytania blokujące — do rozstrzygnięcia PRZED realizacją

Bez odpowiedzi na te punkty nie da się ani zaprojektować systemu do końca, ani go
rzetelnie wycenić.

### 3.1 Źródło obrotu placówki — najważniejsze
System w obecnej postaci rejestruje **płatności pacjentów za konsultacje**. „Obrót
netto" apteki czy stacji benzynowej to inna wielkość. Trzeba ustalić:
- **A) Obrót przepływa przez platformę** — placówka sprzedaje coś w systemie
  (wtedy obrót jest znany automatycznie). Zakres: średni.
- **B) Placówka/Przedstawiciel wpisuje obrót ręcznie** — z akceptacją/kontrolą.
  Zakres: mniejszy, ale wymaga procesu weryfikacji i zaufania do danych.
- **C) Obrót z systemu zewnętrznego** — kasy fiskalne, ERP apteki, integracja.
  Zakres: duży, zależny od API systemów placówek.

**Ta odpowiedź decyduje o skali całego etapu.**

### 3.2 Wypłaty
Schemat mówi „wypłacane automatycznie". Wymaga doprecyzowania:
- czy system tylko **nalicza i pokazuje** prowizje (a wypłata idzie przez księgowość
  / zewnętrzny system), **czy**
- ma **realnie przelewać** środki.

Automatyczny przelew pieniędzy to osobny, poważny obszar (operator płatności,
zgodność, księgowość). Zakładam wariant „naliczanie + raport", ale trzeba potwierdzić.

### 3.3 Stawka 0,25–0,5%
To przedział. Kto i gdzie ustala konkretną wartość dla danego Przedstawiciela?
- stała dla wszystkich, konfigurowana globalnie, czy
- ustawiana indywidualnie per Przedstawiciel (np. w jego profilu przez Dyrektora/admina).

### 3.4 Definicja „aktywnego Przedstawiciela"
Warunek „min. 3 aktywnych" wymaga definicji: aktywny = ma min. jedną placówkę?
wygenerował obrót w danym miesiącu? ma status „aktywny" ustawiony ręcznie?

### 3.5 Okres rozliczeniowy i korekty
- Miesiąc kalendarzowy? Od kiedy do kiedy liczony obrót?
- Co ze zwrotami/korektami obrotu po zamknięciu okresu (obrót „netto" sugeruje
  odliczanie zwrotów)?
- Czy prowizja raz naliczona jest „zamrażana", czy przeliczana wstecz?

### 3.6 Zmiany w strukturze w czasie
- Co gdy placówka przechodzi od jednego Przedstawiciela do innego?
- Co gdy Przedstawiciel odchodzi od Dyrektora — kto przejmuje jego placówki?
- Historia przypisań musi być zachowana, żeby rozliczenia historyczne się zgadzały.

---

## 4. Model danych (projekt wstępny)

> Opis koncepcyjny, nie kod. Kolekcje w MongoDB / modele Mongoose.
> Nazwy pól robocze.

### 4.1 Rozszerzenie ról użytkownika
Obecny model `User` ma role: `administrator`, `sales`, `doctor`, `user`.
Do rozważenia zamiast jednej roli `sales` — hierarchia:
- `director` (poziom 1),
- `representative` (poziom 2).

Alternatywnie: zachować `sales` i dodać pole `salesLevel` + relację nadrzędną.
Rekomendacja: osobny model `SalesMember` powiązany z `User`, żeby nie obciążać
konta logowania danymi struktury.

### 4.2 `SalesMember` — członek struktury handlowej
| Pole | Typ | Opis |
|---|---|---|
| `user` | ref User | konto logowania |
| `level` | enum `director` / `representative` | poziom w strukturze |
| `parent` | ref SalesMember (null dla Dyrektora) | przełożony (Przedstawiciel → Dyrektor) |
| `commissionRate` | Number | indywidualna stawka 0,25–0,5% (patrz 3.3) |
| `isActive` | Boolean | status aktywności (patrz 3.4) |
| `joinedAt` / `leftAt` | Date | okres przynależności |

### 4.3 `Placowka` — placówka (poziom 3)
| Pole | Typ | Opis |
|---|---|---|
| `name` | String | nazwa placówki |
| `type` | enum `apteka` / `stacja` / `sklep` | rodzaj |
| `nip` / `address` | String | dane identyfikacyjne |
| `acquiredBy` | ref SalesMember | Przedstawiciel, który pozyskał |
| `commissionRate` | Number | domyślnie 5% (patrz zasada „placówka 5%") |
| `assignmentHistory` | [{ representative, from, to }] | historia przypisań (patrz 3.6) |
| `isActive` | Boolean | |

### 4.4 `TurnoverEntry` — wpis obrotu
| Pole | Typ | Opis |
|---|---|---|
| `placowka` | ref Placowka | której placówki |
| `period` | String `RRRR-MM` | okres rozliczeniowy |
| `netAmount` | Number (grosze) | obrót netto |
| `source` | enum `platform` / `manual` / `external` | skąd pochodzi (patrz 3.1) |
| `enteredBy` / `verifiedBy` | ref User | kto wprowadził / zatwierdził |
| `createdAt` | Date | |

Kwoty **w groszach**, jak w reszcie systemu — bez arytmetyki zmiennoprzecinkowej.

### 4.5 `Commission` — naliczona prowizja
| Pole | Typ | Opis |
|---|---|---|
| `period` | String `RRRR-MM` | okres |
| `beneficiary` | ref SalesMember / Placowka | komu należna |
| `beneficiaryType` | enum `placowka` / `director` | poziom prowizji |
| `basisTurnover` | Number (grosze) | obrót będący podstawą |
| `rate` | Number | zastosowana stawka |
| `amount` | Number (grosze) | wyliczona kwota |
| `status` | enum `calculated` / `blocked` / `approved` / `paid` | patrz reguły |
| `blockedReason` | String | np. „niespełnione warunki aktywności" |
| `calculatedAt` / `paidAt` | Date | |

Rozdzielenie `TurnoverEntry` (fakt obrotu) od `Commission` (wynik naliczenia)
pozwala przeliczać prowizje bez naruszania danych źródłowych i trzymać audyt.

---

## 5. Logika naliczania (szkic)

Dla każdego okresu `RRRR-MM`:

1. **Placówki (poziom 3):** dla każdej placówki `Commission` = obrót netto × 5%,
   beneficjent = placówka.
2. **Dyrektor — prowizja od struktury:** suma obrotu **wszystkich** placówek w jego
   strukturze × 5%. Naliczana **tylko** gdy spełnione warunki aktywności (min. 3
   aktywnych Przedstawicieli + min. 5000 zł własnego obrotu). Inaczej `status: blocked`.
3. **Dyrektor — prowizja od Przedstawicieli:** dla każdego Przedstawiciela suma
   obrotu jego placówek × jego indywidualna stawka (0,25–0,5%).
4. **Przedstawiciel (poziom 2):** brak prowizji systemowej (wynagrodzenie poza systemem).
5. **Kontrola braku podwójnego naliczenia:** jeden obrót placówki jest podstawą dla
   prowizji placówki (5%) oraz — z osobnej „kieszeni firmy" — dla prowizji Dyrektora;
   ale nie może być policzony dwa razy w obrębie tej samej kieszeni. Wymaga jawnej
   reguły (patrz 3.1/3.2 — zależy od modelu wypłat).

---

## 6. Panel — widoki per poziom

- **Dyrektor:** cała swoja struktura (Przedstawiciele + placówki), obrót zbiorczy,
  własne prowizje, status warunków aktywności (spełnione / zablokowane i czego brakuje).
- **Przedstawiciel:** swoje placówki, ich obrót, swój wpływ na prowizję Dyrektora.
- **Placówka (jeśli dostaje dostęp):** własny obrót i naliczona prowizja 5%.
- **Administrator:** pełny podgląd, konfiguracja stawek, zatwierdzanie obrotu/wypłat.

Widoki obrotu i prowizji budujemy na agregacji w bazie (jak obecny endpoint
podsumowania transakcji), nie na liczeniu po stronie przeglądarki.

---

## 7. Relacja do dotychczasowych prac

Rola `sales` wprowadzona w bieżącym etapie (widok transakcji + zarządzanie rabatami,
bez dostępu do danych medycznych) jest **punktem wyjścia**, nie realizacją tej
struktury. Ta struktura wymaga osobnego modelu danych (sekcja 4) i jest odrębnym
etapem. Przy realizacji trzeba zdecydować, czy rola `sales` zostaje przemianowana
na hierarchię `director`/`representative`, czy struktura żyje obok w modelu `SalesMember`.

---

## 8. Proponowana kolejność

Zgodnie z ustaleniami: **najpierw domknięcie bieżącego etapu** (wdrożenie produkcyjne,
rotacja kluczy) → potem VoIP → potem ta struktura prowizyjna. Ten dokument służy do
tego, żeby na starcie etapu nie zaczynać od zera — model danych i pytania są już rozpisane.

**Warunek startu:** odpowiedź na pytanie 3.1 (źródło obrotu). Bez niej etap nie jest
gotowy do wyceny ani realizacji.
