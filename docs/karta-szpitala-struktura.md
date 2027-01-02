# Karta szpitala — zakładka „Struktura” (specyfikacja)

Stan: **wdrożona** (branch `feature/hospital-structure-tab`). Ten plik opisuje, co pokazuje zakładka, skąd są dane i jakie
reguły obowiązują — tak, żeby agent mógł ją rozwijać albo odtworzyć. Makieta: `docs/karta-szpitala-oddzialy.html`
(UCK Gdańsk, Chojnice, Kłodzko; pliki w `docs/makieta-struktura/`).

Przed zmianą przeczytaj `CLAUDE.md` (zasady pracy) i `DESIGN.md`: 6.3 (dymki, „Dymek objaśnienia”), 7.1 (tabele),
7.1a (zestaw boksów na telefonie), 7.1b (telefon: każda linia się liczy).

---

## 1. Miejsce na karcie

- Zakładki karty szpitala: **Działalność | Struktura | Finanse** (+ „Porównanie — wkrótce”). Adres: bez parametru =
  Działalność, `?widok=struktura`, `?widok=finanse`. Wewnętrzny klucz pierwszej zakładki to `przeglad`.
- Sekcja „Czym dysponuje?” **zniknęła z Działalności** — jej treść jest w Strukturze (oddziały, łóżka, poradnie,
  lokalizacje, zasoby bez łóżek, plakietki zapłaty). Nagłówek karty (KPI „Łóżka na oddziałach”) bez zmian.
- Zakładka ma 3 sekcje (karty `tabs.sec`):
  1. **„Z czego składa się szpital?”** — pasek łóżek, boksy części szpitala.
  2. **„Rzut szpitala”** · budynki i oddziały według łóżek — przełącznik koloru w nagłówku, legenda, rzut, kafle „Miejsca bez łóżek” z adresami w oknie.
  3. **„Oddziały i poradnie”** — wyszukiwarka i dwie listy, **domyślnie schowane** (`<details>`).
- Objaśnienia: ikona **„?” (`InfoTip`) tuż za tytułem sekcji**, nie akapit pod tytułem i nie prawy górny róg.

Kod: `src/components/hospitals/HospitalStructureTab.tsx` (+ `HospitalStructure.module.css`), logika
`src/lib/hospitalStructure.ts` (testy `src/lib/__tests__/hospitalStructure.test.ts`), karta `HospitalCard.tsx`.

## 2. Dane i budowanie

| Plik | Skrypt | Treść |
|---|---|---|
| `build-data/hospitals/structure.json.gz` | `scripts/build_hospital_structure.py` | na szpital z kartą: adresy (budynki), miejsca z łóżkami, poradnie, lokalizacje bez łóżek; słowniki nazw kodów, dziedzin, placówek; `nfzCodes` |
| `scripts/rpwdl_nfz_kody.csv` | (ręcznie) | kody rejestru, które NFZ zapisuje inaczej (sekcja 6) |
| `build-data/hospitals/contracts.json.gz` | `build_nfz_contracts.py` | plany umów NFZ (sposób zapłaty) |
| `build-data/hospitals/payment.json.gz` | `build_hospital_payment.py` | hospitalizacje oddziałów w ryczałcie i za pobyty |

- Źródło: `data/rpwdl_profiles.json.gz` ← `build_rpwdl_profiles.py` (`registry_facilities[].cells[]`): `category`, `viii` (kod),
  `name`, `specialty`, `capacity` (łóżka, łóżka OIT), `services[].field` (dziedziny), `unit_name` / `zoz_name` (placówka),
  adres lokalizacji. Budynek = adres po scaleniu zapisów (`_physical_locations` w `build_rpwdl_summary_profiles.py`).
- Nazwy kodów (oddziały i poradnie): najczęstsza „Specjalność komórki” z `data/rpwdl/komorki.csv`.
- Poradnie = komórki `outpatient_1xxx`; gabinety POZ, pracownie diagnostyczne i ratownictwo (`other`) nie są na liście.
- Build karty: `buildHospitalStructure` (`hospitalPage.ts` → `data.structure`) zawęża słowniki do wartości szpitala
  i liczy sposób zapłaty dla każdego kodu w każdym roku karty. Umowy są czytane dla każdego szpitala (nie tylko sieci PSZ).
- `verify-static.mjs`: łóżka miejsc = `registry.total_beds` profilu, liczba poradni = `outpatient.cell_count`.
  Kontrola makiety: UCK 1210 łóżek / 84 poradnie, Chojnice 331 / 31, Kłodzko 587 / 30.

## 3. Części szpitala i grupy (kolory)

`groupOf(code, category)` — kolejność warunków ma znaczenie:

| Grupa | Warunek | Część | Kolor | Etykieta w legendzie |
|---|---|---|---|---|
| support | `emergency_department`, `operating_block`, `admission_room` albo kod 49xx | Leczenie szpitalne | kreskowanie (`backgroundMuted` / `borderStrong`) | SOR, izba, blok |
| care | `long_term_care`, `hospice_palliative`, `palliative`, kody 4180, 5170, 2184 | Opieka długoterminowa i paliatywna | `border` (#D9E6E3) | ZOL, hospicjum |
| internal | 4340–4349 (choroby zakaźne; kod z setki rehabilitacji) | Leczenie szpitalne | `dataStrong` | Zachowawcze |
| rehab | `rehabilitation`, `spa_*`, pozostałe kody 43xx, 6500 | Rehabilitacja | `STRUCTURE_COLORS.rehab` (#A9BCB7) | Rehabilitacja |
| psych | `psychiatry_addiction`, kody 47xx | Psychiatria | `dataFaint` | Psychiatria |
| icu | 4260–4269, 4106, 4107 | Leczenie szpitalne | `STRUCTURE_COLORS.icu` (#C4D3EC) | Intensywna terapia |
| onco | 4240–4249, 4070 | Leczenie szpitalne | `STRUCTURE_COLORS.onco` (#6F8FC9) | Onkologia, hematologia |
| mother | 4400–4469 | Leczenie szpitalne | `data` | Matka i dziecko |
| surgery | 4500–4699 | Leczenie szpitalne | `dataSoft` | Zabiegowe |
| internal | pozostałe | Leczenie szpitalne | `dataStrong` | Zachowawcze |

- Kolory: `CHART_COLORS` + `STRUCTURE_COLORS` (`chartPalette.ts`). `STRUCTURE_COLORS` czeka na zgodę na wpis do DESIGN.md 2.2.
- Oddział dla dzieci (tryb „Dzieci / dorośli”): kod 4000–4899 kończący się na 1 albo 4400–4429.

## 4. „Z czego składa się szpital?”

- **Pasek** (14 px): długość = łóżka; odcinek na grupę, odstęp 3 px między częściami. Dymek odcinka: grupa, część,
  „N łóżek · X% wszystkich łóżek”, „Cała część: …”, gdy część ma kilka grup.
- **Boksy**: tylko części z łóżkami (najwyżej 4); poradnie i POZ są w kaflach w części „Budynki i oddziały”. Boks części: łóżka · udział; „N oddziałów” (leczenie
  szpitalne zawsze, inne części, gdy mają więcej niż 2 nazwy — inaczej nazwy, np. „Medycyny paliatywnej, ZOL”);
  „w tym SOR 16, Blok operacyjny 15 (nie oddziały)”; adresy, gdy łóżka są w kilku budynkach.
- Telefon: boksy jako zwarta lista (DESIGN.md 7.1a).

## 5. „Rzut szpitala”

- **Ramka** = budynek (adres). **Prostokąt** = miejsce z łóżkami (oddział, SOR, izba, ZOL…). Oddział z pododdziałem
  ma kilka prostokątów.
- **Skala**: pole łóżka `520 px² × min(1, szerokość / 1000)` — wspólna dla budynków i szpitali.
- **Wiersze budynków** (`layoutBuildings`): od największego; budynek dołącza do wiersza, dopóki wiersz nie ma 110 px;
  każdy wiersz na całą szerokość, budynki w wierszu tej samej wysokości; resztka niższa niż 64 px — węższa.
  Telefon: ten sam układ wierszy (budynek sam w wierszu byłby cienkim paskiem), nazwy krótkie.
  Ramka budynku ma co najmniej 140 px (`PLAN.minBuilding`, miejsce na nagłówek); rzut małego budynku zostaje w skali łóżek,
  węższy niż ramka. Wiersz ma najwyżej tyle budynków, ile ramek 140 px się mieści.
- **Kolejność** (`planOrder`, `leadingPart`): od budynku albo kompleksu z największą liczbą łóżek leczenia szpitalnego (bez SOR,
  izby i bloku), potem według wszystkich łóżek. Gdy łóżek psychiatrii albo rehabilitacji jest ponad 2 razy więcej niż leczenia
  szpitalnego (psychiatryk, uzdrowisko), decyduje ta część.
- **Liczby miejsc bez łóżek**: POZ, nocna pomoc i gabinet szkolny bez liczby (`PER_ADDRESS_KINDS`): lekarz, pielęgniarka, położna i gabinet
  zabiegowy to osobne wpisy rejestru, nie liczba gabinetów. Lista „Inne miejsca” liczy je na adres.
- **„Miejsca bez łóżek”** (`HospitalPlaces`, `src/lib/hospitalPlaces.ts`): kafel na kategorię
  (AOS, rehabilitacja, POZ, gabinety szkolne, ratownictwo, inne; bez nocnej pomocy, dializ, sali porodowej i leczenia jednego dnia) na dole części „Budynki i oddziały”; kafle
  wypełniają całą szerokość od trzech kategorii, telefon — lista wierszy. Kliknięcie otwiera okno `Dialog` z tabelą adresów.
  Jeden albo dwa kafle nie rozciągają się: mają szerokość jak w rzędzie trzech (średni ekran — połowa).
  Kategoria w całości w budynkach z oddziałami: kafel ma tekst „w budynku szpitala” (szpital z jednym takim budynkiem), ulicę budynku
  albo „w 2 budynkach szpitala” (`bedBuildingsLabel`). W oknie budynki z oddziałami są nad pozostałymi adresami.
  Linia pod adresem budynku wymienia tylko miejsca bez kafla (`hasTile`: nocna pomoc, dializy, sala porodowa, leczenie jednego dnia, szkoła rodzenia).
  Kafel POZ liczy adresy z gabinetem lekarza (kody 0010–0015); adresy bez lekarza są w dopisku i w tabeli. Budynek bez łóżek nie ma ramki na rzucie; kompleks z jednym budynkiem z łóżkami to zwykły budynek.
- **Adres bez ulicy** (puste pole w RPWDL, np. „27-29”, Świdnica): `_address_aliases` łączy go z adresem o tym samym numerze w tym mieście,
  gdy jest dokładnie jeden taki. Kilka pasujących (Puławy, nr 1) albo żaden (wieś bez ulic): adres zostaje osobno. Pilnuje tego `verify-static.mjs`.
- **Skrzydła i oddziały**: `squarifyRatio` — skrzydła proporcja 1,6, oddziały 2,6 (szerokie i niskie jak podpis).
- **Podpis** (`roomLabel`, pomiar canvas 11 px): dwie linie, jedna linia albo brak — nazw nie skracamy; brak podpisu = dymek.
- **Nagłówek budynku**: nazwa placówki (`placeName`) · łóżka, adres. Nazwa = `unit_name` albo `zoz_name` z rejestru;
  bez „ w <miasto>”, gdy miasto jest w adresie; wspólny człon przed „ – ” raz. Telefon: nazwa krótka (`shortPlaceName`:
  bez nazwy szpitala z tytułu karty, skróty ZOL/ZPO/SOR, pełna nazwa w `title`), druga linia „98 łóżek · ulica” (miasto w `title`).
- **Przełącznik** „Rodzaj oddziału | Dzieci / dorośli” w nagłówku sekcji (telefon: „Rodzaj | Dzieci”).
- **Legenda**: „Leczenie szpitalne:” + krótkie etykiety obecnych grup, pozostałe części po jednej pozycji.
- **Dymek oddziału**: nazwa z rejestru, nazwa urzędowa kodu (gdy inna), łóżka (OIT), placówka i adres, część · grupa.

## 6. Sposób zapłaty NFZ

Plakietka mówi, **za co NFZ płaci**. Rok = rok karty (przełącznik lat w pasku zakładek).

| Plakietka | Kiedy | Klasa (`HospitalCard.module.css`) |
|---|---|---|
| **ryczałt sieci** | oddział: 0% hospitalizacji za pobyty; inne: zakres w umowie sieci bez kwoty | `payLump` |
| **ryczałt + za pobyty** | oddział: część hospitalizacji w ryczałcie (pod plakietką oba udziały) | `payMixed` |
| **za każdy pobyt** | oddział: 100% hospitalizacji w zakresach z kwotą | `payOut` |
| **ryczałt + osobna kwota** | kod ma zakresy w ryczałcie i z kwotą (np. OIT: dzieci osobno) | `payMixed` |
| **stawka dobowa** | pozycja z kwotą na 365 jednostek albo „dobowy” w nazwie (SOR, izba) | `payOther` |
| **osobna kwota** | zakres z kwotą w umowie sieci albo w osobnej umowie (psychiatria, ZOL, hospicjum, rehabilitacja, uzdrowisko) | `payOther` |
| **program pilotażowy CZP** | umowa typu 18 z „CZP” w nazwie | `payOther` |
| **za porady, do limitu** | poradnia z pozycją z kwotą | `payOther` |
| **w umowie, bez kwoty** | pozycja bez kwoty poza ryczałtem — niepotwierdzone | `payNone` |
| **brak w umowach NFZ** | brak pozycji z kodem — niepotwierdzone | `payNone` |

- Oddział z hospitalizacjami JGP: `wardPaymentStatus` (udziały hospitalizacji); bez nich — `contractPay` (pozycje umów).
- Blok operacyjny bez plakietki. Dymek (szeroki ekran) / arkusz (telefon, dotknięcie plakietki): rodzaj umowy i kwota.
- Legenda nad listą: tylko plakietki obecne w szpitalu + „?”.
- **Dopasowanie do umowy po kodzie**: człon SSSS kodu produktu `TT.SSSS.PPP.WW` = kod rejestru albo kod z
  `scripts/rpwdl_nfz_kody.csv` (NFZ łączy rodzaje miejsc w jeden zakres i ma własne kody: 5170→5160, 2184→4180,
  4902→3300, 4310→4300 wariant 309). Umowa nie wskazuje komórki rejestru (API „Umowy” nie ma takiego pola).
  Pododdział bez własnego zakresu: zakres o tych samych 3 cyfrach.
- Poradnie: od 2021 r. zakresy AOS mają osobne kwoty (wcześniej większość w ryczałcie sieci). Pozycje bez kwoty
  (np. diagnostyka onkologiczna) — szara plakietka, bez twierdzenia „bez limitu”.

## 7. „Oddziały i poradnie”

- **Wyszukiwarka** (pole do 520 px): bez wielkości liter i polskich znaków; słowa ≥ 7 znaków skracane do rdzenia
  (`searchWords`); wszystkie słowa w jednym tekście — nazwie albo jednej dziedzinie (`matchesSearch`); trafienia
  podświetlone (`highlightParts`). Zapytanie otwiera obie listy; wynik w `aria-live`.
- **Lista oddziałów**: wiersz na kod (SOR, izba, blok — na rodzaj, z „nie oddział”, na końcu części); wiersze części
  z sumą łóżek; kolumny Oddział | Dziedziny medycyny | Łóżka | Udział. Nazwa = **nazwa urzędowa kodu** (bez nazw
  własnych z rejestru). Pod nazwą adres(y), gdy budynków jest kilka.
- **Lista poradni**: wiersz na kod, nazwa urzędowa kodu, kolumna Liczba, adresy przy kilku adresach, alfabetycznie.
- **Dziedziny**: suma `services[].field`; najwyżej 6, trafienia na początku, reszta „i N innych” (pełna lista w `title`).
- Tabele `sticky-head`; w wierszu części pusta komórka dziedzin (nie `colspan`). Telefon: dziedziny pod nazwą.

## 8. Telefon (< 640 px)

DESIGN.md 7.1a i 7.1b: boksy jako zwarta lista; tytuł i „?” w jednej linii (podtytuł znika); budynki w wierszach jak na
komputerze, nagłówek w 2 liniach, nazwa krótka; lokalizacje z samym miastem; dziedziny pod nazwą; liczby w tabelach bez łamania.
**Dymki**: arkusz od dołu (`BottomSheet`) z tytułem i „Zamknij” — objaśnienia, oddziały, odcinki paska, plakietki.
Arkusz otwiera `click`, nie `pointerdown` (tło arkusza otwartego przy dotknięciu przejęłoby `click` i zamknęło go).

## 9. Teksty objaśnień „?”

- Akapit zaczyna się od pogrubionego hasła (`HelpLines` z `[hasło, tekst]`) — tego, co czytelnik widzi; potem 1–2 zdania.
- Słowa czytelnika: oddział, poradnia, budynek, prostokąt. Nie: „komórka”, „pokój”, „piętro”, „pozycja”, „kod resortowy”.
- Kolejność: jak czytać → wyjątki → źródło. Najwyżej 4–6 akapitów.

## 10. Otwarte decyzje

1. KPI „Łóżka na oddziałach” w nagłówku karty liczy oddziały modelu porównania (`core`: UCK 1044), boks „Leczenie
   szpitalne” — wszystkie miejsca z łóżkami tej części (UCK 1075). Czy KPI ma przejść na pełną listę?
2. `STRUCTURE_COLORS` (onko, OIT, rehabilitacja) — wpis do palety DESIGN.md 2.2.
3. Wzorzec „wyszukiwarka nad rozwijanymi listami” — wpis do DESIGN.md, jeśli ma być wspólny.
4. Na później: kliknięcie oddziału na rzucie otwiera listę i przewija do wiersza; tryb koloru „sposób zapłaty” na rzucie.
