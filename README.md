# Rezidența Arțar: demo 3D pentru un bloc de locuințe

Un site static care prezintă un bloc inventat ca experiență 3D în browser: o deschidere cu titlu mare peste terenul gol, apoi construcția pas cu pas la scroll (de la organizarea șantierului și săpătură până la amenajările exterioare), etajele se desfac, un etaj se vede de sus cu apartamentele colorate după stare, fiecare apartament are fișă cu preț și plan 2D, se poate face o plimbare la persoana întâi prin apartament, iar la final e un tabel de disponibilitate cu filtre.

**Totul vine dintr-un singur fișier: `data/bloc.json`.** Volumul clădirii, pereții, ferestrele, balcoanele, mobila, peisajul, planurile 2D și tabelul sunt generate din date. Pentru un bloc real se înlocuiesc datele, nu codul.

## Cum îl pornești local

Site-ul citește `data/bloc.json` cu `fetch`, deci trebuie servit printr-un server (nu merge deschis direct ca fișier).

```bash
cd imobiliar-demo
python -m http.server 8765
```

Apoi deschide <http://localhost:8765/>. Orice server static merge (de exemplu `npx serve`). Pe GitHub Pages se urcă folderul ca atare, fără build.

Nu există pas de build și nici framework. three.js (versiunea fixată 0.169.0) se încarcă de pe jsDelivr, fontul Archivo de pe Google Fonts, deci e nevoie de internet la prima încărcare.

### Fișiere

| Fișier | Rol |
| --- | --- |
| `index.html` | Structura paginii și secțiunile poveștii |
| `css/style.css` | Tot stilul (telefon de la 380 px până la desktop) |
| `js/layout.js` | Geometria în plan: pereți, uși, ferestre, balustrade, mobilier (fără 3D) |
| `js/scene.js` | Vizualizatorul 3D: lumini, cameră, etapele construcției, secțiunea prin etaj, scara de calitate |
| `js/model3d.js` | Etajele, acoperișul și peisajul, împărțite pe straturile construcției |
| `js/santier.js` | Șantierul: groapa, fundația, gardul, containerele, materialele, macaraua, schela, praful |
| `js/etape.js` | Calendarul etapelor citit din `bloc.json` (`etape`) |
| `js/kit.js` | Funcții de geometrie și materialul cu „tăiere” folosit la apariția elementelor |
| `js/interior.js` | Interiorul detaliat pentru plimbare (texturi, plinte, uși, lumină caldă) |
| `js/plan2d.js` | Planul 2D al apartamentului, desenat în SVG din aceleași date |
| `js/walk.js` | Plimbarea la persoana întâi, cu coliziuni |
| `js/app.js` | Povestea la scroll, fișa apartamentului, formularul, tabelul |
| `js/icons.js` | Câteva iconițe Tabler (licență MIT) puse direct în cod |
| `_test/verifica.mjs` | Test automat cu Playwright care face capturile din `_shots/` |
| `_test/galerie.mjs` | Capturi ale galeriei de randări din fișă (telefon și desktop) |
| `_test/server.py` | Server static fără cache, pentru teste (`python _test/server.py 8792`) |
| `img/tex/` | Texturi mici CC0 pentru plimbare (vezi `render/ATRIBUIRI.md`) |
| `img/randari/` | Randările fotorealiste (mari și `mic/` pentru miniaturi), generate de `render/` |
| `render/` | Scripturile care fac randările din `data/bloc.json` (vezi „Randări fotorealiste”) |

## Etapele construcției (`etape`)

Povestea de la scroll urmează etapele reale ale unui bloc cu structură în cadre de beton armat. Fiecare etapă din `bloc.json` are:

| Câmp | Ce înseamnă |
| --- | --- |
| `id` | Identificator scurt |
| `nume` | Numele afișat mare în timpul etapei („Structura de rezistență”) |
| `descriere` | Una-două propoziții despre ce se face |
| `arata` | Straturile care apar în această etapă, în ordine |
| `ascunde` | Straturile care dispar (de exemplu macaraua sau gardul) |
| `temporar` | Straturile care apar la începutul etapei și pleacă la final (schela) |
| `pondere` | Cât de lungă e etapa la scroll (implicit 1) |

Straturile pe care le cunoaște modelul: `pamant` (pământ în zona de lucru), `gard`, `containere`, `materiale`, `macara`, `groapa`, `praf`, `egalizare`, `armatura`, `radier`, `elevatii`, `hidroizolatie`, `umplutura`, `structura` (planșee, stâlpi, grinzi, nucleul scării și al liftului, etaj cu etaj), `zidarie`, `acoperis`, `tamplarie`, `instalatii`, `fatada`, `schele`, `finisaje`, `amenajari` (gazon, alei, copaci, mașini, loc de joacă), `acoperisVerde`. Un strat pe care nicio etapă nu-l numește apare la final.

Elementele cresc continuu, nu apar brusc: un plan de tăiere urcă prin perete sau mobilă, iar betonul se toarnă dintr-o parte în alta și se „usucă” (trece de la gri închis la gri deschis). Fețele tăiate sunt colorate plin, ca într-o secțiune de arhitectură.

Etapele din exemplu și sursele consultate pentru ordinea lor:

1. Organizare de șantier: împrejmuire, containere, depozite, macara-turn.
2. Trasare și săpătură generală.
3. Beton de egalizare, armare și radier.
4. Elevații, hidroizolație și umplutură.
5. Structura de rezistență: stâlpi, grinzi și planșee turnate etaj cu etaj.
6. Zidărie de închidere și compartimentări.
7. Acoperiș terasă și hidroizolație.
8. Tâmplărie (ferestre, uși de balcon, vitrine).
9. Instalații (coloane, calorifere, sanitare, electrice).
10. Termosistem și fațadă (cu schelă).
11. Finisaje interioare (tencuieli, zugrăveli, pardoseli, mobilier).
12. Amenajări exterioare.

Surse (consultate în noiembrie 2026): [Construcție bloc în București, brig.ro](https://brig.ro/constructie-bloc/bucuresti) (etape, durate și ponderea instalațiilor la un bloc P+4); [Cele mai importante etape în construcția unei case, infocontact.ro](https://www.infocontact.ro/cele-mai-importante-etape-in-constructia-unei-case-si-cat-costa-acestea/) (organizare, săpătură, fundație, structură, acoperiș, finisaje); proiecte de diplomă pentru blocuri cu schelet din beton armat monolit în [repozitoriul UTM](https://repository.utm.md/handle/5014/32191) (fișa tehnologică: fundații, cofrare, armare, betonare, zidărie, finisaje; egalizare C8/10, hidroizolație bituminoasă la infrastructură); [Curs general de construcții, mec.gov.md](https://mec.gov.md/sites/default/files/f.03.o.011_curs_general_de_constructii_2016-12-14_modificat.pdf). Ordinea e cea tipică; un șantier real poate suprapune etapele (de exemplu instalațiile încep în timpul zidăriei).

### Șantierul (`santier`)

| Câmp | Ce înseamnă |
| --- | --- |
| `zonaLucru` | Cât de departe de clădire e gardul de șantier (m) |
| `adancimeSapatura` | Adâncimea gropii de fundație (m) |
| `poarta` | Poarta din gard: `x` (centrul, pe latura dinspre stradă) și `latime` |
| `macara` | Macaraua-turn: `x`, `y`, `inaltime`, `brat`, `contraBrat` |
| `containere` | Listă: `x`, `y`, `rot`, opțional `etaj` (1 = pus peste altul) și `culoare` |
| `materiale` | Listă: `tip` (`caramizi`, `armatura`, `cofraje`, `nisip`), `x`, `y`, opțional `rot`, `paleti` |
| `schele` | `distanta` față de fațadă (m) |

## Sistemul de coordonate

Toate dimensiunile sunt în **metri**, în plan: `x` crește spre est, `y` crește spre nord. Originea e un colț al clădirii (în exemplu, colțul sud-vest). Un dreptunghi se scrie `[x, y, lățime, adâncime]`, unde `(x, y)` e colțul din stânga jos (sud-vest). Oriunde se acceptă `dreptunghi` se poate folosi și `poligon`: o listă de puncte `[[x, y], ...]` în ordine.

Pereții se generează pe marginile camerelor (axele pereților). Ușile, golurile și ferestrele se pun automat, după regulile de mai jos.

## Câmpurile din `data/bloc.json`

### `proiect`

| Câmp | Ce înseamnă |
| --- | --- |
| `nume` | Numele proiectului (titlu, bară de sus, formular) |
| `subtitlu` | Fraza de sub titlu în prima secțiune |
| `adresa` | Adresa (informativ) |
| `dezvoltator` | Numele dezvoltatorului (informativ) |
| `finalizare` | Termenul de finalizare afișat în prima secțiune |
| `moneda` | Moneda prețurilor (afișarea folosește EUR) |
| `notaPret` | Nota de sub tabel; dacă conține „fără TVA”, fișa scrie asta lângă prețul pe m² |
| `contact.telefon`, `contact.email` | Date de contact (informativ) |

### `cladire`

| Câmp | Ce înseamnă |
| --- | --- |
| `amprenta` | Poligonul clădirii principale. E și conturul plăcilor (planșeelor) tuturor etajelor |
| `inaltimeEtaj` | Înălțimea de la o placă la următoarea (m), de exemplu `3.0` |
| `grosimePlaca` | Grosimea plăcii (m) |
| `grosimePereteExterior`, `grosimePereteInterior` | Grosimea pereților (m) |
| `cotaParter` | Cât e ridicat parterul față de teren (soclul), în metri |
| `nord` | Unghiul nordului față de axa `y` a planului, în grade (rotește săgeata din plan) |
| `fatada.culori` | Materialele: `tencuiala`, `metal`, `lemn`, `soclu`, `sticla`, `rame` (culori hex) |
| `fatada.ferestre` | Pentru fiecare tip de cameră: `latime` (m), `parapet` (înălțimea de la pardoseală, m) și opțional `inaltime`. Un perete exterior lung primește automat două ferestre |
| `fatada.lamele` | Lamele verticale (de lemn) în fața fațadei: `etaje` (listă de niveluri), `de` și `pana` (capetele segmentului în plan), `pas`, `latime`, `adancime`, `distanta` față de fațadă, `material` |
| `acoperis.tip` | `verde` (sedum) sau `terasa` (pietriș) |
| `acoperis.inaltimeAtic` | Înălțimea aticului (m) |
| `acoperis.terasa` | Dreptunghi cu deck de lemn pe acoperiș |
| `acoperis.panouriSolare` | `dreptunghi`, `randuri`, `coloane` pentru panourile fotovoltaice |
| `acoperis.iesireScara` | `true` pune ieșirea casei scării pe acoperiș |
| `spatiiComune` | Spațiile comune implicite pentru toate etajele (vezi mai jos) |
| `intrareBloc` | Intrarea în bloc: `etaj`, `punct` (pe un perete exterior), `latime`, `copertina` (`dreptunghi`, `inaltime`) |

Un **spațiu comun** are: `id`, `nume`, `tip` (`coridor`, `scara`, `comercial`), `dreptunghi` sau `poligon`, opțional `deschideri` (listă de `{ punct, latime, tip: "gol" | "usa" }`), pentru `scara` și `scara` + `lift` (dreptunghiuri), iar pentru spații vitrate `vitrat: true` (pereții exteriori devin vitrine).

### `etaje`

Lista nivelurilor, de jos în sus.

| Câmp | Ce înseamnă |
| --- | --- |
| `nivel` | 0 pentru parter, 1, 2, ... |
| `nume`, `scurt` | Numele afișat („Etajul 2”) și eticheta scurtă din comutator („2”) |
| `amprenta` | Opțional: conturul pereților exteriori ai acestui etaj, dacă diferă de `cladire.amprenta`. La parter face retrageri (intrare acoperită, arcadă pe stâlpi); la ultimul etaj face etajul retras. Unde placa iese în afara amprentei, se pune automat balustradă de sticlă |
| `stalpi` | Opțional: puncte `[x, y]` pentru stâlpi rotunzi (pilotis) |
| `material` | Opțional: materialul pereților exteriori (`tencuiala` sau `metal`) |
| `spatiiComune` | Opțional: înlocuiește spațiile comune implicite pe acest etaj |
| `terase` | Opțional: terase comune cu deck (`nume`, `dreptunghi`) |

### `planuri`

Planuri tip, refolosite de mai multe apartamente (un bloc real are aceleași planuri pe mai multe etaje). Cheia e numele planului (`"S1"`, `"PH1"` ...). Un plan are:

| Câmp | Ce înseamnă |
| --- | --- |
| `tip` | Textul afișat: „Garsonieră”, „2 camere”, „Penthouse” ... |
| `numarCamere` | Număr de camere (folosit la filtre) |
| `orientare` | „Sud”, „Nord-Est” ... |
| `suprafataUtila` | Suprafața utilă în m². Dacă lipsește, e suma camerelor |
| `intrare` | Punctul `[x, y]` al ușii de intrare, pe peretele dinspre hol |
| `camere` | Lista camerelor (vezi mai jos) |
| `contur` | Opțional: conturul apartamentului; implicit se calculează din camere |

O **cameră** are:

| Câmp | Ce înseamnă |
| --- | --- |
| `id` | Identificator scurt în apartament (`zi`, `hol`, `dorm1` ...) |
| `nume` | Numele afișat în plan și în fișă |
| `tip` | `living`, `dormitor`, `garsoniera`, `bucatarie`, `baie`, `hol`, `dressing`. Hotărăște pardoseala, fereastra și mobila |
| `dreptunghi` / `poligon` | Forma camerei în metri |
| `suprafata` | Suprafața utilă în m² (dacă lipsește, se calculează din formă) |
| `legatura` | `id`-ul camerei în care se deschide ușa. Ușa se pune automat pe peretele comun |
| `deschisa` | `true` pentru trecere deschisă (de exemplu bucătărie deschisă spre living), fără ușă |

### `apartamente`

| Câmp | Ce înseamnă |
| --- | --- |
| `id` | Numărul apartamentului, afișat peste tot |
| `etaj` | Nivelul (`0` = parter) |
| `plan` | Cheia unui plan din `planuri`. Orice câmp din plan poate fi suprascris direct în apartament (inclusiv `camere`), deci un apartament unicat se poate descrie complet fără plan |
| `pret` | Prețul (număr) |
| `status` | `disponibil`, `rezervat` sau `vandut` |
| `balcon` | Spațiul exterior, diferit de la etaj la etaj: `tip` (`consola` = balcon în consolă cu placă proprie, `terasa` = terasă pe placa etajului de dedesubt, `gradina` = grădină la parter cu gard viu și patio), `dreptunghi`, `camera` (id-ul camerei cu ușa de balcon), `parapet` (`sticla`, `metal`, `lemn`), `suprafata` |
| `nota` | Opțional, text liber |
| `randari` | Opțional: randările fotorealiste ale acestui apartament (vezi mai jos). Dacă lipsește, fișa nu arată galeria. Se pune pe apartament, nu pe plan, pentru că mobila diferă de la un apartament la altul |

O **randare** din `randari` are:

| Câmp | Ce înseamnă |
| --- | --- |
| `src` | Calea imaginii mari, de exemplu `img/randari/ph16-zi.jpg` (1600×1000). Numele fișierului e și id-ul randării în `render/randeaza.py` |
| `mic` | Opțional: miniatura din galerie; implicit `img/randari/mic/<același nume>` (640×400) |
| `titlu` | Legenda afișată sub imagine |
| `camera`, `tinta` | Poziția camerei și punctul spre care privește, `[x, y, z]` în metri (aceleași coordonate ca planul; `z` de la pardoseala etajului, ochiul e pe la 1,5 m) |
| `focala` | Distanța focală echivalentă full-frame, în mm (20–28 pentru interioare) |
| `usiInchise` | Opțional, `true`: ușile interioare apar închise (altfel sunt deschise la 90°, ca în plan) |
| `tip` | Opțional, `"ansamblu"`: vedere de sus, fără tavan, pe fundal neutru |
| `inclinare` | Opțional, `true`: camera se poate înclina (implicit verticalele rămân verticale, încadrarea se face cu decalaj de obiectiv) |
| `expunere`, `corectieExpunere` | Opțional: expunere fixă în trepte, sau corecție față de expunerea calculată automat |

Mobila se așază automat după tipul și mărimea camerei, ocolind ușile și ferestrele. Așezarea variază de la un apartament la altul (pat, canapea în L sau dreaptă, masă rotundă sau dreptunghiulară, culori), dar e mereu aceeași pentru același apartament, pentru că pornește de la `id`-ul lui.

### `amplasament`

| Câmp | Ce înseamnă |
| --- | --- |
| `seed` | Număr care hotărăște variațiile aleatoare (mărimi, rotiri, culori, arbuști). Alt număr, altă variantă, mereu reproductibilă |
| `teren` | Zona de teren `[x, y, lățime, adâncime]` |
| `gazon`, `pavaj`, `asfalt`, `trotuare` | Liste de dreptunghiuri |
| `alei` | Alei curbe: `{ latime, puncte: [[x, y], ...] }`, trasate ca o curbă lină prin puncte |
| `parcare` | `{ x, y, locuri, latimeLoc, adancimeLoc, ocupate: [indici] }`; mașinile au trei forme și culori diferite |
| `copaci` | `{ x, y, h, tip }`, cu `tip` = `foios`, `conifer`, `columnar`, `mesteacan` |
| `arbusti` | `{ numar, zone: [dreptunghiuri], evita: [dreptunghiuri] }`, împrăștiați după `seed`, ferindu-se de alei și clădire |
| `locJoaca` | `{ dreptunghi }`: nisip, leagăn, tobogan |
| `banci` | `[x, y, rotație]` |
| `rasteleBiciclete` | `[x, y, rotație, locuri]` |
| `stalpiIluminat` | `[x, y]` |
| `vecini` | Clădiri vecine ca volume gri: `{ dreptunghi, inaltime }` |

## Cum adaptezi demo-ul pentru un bloc real

1. Pune planșele de arhitectură pe o grilă în metri, cu originea într-un colț al clădirii.
2. Scrie `cladire.amprenta` și, unde e cazul, `amprenta` pe etaje (parter retras, etaj retras).
3. Descrie fiecare plan tip ca listă de camere dreptunghiulare (pereții ies pe marginile lor), cu `legatura` pentru uși și `intrare` pentru ușa de apartament.
4. Listează apartamentele cu etaj, plan, preț, stare și balcon.
5. Ajustează culorile fațadei, ferestrele și peisajul.
6. Deschide site-ul; avertismentele din consolă („Deschidere fără perete”, „Camere fără perete comun”) arată ce coordonate nu se potrivesc.

## Randări fotorealiste

Imaginile din galeria fișei (`img/randari/`) sunt randări Blender Cycles făcute din **același** `data/bloc.json`. Pereții, ușile, ferestrele, balconul și poziția fiecărei piese de mobilier nu sunt redesenate: `render/exporta-layout.mjs` rulează chiar `js/layout.js` al site-ului și scrie geometria calculată în `render/layout/<id>.json`, iar `render/randeaza.py` construiește din ea scena 3D la scară reală (pereți cu grosime, tocuri, geamuri, glafuri, plinte, perdele), pune mobilierul și randează camerele definite în `randari`.

| Fișier | Rol |
| --- | --- |
| `render/descarca_assets.py` | Descarcă resursele CC0 de pe Poly Haven (HDRI, texturi, modele) în `render/assets/` (cam 150 MB, nu se urcă pe site) |
| `render/ATRIBUIRI.md` | Lista resurselor folosite, cu autori și linkuri |
| `render/exporta-layout.mjs` | Geometria apartamentului, calculată cu `js/layout.js` |
| `render/randeaza.py` | Scena Blender și randarea (Cycles, GPU CUDA dacă există, altfel CPU) |
| `render/comprima.py` | Imaginile pentru site: JPEG 1600×1000 (250–450 KB) și miniaturi 640×400 |

```bash
python -I render/descarca_assets.py                       # o singură dată
blender -b --factory-startup -P render/randeaza.py -- --apt 16 --no-jpg
blender -b --factory-startup -P render/randeaza.py -- --apt 16 --shot ph16-baie --fast   # previzualizare rapidă
python -I render/comprima.py
```

Mobila se construiește după tipul din plan: unele piese sunt modele Poly Haven (fotolii, scaune, măsuțe, comoda TV, plante, lampă, tablouri, obiecte decorative), restul (canapele, paturi, dulapuri, bucătării, obiecte sanitare) sunt modelate procedural, cu teșituri și materiale PBR. Lumina e un HDRI de zi plus un soare cu umbre moi, cu portaluri de lumină în ferestre; expunerea se calculează automat pentru fiecare cadru, cu transformarea AgX. Un cadru de 1600×1000 la 256 de eșantioane durează câteva minute pe o placă video GTX 1060.

## Regia paginii

- **Deschiderea:** camera zboară de sus, de departe, peste terenul gol, unde conturul viitorului bloc e trasat cu alb pe iarbă. Titlul mare apare cuvânt cu cuvânt. Butonul „Sari la apartamente” duce direct la plan.
- **Construcția:** numele etapei apare mare în card, cu bara de progres împărțită pe etape (lungimea fiecărui segment urmează `pondere`). Macaraua se rotește și ridică alternativ paleți de cărămidă sau bena de beton, schela urcă la fațadă și pleacă la final, iar praful (puține particule) apare doar la săpătură. „Sari peste construcție” duce la etaje.
- **Trecerile:** camera nu sare între scene. Construcția se termină cu clădirea văzută din colțul în care încep etajele desfăcute, iar de acolo se rotește lin spre planul de sus și spre apartament.
- **Finalul:** un cadru cu titlu mare, numărul de locuințe disponibile, prețul de pornire și două acțiuni: „Vezi disponibilitatea” și „Cere ofertă”. Textele vin din `proiect` și `apartamente`.
- Lumina e una singură, de zi, constantă pe toată pagina.

## Plimbarea prin apartament

Interiorul se construiește doar când vizitatorul intră în modul plimbare: pereți tencuiți, parchet, gresie, faianță în baie, plinte, tocuri și foi de ușă deschise, glafuri, calorifere, tavan, umbre de contact sub mobilă și lumină caldă de după-amiază prin ferestre. Texturile sunt mici (512 px, în total circa 550 KB) și se încarcă abia atunci. Umbrele soarelui sunt limitate la zona apartamentului, deci rămân clare și ieftine.

## Calitate și performanță

În bara de sus, butonul „Calitate” arată nivelul curent și îl schimbă la fiecare apăsare: auto, înaltă, medie, scăzută. În modul auto, pagina măsoară timpul pe cadru (mediana a 75 de cadre randate unul după altul) și coboară un nivel dacă mediana trece de 24 ms (sub ~40 de cadre pe secundă). Nu urcă singură.

| Nivel | Rezoluție (raport de pixeli) | Umbre | Particule (praf) | Contururi |
| --- | --- | --- | --- | --- |
| înaltă | până la 1,75 (desktop) sau 2 (telefon) | da, hartă 2048 | toate | da |
| medie (implicit pe telefon) | până la 1,5 | da, hartă 1024 | jumătate | da |
| scăzută | 1 | nu | fără | nu |

Imaginea se redesenează doar când se schimbă ceva (scroll, animație, interacțiune); când pagina stă, GPU-ul nu lucrează.

## Detalii tehnice

- three.js 0.169.0 prin import map, fără build. Geometria fiecărui etaj e unită într-un mesh pe strat de construcție (planșeu, structură, zidărie, fațadă, tâmplărie, instalații, finisaje), deci câteva apeluri de desenare pe etaj; copacii, arbuștii, mașinile și stâlpii de iluminat sunt instanțiate.
- Apariția elementelor folosește două planuri de tăiere în spațiul lumii pentru fiecare material (unul orizontal care urcă, unul vertical care mătură) și un shader mic care colorează plin fețele tăiate. Nicio geometrie nu e turtită la înălțime zero (vezi „Defectul alb”).
- Progresul afișat urmează scrollul cu amortizare în bucla de randare: totul e continuu, merge și înapoi, iar la scroll rapid ajunge din urmă lin. Camera are o netezire în doi pași (pornește și oprește lin). Scrollul rămâne cel nativ.
- „Ocluzia ambientală” e coaptă în culorile vârfurilor (colțurile de la podea sunt mai întunecate). O singură lumină cu umbre moi, harta de umbre se recalculează doar când se mișcă ceva. Rezoluția e limitată de scara de calitate, fără post-procesare.
- `prefers-reduced-motion`: fără zborul de deschidere și fără animația titlului; fiecare etapă de construcție apare direct, completă, iar camera sare fără tranziții.
- Butonul „Sari la apartamente” din deschidere și „Sari peste construcție” din cardul etapei duc direct la plan, fără să deruleze construcția în viteză.
- Formularul „Cere ofertă” nu are backend: validează și confirmă pe ecran, nimic nu pleacă din browser.
- Pe telefon, vederea de sus a etajului e rotită ca blocul să stea „în picioare” pe ecranul vertical, iar fișa apartamentului e un sertar care se trage în sus (jumătate sau tot ecranul) și se închide trăgând în jos.
- Test automat: din `_test/` rulează `npm install` (Playwright, cu `PLAYWRIGHT_BROWSERS_PATH` pus pe un disc cu loc), pornește serverul (`python _test/server.py 8792`), apoi `node verifica.mjs http://127.0.0.1:8792/` (sau cu `desktop` / `phone` ca al doilea argument). Capturile ajung în `_shots/` cu prefixele `desktop-` (1440×900) și `phone-` (390×844). În browserul fără placă video (SwiftShader) un cadru durează cam o secundă, de aceea testul așteaptă mult între pași; pe un dispozitiv real animațiile durează sub o secundă.

## Defectul alb (rezolvat)

În versiunea anterioară, un etaj „creștea” prin scalarea pe verticală a întregului grup de la aproape zero. În primele cadre toate fețele orizontale (placa, pardoselile, capetele pereților, aproape albe) ajungeau practic în același plan, iar bufferul de adâncime nu le mai putea separa: placa albă câștiga „lupta” și toată zona clădirii părea albă. Pe unele GPU-uri de telefon, scalarea extremă strică și normalele (lumina devine invalidă). Acum nimic nu se mai scalează: elementele apar printr-un plan de tăiere, cu fețele tăiate colorate plin. Capturi: `_shots/bug-alb-inainte-*.png` și `_shots/bug-alb-dupa-*.png`.
