# Lekarze i Terapeuci — zakres wykonanych prac

Repozytorium zawiera **wyłącznie pliki zmienione i dodane** w tej iteracji,
w oryginalnej strukturze katalogów. Nie jest to kompletny projekt — pozostała
część kodu znajduje się w repozytoriach źródłowych.

## Zakres

### Panel administracyjny — nowe moduły

| Plik | Rola |
|---|---|
| `frontend/components/admin/AdminDashboard.tsx` | pulpit: 8 wskaźników operacyjnych i wykresy 30-dniowe |
| `frontend/components/admin/AdminCompanies.tsx` | firmy i placówki: liczniki, kody rabatowe, notatki |
| `frontend/components/admin/AdminActivity.tsx` | historia aktywności |
| `backend/controllers/companyController.js` | lista firm z licznikami, karta firmy, notatki, historia |
| `backend/controllers/dashboardController.js` | wskaźniki operacyjne i szeregi dzienne |
| `backend/models/AuditLog.js`, `backend/services/auditService.js` | rejestr działań użytkowników |
| `backend/routes/{companies,activity,dashboard}.js` | punkty końcowe |

### Poprawki bezpieczeństwa

Naprawiono 12 ustaleń audytu, w tym jedyne krytyczne.

| Nr | Ustalenie | Pliki |
|---|---|---|
| 1.1 | Obraz produkcyjny zakładał konto administratora ze znanym hasłem | `backend/Dockerfile`, `backend/start-demo.js`, `demo-deploy/docker-compose.yml` |
| 1.2 | Blokada uruchomienia na bazie produkcyjnej była omijana | `backend/seed-demo.js` |
| 1.3 | Brak wykluczeń przy budowaniu obrazu | `backend/.dockerignore`, `frontend/.dockerignore` |
| 2.1 | Handlowiec widział nazwisko pacjenta wraz z rodzajem usługi | `backend/controllers/patientController.js` |
| 2.2 | Status płatności dostępny bez uwierzytelnienia | `backend/controllers/paymentController.js`, `frontend/app/payment/success/page.tsx` |
| 2.3 | Sesję płatności można było utworzyć dla cudzego zamówienia | `backend/controllers/patientController.js`, `frontend/app/payment/cancel/page.tsx` |
| 2.4 | Brak wymagań co do siły hasła | `backend/utils/passwordPolicy.js`, `backend/controllers/authController.js` |
| 2.5 | Treść wyjątków odsyłana do klienta | `backend/controllers/{auth,payment,doctor}Controller.js` |
| 4.3 | System rejestrował zgodę RODO, której nie pobrano | `frontend/components/forms/*.tsx`, `backend/controllers/patientController.js` |
| 4.4 | Rozbieżne cenniki (częściowo) | `frontend/app/consultation/page.tsx`, `frontend/app/add-medicine/[id]/payment/page.tsx` |

Dodatkowo: rola handlowca możliwa do nadania przez panel oraz rozszerzenie
historii aktywności na kody rabatowe, lekarzy, statusy zgłoszeń i uprawnienia
(`backend/controllers/authController.js`, `backend/routes/discount.js`,
`backend/controllers/doctorController.js`).

## Dokumentacja

- `audyt/` — audyt bezpieczeństwa i stron: 36 ustaleń, 12 naprawionych,
  24 otwarte wraz z opisem i zaleceniami
- `raport/` — raport z postępu prac

## Stan weryfikacji

- 73 istniejące testy integracyjne przechodzą — brak regresji
- 88 sprawdzeń napisanych na potrzeby weryfikacji napraw, wszystkie przechodzą
- kontrola typów warstwy prezentacji bez błędów

## Uwaga wdrożeniowa

Naprawy 2.2, 2.3 i 4.3 obejmują zarówno warstwę serwerową, jak i prezentacji.
**Wdrożenie musi objąć oba projekty jednocześnie** — sam backend spowodowałby,
że strony płatności przestaną wyświetlać status zamówienia, a formularze
nie przejdą walidacji zgód.
