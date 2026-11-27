# Rezidența Arțar: demo 3D pentru un bloc de locuințe

Un site static de prezentare pentru un bloc inventat, care conține o experiență 3D în browser: o deschidere cu fotografia clădirii, secțiuni despre arhitectură, cartier și locuințe, apoi construcția pas cu pas la scroll (de la organizarea șantierului și săpătură până la amenajările exterioare), etajele se desfac, un etaj se vede de sus cu apartamentele colorate după stare, fiecare apartament are fișă cu preț și plan 2D, se poate face o plimbare la persoana întâi prin apartament, iar la final e un tabel de disponibilitate cu filtre.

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
| `js/editorial.js` | Secțiunile de prezentare: titlul, imaginile din `img/editorial/lista.json` (cu rezervă din `img/randari/`), cifrele și liniile de cotă din date, vizibilitatea canvasului 3D |
| `img/editorial/` | Imagini de atmosferă (ilustrații generate), listate în `lista.json` |
| `js/icons.js` | Câteva iconițe Tabler (licență MIT) puse direct în cod |
| `_test/verifica.mjs` | Test automat cu Playwright care face capturile din `_shots/` |
| `_test/galerie.mjs` | Capturi ale galeriei de randări din fișă (telefon și desktop) |
| `_test/sectiuni.mjs` | Capturi ale fiecărei secțiuni (1440×900 și 390×844), consolă curată, nicio cerere eșuată, canvas ascuns în afara 3D, mișcare redusă |
| `_test/telefon.mjs` | Test pe telefon (emulat, modul telefon): canvasul se mișcă 1:1 cu pagina, scrollul nu schimbă nimic în 3D, construcția pornește singură, etape, etaje, apartamente, tabel, plimbare, capturi `_shots/tel2-*.png` |
| `_test/tel2-desktop.mjs` | Capturi 1440×900 ale secțiunilor 3D pe calculator și comparația pixel cu pixel între două rulări (`--diff`) |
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

Pagina e un site de prezentare care conține demo-ul 3D. O singură pagină, scroll nativ, în ordinea:

1. **Deschiderea:** fotografia clădirii (imagine de atmosferă) cu titlul mare peste cer. E în HTML, deci apare imediat, fără să aștepte datele sau WebGL-ul. Pe telefon fotografia stă deasupra titlului, la o înălțime la care fișierul mare o acoperă fără să fie mărit mult.
2. **Arhitectură:** text scurt și fotografii (fațada, colțul dinspre stradă).
3. **Cartier:** minute de mers pe jos până la magazin, parc, grădiniță, școală, piață, metrou. Cartierul e imaginar și pagina o spune.
4. **Locuințe:** cifrele din `data/bloc.json` (număr de locuințe și câte sunt disponibile, suprafețe de la–la, regim de înălțime, preț de pornire, predare) și câte o linie de cotă pe tip de apartament, la scară cu cel mai mare apartament din tipul respectiv. Secțiunea se termină cu trecerea spre construcție.
5. **Construcția (3D):** povestea de la scroll, etapă cu etapă, ca înainte. Canvasul 3D apare de sub secțiunea editorială ca o cortină; în afara secțiunilor 3D e ascuns și nu se desenează nimic.
6. **Alege apartamentul (3D):** etajele desfăcute, planul etajului, fișa, plimbarea și tabelul de disponibilitate, ca înainte.
7. **Interior:** imagini de atmosferă, apoi „Din planul real”: randările făcute din planul exact al apartamentelor 16 și 11, care deschid fișa apartamentului. Plimbarea liberă rămâne opțiunea secundară.
8. **Finalul:** fotografia de sus a clădirii, titlul cu termenul de predare și „Cere ofertă” / „Vezi disponibilitatea”.

Pe telefon, pașii 5 și 6 sunt un singur bloc 3D în pagină, cu file în loc de scroll (vezi „Modul telefon”).

În bara de sus, butonul „Alege apartamentul” (pe telefon „Apartamente”) e mereu acolo și duce la etajele desfăcute. Butonul „Calitate” (calitatea imaginii 3D) e în subsol.

**Identitate:** culorile vin din materialele clădirii: tencuiala (fundalul paginii, `#eceae5`), travertinul (linii), metalul închis al etajului retras (text, `#2a2e30`) și stejarul (singurul accent cald, folosit rar). Cuvintele mari de secțiune sunt Archivo la lățimea maximă și grosimea minimă; textul editorial e Newsreader. Singura mișcare fără acțiunea vizitatorului e apariția lentă a fiecărei fotografii (opacitate și scară, pe compozitor) și a titlului; cu `prefers-reduced-motion` nu se mișcă nimic.

**Imagini:** imaginile de atmosferă sunt în `img/editorial/` și listate în `img/editorial/lista.json` (`nume`, `fisier`, `fisier_m` de 1200 px, `latime`, `inaltime`, `alt`, `sursa`). Sunt ilustrații generate pentru un proiect inventat (subsolul o spune). Orice imagine care lipsește din listă sau nu se încarcă e înlocuită automat cu o randare din `img/randari/` (atributul `data-rezerva`). Toate au `width`/`height`, cele de sub deschidere se încarcă leneș, pe telefon se folosesc fișierele de 1200 px (deschiderea și finalul folosesc fișierul mare, pentru că pe un ecran îngust sunt decupate dintr-o imagine lată). Lângă planul și fișa fiecărui apartament rămân randările făcute din planul lui, ca pagina să nu promită un interior diferit de plan.

- **Construcția:** numele etapei apare mare în card, cu bara de progres împărțită pe etape (lungimea fiecărui segment urmează `pondere`). Macaraua se rotește și ridică alternativ paleți de cărămidă sau bena de beton, schela urcă la fațadă și pleacă la final, iar praful (puține particule) apare doar la săpătură. „Sari la apartamente” duce la etaje.
- **Trecerile:** camera nu sare între scene. Construcția se termină cu clădirea văzută din colțul în care încep etajele desfăcute, iar de acolo se rotește lin spre planul de sus și spre apartament.
- Modelul 3D se construiește după ce pagina (fotografia de deschidere) s-a încărcat, iar shaderele se compilează cât timp vizitatorul citește primele secțiuni. Dacă ajunge la construcție înainte, vede nota „Se pregătește modelul 3D…”.
- Lumina e una singură, de zi, constantă pe toată pagina: soarele nu se mișcă, nu e noapte, ferestrele nu se aprind.

## Plimbarea prin apartament

Interiorul se construiește doar când vizitatorul intră în modul plimbare: pereți tencuiți, parchet, gresie, faianță în baie, plinte, tocuri și foi de ușă deschise, glafuri, calorifere, tavan, umbre de contact sub mobilă și lumină caldă de după-amiază prin ferestre. Texturile sunt mici (512 px, în total circa 550 KB) și se încarcă abia atunci. Umbrele soarelui sunt limitate la zona apartamentului, deci rămân clare și ieftine.

## Calitate și performanță

În bara de sus, butonul „Calitate” arată nivelul curent și îl schimbă la fiecare apăsare: auto, înaltă, medie, scăzută. Pe calculator, în modul auto, pagina măsoară timpul pe cadru (mediana a 75 de cadre randate unul după altul) și coboară un nivel dacă mediana trece de 24 ms (sub ~40 de cadre pe secundă). Nu urcă singură.

| Nivel | Rezoluție (raport de pixeli) | Umbre | Particule (praf) | Contururi |
| --- | --- | --- | --- | --- |
| înaltă | până la 1,75 (desktop) sau 2 (telefon) | da, hartă 2048 | toate | da |
| medie (implicit pe telefon) | până la 1,5 | da, hartă 1024 | jumătate | da |
| scăzută | 1 | nu | fără | nu |

Pe telefon și tabletă (ecran tactil) modul auto e diferit:

- **Rezoluție adaptivă** între 0,75 și 1,5 (pe un iPhone cu ecran de densitate 3, la 1,5 se randează jumătate din pixelii fizici pe fiecare latură). Pagina măsoară intervalul dintre cadre în ferestre de 20 de cadre; dacă mediana trece de 20 ms (sau de 1,2 × intervalul ecranului, de exemplu 33 ms în modul de economisire a bateriei de pe iPhone, unde ecranul merge la 30 de cadre pe secundă), rezoluția coboară imediat cu 0,25. Urcă înapoi cu un pas doar când scena stă (nu în timpul unui scroll) și doar dacă la rezoluția curentă s-a atins frecvența ecranului; o rezoluție la care a fost prea lent nu se reîncearcă un minut. La 0,75 și tot prea lent, intră scara obișnuită de mai sus (fără umbre, praf și contururi).
- **Umbrele se recalculează când construcția se oprește** (0,2 s fără schimbare), nu la fiecare cadru al ei. În timpul scrollului rămâne harta de umbre de la ultima oprire. Numai nivelul „înaltă” ales de mână păstrează umbrele în timp real.
- **Fără antialiasing (MSAA)** pe ecranele cu densitate 2 sau mai mare.

Butonul arată pe telefon „Calitate: auto”; textul lui ajutător (`title`) și panoul `?debug=1` spun rezoluția curentă și cum se calculează umbrele.

Imaginea se redesenează doar când se schimbă ceva (scroll, animație, interacțiune); când pagina stă, GPU-ul nu lucrează. Pe ecranele tactile, mișcarea camerei se oprește exact pe țintă când mai are sub un pixel de parcurs, ca randarea să se oprească repede. Dacă scara de calitate trebuie să oprească umbrele (ceea ce schimbă toate shaderele), pe ecranele tactile pasul se face abia când construcția stă de 0,5 s, cu toate shaderele noi compilate dintr-o dată, nu pe rând în timpul scrollului.

### Modul telefon (ecrane tactile și ferestre sub 760 px)

Pe iPhone, Safari derulează pagina pe compozitor, iar JavaScript află poziția scrollului cu întârziere; orice desen 3D legat de scroll rămâne în urmă și tremură, iar un canvas fix se deplasează față de conținut când bara de adresă se strânge. De aceea, pe telefon nimic din 3D nu depinde de poziția scrollului:

- Pagina se derulează nativ, ca orice site. Nu există ascultători `scroll`, nu există scroll-snap și nimic nu preia scrollul.
- Canvasul stă în pagină, într-un singur bloc 3D (`#s-scena`, cam 68% din `100svh`, toată lățimea). Înălțimea blocului se fixează în pixeli o dată și din nou doar când se schimbă lățimea (rotire), deci bara de adresă nu-l redimensionează niciodată. Blocul se derulează împreună cu pagina, ca o imagine.
- Deasupra blocului sunt filele Construcție, Etaje, Apartament; sub el, comenzile filei: cipurile etapelor (atingi o etapă și se joacă până la capăt; înapoi, întâi se derulează repede la începutul ei), „Reia construcția”, butoanele etajelor, comutatorul de etaj, legenda și „Intră în apartamentul …”. Sunt aceleași elemente ca în secțiunile de pe calculator, mutate de `app.js` în panourile de sub bloc.
- Construcția se joacă singură, în funcție de timp (circa 7 s, cu accelerare și frânare lină), prima dată când blocul e cu cel puțin 40% pe ecran. Trecerile camerei între file sunt animații cu durată fixă (0,75 s), etajele se desfac și se ridică în 0,8 s.
- O tragere orizontală pe model îl rotește, două degete fac zoom; tragerea verticală derulează pagina (`touch-action: pan-y` pe canvas).
- Etichetele 3D (`#etichete`) sunt în interiorul blocului și tăiate la marginile lui; o etichetă care ar ieși din bloc nu se arată.
- Tabelul de disponibilitate urmează sub bloc, ca secțiune obișnuită. Atingerea unui rând deschide fișa, iar pagina aduce blocul sub bara de sus, cu apartamentul încadrat în partea pe care fișa o lasă liberă.
- Se desenează doar cât blocul e pe ecran (`IntersectionObserver`) și doar când se mișcă ceva; după 2,5 s fără nicio schimbare bucla de cadre se oprește de tot și repornește la prima schimbare. Când blocul revine pe ecran, canvasul arată ultima imagine fără să redeseneze.
- Plimbarea: canvasul iese din bloc și acoperă ecranul cât durează plimbarea, apoi se întoarce în bloc, la aceeași mărime.
- Secțiunile editoriale de dinainte și de după rămân la fel; singura diferență de text e fraza de dinaintea blocului, care pe calculator spune „Derulează”.
- Modul se hotărăște înainte de prima afișare, de un mic script din `index.html` (clasa `tel` pe `<html>`). Pe calculator (mouse, fereastră de cel puțin 760 px) pagina rămâne povestea la scroll de mai sus, neschimbată.
- Toate variantele de shader (element tăiat / netăiat, cu umbre) se compilează în spatele ecranului de încărcare, fără decupare după câmpul vizual, ca nicio compilare să nu cadă în mijlocul unei animații.

### Parametri în adresă

- `?debug=1` afișează un mic panou de măsurare (cadre pe secundă, randări pe secundă, timp pe cadru, raport de pixeli, mărimea bufferului, nivel de calitate, umbre, draw calls, triunghiuri, evenimente `resize` tratate și ignorate, `svh`/`lvh`, iar în modul telefon fila curentă, dacă blocul e pe ecran și dacă bucla de cadre merge). Fără parametru panoul nu există deloc în pagină.
- `?telefon=1` pornește modul telefon și pe calculator (pentru testare); `?telefon=0` îl oprește pe un ecran tactil (povestea la scroll de pe calculator).

## Detalii tehnice

- three.js 0.169.0 prin import map, fără build. Geometria fiecărui etaj e unită într-un mesh pe strat de construcție (planșeu, structură, zidărie, fațadă, tâmplărie, instalații, finisaje), deci câteva apeluri de desenare pe etaj; copacii, arbuștii, mașinile și stâlpii de iluminat sunt instanțiate.
- Apariția elementelor folosește două planuri de tăiere în spațiul lumii pentru fiecare material (unul orizontal care urcă, unul vertical care mătură) și un shader mic care colorează plin fețele tăiate. Nicio geometrie nu e turtită la înălțime zero (vezi „Defectul alb”).
- Progresul afișat urmează scrollul cu amortizare în bucla de randare: totul e continuu, merge și înapoi, iar la scroll rapid ajunge din urmă lin. Camera are o netezire în doi pași (pornește și oprește lin). Scrollul rămâne cel nativ. Pe ecranele tactile amortizarea e mult mai scurtă (vezi „Scrollul pe telefon”).
- Pe ecranele tactile, materialele pe care nu le taie nimic (elementele complet construite) se desenează fără planuri de tăiere, deci fără `discard` în shader; pe GPU-urile de telefon (randare pe plăci) asta păstrează testul de adâncime timpuriu. Pe calculator rămân shaderele de dinainte (imagine identică pixel cu pixel).
- „Ocluzia ambientală” e coaptă în culorile vârfurilor (colțurile de la podea sunt mai întunecate). O singură lumină cu umbre moi, harta de umbre se recalculează doar când se mișcă ceva. Rezoluția e limitată de scara de calitate, fără post-procesare.
- `prefers-reduced-motion`: fără animația titlului și a fotografiilor; fiecare etapă de construcție apare direct, completă, iar camera sare fără tranziții.
- Butonul „Alege apartamentul” din bara de sus și „Sari la apartamente” din cardul etapei duc direct la etaje, fără să deruleze construcția în viteză.
- Formularul „Cere ofertă” nu are backend: validează și confirmă pe ecran, nimic nu pleacă din browser.
- Pe telefon, vederea de sus a etajului e rotită ca blocul să stea „în picioare” pe ecranul vertical, iar fișa apartamentului e un sertar care se trage în sus (jumătate sau tot ecranul) și se închide trăgând în jos.
- Test automat: din `_test/` rulează `npm install` (Playwright, cu `PLAYWRIGHT_BROWSERS_PATH` pus pe un disc cu loc), pornește serverul (`python _test/server.py 8792`), apoi `node verifica.mjs http://127.0.0.1:8792/` (sau cu `desktop` / `phone` ca al doilea argument). Capturile ajung în `_shots/` cu prefixele `desktop-` (1440×900) și `phone-` (390×844). În browserul fără placă video (SwiftShader) un cadru durează cam o secundă, de aceea testul așteaptă mult între pași; pe un dispozitiv real animațiile durează sub o secundă.
- Test pe telefon: `node _test/telefon.mjs http://127.0.0.1:8792/` emulează un iPhone (390×844, densitate 3, atingere, indicator „coarse”) cu procesorul încetinit de 4 ori, pe placa video reală dacă există (`--swiftshader` pentru randare pe procesor). Verifică: modul telefon e pornit și niciun script al paginii nu ascultă `scroll`; poziția canvasului în pagină rămâne aceeași la fiecare cadru al unor gesturi tactile cu inerție (se mișcă 1:1 cu pagina); un scroll fără interacțiune nu schimbă matricea camerei și nu produce nicio randare; bara de adresă simulată nu redimensionează nimic; construcția nu pornește înainte să fie văzută, apoi se joacă singură în 6-8 s; cipurile etapelor, „Reia construcția”, filele, butoanele etajelor, comutatorul, etichetele apartamentelor și rândurile tabelului; durata mișcărilor de cameră (400-900 ms); etichetele rămân în interiorul blocului; fără depășire orizontală a paginii; plimbarea pe ecran tactil (canvas pe tot ecranul, joystick, întoarcere în bloc); bucla se oprește când nu se mișcă nimic; panoul `?debug=1`; raport de pixeli cel mult 1,5, fără MSAA; consolă curată. Face capturile `_shots/tel2-*.png` și scrie cifrele în `_test/telefon-<eticheta>.json`. Emularea nu poate arăta compozitorul din Safari, inerția reală, GPU-ul unui telefon sau încălzirea; pentru asta e panoul `?debug=1` pe telefonul real.

## Defectul alb (rezolvat)

În versiunea anterioară, un etaj „creștea” prin scalarea pe verticală a întregului grup de la aproape zero. În primele cadre toate fețele orizontale (placa, pardoselile, capetele pereților, aproape albe) ajungeau practic în același plan, iar bufferul de adâncime nu le mai putea separa: placa albă câștiga „lupta” și toată zona clădirii părea albă. Pe unele GPU-uri de telefon, scalarea extremă strică și normalele (lumina devine invalidă). Acum nimic nu se mai scalează: elementele apar printr-un plan de tăiere, cu fețele tăiate colorate plin. Capturi: `_shots/bug-alb-inainte-*.png` și `_shots/bug-alb-dupa-*.png`.
