# Integracja telefoniczna SuperVoIP — specyfikacja

> Dokument opisuje przyszły etap. **Nie zawiera kodu.** Realizacja po domknięciu
> bieżących prac (wdrożenie produkcyjne + rotacja kluczy).
>
> Cel z pierwotnego zlecenia klienta: *„integracja z telefonią SuperVoIP oraz
> zabezpieczenie prywatnych numerów telefonów lekarzy"*.

---

## 1. Wybrany model — ZATWIERDZONY: wariant B (click-to-call / bridge)

Decyzja klienta (potwierdzona): **platforma zestawia połączenie przez API.**

- Każdy lekarz ma swój prywatny numer telefonu — **dzwoni ze swojego zwykłego
  telefonu, nic nie instaluje.**
- Lekarz klika „Zadzwoń do pacjenta" przy wizycie w panelu.
- Platforma przez API SuperVoIP dzwoni do lekarza i do pacjenta, i łączy obie strony.
- Obie strony widzą **numer placówki (221228260)**, nie swój wzajemny numer.

**Efekt:** pacjent nie widzi numeru lekarza, a lekarz nie widzi numeru pacjenta —
prywatny numer lekarza nigdy nie opuszcza systemu.

Wariant A (lekarze dzwonią przez softphone SuperVoIP) — odrzucony: wymagałby
instalacji aplikacji i zmiany nawyków lekarzy. Klient wybrał B, mimo że to większy
nakład (integracja z API zamiast samej konfiguracji).

---

## 2. API SuperVoIP — potwierdzone

- **REST API:** `https://restapi.supervoip.pl/` (dokumentacja OpenAPI/Swagger pod tym adresem)
- **Uwierzytelnianie:** nagłówek `Authorization: Bearer <token>`; klucz generowany
  w panelu (Ustawienia → REST API).
- **SOAP API:** `https://panel.supervoip.pl/api/SoapApi/documentation_pdf` —
  **niedostępne dla kont zarejestrowanych po 01.01.2026.** Dlatego celujemy w REST.

### Kluczowy endpoint dla wariantu B

**`POST /api/asterisk/do_call_remote`** — zestawienie połączenia między dwoma numerami.

| Parametr | Rola w naszym scenariuszu |
|---|---|
| `sip` / `sip2` | konta SIP inicjujące (do potwierdzenia — patrz pkt 5.1) |
| `first_call` / `second_call` | numery do połączenia: lekarz i pacjent |
| `presentationNumber` / `presentationNumber2` | **prezentacja = 221228260 na obu nogach** (maskowanie) |
| `duration` | maksymalny czas połączenia |
| `waitingTime` | czas oczekiwania na odebranie |

- **Limit:** 1 żądanie / 1 s (trzeba uwzględnić przy wielu równoległych połączeniach).

Endpointy pomocnicze:
- `POST /api/asterisk/do_call` — SIP ↔ numer zewnętrzny (prostszy wariant)
- `POST /api/asterisk/do_hangup_by_call_id` — rozłączenie (parametr `callId`)
- `POST/PUT /api/sips` — konfiguracja prezentacji numeru na koncie SIP

---

## 3. Co budujemy po naszej stronie

1. **Numer lekarza — zaszyfrowany.** Pole telefonu lekarza szyfrowane tak jak dane
   pacjentów (AES-256-GCM). Obecnie numery lekarzy leżą jawnie — to też do naprawy.
2. **Przycisk „Zadzwoń do pacjenta"** w widoku wizyty w panelu lekarza.
3. **Endpoint pośredniczący** w backendzie: odczytuje numer lekarza i pacjenta
   (odszyfrowanie), woła `do_call_remote` z prezentacją 221228260, zwraca `callId`.
4. **Rejestr połączeń** — kto, kiedy, do kogo, `callId`, status. To realizuje
   wprost punkt klienta: „weryfikacja, czy zabezpieczenie numerów działa".
5. **Klucz API** w zmiennej środowiskowej (`SUPERVOIP_API_TOKEN`), nigdy w kodzie.
6. **Numer prezentacji** w konfiguracji (`SUPERVOIP_PRESENTATION_NUMBER=221228260`).

---

## 4. Model danych (szkic)

### Rozszerzenie modelu lekarza
- `phoneEncrypted` — prywatny numer, szyfrowany.

### Nowy model `CallLog`
| Pole | Opis |
|---|---|
| `submission` | wizyta, której dotyczy |
| `doctor` / `patient` | strony (referencje / zaszyfrowane) |
| `callId` | identyfikator z SuperVoIP |
| `presentationNumber` | numer prezentowany (kontrola maskowania) |
| `status` | zainicjowane / połączone / nieodebrane / błąd |
| `initiatedBy` | kto zlecił połączenie |
| `createdAt` | |

Rejestr NIE przechowuje treści rozmowy — tylko metadane połączenia.

---

## 5. Do potwierdzenia przed realizacją

### 5.1 Semantyka `do_call_remote` — ROZSTRZYGNIĘTE
Pełna dokumentacja potwierdza: endpoint **łączy dwa numery zewnętrzne**
(`first_call` = lekarz, `second_call` = pacjent — zwykłe komórki), routowane przez
konta SIP (`sip`, `sip2` jako IRI `/api/sips/<id>`), z osobną prezentacją na każdej
nodze (`presentationNumber`, `presentationNumber2` = numer placówki). Żadna strona
nie potrzebuje softphona. Kod dostosowany do tego kontraktu; payload zweryfikowany
testem. Wymaga w konfiguracji: `SUPERVOIP_API_TOKEN`, `SUPERVOIP_PRESENTATION_NUMBER`
(221228260), `SUPERVOIP_SIP` (id konta SIP, np. 1290856).

### 5.2 Dostępność REST API dla konta
Potwierdzić, że konto (Dawid Frey) ma **aktywne REST API** i wygenerowany klucz.

### 5.3 Koszty i limity
- Limit 1 poł./s — wystarczający przy obecnej skali, ale warto znać.
- Koszt minuty połączenia — wpływa na to, czy limitować długość (`duration`).

### 5.4 Numery lekarzy
Skąd system bierze numery lekarzy (wprowadzane w panelu przez administratora?
przy zakładaniu konta lekarza?) i kto je aktualizuje.

---

## 6. Kolejność

Zgodnie z ustaleniami: **najpierw bieżące prace** (wdrożenie, rotacja kluczy) →
potem VoIP. Największa niewiadoma — czy API w ogóle to potrafi — została zdjęta:
endpoint `do_call_remote` z prezentacją numeru realizuje wariant B wprost. Start
etapu wymaga jedynie potwierdzenia punktów z sekcji 5 oraz klucza API.
