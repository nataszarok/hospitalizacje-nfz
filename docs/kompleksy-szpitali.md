# Kompleksy szpitali — kandydaci (zakładka „Struktura”)

Metoda: adresy RPWDL z karty szpitala, geokodowane w GUGiK (UUG). W szpitalu łączymy adresy tego samego miasta, gdy wszystkie pary leżą najwyżej 600 m od siebie (grupowanie pełne). Pokazujemy grupy z co najmniej jednym budynkiem z łóżkami. „Wspólna nazwa” = ta sama nazwa placówki (zakład/jednostka RPWDL) we wszystkich adresach grupy.

Stan: 194 grup w 176 szpitalach. Bez współrzędnych: adresy w tabeli na końcu.


## 1. Ten sam adres zapisany dwa razy (18 par)

To nie kompleks, tylko błąd scalania adresów (`_address_key` w `build_rpwdl_summary_profiles.py`): „Kopernika 13” i „Mikołaja Kopernika 13” dają dwie ramki budynku. Do naprawy w skrypcie (normalizacja ulicy: imię patrona, „dr.”, „3-go”), nie w liście kompleksów. Lista ze współrzędnych (≤ 30 m, ten sam numer); możliwe kolejne, np. „M. Curie-Skłodowskiej 24A” / „Curie-Skłodowskiej 24 A” w USK Białystok.

| Szpital | Adres 1 (łóżka) | Adres 2 (łóżka) |
|---|---|---|
| Samodzielny Publiczny Zakład Opieki Zdrowotne | Kościuszki 6 (67) | Tadeusza Kościuszki 6 (13) |
| Samodzielny Publiczny Zespół Opieki Zdrowotne | Janusza Petera 1 (0) | Petera 1 (0) |
| Samodzielny Publiczny Zespół Opieki Zdrowotne | Janusza Petera 1 (0) | dr. Janusza Petera 1 (0) |
| Samodzielny Publiczny Zespół Opieki Zdrowotne | Petera 1 (0) | dr. Janusza Petera 1 (0) |
| Wojewódzki Szpital Zespolony Im. Stanisława R | Stanisława Rybickiego 1 (34) | dr. Stanisława Rybickiego 1 (0) |
| Samodzielny Publiczny Zakład Opieki Zdrowotne | Macieja Jakubowskiego 2 (920) | Jakubowskiego 2 (0) |
| Szpital Im. Ojca Rafała Z Proszowic Samodziel | Kopernika 13 (159) | Mikołaja Kopernika 13 (8) |
| Mazowieckie Centrum Rehabilitacji Stocer | Wierzejewskiego 12 (183) | Ireneusza Wierzejewskiego 12 (2) |
| Instytut Psychiatrii I Neurologii | Sobieskiego 9 (425) | Jana III Sobieskiego 9 (74) |
| Samodzielny Publiczny Zespół Opieki Zdrowotne | Marii Skłodowskiej-Curie 26 (170) | Skłodowskiej 26 (10) |
| Centrum Opieki Medycznej | 3 Maja 41 (0) | 3-go Maja 41 (0) |
| Centrum Medyczne W Łańcucie | Ignacego Paderewskiego 5 (176) | Paderewskiego 5 (160) |
| Uniwersytecki Szpital Kliniczny W Białymstoku | Jerzego Waszyngtona 15A (0) | Waszyngtona 15A (0) |
| "Uzdrowisko Busko-Zdrój" | doktora Szymona Starkiewicza 1 (128) | Szymona Starkiewicza 1 (3) |
| Wojewódzki Szpital Zespolony Im. Dr. Romana O | Wyszyńskiego 1 (335) | Kardynała Stefana Wyszyńskiego 1 (64) |
| Szpital Powiatowy Im Prof Romana Drewsa | Żeromskiego 29 (44) | Stefana Żeromskiego 29 (39) |
| Specjalistyczny Zespół Opieki Zdrowotnej Nad  | Kazimierza Jarochowskiego 18 (68) | Jarochowskiego 18 (48) |
| Samodzielny Publiczny Zakład Opieki Zdrowotne | Sienkiewicza 3 (84) | Henryka Sienkiewicza 3 (73) |

## 2. Kilka budynków z łóżkami (51)

Najważniejsza grupa: dziś rzut pokazuje osobne „szpitale”. A — do 350 m i wspólna nazwa; B — do 350 m albo wspólna nazwa; C — 350–600 m, różne nazwy (sprawdzić ręcznie).


### A (20)

| Szpital | Miasto | Karta | Rozpiętość (m) | Wspólna nazwa placówki | Budynki (łóżka, poradnie) |
|---|---|---|---:|---|---|
| Pomorskie Centrum Reumatologiczne Im.Dr Jadwigi Titz-Kosko W Sopocie | Sopot | [5851479028-11](/szpitale/5851479028-11?widok=struktura) | 46 | tak | Grunwaldzka 1-3 (41 łóż., 6 por.) + Grunwaldzka 5 (13 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej | Turek | [6681580495-15](/szpitale/6681580495-15?widok=struktura) | 79 | tak | Poduchowne 1 (107 łóż., 7 por.) + Łąkowa 4A (17 łóż., 6 por.) |
| Szpital Powiatowy Im. Prałata J. Glowatzkiego W Strzelcach Opolskich | Strzelce Opolskie | [7561747987-08](/szpitale/7561747987-08?widok=struktura) | 81 | tak | Opolska 36 (116 łóż., 15 por.) + Opolska 38 (31 łóż.) |
| "Szpital Powiatowy W Pasłęku" | Pasłęk | [5783062154-14](/szpitale/5783062154-14?widok=struktura) | 89 | tak | Kopernika 20C (65 łóż., 11 por.) + Kopernika 24 A (65 łóż., 3 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Lipsku | Lipsko | [8111521798-07](/szpitale/8111521798-07?widok=struktura) | 97 | tak | Jędrzeja Śniadeckiego 2 (207 łóż., 18 por.) + Rafała Czerwiakowskiego 1 (40 łóż., 2 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Mogilnie | Mogilno | [5571520586-02](/szpitale/5571520586-02?widok=struktura) | 102 | tak | Kościuszki 6 (67 łóż., 1 por.) + Tadeusza Kościuszki 6 (13 łóż.) + Tadeusza Kościuszki 10 (0 łóż., 14 por.) |
| Szpital W Szczecinku | Szczecinek | [6731857008-16](/szpitale/6731857008-16?widok=struktura) | 115 | tak | Kościuszki 38 (145 łóż., 10 por.) + Kościuszki 47-48 (22 łóż., 2 por.) + Kilińskiego 7 (0 łóż., 2 por.) |
| Szpital Powiatowy Im Prof Romana Drewsa | Chodzież | [7642088394-15](/szpitale/7642088394-15?widok=struktura) | 132 | tak | Bosa 2 (50 łóż.) + Żeromskiego 29 (44 łóż.) + Stefana Żeromskiego 29 (39 łóż., 7 por.) |
| Zespół Opieki Zdrowotnej | Nysa | [7531967997-08](/szpitale/7531967997-08?widok=struktura) | 223 | tak | Bohaterów Warszawy 23 (265 łóż., 3 por.) + Bohaterów Warszawy 34 (16 łóż., 4 por.) + Świętego Piotra 1 (0 łóż., 1 por.) |
| Szpital Miejski Św. Jana Pawła Ii W Elblągu | Elbląg | [5783104467-14](/szpitale/5783104467-14?widok=struktura) | 233 | tak | Stefana Żeromskiego 22 (199 łóż., 7 por.) + Jana Amosa Komeńskiego 35 (177 łóż., 15 por.) |
| Copernicus Podmiot Leczniczy | Gdańsk | [5833162278-11](/szpitale/5833162278-11?widok=struktura) | 236 | tak | Nowe Ogrody 1-6 (388 łóż., 4 por.) + Powstańców Warszawskich 1/2 (106 łóż., 20 por.) |
| Szpital Specjalistyczny Im. Stefana Żeromskiego Samodzielny Publiczny  | Kraków | [6782680028-06](/szpitale/6782680028-06?widok=struktura) | 250 | tak | Osiedle Na Skarpie 66 (339 łóż., 26 por.) + Osiedle Na Skarpie 67 (74 łóż., 5 por.) + Osiedle Młodości 11 (0 łóż.) |
| Lubuskie Centrum Ortopedii Im. Dr. Lecha Wierusza | Świebodzin | [9271938119-04](/szpitale/9271938119-04?widok=struktura) | 267 | tak | UL. ZAMKOWA 1 (52 łóż., 3 por.) + ŁĄKI ZAMKOWE 3 (50 łóż., 1 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Nowej Dębie | Nowa Dęba | [8671880400-09](/szpitale/8671880400-09?widok=struktura) | 268 | tak | Marii Skłodowskiej-Curie 1 A (101 łóż., 17 por.) + Tadeusza Kościuszki 1C (32 łóż., 5 por.) |
| Szpital Im. Ryszarda Rzepki W Sulechowie | Sulechów | [1040002023-04](/szpitale/1040002023-04?widok=struktura) | 272 | tak | Zwycięstwa 1 (115 łóż., 10 por.) + Al. Niepodległości 19 (44 łóż., 3 por.) |
| Instytut Psychiatrii I Neurologii | Warszawa | [5250009387-07](/szpitale/5250009387-07?widok=struktura) | 300 | tak | Sobieskiego 9 (425 łóż., 9 por.) + Jana III Sobieskiego 9 (74 łóż., 3 por.) + Goplańska 44 (0 łóż., 3 por.) |
| Sp Zoz Wojewódzki Szpital Zespolony Im. J. Śniadeckiego | Białystok | [5422529292-10](/szpitale/5422529292-10?widok=struktura) | 302 | tak | M. Curie-Skłodowskiej 25 (275 łóż.) + M. Curie-Skłodowskiej 26 (177 łóż., 8 por.) + Wołodyjowskiego 2 (0 łóż., 18 por.) |
| Uniwersytecki Szpital Kliniczny Im. Jana Mikulicza-Radeckiego We Wrocł | Wrocław | [8981816856-01](/szpitale/8981816856-01?widok=struktura) | 307 | tak | Borowska 213 (915 łóż., 54 por.) + Borowska 211 A (8 łóż., 1 por.) |
| Szpital Pomnik Chrztu Polski | Gniezno | [7842008454-15](/szpitale/7842008454-15?widok=struktura) | 315 | tak | 3 Maja 37 (213 łóż., 7 por.) + św. Jana 9 (103 łóż., 16 por.) |
| Uniwersytecki Dziecięcy Szpital Kliniczny Im. L. Zamenhofa W Białymsto | Białystok | [5422534063-10](/szpitale/5422534063-10?widok=struktura) | 349 | tak | Jerzego Waszyngtona 17 (264 łóż., 48 por.) + Wołodyjowskiego 2 (36 łóż., 1 por.) |

### B (19)

| Szpital | Miasto | Karta | Rozpiętość (m) | Wspólna nazwa placówki | Budynki (łóżka, poradnie) |
|---|---|---|---:|---|---|
| Specjalistyczny Zespół Opieki Zdrowotnej Nad Matką I Dzieckiem W Pozna | Poznań | [7781128565-15](/szpitale/7781128565-15?widok=struktura) | 78 | — | Kazimierza Jarochowskiego 18 (68 łóż.) + Jarochowskiego 18 (48 łóż., 1 por.) + Wojciecha Bogusławskiego 6 (0 łóż., 1 por.) |
| Samodzielny Publiczny Szpital Kliniczny Im. Andrzeja Mielęckiego Śląsk | Katowice | [9542270611-12](/szpitale/9542270611-12?widok=struktura) | 82 | — | Francuska 20-24 (178 łóż., 18 por.) + Henryka Dąbrowskiego 25 (79 łóż.) + Władysława Stanisława Reymonta 8 (63 łóż., 5 por.) |
| Scanmed | Kluczbork | [6751209442-08](/szpitale/6751209442-08?widok=struktura) | 117 | — | Skłodowskiej-Curie 21 (71 łóż., 13 por.) + Skłodowskiej-Curie 23 (19 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Zespół Opieki Zdrowotne | Głuchołazy | [7531974939-08](/szpitale/7531974939-08?widok=struktura) | 118 | — | Lompy 3 (103 łóż., 1 por.) + Lompy 2 (95 łóż.) |
| Regionalne Centrum Medyczne W Białogardzie | Białogard | [3020002009-16](/szpitale/3020002009-16?widok=struktura) | 147 | — | Chopina 29 (292 łóż., 7 por.) + Nowowiejskiego 7 (12 łóż., 2 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej | Kędzierzyn-Koźle | [7491790304-08](/szpitale/7491790304-08?widok=struktura) | 151 | — | Franklina Delano Roosevelta 2 (309 łóż., 2 por.) + 24 Kwietnia 13 (18 łóż., 1 por.) + 24 Kwietnia 7 (0 łóż., 11 por.) |
| Samodzielny Publiczny Wojewódzki Szpital Specjalistyczny W Chełmie | Chełm | [5631863730-03](/szpitale/5631863730-03?widok=struktura) | 214 | — | Szpitalna 53 B (591 łóż., 31 por.) + Ceramiczna 1 (20 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Krasnymstawie | Krasnystaw | [5641475805-03](/szpitale/5641475805-03?widok=struktura) | 221 | — | Głowackiego 3 (140 łóż., 2 por.) + Sobieskiego 4C (60 łóż., 25 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Im. Macieja Z Miechowa  | Łasin | [8761984155-02](/szpitale/8761984155-02?widok=struktura) | 261 | — | Grudziądzka 2 (58 łóż., 5 por.) + Kościuszki 22 (25 łóż.) + Radzyńska 4 (0 łóż., 9 por.) |
| American Heart Of Poland | Ustroń | [5482277894-12](/szpitale/5482277894-12?widok=struktura) | 292 | — | Sanatoryjna 7 (911 łóż., 18 por.) + Zdrojowa 12 (207 łóż.) + Zdrojowa 9 (198 łóż., 1 por.) + Zdrojowa 7 (172 łóż.) |
| Szpital Uniwersytecki Imienia Karola Marcinkowskiego W Zielonej Górze | Zielona Góra | [9731025315-04](/szpitale/9731025315-04?widok=struktura) | 300 | — | Zyty 26 (465 łóż., 24 por.) + Ludwika Waryńskiego 2 (177 łóż., 14 por.) |
| Wojewódzki Szpital Zespolony W Kielcach | Kielce | [9591291292-13](/szpitale/9591291292-13?widok=struktura) | 308 | — | Grunwaldzka 45 (754 łóż., 31 por.) + Prezydenta Stefana Artwińskiego 3A (29 łóż., 7 por.) + Prezydenta Stefana Artwińskiego 1 (0 łóż., 4 por.) |
| Wojewódzki Szpital Specjalistyczny Im. Stefana Kardynała Wyszyńskiego  | Lublin | [7122409395-03](/szpitale/7122409395-03?widok=struktura) | 325 | — | Lubartowska 81 (87 łóż., 4 por.) + Mieczysława Biernackiego 9 (17 łóż.) + Sieroca 2B (0 łóż.) |
| Centrum Medyczne W Łańcucie | Łańcut | [8151763728-09](/szpitale/8151763728-09?widok=struktura) | 351 | tak | Ignacego Paderewskiego 5 (176 łóż., 25 por.) + Paderewskiego 5 (160 łóż., 13 por.) + Armii Krajowej 51 (0 łóż., 2 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Zespół Szpitali Miejski | Chorzów | [6271923530-12](/szpitale/6271923530-12?widok=struktura) | 532 | tak | Strzelców Bytomskich 11 (301 łóż., 15 por.) + Władysława Truchana 7 (203 łóż., 12 por.) |
| Wojewódzki Szpital Zespolony W Kielcach | Kielce | [9591291292-13](/szpitale/9591291292-13?widok=struktura) | 556 | tak | Kościuszki 3 (61 łóż., 6 por.) + Radiowa 7 (53 łóż.) |
| Uniwersytecki Szpital Kliniczny W Poznaniu | Poznań | [7792033466-15](/szpitale/7792033466-15?widok=struktura) | 590 | tak | Stanisława Przybyszewskiego 49 (347 łóż., 57 por.) + Grunwaldzka 55 (306 łóż.) + Rokietnicka 8 (0 łóż.) |
| Uniwersyteckie Centrum Kliniczne | Gdańsk | [9570730409-11](/szpitale/9570730409-11?widok=struktura) | 592 | tak | Mariana Smoluchowskiego 17 (980 łóż., 56 por.) + Dębinki 7 (135 łóż., 21 por.) + Al. Zwycięstwa 30 (95 łóż., 7 por.) |
| Brzeskie Centrum Medyczne | Brzeg | [7471571941-08](/szpitale/7471571941-08?widok=struktura) | 596 | tak | Sergiusza Mossora 1 (249 łóż., 13 por.) + Nysańska 4-6 (27 łóż., 1 por.) |

### C (12)

| Szpital | Miasto | Karta | Rozpiętość (m) | Wspólna nazwa placówki | Budynki (łóżka, poradnie) |
|---|---|---|---:|---|---|
| Sanatoria Dolnośląskie Spółka Z O.O | Sokołowsko | [8861010961-01](/szpitale/8861010961-01?widok=struktura) | 354 | — | Parkowa 5 (96 łóż., 3 por.) + Główna 22 (40 łóż.) + Główna 38 (40 łóż.) + Główna 15 (0 łóż.) + Parkowa 3 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Centralny Szpital Klini | Łódź | [7282246128-05](/szpitale/7282246128-05?widok=struktura) | 356 | — | Pomorska 251 (804 łóż., 91 por.) + Czechosłowacka 8/10 (186 łóż., 8 por.) + Czechosłowacka 4 (0 łóż.) |
| Uniwersyteckie Centrum Kliniczne Warszawskiego Uniwersytetu Medycznego | Warszawa | [5220002529-07](/szpitale/5220002529-07?widok=struktura) | 365 | — | Stefana Banacha 1A (1042 łóż., 48 por.) + Żwirki i Wigury 63A (552 łóż., 52 por.) + Adolfa Pawińskiego 3B (0 łóż.) + Jana Nielubowicza 5 (0 łóż.) |
| Uniwersytecki Szpital Kliniczny W Białymstoku | Białystok | [5422534985-10](/szpitale/5422534985-10?widok=struktura) | 378 | — | M. Curie-Skłodowskiej 24A (722 łóż., 14 por.) + Wołodyjowskiego 2 (40 łóż., 1 por.) + Jerzego Waszyngtona 17 (5 łóż.) + Curie-Skłodowskiej 24 A (0 łóż., 1 por.) + Jerzego Waszyngtona 15A (0 łóż., 30 por.) + Waszyngtona 15A (0 łóż.) + Jerzego Waszyngtona 13 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Szpital Uniwersytecki W | Kraków | [6751199442-06](/szpitale/6751199442-06?widok=struktura) | 398 | — | Mikołaja Kopernika 23 (183 łóż., 6 por.) + Mikołaja Kopernika 21A (87 łóż., 2 por.) + Mikołaja Kopernika 50 (41 łóż., 4 por.) + Mikołaja Kopernika 38 (26 łóż., 5 por.) + Botaniczna 3 (22 łóż., 10 por.) + Jana i Jędrzeja Śniadeckich 10 (0 łóż., 9 por.) |
| Uniwersytecki Szpital Kliniczny Im. Jana Mikulicza-Radeckiego We Wrocł | Wrocław | [8981816856-01](/szpitale/8981816856-01?widok=struktura) | 431 | — | Ludwika Pasteura 4 (72 łóż., 3 por.) + Tytusa Chałubińskiego 2a (43 łóż., 8 por.) + Ludwika Pasteura 10 (28 łóż., 2 por.) + Marii Curie-Skłodowskiej 50/52 (20 łóż., 2 por.) + Ludwika Pasteura 2 (0 łóż.) + Ludwika Pasteura 5 (0 łóż.) + Marii Curie-Skłodowskiej 52 (0 łóż.) |
| Uniwersytecki Szpital Kliniczny Nr 1 W Lublinie | Lublin | [7122429274-03](/szpitale/7122429274-03?widok=struktura) | 444 | — | Al. Solidarności 8 (117 łóż., 2 por.) + Stanisława Staszica 16 (98 łóż., 9 por.) + Stanisława Staszica 11 (58 łóż., 1 por.) + Chmielna 1 (42 łóż., 2 por.) + Radziwiłłowska 13 (23 łóż., 2 por.) + Stanisława Staszica 14A (0 łóż., 13 por.) |
| Szpital Miejski Nr 4 W Gliwicach | Gliwice | [6312658474-12](/szpitale/6312658474-12?widok=struktura) | 460 | — | Tadeusza Kościuszki 29 (192 łóż., 4 por.) + Kozielska 8 (69 łóż.) |
| "Uzdrowisko Busko-Zdrój" | Busko-Zdrój | [6550000238-13](/szpitale/6550000238-13?widok=struktura) | 541 | — | Feliksa Rzewuskiego 3/5/7 (475 łóż.) + 1 Maja 10 (200 łóż.) + 1 Maja 19 (53 łóż.) + 1 Maja 13 (38 łóż.) + Rzewuskiego 3/5/7/4 (15 łóż., 9 por.) + 1 Maja 14 (0 łóż., 13 por.) + Feliksa Rzewuskiego 4 (0 łóż.) |
| "Szpital Powiatowy W Gryfinie" | Gryfino | [8581797173-16](/szpitale/8581797173-16?widok=struktura) | 542 | — | Parkowa 5 (54 łóż., 5 por.) + Armii Krajowej 8 (33 łóż.) + Niepodległości 39 (0 łóż., 1 por.) |
| Wojewódzki Szpital Zespolony Im. Stanisława Rybickiego W Skierniewicac | Skierniewice | [8361081857-05](/szpitale/8361081857-05?widok=struktura) | 552 | — | Jana III Sobieskiego 4 (253 łóż., 17 por.) + Stanisława Rybickiego 1 (34 łóż.) + dr. Stanisława Rybickiego 1 (0 łóż., 4 por.) + Wita Stwosza 1 (0 łóż., 5 por.) |
| Szpitale Tczewskie | Tczew | [5932526795-11](/szpitale/5932526795-11?widok=struktura) | 591 | — | 1 Maja 2 (71 łóż., 3 por.) + Ignacego Paderewskiego 11 (46 łóż.) |


## 3. Budynek z łóżkami i obok budynki bez łóżek (137)

Poradnie, punkty pobrań, POZ przy szpitalu. Mniej pilne: ramki bez łóżek są małe.

| Szpital | Miasto | Karta | Rozpiętość (m) | Wspólna nazwa placówki | Budynki (łóżka, poradnie) |
|---|---|---|---:|---|---|
| Szpital Specjalistyczny Im.J.Dietla W Krakowie | Kraków | [6762083306-06](/szpitale/6762083306-06?widok=struktura) | 24 | tak | Skarbowa 1 (252 łóż.) + Skarbowa 4 (0 łóż.) |
| Szpital Powiatowy W Chmielniku | Chmielnik | [6572195982-13](/szpitale/6572195982-13?widok=struktura) | 31 | tak | Kielecka 1-3 (79 łóż., 2 por.) + Kielecka 18 (0 łóż., 10 por.) |
| Scanmed | Kraków | [6751209442-06](/szpitale/6751209442-06?widok=struktura) | 38 | tak | Adama Bochenka 12 (152 łóż., 23 por.) + Adama Bochenka 10 (0 łóż., 1 por.) |
| Scanmed | Szczecinek | [6751209442-16](/szpitale/6751209442-16?widok=struktura) | 47 | tak | Kilińskiego 7 (12 łóż., 2 por.) + Kościuszki 38 B (0 łóż.) |
| Szpital Specjalistyczny W Brzozowie Podkarpacki Ośrodek Onkologiczny I | Brzozów | [6861441430-09](/szpitale/6861441430-09?widok=struktura) | 49 | tak | KS. Józefa Bielawskiego 18 (390 łóż., 24 por.) + KS. Józefa Bielawskiego 16 (0 łóż., 9 por.) |
| Stobrawskie Centrum Medyczne | Kup | [9910498289-08](/szpitale/9910498289-08?widok=struktura) | 51 | tak | Miarki 14 (132 łóż., 5 por.) + Miarki 11 (0 łóż., 4 por.) |
| Wielospecjalistyczny Szpital W Ostrowcu Świętokrzyskim | Ostrowiec Świętokrzyski | [6611959864-13](/szpitale/6611959864-13?widok=struktura) | 54 | tak | Karola Szymanowskiego 11 (383 łóż., 14 por.) + Karola Szymanowskiego 13 (0 łóż.) |
| Ostrzeszowskie Centrum Zdrowia | Ostrzeszów | [8811491898-15](/szpitale/8811491898-15?widok=struktura) | 58 | tak | Al. Wolności 4 (124 łóż., 14 por.) + Wolności 1A (0 łóż.) |
| Bonifraterskie Centrum Medyczne | Kraków | [8992919206-06](/szpitale/8992919206-06?widok=struktura) | 60 | tak | Trynitarska 11 (113 łóż., 33 por.) + Trynitarska 4 (0 łóż.) |
| Samodzielny Publiczny Szpital Rejonowy W Nowogardzie | Nowogard | [8561667533-16](/szpitale/8561667533-16?widok=struktura) | 71 | tak | Wojska Polskiego 7 (153 łóż., 63 por.) + Wojska Polskiego 72 (0 łóż., 14 por.) |
| Szpital Powiatu Bytowskiego | Bytów | [8421733833-11](/szpitale/8421733833-11?widok=struktura) | 73 | tak | Lęborska 13 (165 łóż., 11 por.) + Lęborska 11-13 (0 łóż., 8 por.) |
| Szpital Powiatowy W Wodzisławiu Śląskim | Wodzisław Śląski | [6471839389-12](/szpitale/6471839389-12?widok=struktura) | 76 | tak | 26 Marca 51 (264 łóż.) + 26 Marca 164 (0 łóż., 19 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Uniwersytecki Szpital K | Łódź | [7251019093-05](/szpitale/7251019093-05?widok=struktura) | 77 | tak | dr. Stefana Kopcińskiego 22 (303 łóż., 26 por.) + Prezydenta Gabriela Narutowicza 96 (0 łóż., 2 por.) |
| Szpitale Zachodniopomorskie Samodzielny Publiczny Zakład Opieki Zdrowo | Szczecin | [8512537776-16](/szpitale/8512537776-16?widok=struktura) | 77 | tak | Strzałowska 22 (199 łóż., 11 por.) + Strzałowska 27 (0 łóż., 5 por.) |
| Radomski Szpital Specjalistyczny Im. Dr Tytusa Chałubińskiego | Radom | [7960012187-07](/szpitale/7960012187-07?widok=struktura) | 78 | tak | ADOLFA TOCHTERMANA 1 (480 łóż., 17 por.) + Lekarska 4 (0 łóż., 21 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Świdnicy | Świdnica | [8842201447-01](/szpitale/8842201447-01?widok=struktura) | 84 | tak | Leśna 27-29 (318 łóż., 10 por.) + Leśna 31 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Wągrowcu | Wągrowiec | [7661015232-15](/szpitale/7661015232-15?widok=struktura) | 84 | tak | Kościuszki 74 (122 łóż., 13 por.) + Kościuszki 53 (0 łóż., 1 por.) |
| Białostockie Centrum Onkologii Im. M. Skłodowskiej-Curie W Białymstoku | Białystok | [9661330466-10](/szpitale/9661330466-10?widok=struktura) | 87 | tak | Ogrodowa 12 (222 łóż., 20 por.) + Ogrodowa 23 (0 łóż., 1 por.) |
| Novum-Med | Więcbork | [5040008967-02](/szpitale/5040008967-02?widok=struktura) | 98 | tak | Mickiewicza 26 (91 łóż., 16 por.) + Powstańców Wielkopolskich 2A (0 łóż., 2 por.) |
| Prudnickie Centrum Medyczne W Prudniku | Prudnik | [7551839682-08](/szpitale/7551839682-08?widok=struktura) | 99 | tak | Piastowska 64 (88 łóż., 9 por.) + Szpitalna 14 (0 łóż., 12 por.) |
| Centrum Leczenia Oparzeń Im. Dr Stanisława Sakiela W Siemianowicach Śl | Siemianowice Śląskie | [6431005873-12](/szpitale/6431005873-12?widok=struktura) | 102 | tak | Jana Pawła II 2 (72 łóż.) + Jana Pawła II 1 (0 łóż., 2 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Pruszkowie | Pruszków | [5341949570-07](/szpitale/5341949570-07?widok=struktura) | 107 | tak | Al. Armii Krajowej 2/4 (150 łóż., 10 por.) + Andrzeja 23 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Przeworsku | Przeworsk | [7941527016-09](/szpitale/7941527016-09?widok=struktura) | 111 | tak | Szpitalna 16 (202 łóż., 18 por.) + Szpitalna 20 (0 łóż., 6 por.) |
| Wojewódzki Szpital Im. Św.Ojca Pio W Przemyślu | Przemyśl | [7952066984-09](/szpitale/7952066984-09?widok=struktura) | 113 | tak | Monte Cassino 18 (479 łóż., 28 por.) + Monte Cassino 31 (0 łóż.) |
| Szpital Miejski Nr 4 W Gliwicach | Gliwice | [6312658474-12](/szpitale/6312658474-12?widok=struktura) | 117 | tak | Zygmunta Starego 20 (112 łóż., 21 por.) + Zygmunta Starego 19 (0 łóż., 1 por.) |
| Niepubliczny Zakład Opieki Zdrowotnej Powiatowe Centrum Zdrowia | Lwówek Śląski | [6161528548-01](/szpitale/6161528548-01?widok=struktura) | 124 | tak | Kościelna 21 (67 łóż., 2 por.) + Gustawa Morcinka 7 (0 łóż., 13 por.) |
| Miejski Szpital Zespolony W Olsztynie | Olsztyn | [7392955802-14](/szpitale/7392955802-14?widok=struktura) | 125 | tak | Niepodległości 44 (206 łóż., 2 por.) + Mariańska 4 (0 łóż., 10 por.) |
| Niepubliczny Zakład Opieki Zdrowotnej Nowy Szpital W Wąbrzeźnie - Nowy | Wąbrzeźno | [8522526656-02](/szpitale/8522526656-02?widok=struktura) | 127 | tak | Wolności 27 (128 łóż., 13 por.) + Wolności 35 (0 łóż.) |
| Powiatowe Centrum Medyczne W Wołowie | Wołów | [9880267118-01](/szpitale/9880267118-01?widok=struktura) | 130 | tak | Inwalidów Wojennych 26 (78 łóż.) + Inwalidów Wojennych 18 (0 łóż., 2 por.) |
| Szpital Miejski Im. Jana Garduły W Świnoujściu | Świnoujście | [8551583467-16](/szpitale/8551583467-16?widok=struktura) | 135 | tak | Mieszka I 7 (87 łóż., 21 por.) + Jana z Kolna 12 (0 łóż., 3 por.) + Mieszka I 4 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Szpital Powiatowy W Pis | Pisz | [8491373268-14](/szpitale/8491373268-14?widok=struktura) | 146 | tak | Henryka Sienkiewicza 2 (118 łóż., 3 por.) + dr. Władysława Klementowskiego 8 (0 łóż., 7 por.) + Henryka Sienkiewicza 4 (0 łóż., 4 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Człuchowie | Człuchów | [8431401794-11](/szpitale/8431401794-11?widok=struktura) | 158 | tak | Szczecińska 31 (223 łóż., 30 por.) + Szczecińska 16 (0 łóż., 1 por.) |
| Powiatowe Centrum Medyczne W Wołowie | Brzeg Dolny | [9880267118-01](/szpitale/9880267118-01?widok=struktura) | 165 | tak | Aleje Jerozolimskie 26 (58 łóż., 2 por.) + Aleje Jerozolimskie 28 (0 łóż., 13 por.) |
| Samodzielny Publiczny Wojewódzki Szpital Zespolony W Szczecinie | Szczecin | [8512537954-16](/szpitale/8512537954-16?widok=struktura) | 165 | tak | Arkońska 4 (603 łóż., 21 por.) + Władysława Broniewskiego 2 (0 łóż., 8 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Kępnie | Kępno | [6191827089-15](/szpitale/6191827089-15?widok=struktura) | 167 | tak | Szpitalna 7 (128 łóż., 13 por.) + ks. Piotra Wawrzyniaka 36 (0 łóż., 1 por.) |
| Szpital Miejski Specjalistyczny Im. Gabriela Narutowicza | Kraków | [9451932621-06](/szpitale/9451932621-06?widok=struktura) | 168 | tak | Prądnicka 35 (89 łóż., 9 por.) + ks. Kazimierza Siemaszki 17B (0 łóż., 4 por.) |
| Wojewódzki Szpital Specjalistyczny W Olsztynie | Olsztyn | [7392955794-14](/szpitale/7392955794-14?widok=struktura) | 177 | tak | Żołnierska 18 (465 łóż., 12 por.) + Żołnierska 16 B (0 łóż., 25 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Lublińcu | Lubliniec | [5751653596-12](/szpitale/5751653596-12?widok=struktura) | 180 | tak | Grunwaldzka 9 (66 łóż., 7 por.) + Sobieskiego 9 (0 łóż., 4 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Przysusze | Przysucha | [7991726344-07](/szpitale/7991726344-07?widok=struktura) | 191 | tak | Partyzantów 8 (40 łóż., 5 por.) + Jana Pawła II 4 (0 łóż., 15 por.) + Jana Pawła II 9 (0 łóż., 1 por.) |
| Szpitale Pomorskie | Gdynia | [5862286770-11](/szpitale/5862286770-11?widok=struktura) | 192 | tak | Powstania Styczniowego 1 (302 łóż., 13 por.) + Huzarska 1 (0 łóż., 10 por.) |
| Szpital Dziecięcy Polanki Im. Macieja Płażyńskiego W Gdańsku | Gdańsk | [5842728762-11](/szpitale/5842728762-11?widok=struktura) | 213 | tak | Polanki 119 (110 łóż., 16 por.) + Polanki 117 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Hrubieszowie | Hrubieszów | [9191517717-03](/szpitale/9191517717-03?widok=struktura) | 216 | tak | Józefa Piłsudskiego 11 (277 łóż., 2 por.) + Adama Mickiewicza 2 (0 łóż., 20 por.) |
| Giżycka Ochrona Zdrowia | Giżycko | [8451995130-14](/szpitale/8451995130-14?widok=struktura) | 221 | tak | Warszawska 41 (213 łóż., 9 por.) + Bohaterów Westerplatte 4 (0 łóż., 5 por.) |
| Szpital Ogólny W Wysokiem Mazowieckiem | Ciechanowiec | [7221334542-10](/szpitale/7221334542-10?widok=struktura) | 224 | tak | ks. Krzysztofa Kluka 4 (68 łóż., 2 por.) + 11 Listopada 5A (0 łóż., 1 por.) |
| Szpital Powiatowy W Brzezinach | Brzeziny | [8331384412-05](/szpitale/8331384412-05?widok=struktura) | 232 | tak | Marii Skłodowskiej-Curie 6 (144 łóż., 11 por.) + Wojska Polskiego 9 (0 łóż., 13 por.) |
| Szpital Międzyrzecki | Międzyrzecz | [1040001294-04](/szpitale/1040001294-04?widok=struktura) | 245 | tak | Konstytucji 3 Maja 35 (118 łóż., 18 por.) + Konstytucji 3 Maja 24 (0 łóż., 1 por.) |
| Powiatowy Szpital W Aleksandrowie Kujawskim | Aleksandrów Kujawski | [8911530126-02](/szpitale/8911530126-02?widok=struktura) | 250 | tak | Juliusza Słowackiego 18 (173 łóż., 13 por.) + Juliusza Słowackiego 19 (0 łóż.) |
| Wielospecjalistyczny Szpital W Nowej Soli | Nowa Sól | [9251723350-04](/szpitale/9251723350-04?widok=struktura) | 269 | tak | Chałubińskiego 7 (451 łóż., 3 por.) + Chałubińskiego 1 (0 łóż., 20 por.) |
| Samodzielny Publiczny Wielospecjalistyczny Zakład Opieki Zdrowotnej Mi | Bydgoszcz | [5542201453-02](/szpitale/5542201453-02?widok=struktura) | 279 | tak | Ks. Ryszarda Markwarta 4-6 (182 łóż., 32 por.) + Mikołaja Kopernika 14 (0 łóż., 3 por.) |
| Szpital Powiatowy W Zambrowie | Zambrów | [7231529454-10](/szpitale/7231529454-10?widok=struktura) | 289 | tak | Papieża Jana Pawła II 3 (148 łóż., 20 por.) + Białostocka 24A (0 łóż., 1 por.) |
| Centrum Medyczne "Żelazna" | Warszawa | [5270104746-07](/szpitale/5270104746-07?widok=struktura) | 299 | tak | Żelazna 90 (212 łóż., 9 por.) + Nowolipie 25 (0 łóż., 13 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej Powiatowy Szpi | Stalowa Wola | [8652075413-09](/szpitale/8652075413-09?widok=struktura) | 305 | tak | Staszica 4 (362 łóż., 34 por.) + Prymasa Stefana Wyszyńskiego 2 (0 łóż., 7 por.) + Prymasa Stefana Wyszyńskiego 4 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Bochni "Szpital Powia | Bochnia | [8681604021-06](/szpitale/8681604021-06?widok=struktura) | 315 | tak | Krakowska 31 (220 łóż., 17 por.) + Kazimierza Wielkiego 38 (0 łóż., 2 por.) |
| Zespół Opieki Zdrowotnej | Sędziszów Małopolski | [8181429388-09](/szpitale/8181429388-09?widok=struktura) | 324 | tak | Wyspiańskiego 14 (166 łóż., 7 por.) + 3-go Maja 2 (0 łóż., 11 por.) + Wyspiańskiego 2 (0 łóż.) + ks. Stanisława Maciąga 3 (0 łóż.) |
| Szpital Czerniakowski | Warszawa | [5212932455-07](/szpitale/5212932455-07?widok=struktura) | 337 | tak | Stępińska 19/25 (270 łóż., 18 por.) + Iwicka 19 (0 łóż., 3 por.) |
| Szpital Powiatowy Im. Jana Pawła Ii W Trzciance | Trzcianka | [7631439453-15](/szpitale/7631439453-15?widok=struktura) | 347 | tak | gen. Władysława Sikorskiego 9 (153 łóż., 9 por.) + Stanisława Staszica 12 (0 łóż., 3 por.) |
| Wojewódzki Szpital Specjalistyczny W Legnicy | Złotoryja | [6912204853-01](/szpitale/6912204853-01?widok=struktura) | 29 | — | Szpitalna 9 (167 łóż., 1 por.) + Szpitalna 16 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Międzyrzecu Podlaskim | Międzyrzec Podlaski | [5381594357-03](/szpitale/5381594357-03?widok=struktura) | 61 | — | Warszawska 2-4 (126 łóż., 2 por.) + Żelazna 12 (0 łóż.) |
| Zespół Zakładów Opieki Zdrowotnej Im. Jerzego Pióro W Dobrym Mieście | Dobre Miasto | [7392966303-14](/szpitale/7392966303-14?widok=struktura) | 64 | — | Grunwaldzka 10B (97 łóż., 10 por.) + Olsztyńska 3 (0 łóż., 1 por.) |
| Uniwersytecki Szpital Kliniczny Im. Jana Mikulicza-Radeckiego We Wrocł | Strzelin | [8981816856-01](/szpitale/8981816856-01?widok=struktura) | 76 | — | Wrocławska 46 (104 łóż., 8 por.) + Wrocławska 47 (0 łóż.) |
| Katowickie Centrum Onkologii | Katowice | [6342299376-12](/szpitale/6342299376-12?widok=struktura) | 80 | — | Raciborska 27 (284 łóż., 28 por.) + Raciborska 28 (0 łóż., 1 por.) |
| Szpital Barlinek | Barlinek | [5971730494-16](/szpitale/5971730494-16?widok=struktura) | 93 | — | Szpitalna 10 (116 łóż., 10 por.) + Szpitalna 11 (0 łóż., 1 por.) |
| Szpital Specjalistyczny Im. Edmunda Biernackiego W Mielcu | Mielec | [8171750893-09](/szpitale/8171750893-09?widok=struktura) | 95 | — | Żeromskiego 22 (430 łóż., 4 por.) + Żeromskiego 17 (0 łóż., 16 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Nowym Mieście Nad Pil | Nowe Miasto nad Pilicą | [7971576723-07](/szpitale/7971576723-07?widok=struktura) | 112 | — | Tomaszowska 43 (62 łóż., 1 por.) + Spacerowa 1 (0 łóż., 20 por.) |
| Wojewódzki Szpital Zespolony Im. L. Rydygiera W Toruniu | Toruń | [9561949580-02](/szpitale/9561949580-02?widok=struktura) | 126 | — | Konstytucji 3 Maja 42 (189 łóż., 12 por.) + Konstytucji 3 Maja 40A (0 łóż., 17 por.) |
| Wojewódzki Szpital Zespolony W Płocku | Płock | [7742411908-07](/szpitale/7742411908-07?widok=struktura) | 129 | — | Medyczna 19 (738 łóż., 41 por.) + Medyczna 22 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej | Grodzisk Wielkopolski | [9950036856-15](/szpitale/9950036856-15?widok=struktura) | 136 | — | Mossego 3 (83 łóż., 5 por.) + Mossego 17 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Busku-Zdroju | Busko-Zdrój | [6551662705-13](/szpitale/6551662705-13?widok=struktura) | 141 | — | Bohaterów Warszawy 67 (177 łóż., 11 por.) + Bohaterów Warszawy 106 (0 łóż.) |
| Szpital Specjalistyczny W Jaśle | Jasło | [6851950733-09](/szpitale/6851950733-09?widok=struktura) | 144 | — | Lwowska 22 (315 łóż., 12 por.) + Tadeusza Sroczyńskiego 2 (0 łóż., 1 por.) |
| Szpital W Szczecinku | Białogard | [6731857008-16](/szpitale/6731857008-16?widok=struktura) | 147 | — | Chopina 29 (4 łóż.) + Nowowiejskiego 7 (0 łóż., 1 por.) |
| Uniwersyteckie Centrum Kliniczne Im. Prof. K. Gibińskiego Śląskiego Un | Katowice | [9542274017-12](/szpitale/9542274017-12?widok=struktura) | 164 | — | Medyków 14 (408 łóż., 24 por.) + Medyków 18 (0 łóż.) |
| Wojewódzki Szpital Specjalistyczny Nr 5 Im. Św. Barbary W Sosnowcu | Sosnowiec | [6442876726-12](/szpitale/6442876726-12?widok=struktura) | 176 | — | Medyków 1 (534 łóż., 29 por.) + Medyków 2 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Kłobucku | Krzepice | [5741778741-12](/szpitale/5741778741-12?widok=struktura) | 189 | — | Szkolna 1 (50 łóż., 3 por.) + Częstochowska 1 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Myślenicach | Myślenice | [6811690668-06](/szpitale/6811690668-06?widok=struktura) | 195 | — | Szpitalna 2 (243 łóż., 23 por.) + Adama Mickiewicza 39 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Słupcy | Słupca | [6671534335-15](/szpitale/6671534335-15?widok=struktura) | 201 | — | Romualda Traugutta 7 (199 łóż., 3 por.) + gen. Władysława Sikorskiego 1 (0 łóż., 4 por.) |
| Szpital Powiatowy W Nowym Mieście Lubawskim | Nowe Miasto Lubawskie | [8771418440-14](/szpitale/8771418440-14?widok=struktura) | 202 | — | Mickiewicza 10 (84 łóż., 8 por.) + Kopernika 14D (0 łóż., 1 por.) |
| "Miedziowe Centrum Zdrowia" W Lubinie | Lubin | [6921009016-01](/szpitale/6921009016-01?widok=struktura) | 217 | — | Marii Skłodowskiej-Curie 54 (215 łóż., 21 por.) + Marii Skłodowskiej-Curie 52 (0 łóż., 4 por.) + Marii Skłodowskiej-Curie 60 (0 łóż., 24 por.) + Marii Skłodowskiej-Curie 56 (0 łóż.) + Marii Skłodowskiej-Curie 74 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Świętochłowicach W Restrukturyzacji | Świętochłowice | [6271669770-12](/szpitale/6271669770-12?widok=struktura) | 225 | — | Chorzowska 36 (243 łóż., 32 por.) + Chorzowska 34 (0 łóż., 1 por.) + Juliana Zubrzyckiego 36 (0 łóż., 6 por.) |
| Śląskie Centrum Chorób Serca W Zabrzu | Zabrze | [6482302807-12](/szpitale/6482302807-12?widok=struktura) | 231 | — | Marii Curie-Skłodowskiej 9 (293 łóż., 6 por.) + Szpitalna 17 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Siedlcach | Siedlce | [8212056050-07](/szpitale/8212056050-07?widok=struktura) | 234 | — | Generała Józefa Bema 22 (82 łóż.) + Księcia Józefa Poniatowskiego 26 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Pajęcznie | Pajęczno | [5741781186-05](/szpitale/5741781186-05?widok=struktura) | 239 | — | 1 Maja 13/15 (108 łóż., 1 por.) + Wiśniowa 7 (0 łóż.) + Wiśniowa 26 (0 łóż., 15 por.) |
| Icz Healthcare | Żywiec | [7010451363-12](/szpitale/7010451363-12?widok=struktura) | 247 | — | Żeromskiego 7 (30 łóż., 2 por.) + Sienkiewicza 52 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej | Świdnik | [7122483842-03](/szpitale/7122483842-03?widok=struktura) | 290 | — | Al. Lotników Polskich 18 (152 łóż., 1 por.) + Lotników Polskich 22 (0 łóż., 2 por.) + Bolesława Leśmiana 4 (0 łóż., 9 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Siedlcach | Siedlce | [8212056050-07](/szpitale/8212056050-07?widok=struktura) | 303 | — | Starowiejska 15 (231 łóż., 15 por.) + Młynarska 22 (0 łóż.) + Starowiejska 23 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Tomaszowie Lubelskim | Tomaszów Lubelski | [9211645721-03](/szpitale/9211645721-03?widok=struktura) | 307 | — | Aleje Grunwaldzkie 1 (277 łóż., 13 por.) + Aleje Grunwaldzkie 3 (0 łóż., 1 por.) + Lwowska 84 (0 łóż.) + Janusza Petera 1 (0 łóż., 2 por.) + Petera 1 (0 łóż., 13 por.) + dr. Janusza Petera 1 (0 łóż.) + Lwowska 77 (0 łóż., 3 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Kazimierzy Wielkiej | Kazimierza Wielka | [6621518794-13](/szpitale/6621518794-13?widok=struktura) | 312 | — | Partyzantów 12 (75 łóż., 12 por.) + Partyzantów 3 (0 łóż.) + Szkolna 22A (0 łóż., 2 por.) |
| Pomorski Ośrodek Diagnostyki Medycznej "Podimed" | Szczecinek | [6731280193-16](/szpitale/6731280193-16?widok=struktura) | 312 | — | Kościuszki 38-38B (10 łóż., 1 por.) + Jasna 2 (0 łóż.) + Kilińskiego 7 (0 łóż., 9 por.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Sierpcu | Sierpc | [7761482499-07](/szpitale/7761482499-07?widok=struktura) | 324 | — | Juliusza Słowackiego 32 (166 łóż., 4 por.) + Jana Matejki 1C (0 łóż.) + Juliusza Słowackiego 16 (0 łóż., 14 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej Nr 1 W Rzeszowie | Rzeszów | [8131501971-09](/szpitale/8131501971-09?widok=struktura) | 326 | — | Lubelska 6 (54 łóż., 13 por.) + Partyzantów 10A (0 łóż.) |
| Centrum Opieki Medycznej | Jarosław | [7921805707-09](/szpitale/7921805707-09?widok=struktura) | 346 | — | 3-go Maja 70 (319 łóż., 19 por.) + 3 Maja 41 (0 łóż.) + 3-go Maja 41 (0 łóż.) + Słoneczne 7 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Ministerstwa Spraw Wewn | Łódź | [7260004820-05](/szpitale/7260004820-05?widok=struktura) | 348 | — | Północna 42 (257 łóż., 32 por.) + Karola Anstadta 4 (0 łóż., 5 por.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Lesku | Lesko | [6881197430-09](/szpitale/6881197430-09?widok=struktura) | 352 | tak | Kochanowskiego 2 (115 łóż., 13 por.) + Kazimierza Wielkiego 4 (0 łóż., 1 por.) |
| Centrum Medyczne Im. Bitwy Warszawskiej 1920 R. W Radzyminie - Samodzi | Radzymin | [1251019581-07](/szpitale/1251019581-07?widok=struktura) | 358 | tak | Konstytucji 3 Maja 17 (35 łóż., 26 por.) + 11 Listopada 2 (0 łóż.) + Konstytucji 3 Maja 26 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Suchej Beskidzkiej | Sucha Beskidzka | [5521274352-06](/szpitale/5521274352-06?widok=struktura) | 359 | tak | Szpitalna 22 (304 łóż., 28 por.) + Kościelna 5 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Kłobucku | Kłobuck | [5741778741-12](/szpitale/5741778741-12?widok=struktura) | 366 | tak | 11 Listopada 5C (66 łóż., 7 por.) + Bohaterów Bitwy pod Mokrą 4 (0 łóż.) + Rómmla 4A (0 łóż., 1 por.) |
| Wojewódzkie Wielospecjalistyczne Centrum Onkologii I Traumatologii Im. | Łódź | [7292345599-05](/szpitale/7292345599-05?widok=struktura) | 380 | tak | Pabianicka 62 (740 łóż., 44 por.) + Ignacego Paderewskiego 13 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Bychawie | Bychawa | [7132450206-03](/szpitale/7132450206-03?widok=struktura) | 386 | tak | Marszałka Józefa Piłsudskiego 26/28/30 (84 łóż., 14 por.) + Szkolna 8 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Międzyrzecu Podlaskim | Międzyrzec Podlaski | [5381594357-03](/szpitale/5381594357-03?widok=struktura) | 398 | tak | Wiejska 13 (30 łóż., 9 por.) + Leśna 2A (0 łóż.) |
| Szpitale Tczewskie | Tczew | [5932526795-11](/szpitale/5932526795-11?widok=struktura) | 417 | tak | 30-go Stycznia 57/58 (186 łóż., 18 por.) + Wojska Polskiego 5 (0 łóż., 4 por.) |
| Zespół Opieki Zdrowotnej W Strzyżowie | Strzyżów | [8191014861-09](/szpitale/8191014861-09?widok=struktura) | 428 | tak | 700-lecia Strzyżowa 1 (134 łóż., 7 por.) + Parkowa 4 (0 łóż., 9 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Siemiatyczach | Siemiatycze | [5441295180-10](/szpitale/5441295180-10?widok=struktura) | 446 | tak | Szpitalna 8 (199 łóż., 14 por.) + 11 Listopada 26 (0 łóż., 10 por.) + Pałacowa 16 (0 łóż., 2 por.) |
| Szpital Powiatowy Gajda-Med | Pułtusk | [5681617967-07](/szpitale/5681617967-07?widok=struktura) | 450 | tak | Teofila Kwiatkowskiego 19 (181 łóż., 20 por.) + Polna 7 (0 łóż.) |
| Tomaszowskie Centrum Zdrowia | Tomaszów Mazowiecki | [7732419096-05](/szpitale/7732419096-05?widok=struktura) | 459 | tak | Jana Pawła II 35 (360 łóż., 18 por.) + Graniczna 63 (0 łóż., 5 por.) + Leona Witolda May'a 11/13 (0 łóż.) + Stolarska 21/27 (0 łóż.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej - Szpital W Ił | Iłża | [7961704266-07](/szpitale/7961704266-07?widok=struktura) | 460 | tak | Danuty Siedzikówny "Inki" 4 (103 łóż., 14 por.) + Bodzentyńska 17 (0 łóż., 6 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Szpital Powiatowy Im.Ed | Opoczno | [7681534113-05](/szpitale/7681534113-05?widok=struktura) | 475 | tak | Partyzantów 30 (164 łóż., 13 por.) + Piotrkowska 61 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej - Szpital Im.Dr. Józefa | Krynica-Zdrój | [7342631078-06](/szpitale/7342631078-06?widok=struktura) | 508 | tak | Józefa Ignacego Kraszewskiego 142 (117 łóż., 10 por.) + Józefa Ignacego Kraszewskiego 83 (0 łóż.) |
| Szpital Ogólny W Kolnie | Kolno | [2910050705-10](/szpitale/2910050705-10?widok=struktura) | 531 | tak | Wojska Polskiego 69 (109 łóż., 17 por.) + Teofila Kubraka 6 (0 łóż.) + Wojska Polskiego 34 (0 łóż.) |
| Szpital Powiatowy W Kętrzynie | Kętrzyn | [7421836030-14](/szpitale/7421836030-14?widok=struktura) | 551 | tak | Marii Curie-Skłodowskiej 2 (73 łóż., 6 por.) + Szkolna 1 (0 łóż.) |
| Szpital Powiatowy W Zawierciu | Zawiercie | [6491918293-12](/szpitale/6491918293-12?widok=struktura) | 557 | tak | Miodowa 14 (329 łóż., 9 por.) + Wojska Polskiego 55 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej | Mińsk Mazowiecki | [8221841618-07](/szpitale/8221841618-07?widok=struktura) | 579 | tak | Szpitalna 37 (155 łóż., 8 por.) + 1 PLM Warszawa 1 (0 łóż.) + Dąbrówki 10 (0 łóż., 1 por.) + Siennicka 17 (0 łóż.) |
| Powiatowe Centrum Medyczne. Szpital Powiatowy | Wieruszów | [9970128656-05](/szpitale/9970128656-05?widok=struktura) | 589 | tak | Warszawska 104 (95 łóż., 15 por.) + Mikołaja Kopernika 2A (0 łóż.) + Szkolna 1-3 (0 łóż.) |
| Uniwersyteckie Centrum Kliniczne Warszawskiego Uniwersytetu Medycznego | Warszawa | [5220002529-07](/szpitale/5220002529-07?widok=struktura) | 355 | — | Nowogrodzka 59 (135 łóż., 4 por.) + Emilii Plater 21 (0 łóż., 6 por.) + Tytusa Chałubińskiego 5 (0 łóż.) |
| Wielospecjalistyczny Szpital - Samodzielny Publiczny Zespół Opieki Zdr | Zgorzelec | [6151706942-01](/szpitale/6151706942-01?widok=struktura) | 357 | — | Stanisława Konarskiego 5B (91 łóż., 2 por.) + Warszawska 30 (0 łóż., 7 por.) + Stanisława Staszica 5 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej Szpital Uniwersytecki W | Kraków | [6751199442-06](/szpitale/6751199442-06?widok=struktura) | 403 | — | Macieja Jakubowskiego 2 (920 łóż., 40 por.) + Jakubowskiego 2 (0 łóż.) + Wielicka 265 (0 łóż.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Zwoleniu | Zwoleń | [8111522059-07](/szpitale/8111522059-07?widok=struktura) | 413 | — | Władysława Jagiełły 12 (75 łóż., 3 por.) + Al. Pokoju 5 (0 łóż., 16 por.) + Kościelna 7 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej | Kolbuszowa | [8141468382-09](/szpitale/8141468382-09?widok=struktura) | 416 | — | Kolejowa 3 (18 łóż., 1 por.) + Tyszkiewiczów 6 (0 łóż., 1 por.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Sejnach | Sejny | [8441784785-10](/szpitale/8441784785-10?widok=struktura) | 416 | — | Wojska Polskiego 60D (30 łóż., 8 por.) + Konarskiego 23 (0 łóż.) |
| Copernicus Podmiot Leczniczy | Gdańsk | [5833162278-11](/szpitale/5833162278-11?widok=struktura) | 422 | — | Al. Zwycięstwa 31/32 (34 łóż., 13 por.) + Zwycięstwa 39 (0 łóż., 6 por.) + Marii Skłodowskiej-Curie 2 (0 łóż., 2 por.) |
| Powiatowe Centrum Zdrowia | Poniatowa | [7171830083-03](/szpitale/7171830083-03?widok=struktura) | 425 | — | Fabryczna 18 (100 łóż., 6 por.) + Fabryczna 16C (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej Nr 1 W Rzeszowie | Rzeszów | [8131501971-09](/szpitale/8131501971-09?widok=struktura) | 433 | — | Rycerska 4 (280 łóż., 6 por.) + Klonowa 10A (0 łóż.) + Warszawska 20 (0 łóż.) |
| Powiatowe Centrum Zdrowia | Otwock | [5322044744-07](/szpitale/5322044744-07?widok=struktura) | 437 | — | Stefana Batorego 44 (149 łóż., 1 por.) + Karczewska 14/16 (0 łóż.) |
| Zespół Opieki Zdrowotnej We Włoszczowie - Szpital Powiatowy Im. Jana P | Włoszczowa | [6561855908-13](/szpitale/6561855908-13?widok=struktura) | 445 | — | Żeromskiego 28 (208 łóż., 21 por.) + Wiśniowa 23 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Puławach | Puławy | [7162238942-03](/szpitale/7162238942-03?widok=struktura) | 447 | — | Józefa Bema 1 (333 łóż., 12 por.) + Partyzantów 16 (0 łóż.) + Partyzantów 17 (0 łóż., 2 por.) + Kaniowczyków 1 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Sokołowie Podlaskim | Sokołów Podlaski | [8231422165-07](/szpitale/8231422165-07?widok=struktura) | 451 | — | Księdza Bosco 5 (197 łóż., 33 por.) + Sadowa 11 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej - Zespół Zakładów | Maków Mazowiecki | [7571286097-07](/szpitale/7571286097-07?widok=struktura) | 455 | — | Wincentego Witosa 2 (207 łóż., 28 por.) + Duńskiego Czerwonego Krzyża 7 (0 łóż.) |
| Zespół Opieki Zdrowotnej W Suchej Beskidzkiej | Maków Podhalański | [5521274352-06](/szpitale/5521274352-06?widok=struktura) | 473 | — | Al. Kasztanowa 17 (122 łóż., 3 por.) + 3 Maja 38 (0 łóż.) + Kościuszki 1 (0 łóż., 1 por.) + Rynek 8 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej W Kościanie | Kościan | [6981578284-15](/szpitale/6981578284-15?widok=struktura) | 476 | — | Ks. Prym. Stefana Wyszyńskiego 18 (27 łóż.) + Księdza Piotra Bączkowskiego 3 (0 łóż.) |
| Tomaszowskie Centrum Zdrowia | Tomaszów Mazowiecki | [7732419096-05](/szpitale/7732419096-05?widok=struktura) | 480 | — | Niska 14 (60 łóż., 2 por.) + Bartosza Głowackiego 11 (0 łóż.) + Jałowcowa 10 (0 łóż.) + Wiejska 29/31 (0 łóż.) |
| "Szpital Tucholski" | Tuchola | [5611455873-02](/szpitale/5611455873-02?widok=struktura) | 487 | — | Nowodworskiego 14-18 (144 łóż., 17 por.) + Kościuszki 16 (0 łóż., 1 por.) |
| Zachodnie Centrum Medyczne | Krosno Odrzańskie | [9261676422-04](/szpitale/9261676422-04?widok=struktura) | 506 | — | Piastów 3 (67 łóż., 8 por.) + Sienkiewicza 2A (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Puławach | Puławy | [7162238942-03](/szpitale/7162238942-03?widok=struktura) | 507 | — | Hugona Kołłątaja 51 (50 łóż., 1 por.) + Jaworowa 1 (0 łóż.) + Jaworowa 3 (0 łóż.) + Jaworowa 5 (0 łóż.) |
| Samodzielny Publiczny Zakład Opieki Zdrowotnej W Łukowie | Łuków | [8251711719-03](/szpitale/8251711719-03?widok=struktura) | 509 | — | Doktora Andrzeja Rogalińskiego 3 (393 łóż., 29 por.) + Adama Antoniego Kryńskiego 10 (0 łóż.) + Partyzantów 10 (0 łóż.) + Partyzantów 15 (0 łóż.) |
| Płocki Zakład Opieki Zdrowotnej | Płock | [7742824705-07](/szpitale/7742824705-07?widok=struktura) | 534 | — | Tysiąclecia 13 (51 łóż., 3 por.) + Ignacego Łukasiewicza 11 (0 łóż.) + Królowej Jadwigi 4 (0 łóż., 1 por.) + Miodowa 2 (0 łóż., 19 por.) |
| Arion Szpitale W Restrukturyzacji | Biłgoraj | [7123194985-03](/szpitale/7123194985-03?widok=struktura) | 535 | — | dr. Stanisława Pojaska 5 (236 łóż., 21 por.) + "Wira" Bartoszewskiego 10 (0 łóż.) + Tadeusza Kościuszki 98 (0 łóż.) + Henryka Sienkiewicza 6 (0 łóż.) |
| Miejskie Centrum Medyczne Im. Dr.Karola Jonschera W Łodzi | Łódź | [7282289592-05](/szpitale/7282289592-05?widok=struktura) | 538 | — | Milionowa 14 (287 łóż., 12 por.) + Łęczycka 23 (0 łóż.) |
| Samodzielny Publiczny Zespół Zakładów Opieki Zdrowotnej W Żurominie | Żuromin | [5110088286-07](/szpitale/5110088286-07?widok=struktura) | 563 | — | Szpitalna 56 (160 łóż., 20 por.) + Wyzwolenia 12 (0 łóż.) |
| Samodzielny Publiczny Zespół Opieki Zdrowotnej We Włodawie | Włodawa | [5651337789-03](/szpitale/5651337789-03?widok=struktura) | 569 | — | Al. Józefa Piłsudskiego 64 (167 łóż., 9 por.) + Al. Józefa Piłsudskiego 66 (0 łóż., 10 por.) + Modrzewskiego 24 (0 łóż.) |


## 4. Adresy bez współrzędnych (108, w szpitalach z kilkoma adresami w tym mieście)

| Karta | Adres | Łóżka |
|---|---|---:|
| 6121542507-01 | Słowiańska 7, Zgorzelec | 0 |
| 6151706942-01 | Warszawska 37 A, Zgorzelec | 0 |
| 8842201447-01 | 27-29, Świdnica | 0 |
| 8942814132-01 | Zatorska 55A, Wrocław | 0 |
| 8942814132-01 | Łowiecka 24, Wrocław | 0 |
| 8981816856-01 | Tytusa Chałubińskiego 1A, Wrocław | 0 |
| 8992228100-01 | Michała Kleofasa Ogińskiego 12, Jelenia Góra | 0 |
| 8992228100-01 | Jarosława Iwaszkiewicza 7, Legnica | 0 |
| 8992228956-01 | Obornicka 108, Wrocław | 0 |
| 9111847075-01 | Oleśnicka 25, Syców | 0 |
| 9880267118-01 | Komuny Paryskiej 19, Wołów | 0 |
| 5571520586-02 | Tadeusza Kościuszki 3A, Mogilno | 0 |
| 8741484403-02 | Wyspiańskiego 6, Brodnica | 0 |
| 8762008352-02 | Szpitalna 6/8, Grudziądz | 0 |
| 8883117873-02 | Obrońców Wisły 1920 r. 21, Włocławek | 0 |
| 9561949580-02 | Adama Mickiewicza 24, Toruń | 0 |
| 5641475805-03 | Okrzei 17, Krasnystaw | 50 |
| 5651337789-03 | Piłsudskiego 66, Włodawa | 0 |
| 7122410820-03 | aleje Racławickie 9, Lublin | 0 |
| 7132450206-03 | Marszałka Józefa Piłsudskiego 28, Bychawa | 0 |
| 7162238942-03 | Skłodowskiej 10, Puławy | 0 |
| 7162270294-03 | 2 Pułku "Kraków" 5, Dęblin | 0 |
| 7162270294-03 | Szpitalna 2.., Dęblin | 59 |
| 7171830083-03 | Kolejowa 13, Opole Lubelskie | 0 |
| 7171830083-03 | Przemysłowa 4B, Opole Lubelskie | 0 |
| 8251711719-03 | 3, Gręzówka | 0 |
| 8251711719-03 | 35A, Gręzówka | 0 |
| 8251711719-03 | Tadeusza Kościuszki 2A, Łuków | 0 |
| 5741781186-05 | Sienkiewicza 7, Pajęczno | 0 |
| 7251019093-05 | Prezydenta Gabriela Narutowicza 100, Łódź | 0 |
| 7272392503-05 | Mazowiecka 6, Łódź | 0 |
| 7282246128-05 | Pankiewicza 16, Łódź | 0 |
| 7312002395-05 | Ostatnia 15A, Pabianice | 0 |
| 7681534113-05 | Wojciecha Kossaka 1A, Opoczno | 0 |
| 5250008057-06 | Eliasza Radzikowskiego 152, Kraków | 0 |
| 5512124676-06 | Karmelicka 5., Wadowice | 0 |
| 7342608458-06 | Młyńska 5., Nowy Sącz | 392 |
| 8691663456-06 | Bartosza Głowackiego 57.., Brzesko | 0 |
| 8691663456-06 | Gen. Leopolda Okulickiego 2.., Brzesko | 0 |
| 8691663456-06 | Królowej Jadwigi 18.., Brzesko | 0 |
| 8691663456-06 | Legionów Piłsudskiego 23.., Brzesko | 0 |
| 8691663456-06 | Piastowska 2.., Brzesko | 0 |
| 8691663456-06 | Tadeusza Kościuszki 68,, Brzesko | 195 |
| 8691663456-06 | Szkolna 7.., Jadowniki | 0 |
| 8691663456-06 | Środkowa 2.., Jadowniki | 0 |
| 9451932621-06 | Prądnicka 37, Kraków | 221 |
| 1251019581-07 | Wołomińska 208, Radzymin | 0 |
| 5214004558-07 | Mickiewicza 8, Ciechanów | 0 |
| 5250009387-07 | Goplańska 35U, Warszawa | 0 |
| 5322044744-07 | Juliusza Słowackiego 4/10, Otwock | 0 |
| 5322044744-07 | Majowa 17/19, Otwock | 0 |
| 5691426619-07 | Anny Dobrskiej 1,, Mława | 149 |
| 5691426619-07 | Plac Wolności 35A, Strzegowo | 0 |
| 7742824705-07 | Dąbrowskiego 1, Płock | 0 |
| 7742824705-07 | Kobylińskiego 25, Płock | 0 |
| 7742824705-07 | Padlewskiego 2, Płock | 0 |
| 8212056050-07 | Bema 22, Siedlce | 40 |
| 8231422165-07 | Sokołowska 64, Skibniew-Podawce | 0 |
| 8241545030-07 | Szkolna 18, Łochów | 0 |
| 8381843603-07 | Ludwika Waryńskiego 19, Żyrardów | 0 |
| 7471571941-08 | MOSSORA 1, Brzeg | 0 |
| 7481415846-08 | Zakonna 1, Głubczyce | 0 |
| 7491790304-08 | Grzegorza Piramowicza 30, Kędzierzyn-Koźle | 0 |
| 7542605915-08 | ks. Bolesława Domańskiego 68, Opole | 0 |
| 5482277894-09 | ks. Józefa Jałowego 8A, Rzeszów | 0 |
| 6871640438-09 | Konarskiego 8, Sanok | 0 |
| 6871640438-09 | Lipińskiego 10, Sanok | 0 |
| 7941527016-09 | 9 A, Zarzecze | 0 |
| 8131501971-09 | Klementyny Hoffmanowej 8 A, Rzeszów | 0 |
| 8132919313-09 | SZOPENA, Rzeszów | 0 |
| 8141468382-09 | Grunwaldzka 4 ., Kolbuszowa | 89 |
| 8141468382-09 | Tadeusza Kościuszki 2, Kolbuszowa | 0 |
| 8141468382-09 | Księdza Sokoła 6, Wilcza Wola | 0 |
| 8161452585-09 | Plac Mariacki 9, Leżajsk | 0 |
| 8171750893-09 | 17, Mielec | 0 |
| 8181429388-09 | Księdza Kardynała Stefana Wyszyńskiego 54., Ropczyce | 0 |
| 8181429388-09 | Stanisława Konarskiego 5, Ropczyce | 0 |
| 2910050705-10 | Stanisława Milewskiego 36, Kolno | 0 |
| 5431771354-10 | Piłsudskiego 10, Hajnówka | 0 |
| 5431771354-10 | Piłsudskiego 7, Hajnówka | 0 |
| 8441784785-10 | Wileńska 45, Sejny | 0 |
| 9661502648-10 | Białówny 11, Białystok | 0 |
| 5792133296-11 | 500-lecia 23, Malbork | 0 |
| 5792133296-11 | Al. Armii Krajowej 105/106.., Malbork | 122 |
| 5792133296-11 | Juliusza Słowackiego 71, Malbork | 0 |
| 5932526795-11 | Witosa 10, Gniew | 0 |
| 5741778741-12 | Krzysztofa Kamila Baczyńskiego 2, Kłobuck | 0 |
| 5741778741-12 | Szkolna 1, Rębielice Królewskie | 0 |
| 5741778741-12 | Golce 72, Truskolasy | 0 |
| 6491918293-12 | Miodowa 1, Zawiercie | 0 |
| 6550000238-13 | 1 Maja 3, Busko-Zdrój | 108 |
| 6550000238-13 | 1 Maja 39, Busko-Zdrój | 35 |
| 6551662705-13 | Rehabilitacyjna 1, Busko-Zdrój | 0 |
| 6621518794-13 | 1 Maja 3, Kazimierza Wielka | 0 |
| 9591291292-13 | Artwińskiego 1, Kielce | 0 |
| 7122410820-14 | aleje Racławickie 9, Lublin | 0 |
| 7431641687-14 | Suwalska 3A, Giżycko | 0 |
| 8491373268-14 | Wojska Polskiego 3, Orzysz | 0 |
| 2090003114-15 | Sportowa 9A, Środa Wielkopolska | 0 |
| 6222256387-15 | 20, Ostrów Wielkopolski | 0 |
| 6671534335-15 | Sikorskiego 1, Słupca | 0 |
| 6971598635-15 | Kiepury 45., Leszno | 193 |
| 6981578284-15 | Szpitalna 7., Kościan | 241 |
| 7631439453-15 | Wojska Polskiego 73., Krzyż Wielkopolski | 0 |
| 7631439453-15 | Stanisława Staszica 9, Trzcianka | 0 |
| 7792033466-15 | Grunwaldzka 16, Poznań | 0 |
| 4990367137-16 | Królowej Jadwigi 26, Darłowo | 0 |
| 8551583467-16 | Powstańców Śląskich 2, Świnoujście | 0 |
