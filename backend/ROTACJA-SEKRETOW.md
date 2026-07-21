# Rotacja ujawnionych kluczy dostępowych

Dotyczy ustalenia krytycznego z audytu: plik `.env` znajduje się w historii
repozytorium `Qrinee/recepty-backend` w **7 commitach**, a repozytorium jest publiczne.

---

## Co dokładnie wyciekło

| Klucz | Ryzyko | Gdzie zrotować |
|---|---|---|
| `STRIPE_SECRET_KEY` (`sk_live_…`) | Operacje na koncie płatniczym: odczyt transakcji, zwroty, wypłaty | Stripe → Developers → API keys → **Roll** |
| `STRIPE_WEBHOOK_SECRET` | Podszycie się pod operatora płatności | Stripe → Developers → Webhooks → Reveal / regenerate |
| `PROASSIST_API_KEY` + `PROASSIST_USERNAME` | Dostęp do systemu dokumentacji medycznej | Wniosek do ProAssist o nowy klucz |
| `EMAIL_PASS` (hasło aplikacji Gmail) | Dostęp do skrzynki placówki | Konto Google → Bezpieczeństwo → Hasła do aplikacji → usuń i utwórz nowe |
| `JWT_SECRET` | **Wystawienie tokenu dowolnego użytkownika, w tym administratora** | `openssl rand -hex 32` |

`ENCRYPTION_KEY` nie występuje w żadnej wersji `.env`, co oznacza, że dane
pacjentów szyfrowane były kluczem domyślnym z kodu.

---

## Kolejność

Rotacja jest ważniejsza od czyszczenia historii. **Po wymianie kluczy ujawnione
wartości są bezużyteczne** — czyszczenie historii to już tylko higiena.

### Krok 1 — repozytoria na prywatne

GitHub → Settings → General → Danger Zone → Change repository visibility.
Dla obu: `Qrinee/recepty-backend` i `Qrinee/erecepty`.

### Krok 2 — wymiana kluczy u dostawców

Kolejność wg tabeli powyżej. Po zrotowaniu klucza Stripe **przejrzeć historię
płatności** pod kątem operacji, których nie zlecała placówka.

### Krok 3 — nowe sekrety aplikacji

```bash
openssl rand -hex 32     # JWT_SECRET
openssl rand -hex 32     # JWT_REFRESH_SECRET
openssl rand -hex 32     # ENCRYPTION_KEY
openssl rand -hex 32     # PAYMENT_LINK_SECRET
```

Wpisać w Dokploy zgodnie z `.env.example`.

> **Uwaga:** aplikacja odmówi startu, jeśli którykolwiek z sekretów będzie miał
> wartość znaną z repozytorium. To zabezpieczenie celowe — patrz `config/secrets.js`.

### Krok 4 — dane pacjentów

Zmiana `ENCRYPTION_KEY` bez migracji **unieczytelni dane istniejących pacjentów**.

```bash
# kopia zapasowa PRZED czymkolwiek
mongodump --uri="$MONGODB_URI" --out=backup-$(date +%F-%H%M)

# podgląd
ENCRYPTION_KEY=<nowy> ENCRYPTION_KEY_PREVIOUS=12345678901234567890123456789012 \
  node migrate-reencrypt.js --dry-run

# wykonanie
ENCRYPTION_KEY=<nowy> ENCRYPTION_KEY_PREVIOUS=12345678901234567890123456789012 \
  node migrate-reencrypt.js
```

Po weryfikacji poprawności odczytu usunąć `ENCRYPTION_KEY_PREVIOUS` ze środowiska.

---

## Krok 5 — czyszczenie historii repozytorium

Wykonać **po** rotacji. Operacja przepisuje wszystkie identyfikatory commitów.

### Przygotowanie

```bash
pip install git-filter-repo
```

### Wykonanie

```bash
# świeży klon — filter-repo odmawia pracy na repozytorium z lokalnymi zmianami
git clone https://github.com/Qrinee/recepty-backend.git czyszczenie
cd czyszczenie

# usunięcie pliku z całej historii
git filter-repo --path .env --invert-paths --force

# ponowne podpięcie zdalnego (filter-repo je usuwa celowo)
git remote add origin https://github.com/Qrinee/recepty-backend.git

# nadpisanie historii
git push --force --all
git push --force --tags
```

### Konsekwencje — do uzgodnienia z zespołem

- **Wszystkie identyfikatory commitów ulegną zmianie.** Każdy, kto ma lokalny klon,
  musi go usunąć i sklonować ponownie. Zwykły `git pull` doprowadzi do konfliktu.
- Otwarte Pull Requesty przestaną się odnosić do istniejących commitów.
- Odnośniki do commitów w zgłoszeniach i dokumentacji przestaną działać.
- **GitHub może przechowywać kopie starych obiektów.** Po wymuszonym nadpisaniu
  należy poprosić wsparcie GitHuba o usunięcie osieroconych obiektów
  (Settings → można też skorzystać z formularza kontaktowego, powołując się na
  usunięcie ujawnionych danych uwierzytelniających).
- Kopie mogły trafić do serwisów lustrzanych i zbiorów danych. **Rotacja jest
  jedynym pewnym zabezpieczeniem** — czyszczenie historii jej nie zastępuje.

---

## Weryfikacja końcowa

```bash
# w wyczyszczonym repozytorium — powinno nie zwrócić nic
git log --all --oneline -- .env
git log --all -p | grep -c "sk_live_"
```

Dodatkowo warto sprawdzić, czy Stripe nie odnotował użycia starego klucza po
momencie rotacji (Dashboard → Developers → Logs).
