// Firmowy adres e-mail pracownika (login) generujemy wg staleg wzoru:
//   pierwsza litera imienia + "." + nazwisko + "@lekarzeiterapeuci.pl"
// np. Adrian Mazurczyk -> a.mazurczyk@lekarzeiterapeuci.pl
//                Mateusz Lagocki -> m.lagocki@lekarzeiterapeuci.pl
//
// Polskie znaki sprowadzamy do ASCII (l zamiast l z kreska itd.), a wszystko
// spoza [a-z0-9] usuwamy - adres musi byc bezpieczny jako login i w naglowkach.

export const STAFF_EMAIL_DOMAIN = "lekarzeiterapeuci.pl";

function doAscii(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/ż/g, "z")
    .replace(/ź/g, "z")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Zwraca firmowy e-mail w formacie x.nazwisko@lekarzeiterapeuci.pl.
 * Pusty string, gdy brakuje imienia lub nazwiska.
 */
export function generateStaffEmail(firstName: string, lastName: string): string {
  const f = doAscii(firstName);
  const l = doAscii(lastName);
  if (!f || !l) return "";
  return `${f[0]}.${l}@${STAFF_EMAIL_DOMAIN}`;
}
