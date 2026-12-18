# Mapa oddziałów — metoda: dojazd, natężenie ruchu, przepływy pacjentów

Dokument uzupełnia `mapa-oddzialow-zasady.md` (sekcje 3, 4, 5). Opisuje dokładnie, jak liczymy czas i odległość dojazdu,
szczyt, natężenie ruchu i podział pacjentów po zamknięciu oddziału. Skrypty: `docs/mapa-oddzialow-skrypty/`.

## 1. Skąd jedzie pacjent: komórki ludności

1. Siatka EPSG:3035 zgodna ze spisem 2021: komórka 500 m w dużych miastach i obok nich, 1 km poza nimi (`kraj/grid.py`, `kraj/cells.py`).
2. Ludność komórki: spis 2021 (Eurostat GEOSTAT, kwadrat 1 km) dzielony na komórki według budynków OSM
   (powierzchnia × kondygnacje), potem każda gmina skalowana do GUS BDL bieżącego roku.
3. **Punkt startu** = środek ciężkości budynków komórki (nie środek kwadratu). Bez budynków — środek kwadratu.
4. Grupy: płeć × 4 grupy wieku (0–17, 18–44, 45–64, 65+). Liczymy je na poziomie gminy; komórka dziedziczy strukturę gminy.

## 2. Dokąd jedzie: adresy oddziałów

1. Adres = podmiot (OW × NIP) × adres w RPWDL z oddziałem pytania (kody oddziału albo oddziały, na których rozliczono świadczenia JGP).
2. Brak takiego adresu: największy adres szpitalny podmiotu w OW; brak podmiotu w RPWDL: punkt miasta (oznaczony w danych).
3. Podmiot z kilkoma adresami: hospitalizacje dzielone według łóżek oddziału pod adresem.
4. **Łóżka** oddziału pod adresem (RPWDL) zapisujemy w danych makiety (`sites[4]`); służą do podziału pacjentów (sekcja 6).

### 2.1 Typowe świadczenia oddziału („Gdzie rozliczone” w pytaniu o oddział)

1. Dla oddziału (np. neurochirurgia 4570, 4571) liczymy, ile hospitalizacji każdej grupy JGP rozliczono w 2025 r. na tym oddziale i w całym kraju.
2. **Typowe świadczenia** = grupy, w których udział oddziału ≥ 60% i liczba hospitalizacji na oddziale ≥ 200.
   2025: neurochirurgia 18 grup (np. A01–A05, A11–A13, H52), kardiologia 41, laryngologia 23, chirurgia urazowo-ortopedyczna 42 (H01–H19, …);
   grupa A: choroby wewnętrzne 17, chirurgia ogólna 45, pediatria 13, neonatologia 8, neurologia 22, urologia 37, okulistyka 25.
3. **Poza oddziałem** = szpital bez tego oddziału w danych 2025, który rozliczył co najmniej 1 hospitalizację typowych grup (bez progu) na innym oddziale.
   Neurochirurgia: 21 tys. hospitalizacji poza oddziałem, z tego 18,8 tys. na chirurgii urazowo-ortopedycznej (4580); 122 szpitale bez neurochirurgii.
4. Adres takiego szpitala: adres z oddziałami, na których rozliczono te świadczenia (RPWDL); brak — największy adres szpitalny.
5. Dojazd: dwie listy 3 najbliższych adresów — szpitale z oddziałem i szpitale bez niego; „wszędzie” = krótszy z dwóch czasów.

## 3. Czas i odległość: OSRM

Silnik: OSRM 6.0 w Dockerze, algorytm MLD, mapa Polski z OpenStreetMap (ODbL). Dwa grafy: **bez korków** (`data/routing/osrm`)
i **szczyt** (`data/routing/osrm-peak`, sekcja 4). Zapytania: usługa `table` (macierz komórki × adresy), `kraj/mock_tables.py`.

1. **Prędkość na drodze** (profil samochodowy OSRM `car.lua`):
   - droga z ograniczeniem w OSM (`maxspeed`): ograniczenie × 0,8 (np. autostrada 140 → 112 km/h, droga 90 → 72 km/h, miasto 50 → 40 km/h);
   - bez ograniczenia: prędkość klasy drogi — autostrada 90, ekspresowa/`trunk` 85, `primary` 65, `secondary` 55, `tertiary` 40,
     osiedlowa i `unclassified` 25, strefa zamieszkania 10 km/h;
   - kary: skręt (do 7,5 s, zależnie od kąta), zawracanie 20 s, światła 2 s; zakazy skrętu z OSM.
2. **Trasa** = najszybsza trasa (minimalny czas). **Odległość** = długość tej trasy w km (nie najkrótsza możliwa droga).
3. **Kandydaci**: dla paczki 250 komórek adresy w prostokącie paczki powiększonym o 150 km, i zawsze co najmniej K + 3 = 6 najbliższych
   adresów pytania (rzadkie oddziały, np. neurochirurgia).
4. **Zapis**: dla komórki i pytania K = 3 adresy o najkrótszym czasie bez korków: czas bez korków, czas w szczycie do tego samego adresu,
   km. Liczby całkowite 0–255 (minuty, km); 255 = 255 i więcej.
5. **Najbliższy otwarty adres** (przeglądarka): pierwszy otwarty adres z listy 3. Gdy wszystkie 3 zamknięte w symulacji: linia prosta
   do najbliższego otwartego adresu × 1,3 (km drogą), czas = km przy 60 km/h, szczyt = czas × 1,3.
6. Ograniczenie: najbliższy w szczycie = najbliższy bez korków (lista 3 jest uporządkowana czasem bez korków); w dużych miastach
   inny adres może być w szczycie szybszy o 1–2 min.

## 4. Szczyt: współczynniki prędkości

Graf „szczyt” = ten sam graf z prędkością × współczynnik f (0 < f ≤ 1). Czas w szczycie = czas bez korków / f.
Strefy w OSRM: `osrm-extract --location-dependent-data peak-zones.geojson` (`kraj/peak_zones.py`), profil `kraj/car-peak.lua`.

### 4.1 Miasta (TomTom Traffic Index)

TomTom podaje dla miasta poziom zatłoczenia C = średni dodatkowy czas przejazdu względem jazdy bez korków (24 h × 7 dni).
Szczyt jest wyższy: Warszawa 2025 — szczyt poranny 72,3% przy średniej 51,3%, więc mnożnik szczytu = 72,3 / 51,3 = 1,41.

**R** (ile razy dłużej w szczycie) = 1 + C × 1,41.

| Miasto | C (TomTom 2025, dane 2024) | R |
|---|---|---|
| Łódź | 48% | 1,68 |
| Kraków | 41% | 1,58 |
| Poznań | 40% | 1,56 |
| Wrocław | 39% | 1,55 |
| Lublin, Bydgoszcz, Szczecin | 38% | 1,54 |
| Trójmiasto (Gdańsk, Gdynia, Sopot) | 35% | 1,49 |
| Warszawa | 34% | 1,48 |
| Białystok | 31% | 1,44 |

Inne miasta (brak danych TomTom): R według ludności, logarytmicznie od 1,10 (5 tys.) do 1,45 (200 tys.):
R = 1,10 + 0,35 × ln(ludność / 5000) / ln(40). Przykłady: 20 tys. → 1,23; 50 tys. → 1,32; 100 tys. → 1,38. To założenie.

Obszar miasta: granica gminy miejskiej (PRG). Miasto w gminie miejsko-wiejskiej: koło wokół punktu Wikidata o promieniu
0,5 + 0,9 × √(ludność / 10 000) km, najwyżej 4 km. Pierścień 15 km wokół 10 miast TomTom: R pierścienia = 1 + (R − 1) / 2.

Współczynnik drogi w strefie:
- ulica główna (`primary`, `secondary`, `tertiary`): f = 1 / R;
- osiedlowa, ekspresowa i autostrada w mieście: f = 1 / (1 + (R − 1) / 2).

Przykład: Łódź, ulica 50 km/h → 40 km/h bez korków → 40 / 1,68 = 24 km/h w szczycie; osiedlowa 25 → 25 / 1,34 = 19 km/h.

### 4.2 Drogi krajowe i wojewódzkie (GDDKiA, Generalny Pomiar Ruchu 2020/21)

Dane: SDRR — średni dobowy ruch roczny pojazdów silnikowych na odcinku (gov.pl/web/gddkia/generalny-pomiar-ruchu-20202021).

1. **Drogi krajowe**: shapefile 2290 odcinków z przebiegiem (EPSG:2180). Wokół osi odcinka strefa 60 m z natężeniem i numerem drogi;
   współczynnik działa tylko na drogach OSM z tym samym numerem (`ref`), żeby nie objąć ulic obok.
2. **Drogi wojewódzkie**: tabela 3066 odcinków (XLS, odczyt `python-calamine`) bez przebiegu. Każda droga (numer 100–999) dostaje
   średnią SDRR odcinków ważoną długością, bez przejść przez miasta (te liczy strefa miasta). Plik `peak-dw.lua`.
3. **Natężenie w godzinie szczytu na kierunek**: V = SDRR × 0,09 × 0,55
   (godzina szczytu ≈ 9% ruchu doby — typowa wartość projektowa; kierunek obciążony 55%).
4. **Przepustowość kierunku**: C = pasy w kierunku × przepustowość pasa. Pasy z OSM (`lanes`, `oneway`; domyślnie 2 na jezdni jednokierunkowej
   i autostradzie, 1 na jezdni dwukierunkowej). Pas: autostrada 1900, ekspresowa 1800, droga wielopasowa 1700, jednojezdniowa 1500 poj./h.
5. **Funkcja BPR** (Bureau of Public Roads): czas = czas bez korków × (1 + 0,15 × (V / C)⁴), więc f = 1 / (1 + 0,15 × (V / C)⁴).

| Przykład | SDRR | V (poj./h) | C | V / C | f |
|---|---|---|---|---|---|
| A2 pod Warszawą | 90 000 | 4 455 | 3 × 1900 | 0,78 | 0,94 |
| DK, jednojezdniowa | 15 000 | 743 | 1500 | 0,50 | 0,99 |
| DW, mediana | 3 100 | 154 | 1500 | 0,10 | 1,00 |

6. Wynik GPR: poza miastami drogi rzadko przekraczają 50% przepustowości, więc szczyt poza miastem prawie nie wydłuża jazdy.
   Droga bez danych (powiatowa, gminna) poza miastem: f = 1.

### 4.3 Łączenie

f drogi = min(f miasta albo pierścienia, f z GPR); bez strefy i bez GPR: 1.

Kontrola (trasy OSRM, szczyt / bez korków): Warszawa Ursynów → Śródmieście × 1,41; Łódź Widzew → centrum × 1,58;
Białystok × 1,32; Krasnystaw → Chełm × 1,08; Łęczyca → Kutno × 1,07; A1 Piotrków → Gdańsk × 1,07.
Średnio dla mieszkańców (kardiologia): miasta > 500 tys. × 1,42; 100–500 tys. × 1,36; 20–100 tys. × 1,20; < 20 tys. i gminy wiejskie × 1,10.

## 5. Liczby na mapie i w raporcie

1. **Średni dojazd** jednostki (gmina, powiat) = średnia ważona ludnością (albo oczekiwanymi pacjentami) czasu do najbliższego adresu.
2. **Oczekiwani pacjenci** gminy w pytaniu: Σ grup (ludność gminy w grupie × krajowy wskaźnik pytania w grupie),
   wskaźnik = hospitalizacje pytania w grupie / ludność Polski w grupie (płeć × wiek, plik NFZ).
3. **Grupa pacjentów pytania** (symulacja): najmniejszy zbiór grup płeć × wiek, który ma ≥ 80% hospitalizacji pytania.
4. **Z dalszą drogą**: osoby z grupy w komórkach, w których czas do najbliższego otwartego adresu rośnie o więcej niż 0,4 min.

## 6. Dokąd pojadą pacjenci (model wyboru szpitala)

Model Huffa (wybór probabilistyczny): pacjenci z komórki i wybierają adres j z listy 3 najbliższych z prawdopodobieństwem

P(j | i) = Łj × exp(−β × tij) / Σk Łk × exp(−β × tik),

gdzie Łj = łóżka oddziału pod adresem j (RPWDL; brak danych → mediana pytania), tij = czas bez korków (min), β = 0,08 / min
(każde 10 min dalej zmniejsza szansę o ok. 55%; założenie, do kalibracji).

1. **Przed zmianą**: pacjenci komórki, którzy wybierają zamknięty adres = oczekiwani pacjenci komórki × P(zamknięty | i).
2. **Po zmianie**: ci pacjenci wybierają spośród otwartych adresów z listy komórki w tych samych proporcjach
   (Łj × exp(−β tij)). Gdy na liście nie ma otwartego adresu — najbliższy otwarty adres.
3. Sumy dla adresów przeskalowane do hospitalizacji zamkniętego oddziału w 2025 r. (część „przez przepływy”).
4. **Ten sam adres**: gdy pod adresem zostaje oddział innego podmiotu, przejmuje on cały wolumen zamkniętego oddziału z tego adresu.
5. Tabela: łóżka, dziś (hospitalizacje 2025), przybędzie, zmiana %, hospitalizacje na łóżko po zmianie.

Ograniczenia: model nie zna wolnych łóżek, kolejek, profilu oddziału ani wyboru pacjenta (np. bliżej pracy). β i wagę łóżek można
skalibrować na danych NFZ z miejscem zamieszkania pacjenta (pliki, którymi dziś nie dysponujemy).

## 7. Pliki i kolejność

1. `kraj/hospitals.py` → adresy; `kraj/grid.py`, `poznan/census.py`, `kraj/cells.py` → komórki.
2. `kraj/peak_zones.py` → `peak-zones.geojson`, `peak-dw.lua` (dane: `data/traffic/gpr/`, TomTom w kodzie).
3. `kraj/add_locations.py` → mapa dróg bez dróg z brakującymi węzłami (50 na granicy wycinka).
4. `poznan/build_peak_graph.sh` → graf szczytu (ok. 10 min, 7,8 GB pamięci Dockera).
5. `kraj/mock_tables.py` → `docs/mapa-oddzialow-dane/*.js` (ok. 25 min).
6. Nowe pytanie bez przeliczania pozostałych (np. chirurgia urazowo-ortopedyczna, grudzień 2026):
   `ward_mock_data.py <repo> <kat>/ward_mock_<pytanie>.json <pytanie>` → `kraj/add_preset_tables.py <kat> <pytanie>` →
   `pack_mock.py <kat>/ward_mock_<pytanie>.json --merge`. Nowe adresy trafiają na koniec listy w `baza.js`, numery placówek
   i wierszy innych pytań się nie zmieniają. Punkt komórki w nowym pytaniu: środek komórki (nie środek zabudowy), różnica zwykle < 2 min.
   Katalog roboczy: `data/routing/mock/` (cache geokodera, `hospitals.json`).
