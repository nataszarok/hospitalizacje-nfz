# Mapa oddziałów — zasady do wdrożenia (`/szpitale/mapa`)

Źródło prawdy dla wersji na stronie. Makieta: `docs/mapa-oddzialow.html` (+ `mapa-oddzialow-makieta.js`,
`mapa-oddzialow-dane/`). Skrypty prototypu: `docs/mapa-oddzialow-skrypty/` (w aplikacji przenieść do `scripts/`).
Każda zmiana zasady: najpierw tutaj, potem w makiecie i w kodzie.

## 1. Pytanie strony

Gdzie jest dany oddział (albo kto rozlicza dane świadczenia), jak daleko mają mieszkańcy i co się stanie,
gdy oddział albo szpital zniknie.

## 2. Placówki

| Reguła | Wartość |
|---|---|
| Placówka | podmiot NFZ (OW × NIP) |
| Położenie | **adres oddziału z RPWDL** (komórka z kodem VIII pytania, czynna, z łóżkami), nie miasto siedziby |
| Podmiot z kilkoma adresami (np. sieć AHP, USK z dwoma budynkami) | każdy adres osobno; wolumen podmiotu w OW dzielony według łóżek oddziału pod adresem |
| Kilka podmiotów pod jednym adresem (np. Sanok, Tychy, Zgierz, Wieluń: ośrodek kardiologii inwazyjnej w budynku szpitala publicznego; kardiologia 6 adresów, OZW 16) | jedna kropka na podmiot w tym samym punkcie; dymek mówi „pod tym adresem jest też …”. Zamknięcie jednego: dojazd się nie zmienia, jego wolumen przejmuje podmiot pod tym samym adresem (raport: „ten sam adres”) |
| Brak komórki oddziału w RPWDL | adres szpitala podmiotu z największą liczbą łóżek w tym OW (dymek: „adres szpitala”) |
| Brak podmiotu w RPWDL | punkt miasta siedziby (dymek: „punkt miasta”) |
| Geokodowanie | GUGiK (punkty adresowe PRG), zapas Nominatim; punkt musi leżeć w powiecie z TERYT komórki |
| Wolumen | hospitalizacje NFZ w roku, wartość `<5` = 1 (metoda konserwatywna, jak na stronie; zaniża duże grupy o rozdrobnionych danych, np. H14: 35,8 tys. wobec 46,4 tys. pacjentów w zestawieniu świadczeń) |
| Próg placówki | brak: każda placówka z co najmniej 1 hospitalizacją (od 3.12.2026; wcześniej ≥ 12 przy grupach świadczeń i „poza”) |

### 2.1 Porody

- Porody = grupy JGP **N01, N02, N03, N09, N11, N13** (na dowolnym oddziale). N20–N25 to noworodki, N06–N08, N12 to patologia ciąży bez porodu.
- **Program KOC** (koordynowana opieka nad kobietą w ciąży, zakres umowy `11.1450.000.02` / `11.1450.100.02`): NFZ płaci za ciążę,
  poród i noworodka jako świadczenie kontraktowane odrębnie — **porody i noworodki z KOC nie występują w danych o hospitalizacjach**.
  Przykład: Zamość (plan KOC II/III 2025: ok. 19 mln zł, w danych 0 porodów w latach 2023–2025).
- Reguła: podmiot z planem KOC w umowie na rok danych (API NFZ „Umowy”) i z oddziałem położniczym w RPWDL (4450, 4456, 4458),
  bez grup N → porodówka z liczbą porodów = łóżka położnicze × mediana porodów na łóżko w szpitalach z grupami N. Kropka z przerywaną obwódką,
  dymek „szacunek (KOC)”. 2025: 29 szpitali, ok. 23 tys. porodów.
- Szpital z oddziałem noworodkowym bez porodów (np. szpital dziecięcy) **nie jest porodówką**.

## 3. Ludność

| Reguła | Wartość |
|---|---|
| Siatka | EPSG:3035, zgodna ze spisem 2021 (kwadrat 1 km = 4 komórki 500 m) |
| Rozmiar komórki | 500 m w gminach miejskich ≥ 50 tys. i gminach z nimi sąsiadujących; 1 km poza nimi (na stronie według województw: można 500 m wszędzie) |
| Ludność komórki | spis 2021 (Eurostat GEOSTAT 1 km) dzielony na komórki według budynków OSM (powierzchnia × kondygnacje; mieszkania × 55 m²), potem gmina skalowana do GUS BDL bieżącego roku |
| Punkt startu komórki | środek budynków komórki (nie środek kwadratu) |
| Grupy | płeć × 4 grupy wieku (0–17, 18–44, 45–64, 65+), jak w plikach NFZ |
| Oczekiwani pacjenci (symulacja, „dokąd pojadą”) | ludność gminy w grupach × krajowy wskaźnik hospitalizacji pytania w grupach |

## 4. Dojazd

Dokładna metoda (prędkości, OSRM, szczyt, natężenie ruchu GPR, funkcja BPR, model „dokąd pojadą”): **`mapa-oddzialow-metoda.md`**.


- OSRM (OpenStreetMap), profil samochodowy. Dwa grafy: **bez korków** i **szczyt** (szacunek, niżej).
- Dla komórki i pytania: 3 najbliższe adresy (czas bez korków, czas w szczycie, km). Przeglądarka bierze pierwszy otwarty;
  gdy wszystkie zamknięte: linia prosta × 1,3 przy 60 km/h do najbliższego otwartego.
- Minuty i km 0–255 (255 = 255 i więcej).

**Szczyt (wersja 2, dane bezpłatne).** Prędkość bez korków: ograniczenie z OSM × 0,8 (profil OSRM `car.lua`); bez ograniczenia —
prędkość klasy drogi (autostrada 90, `primary` 65, `secondary` 55, `tertiary` 40, osiedlowa 25 km/h). Szczyt = ta prędkość × współczynnik ze stref:

1. **Miasta** (`pk_city` = R, mnożnik czasu w szczycie): główna ulica / R, osiedlowa / (1 + (R − 1) / 2).
   - 10 miast z TomTom Traffic Index 2025 (dane 2024, informacja prasowa TomTom): poziom zatłoczenia 24/7 × 1,41 (Warszawa 2025:
     szczyt poranny 72,3% przy średniej 51,3%). Łódź 48% → R 1,68; Kraków 41% → 1,58; Poznań 40%; Wrocław 39%; Lublin, Bydgoszcz,
     Szczecin 38%; Trójmiasto 35%; Warszawa 34% → 1,48; Białystok 31% → 1,44.
   - Inne miasta: R według ludności, 1,10 przy 5 tys. → 1,45 przy 200 tys. (logarytmicznie; założenie). Granice: gminy miejskie z PRG;
     miasta w gminach miejsko-wiejskich: koło wokół punktu Wikidata (0,5 + 0,9 · √(ludność / 10 tys.) km, do 4 km).
   - Pierścień 15 km wokół 10 miast (`pk_ring`): R = 1 + (R miasta − 1) / 2.
2. **Drogi krajowe** (GDDKiA, Generalny Pomiar Ruchu 2020/21, shapefile odcinków z SDRR): natężenie w godzinie szczytu na kierunek
   V = SDRR × 0,09 × 0,55; przepustowość C = pasy w kierunku (OSM `lanes`, `oneway`) × 1900 (autostrada) / 1800 (ekspresowa) /
   1700 (wielopasowa) / 1500 poj./h; współczynnik BPR 1 / (1 + 0,15 · (V / C)⁴). Tylko gdy numer drogi w OSM (`ref`) = numer odcinka.
3. Bierzemy mniejszy współczynnik. Poza miastami i bez GPR: × 1 (GPR: drogi zamiejskie zwykle poniżej 50% przepustowości).

Wynik (kardiologia, mieszkańcy, czas do najbliższego oddziału, szczyt / bez korków): miasta > 500 tys. × 1,42; 100–500 tys. × 1,36;
20–100 tys. × 1,20; < 20 tys. × 1,10; gminy wiejskie × 1,10. Trasy 0–5 km × 1,32; 30–60 km × 1,09; > 60 km × 1,08.
Kontrola trasami OSRM: Warszawa (Ursynów → Śródmieście) × 1,41, Łódź × 1,58, Białystok × 1,32 (TomTom: 1,48 / 1,68 / 1,44 — osiedlowe
ulice i dojazdy łagodniej), Krasnystaw → Chełm × 1,08, Łęczyca → Kutno × 1,07, A1 Piotrków → Gdańsk × 1,07.
Wersja 1 (× 0,55 na każdej drodze ≤ 60 km/h) dawała wsiom × 1,36 — prawie jak w Warszawie.

Ograniczenia: TomTom podaje średnie dla całego miasta, nie dla ulic; drogi wojewódzkie mają jedną średnią na drogę (tabela GPR nie ma przebiegu odcinków); współczynnik 9% doby to typowa wartość, nie pomiar.

Drogi wojewódzkie: średnia SDRR drogi z tabeli GPR (bez przebiegu odcinków), `peak-dw.lua`.

Pliki: `kraj/peak_zones.py` (strefy → `data/routing/osrm-peak/peak-zones.geojson`), `kraj/car-peak.lua` (profil),
`kraj/add_locations.py` (mapa dróg bez węzłów spoza wycinka — 50 dróg na granicy), `poznan/build_peak_graph.sh` (graf).
Dane w `data/traffic/` (GPR: gov.pl/web/gddkia/generalny-pomiar-ruchu-20202021; TomTom: PDF informacji prasowej).

## 5. Miary — słownik (te same słowa w panelu, symulacji, raporcie i dymkach)

| Miara | Definicja |
|---|---|
| Średnio | średni czas (albo km) mieszkańca jednostki do najbliższego adresu, ważony ludnością (albo pacjentami) |
| Najdalej | największa wartość wśród komórek jednostki |
| Daleko | > 45 min (albo > 50 km) |
| **Grupa pacjentów** | najmniejszy zestaw grup płeć × wiek, który daje ≥ 80% hospitalizacji pytania w Polsce (porody: kobiety 18–44; neurochirurgia: osoby 45–64, 65+, mężczyźni 18–44); gdy to 6 lub więcej z 8 grup — wszyscy mieszkańcy (100%) |
| **Do przeniesienia** | hospitalizacje (porody) zamkniętych placówek w pytaniu, rok danych |
| **Z dalszą drogą** | osoby z grupy pacjentów w komórkach, którym zamknięcie wydłuża dojazd do najbliższego oddziału (> 0,4 min) |
| **Z ich miejscowości rocznie** | oczekiwani pacjenci rocznie z tych komórek; bywa więcej niż „do przeniesienia”, bo część już dziś jedzie gdzie indziej |
| **Ich dojazd** | średni czas tej samej grupy przed → po (bez korków; w szczycie osobno) |
| **Ponad 45 min po zmianie** | osoby z grupy, które po zmianie mają > 45 min, a wcześniej ≤ 45 |
| **Najbardziej dotknięta gmina** | gmina (≥ 100 osób z grupy) z największym wzrostem średniego dojazdu grupy |
| **Przejmie** | najpierw oddział innego podmiotu pod tym samym adresem (cały wolumen tego adresu); reszta według modelu wyboru szpitala: łóżka oddziału × exp(−0,08 · minuty), 3 najbliższe adresy komórki (`mapa-oddzialow-metoda.md`, sekcja 6) |

Zasada: **wszystkie liczby symulacji mówią o jednej grupie i jednej zmianie**. Bez „jednej komórki”, bez mieszania mieszkańców z pacjentami w jednym wierszu.

## 6. Historia (zdanie nad liczbami symulacji i raportu)

> Zamykany oddział ({oddział}; {miasto}) miał w {roku} r. {do przeniesienia} {porodów/hospitalizacji}. Dla {z dalszą drogą} osób z grupy pacjentów ({grupa}, {%} pacjentów oddziału) był to najbliższy oddział.
> Mieszkańcy tych miejscowości mają rocznie ok. {oczekiwane} {jednostka} (szacunek z płci i wieku). {porównanie}

{porównanie} = oczekiwane / do przeniesienia: < 0,8 → „Oddział miał więcej, więc przyjmował też pacjentów z dalszych miejscowości.”;
ponad 1,25 → „Oddział miał mniej, więc część mieszkańców już dziś jedzie do innej placówki.”; inaczej → „To mniej więcej tyle, ile miał oddział.”
Oczekiwane to nie pacjenci oddziału: zdanie zawsze mówi, co wynika z porównania obu liczb. Kafel: „oczekiwane: ok. N … rocznie”.

> Po zmianie ich dojazd wydłuży się średnio z {przed} do {po} min (w szczycie z {…} do {…}); {ponad 45} osób z tej grupy będzie miało ponad 45 min.
> Najbardziej odczuje to gmina {gmina} ({przed} → {po} min). Pacjentów przejmą głównie: {miasto (+n)}, …

Gdy pod tym samym adresem zostaje oddział innego podmiotu: „Pod tym samym adresem ({adres}) zostaje {oddział} innego podmiotu: {nazwa}. Cały wolumen przejmie ten oddział (+n, +%).
Najbliższy oddział dla mieszkańców się nie zmienia, więc nikt nie ma dalej — zmienia się tylko obciążenie oddziału, który zostaje.” Kafel „Ich dojazd”: „bez zmian”.

Pod zdaniem 5 kafli w tej kolejności: Do przeniesienia · Z dalszą drogą · Ich dojazd · Ponad 45 min po zmianie · Najbardziej dotknięta gmina.

## 7. Mapa

| Reguła | Wartość |
|---|---|
| Zasięg | **tylko Polska**: kontur lądu (suma województw PRG, bez morza terytorialnego), poza konturem biała maska nad podkładem i nazwami |
| Kafle podkładu | tylko w prostokącie Polski (nic poza nim, także w trakcie oddalania); podkład przygaszony (krycie 0,55) |
| Oddalanie | najmniejsze przybliżenie = cała Polska w oknie mapy; przesuwanie ograniczone do Polski (+6%) |
| Przyciski | jeden pasek: **+ / − / cała Polska** (ikona narożników, ta sama wielkość i styl) |
| Podkład | makieta: Esri World Light Gray Canvas (bez klucza). Aplikacja: własne kafle z OSM (np. Protomaps/PMTiles) — do decyzji |
| Tło | Dojazd (skala 5 stopni) · Kto dokąd (obszar najbliższego adresu). Bez widoku „Zmiana”: zmianę pokazuje raport. Tło kryje w 75% (alfa 0,75); nad tłem przezroczyste drogi Esri World Transportation (55%, od przybliżenia 8), więc tło nie zasłania dróg |
| Jednostka tła | siatka (domyślnie) · gminy · powiaty |
| Dymek kropki | nazwa, adres, województwo, liczba (z „szacunek”, gdy KOC), oddziały; przyciski „Zamknij oddział”, „Zamknij cały szpital” |
| Dymek tła (najechanie) | gmina · powiat; siatka: ludność komórki, czas bez korków i w szczycie, km, adres najbliższego; gmina/powiat: średnio, najdalej, % > 45 min; w „Zmianie”: +min |
| Kropka | wielkość = pierwiastek z wolumenu, rośnie z przybliżeniem |

## 8. Kolory (propozycja — wymaga zgody na zmianę `DESIGN.md`)

| Element | Kolor |
|---|---|
| Placówka (na oddziale) | `--color-data` `#2856A3`, biała obwódka |
| Poza oddziałem, placówka ma oddział | `--color-data-soft` `#9DB4DB`, obwódka `#2856A3` |
| Placówka bez oddziału | biała, obwódka `#2856A3` |
| Szacunek (KOC) | przerywana obwódka |
| Zamknięte w symulacji | `--color-signal` `#C65D2E` |
| Tło: dojazd ≤10 / 10–20 / 20–30 / 30–45 / >45 min | `#E3ECE9` / `#C7D7D2` / `#A9BCB7` (`--color-data-neutral`) / `#7F9893` / `#4F6964` — nowa skala „zieleń szara” (nowe tokeny) |
| Tło: zmiana +0,5–5 / 5–15 / 15–30 / >30 min | `#F6D7C6` / `#EFA27F` / `#D9693F` / `#9E3A16` |
| Tło: kto dokąd | `REGION_PICK_COLORS` + `#8FA6A1`, sąsiednie obszary różne (bez błękitu, bo błękit = placówki) |
| Kontur kraju / powiaty / gminy | `#253B3A` 1,4 px / grafit 55% / szary 35% (gminy od przybliżenia 9) |

Obecny `DESIGN.md` mówi: „Mapy: skala błękitów dla wartości”. Tu wartości (czas) dostają zieleń szarą, a błękit przechodzi na placówki — do decyzji.

## 9. Panel i adres strony

Szerokość: kontener portalu (`DESIGN.md` 4.1): do 1240 px + margines 40 / 26 / 16 px; panel 300 px (280 px do 1100 px) + odstęp 24 px + mapa.
Do 800 px panel nad mapą, zwinięty.

Nagłówek strony: tytuł „Mapa oddziałów” i **stały opis** (nie zależy od filtrów): „Jak daleko mieszkańcy mają do najbliższego oddziału
danego rodzaju i co się zmieni, gdy oddział albo cały szpital zniknie. Wybierz oddział, znajdź placówkę na mapie albo w wyszukiwarce
i zamknij ją: zobaczysz, kto będzie miał dalej, dokąd pojadą pacjenci i raport dla regionu.” Liczby bieżącego wyboru są w kaflach.

Panel, od góry (podstawowe zawsze widoczne):
1. Oddział · Świadczenia (JGP) · **Gdzie rozliczone** (na oddziale / poza / wszędzie, z „?”):
   - pytanie o świadczenia JGP: na oddziale = rozliczone na oddziale pytania; poza = na innym oddziale; wszędzie;
   - pytanie o cały oddział: na oddziale = szpitale z oddziałem; poza = szpitale **bez tego oddziału**, które rozliczyły co najmniej 1 hospitalizację
     z **typowych świadczeń oddziału** na innym oddziale (np. neurochirurgia na ortopedii); wszędzie = jedne i drugie.
     Typowe świadczenia = grupy JGP rozliczone w kraju w ≥ 60% na tym oddziale, ≥ 200 hospitalizacji (`ward_mock_data.py`).
     2025: neurochirurgia 18 grup (poza oddziałem 21 tys. hospitalizacji, z tego 18,8 tys. na ortopedii; 122 szpitale bez neurochirurgii),
     kardiologia 41 grup (63 tys. poza, głównie interna), laryngologia 23 grupy (38 tys. poza),
     chirurgia urazowo-ortopedyczna (4580, 4581) 42 grupy (101 tys. poza, z tego 84 tys. na chirurgii ogólnej; 183 szpitale bez oddziału).
     Grupa A (oddziały podstawowe): choroby wewnętrzne 4000 (17 grup), chirurgia ogólna 4500 + 4501 (73), pediatria 4401 (12),
     neonatologia 4421 (8), neurologia 4220 + 4221 (24), urologia 4640 + 4641 (35), okulistyka 4600 + 4601 (28).
   - **Oddział = kod dla dorosłych albo kod dla dzieci** (np. laryngologia 4610 i 4611). Szpital tylko z oddziałem dla dzieci
     ma oddział, nie jest „bez oddziału”. Wyjątki bez kodu dziecięcego: choroby wewnętrzne, pediatria, neonatologia.
   - **Warianty oddziału** (drugie pole, po „Wszystkie (cały oddział)”): według wieku pacjenta, nie kodu oddziału. Oddział jak wyżej
     (oba kody); hospitalizacje tylko pacjentów 18+ („Dla dorosłych”) albo 0–17 („Dla dzieci”). Typowe świadczenia z całego oddziału.
     Pole `variant` w danych pytania; teksty raportu podają nazwę z wariantem („… dla dzieci”).
   - **Wariant dla dzieci** tylko tam, gdzie oddziały dla dorosłych leczą dużo dzieci. 2025, dzieci na oddziale dla dorosłych:
     laryngologia 41%, okulistyka 27%, ortopedia 20%, urologia 10%, neurochirurgia 6%, chirurgia 2%, neurologia 1%, kardiologia 0%.
     Warianty: ortopedia (dorośli, dzieci), laryngologia (dzieci), okulistyka (dzieci). Kolor kropki: oddział dla dzieci ciemny,
     oddział dla dorosłych, który leczy też dzieci, jasny (`kidsWard`, r[8] = 2).
   - Dojazd liczy się do placówek widocznych w filtrze. Dane: dwie listy 3 najbliższych — szpitale z oddziałem (`near`) i bez niego (`nearOff`);
     „wszędzie” = krótszy czas z obu.
2. **Szukaj placówki** — wśród placówek wybranego pytania, każdy adres osobno. Szuka w nazwie podmiotu, mieście siedziby i adresie
   oddziału; wszystkie słowa muszą wystąpić; bez polskich znaków i wielkości liter; najwyżej 8 wyników według wolumenu; strzałki + Enter.
   Wynik: nazwa (trafienie pogrubione) + adres · liczba hospitalizacji; zamknięte w symulacji przekreślone. Wybór: przybliżenie
   (co najmniej 11) i dymek kropki z „Zamknij…”. Placówka bez tego oddziału: wiersz „Nie ma tego oddziału. Ma: … → przełącz”.
3. Korki.
4. **Więcej ustawień** (zwinięte; licznik „N zmienione”, gdy coś różni się od domyślnego): Miara · Tło: jednostka · Tło: co pokazuje.

Bez pola „Symulacja” w panelu: symulacja zaczyna się w dymku kropki. Gdy coś zamknięto, nad mapą pojawia się **pasek symulacji**
(chipy zamkniętych z ✕, „Podsumowanie”, „Raport →”, „Wyczyść”). Przykłady symulacji są w tekście strony O danych / dokumentu.
Bez przełącznika „Kogo liczymy”: wszystkie średnie i odsetki liczymy dla mieszkańców (grupę pacjentów liczy tylko symulacja).

Legenda mapy: kolumna 200 px po prawej stronie mapy (grupy „Placówki” i „Dojazd …” z „?”); karta węższa niż 900 px — pod mapą, w 2 kolumnach.

Bez: gotowych pytań, minimum hospitalizacji, wielkości kropki, wyboru tła „brak”, listy placówek obok mapy.

Pod mapą dwa boksy: „Rozkład dojazdu” (13) i „Gdzie najdalej” (ranking). Na szerokim ekranie tytuł boksu to nagłówek; do 800 px boks jest
zwijany (wiersz tytułu 44 px, strzałka), domyślnie zwinięty.

Parametry: `oddzial`, `swiadczenia` / `rodzina`, `gdzie`, `miara=km`, `korki=szczyt`, `kto=pacjenci`, `jednostka=gminy|powiaty`,
`tlo=kto-dokad|zmiana`, `zamkniete=…` (szpital OW|NIP albo szpital:oddział, powtarzalny), `mapa=lat,lon,zoom`. Raport: `/szpitale/mapa/raport?…`.

## 10. Raport o wpływie zmiany (osobna strona)

Układ jak karta JGP. Szeroki ekran:

1. Góra: po lewej kicker, tytuł „Zamknięcie: {oddział} · {miasto}” z „?”, wiersz (region, dane NFZ 2025, co zamknięto), ramka „W skrócie”
   (Zmiana · Ten sam adres · Kogo dotyczy · Dojazd · Najbardziej odczuje · Dokąd pojadą); po prawej 5 kafli (zwarta lista, przyklejona).
2. Środek: po lewej sekcja 1 „Gdzie dojazd wydłuży się najbardziej” (mapa zmiany, 420 px) i pod nią sekcja 2 „Jak zmieni się dojazd N osób”
   (rozkład skumulowany przed / po); po prawej, na całą wysokość obu wykresów: sekcja 3 „Dokąd pojadą pacjenci” (miasto + krótka nazwa,
   łóżka i hospitalizacje na łóżko po zmianie, dziś, przybędzie, zmiana %; „?” z modelem) i pod nią sekcja 4 „Gminy z największą zmianą”.
3. Dół: sekcja 5 „Powiaty”; sekcja 6 „Inne oddziały” tylko przy kilku zmianach.
4. Do 900 px: jedna kolumna w tej samej kolejności. Tekst 15 px, tabele 14 px, nazwy placówek skrócone (pełna w `title`).
5. Przyciski: „← Wróć do mapy”, „Drukuj / PDF” (druk bez przycisków i „?”), „Podgląd na telefonie” (makieta: ta sama strona w ramce 390 px,
   tryb `?solo=raport#stan=…`).

## 11. Telefon

Panel filtrów zwinięty („Filtry i symulacja”, w aplikacji `BottomSheet`); kafle w nagłówku i w raporcie jako zestaw boksów
(`BoxSet`, DESIGN.md 7.1a): boks < 150 px → zwarta lista w jednej ramce (etykieta po lewej, liczba po prawej, opis pod spodem);
objaśnienia „?” jako arkusz od dołu (< 640 px); mapa ok. 60% wysokości; boksy pod mapą zwinięte
(9); okno podsumowania symulacji jako arkusz od dołu mapy; tabele bez przewijania w poziomie tam, gdzie się da (DESIGN.md 7.1); raport w jednej kolumnie.

## 12. Ścieżka symulacji

1. Czytelnik znajduje placówkę (wyszukiwarka albo kropka) → dymek kropki → „Zamknij oddział” / „Zamknij cały szpital”.
2. Mapa przelicza się od razu i otwiera się **okno modalne** z podsumowaniem (wzór okna z `DESIGN.md`: `min(760px, 94vw)`, przyciemnione tło;
   Esc, „Zamknij”, „Zobacz na mapie” i tło zamykają; telefon < 640 px: arkusz od dołu do 88% wysokości). Okno nie zajmuje całego ekranu:
   tło pokazuje mapę, a „Zobacz na mapie” wraca do niej. Nie ma karty symulacji pod mapą.
3. Okno: tytuł „Bez: {oddział} · {placówka}” (kilka zmian: „Symulacja: N zmiany”), jedno zdanie, 4 liczby w zwartej liście
   (2 × 2 kafle: Do przeniesienia · Ich dojazd przed → po, szczyt · Ponad 45 min po zmianie · Przejmie najwięcej), punkty „W skrócie”
   (Kogo dotyczy · Dojazd · Najbardziej odczuje · Dokąd pojadą), przyciski „Pełny raport dla regionu →”, „Zobacz na mapie”, „Cofnij zmianę”.
   - Ten sam adres: zdanie „Pod tym samym adresem zostaje … Nikt nie ma dalej; ten oddział przejmie pacjentów.” + „Przejmie oddział pod tym samym adresem +n (+%)”.
   - Zamknięta placówka bez wolumenu w pytaniu: „…nie ma hospitalizacji w pytaniu …. Wybierz inny oddział w panelu.”
4. Po zamknięciu okna wraca ono z paska symulacji nad mapą („Podsumowanie”). Przywrócenie placówki w dymku nie otwiera okna.
5. Pełna historia (6), 5 kafli i tabele są tylko w raporcie (10).

## 13. Rozkład dojazdu

- Pod mapą: **rozkład skumulowany** — odsetek mieszkańców (albo pacjentów) w Polsce, którzy mają do najbliższej placówki najwyżej x min (km);
  przedziały co 2, oś do 90 (+). Kropki z wartością na progach skali tła (10 / 20 / 30 / 45 min; km: 10 / 20 / 35 / 50), linia 45 min (50 km),
  pod osią pasek w kolorach tła mapy.
- **Suwak progu**: kliknięcie albo przeciągnięcie po wykresie (klawiatura: strzałki, PageUp/PageDown, Esc) ustawia próg x (pełne min/km).
  Na wykresie: pionowa linia, uchwyt, etykieta „do x min: y%”. Na mapie: obszar do progu zielony (`#1A9850`, REGION_PICK; kropki są błękitne),
  dalej szary (`#D5DDDB`); legenda pokazuje próg i „× wróć do skali”. Działa dla siatki, gmin i powiatów (średnia jednostki).
- Po zamknięciu: druga linia „przed” (przerywana). W skali kraju linie prawie się pokrywają — wykres dla osób z dalszą drogą jest tylko w raporcie (10, punkt 2a).
- Objaśnienia wykresów, tła mapy i rankingu: ikona „?” za tytułem (InfoTip, DESIGN.md 6.3), nie przypis pod wykresem.

## 14. Dane i pliki (prototyp → aplikacja)

1. `kraj/hospitals.py` — adresy szpitali (RPWDL, geokoder z cache, kontrola powiatu).
2. `kraj/grid.py` — budynki OSM → siatka 500 m; `poznan/census.py` — spis 1 km; `kraj/cells.py` — komórki, ludność, gminy.
3. `ward_mock_data.py` — pytania, wolumeny, profile, porody KOC (API „Umowy”).
4. `poznan/build_peak_graph.sh` — graf „szczyt”; `kraj/land_outline.py` — kontur lądu.
5. `kraj/mock_tables.py` — tabele 3 najbliższych adresów (bez korków, szczyt, km) na pytanie.
W aplikacji: pliki według województw i kodu oddziału, `verify-static` (sumy ludności = GUS, każdy adres w swoim powiecie, porody KOC).

## 15. Otwarte decyzje

- Kolory (8) — zmiana `DESIGN.md`.
- Podkład w aplikacji (własne kafle OSM czy dostawca).
- Szczyt: sprawdzić TomTom dla nowej edycji; przebieg odcinków dróg wojewódzkich (GDDKiA na prośbę) (4).
- „Dokąd pojadą”: kalibracja β i wagi łóżek na danych z miejscem zamieszkania pacjenta (metoda, 6).
- 500 m w całym kraju w aplikacji (pliki według województw).
- 13 szpitali z oddziałem położniczym, bez porodów w danych i bez KOC — wyjaśnić z NFZ.
