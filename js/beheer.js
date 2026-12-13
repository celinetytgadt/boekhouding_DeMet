/* beheer.js — Boekhoudapp Kern 8, De MET
 *
 * Het tabblad Beheer: wat de vakexperten zelf kunnen instellen zonder dat
 * er iets op GitHub gewijzigd hoeft te worden.
 *
 *   • de namen van de leerlingen van hun vestiging, met hun persoonlijke code
 *   • de link naar de taak in Classroom, per categorie
 *   • de welkomsttekst, een mededeling, en de links naar de cursus en de
 *     handleiding
 *
 * Alles komt terecht in de Google Sheet van díé vestiging (tabbladen Klas,
 * Taken en Instellingen). Elke vestiging heeft dus haar eigen instellingen:
 * wie in Leuven een welkomsttekst zet, verandert niets in Tielt-Winge.
 *
 * Het tabblad gaat pas open met de expertcode. Die wordt op de server
 * gecontroleerd — een controle in dit bestand zou niets waard zijn, want het
 * staat publiek leesbaar op GitHub Pages. Wat de leerling te zien krijgt
 * (namen, teksten, taken) haalt koppeling.js zelf op; de codes van de
 * leerlingen verlaten de Sheet enkel na een geslaagde controle.
 *
 * Dit bestand staat los van app.js en koppeling.js. Laat je het weg, dan
 * verdwijnt het tabblad en werkt de rest gewoon verder.
 */

(function () {
  "use strict";

  // De categorie waar eindbalans en resultaatverwerking samen in zitten: die
  // twee horen in Classroom bij één taak.
  var SAMEN = "Resultaatverwerking & Eindbalans";

  // Zo beginnen de taken van het oefendossier Fietsatelier Noor in de Sheet.
  var NOOR_VOORVOEGSEL = "Noor · ";

  var ontgrendeld = false;
  var expertcode = "";
  var bezig = false;
  var melding = null;
  // De knop "Testmail sturen": bezig, en wat er terugkwam ({ soort, tekst }).
  var testBezig = false;
  var testMelding = null;     // { soort: "ok" | "fout" | "info", tekst: "…" (platte tekst) }

  // Het element waarop de luisteraars al liggen. app.js bouwt de pagina bij
  // elke wijziging opnieuw op, maar hergebruikt daarvoor altijd hetzelfde
  // #pagina-inhoud. De luisteraars hangen aan dát element en overleven het
  // vervangen van de inhoud — ze mogen er dus maar één keer op.
  var gebondenAan = null;

  // Wat er in de velden staat. Bewust apart van het scherm: app.js bouwt de
  // pagina soms opnieuw op (bv. als er intussen feedback binnenkomt), en dan
  // mag er niets ingetikts verloren gaan.
  var model = { instellingen: {}, taken: [], klas: [], mail: "" };

  // Voor welke school een antwoord van de server bedoeld was.
  function huidigeVestiging() { return school; }

  /* Staat het oefendossier aan voor deze school? Leeg telt als ja. Bij nee
     verdwijnt alles van Noor uit het beheer, behalve de keuze zelf. */
  function noorZichtbaar() {
    return String(model.instellingen.oefendossier || "").trim().toLowerCase() !== "nee";
  }

  function api() { return window.KOPPELING_API || null; }

  // De school waarvoor het tabblad werkt. Die kiest de vakexpert hier in
  // het tabblad zelf, los van de schoolkeuze bovenaan (die is voor de
  // leerlingen). Een expertcode geldt maar voor één vestiging: een andere
  // school kiezen zet het tabblad weer op slot.
  var school = "";

  function schoolLabel() { var a = api(); return a && school ? a.labelVan(school) : ""; }

  // Eén vestiging? Dan valt er niets te kiezen.
  function kiesStandaardSchool() {
    var a = api();
    if (school || !a || !a.vestigingen) return;
    var lijst = a.vestigingen();
    if (lijst.length === 1) school = lijst[0].code;
  }

  function wisselSchool(code) {
    if (code === school) return;
    school = code;
    ontgrendeld = false;
    expertcode = "";
    bezig = false;
    melding = null;
    model = { instellingen: {}, taken: [], klas: [], mail: "" };
    herteken();
  }

  function htmlSchoolKeuze() {
    var a = api();
    var lijst = a && a.vestigingen ? a.vestigingen() : [];
    if (lijst.length < 2) return "";
    return '<p class="beheer-rij"><label>School: <select data-role="beheer-school"' + (bezig ? " disabled" : "") + ">" +
      '<option value="">— kies je school —</option>' +
      lijst.map(function (v) {
        return '<option value="' + esc(v.code) + '"' + (v.code === school ? " selected" : "") + ">" + esc(v.naam) + "</option>";
      }).join("") + "</select></label></p>";
  }

  // De luisteraars blijven liggen als de leerling naar een ander tabblad
  // gaat. Ze mogen dan niets doen.
  function opBeheerpagina() {
    return !!(window.APP && window.APP.huidigePagina && window.APP.huidigePagina() === "beheer");
  }

  function zegOk(tekst) { melding = { soort: "ok", tekst: tekst }; }
  function zegFout(tekst) { melding = { soort: "fout", tekst: tekst }; }
  function zegBezig(tekst) { melding = { soort: "info", tekst: tekst }; }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/"/g, "&quot;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function herteken() { window.APP.renderAlles(); }

  /* ======================================================================
     De categorieën waarvoor er een taak in Classroom bestaat

     Ze komen uit data-opdrachten.js, zodat de lijst automatisch meegroeit
     als de bundel verandert. Staat er in de Sheet nog een oude categorie met
     een ingevulde link, dan blijft die onderaan staan: liever een regel te
     veel dan een link die stilletjes verdwijnt.
     ====================================================================== */
  function taakCategorieen() {
    // Het oefendossier zet "Noor · " voor zijn categorieën: in de Sheet
    // staan de taken van beide dossiers onder elkaar.
    var voor = (api() && api().categoriePrefix) || "";
    var lijst = (typeof CATEGORIE_VOLGORDE !== "undefined" ? CATEGORIE_VOLGORDE : []).map(function (c) { return voor + c; });
    lijst.push(voor + SAMEN);
    // Een toets die voor deze school openstaat, krijgt ook een taak.
    if (!voor) toetsLijst().forEach(function (t) { if (toetsOpen(t.naam) || heeftLeerlingMetToets(t.naam)) lijst.push(t.naam); });
    model.taken.forEach(function (t) {
      if (lijst.indexOf(t.categorie) === -1) lijst.push(t.categorie);
    });
    return lijst;
  }

  function taakVoor(categorie) {
    for (var i = 0; i < model.taken.length; i++) {
      if (model.taken[i].categorie === categorie) return model.taken[i];
    }
    var nieuw = { categorie: categorie, link: "", opmerking: "" };
    model.taken.push(nieuw);
    return nieuw;
  }

  /* ======================================================================
     Het scherm
     ====================================================================== */

  // De tekst wordt hier ontsmet en niet bij het instellen: zo kan een
  // boodschap van de server nooit als HTML in de pagina belanden, ook niet
  // als er later ergens een zeg…() vergeten wordt.
  function htmlMelding() {
    if (!melding) return "";
    return '<p class="beheer-melding beheer-' + melding.soort + '">' + esc(melding.tekst) + "</p>";
  }

  function htmlSlot() {
    var a = api();
    var label = schoolLabel();
    var html = '<h1 class="pagina-titel">Beheer</h1>' +
      '<p class="pagina-subtitel">' + (label ? esc(label) + " — " : "") + "voor vakexperten</p>" +
      '<div class="paneel beheer-slot">' +
      "<p>Hier stel je in wat de leerlingen van jouw vestiging te zien krijgen: " +
      "de namenlijst, de taken in Classroom, de welkomsttekst en de links naar de cursus en de handleiding.</p>" +
      htmlSchoolKeuze();

    // Elke vestiging heeft haar eigen Sheet en dus haar eigen instellingen.
    // Zolang er geen school gekozen is, weet de app niet waar ze moet zijn.
    if (!a || !school) {
      return html + "<p><strong>Kies eerst je school.</strong> De instellingen staan per vestiging apart; elke vestiging heeft haar eigen expertcode.</p>" +
        htmlMelding() + "</div>";
    }
    if (!a.actiefVoor(school)) {
      return html + "<p>Voor " + esc(label) + " is de koppeling met Google Sheets nog niet ingesteld.</p></div>";
    }

    return html +
      "<p>Je hebt de expertcode van " + esc(label) + " nodig. Ken je ze niet, vraag ze aan Céline.</p>" +
      '<p class="beheer-rij"><input type="password" data-role="expertcode" placeholder="expertcode" ' +
      'autocomplete="off" value="' + esc(expertcode) + '"> ' +
      '<button type="button" class="btn-primair" data-role="ontgrendel"' + (bezig ? " disabled" : "") + ">" +
      (bezig ? "Even geduld…" : "Openen") + "</button></p>" +
      htmlMelding() +
      "</div>";
  }

  function htmlKlas() {
    var rijen = model.klas.map(function (l, i) {
      return '<tr class="' + (l.weg ? "beheer-weg" : "") + '">' +
        '<td><input type="text" data-role="klas-naam" data-i="' + i + '" value="' + esc(l.naam) + '" ' +
        'placeholder="voornaam + eerste letter achternaam"></td>' +
        '<td class="beheer-code">' + (l.code ? esc(l.code) : '<span class="beheer-nog">wordt aangemaakt</span>') + "</td>" +
        '<td><input type="text" data-role="klas-opm" data-i="' + i + '" value="' + esc(l.opmerking) + '"></td>' +
        '<td><button type="button" class="btn-mini" data-role="klas-weg" data-i="' + i + '" ' +
        'title="' + (l.weg ? "Toch behouden" : "Deze leerling verwijderen") + '">' +
        (l.weg ? "↩" : "✕") + "</button></td></tr>";
    }).join("");

    return '<div class="paneel">' +
      "<h2>Leerlingen</h2>" +
      "<p>Deze namen staan in de keuzelijst bovenaan de app. Elke leerling krijgt automatisch een " +
      "code van vier cijfers; die geef je persoonlijk door, want daarmee komt de leerling aan zijn eigen werk. " +
      "Schrijf de naam zoals de leerling zichzelf zou intikken — hoofdletters, punten en spaties maken niet uit.</p>" +
      '<table class="beheer-tabel beheer-klas">' +
      "<thead><tr><th>naam</th><th>code</th><th>opmerking</th><th></th></tr></thead>" +
      "<tbody>" + (rijen || '<tr><td colspan="4">Nog geen leerlingen.</td></tr>') + "</tbody></table>" +
      '<p class="beheer-rij"><button type="button" data-role="klas-erbij">+ leerling toevoegen</button></p>' +
      "<details><summary>Meerdere namen tegelijk plakken</summary>" +
      "<p>Eén naam per regel. Namen die er al staan, worden overgeslagen.</p>" +
      '<textarea data-role="klas-plak" rows="5" placeholder="Lotte V.&#10;Youssef B."></textarea>' +
      '<p class="beheer-rij"><button type="button" data-role="klas-plak-doen">Toevoegen aan de lijst</button></p>' +
      "</details>" +
      '<p class="keuze-nota">Een leerling verwijderen haalt enkel de naam uit de lijst. Het werk blijft op de ' +
      "Drive staan; zet je de naam er later weer bij, dan krijgt die leerling een nieuwe code maar hetzelfde werk terug.</p>" +
      "</div>";
  }

  function htmlTaken() {
    // Verborgen taken van Noor blijven gewoon in de Sheet staan: bewaar()
    // stuurt ze ongewijzigd mee. Ze staan enkel niet op het scherm.
    var zichtbaar = taakCategorieen().filter(function (cat) {
      return noorZichtbaar() || cat.indexOf(NOOR_VOORVOEGSEL) !== 0;
    });
    var rijen = zichtbaar.map(function (cat) {
      var t = taakVoor(cat);
      return "<tr><th>" + esc(cat) + "</th>" +
        '<td><input type="text" data-role="taak" data-cat="' + esc(cat) + '" value="' + esc(t.link) + '" ' +
        'placeholder="https://classroom.google.com/c/…/a/…/details"></td></tr>';
    }).join("");

    return '<div class="paneel">' +
      "<h2>Taken in Classroom</h2>" +
      "<p>Zodra een leerling een categorie indient, toont de app een knop naar de bijbehorende taak in Classroom, " +
      "met de herinnering dat die daar ook nog ingediend moet worden. Zonder link blijft die herinnering staan, " +
      "maar dan zonder knop.</p>" +
      "<details><summary>Waar vind ik die link?</summary>" +
      "<ol>" +
      "<li>Open in Classroom de klas en het tabblad <em>Klaswerk</em>.</li>" +
      "<li>Klik de taak open.</li>" +
      "<li>Klik rechtsboven op de drie puntjes (⋮) en kies <em>Link kopiëren</em>.</li>" +
      "<li>Plak die link hieronder.</li>" +
      "</ol>" +
      "<p>Zo'n link ziet er ongeveer zo uit: " +
      "<code>https://classroom.google.com/c/NzQyMzE4Mzk2ODVa/a/MjIzMjUyNDA3MTVa/details</code>. " +
      "Het moet de volledige link zijn — enkel het stuk na <code>/a/</code> volstaat niet.</p>" +
      "</details>" +
      '<table class="beheer-tabel beheer-taken"><tbody>' + rijen + "</tbody></table>" +
      '<p class="keuze-nota">Eindbalans en resultaatverwerking horen samen in één taak; de rest staat apart per ' +
      "soort verrichting.</p>" +
      "</div>";
  }

  function veld(sleutel, titel, uitleg, plaatshouder) {
    return '<label class="beheer-veld"><span class="beheer-label">' + esc(titel) + "</span>" +
      '<input type="text" data-role="inst" data-sleutel="' + sleutel + '" value="' +
      esc(model.instellingen[sleutel] || "") + '" placeholder="' + esc(plaatshouder || "") + '">' +
      '<span class="beheer-uitleg">' + uitleg + "</span></label>";
  }

  function htmlTeksten() {
    return '<div class="paneel">' +
      "<h2>Teksten en links</h2>" +
      '<label class="beheer-veld"><span class="beheer-label">Welkomsttekst op de startpagina</span>' +
      '<textarea data-role="inst" data-sleutel="welkomsttekst" rows="10" ' +
      'placeholder="Laat leeg voor de standaardtekst van de app.">' +
      esc(model.instellingen.welkomsttekst || "") + "</textarea>" +
      '<span class="beheer-uitleg">Een lege regel begint een nieuwe alinea. Een link maak je zo: ' +
      "<code>[naar de cursus](https://…)</code>, vet zo: <code>**belangrijk**</code>. " +
      "Laat je dit leeg, dan toont de app haar eigen uitleg over het redeneerschema, de T-rekeningen en het indienen.</span></label>" +

      veld("mededeling", "Mededeling bovenaan elke pagina",
        "Een gekleurd kadertje dat op elk tabblad meekomt, bv. \"Indienen kan tot vrijdag 17 u\". Leeg = geen kader.",
        "Leeg laten als er niets te melden valt") +

      veld("cursusUrl", "Link naar de cursus",
        "Komt als knop <em>Cursus</em> bovenaan te staan, op elk tabblad. Leerlingen die vastzitten kunnen zo meteen opzoeken.",
        "https://…") +

      veld("handleidingUrl", "Link naar de handleiding",
        "Komt als knop <em>Handleiding</em> bovenaan te staan. Leeg = geen knop.",
        "https://…") +
      "</div>";
  }

  /* ---------- Toetsen (js/data-toets.js) ----------
     Elke toets staat standaard dicht. Hier zet de vakexpert ze per school
     open (instelling "toetsen": de open toetsen, gescheiden door een komma). */
  function toetsLijst() {
    return (typeof TOETSEN !== "undefined" && Array.isArray(TOETSEN)) ? TOETSEN : [];
  }
  function openToetsen() {
    return String(model.instellingen.toetsen || "").split(/[,;]+/)
      .map(function (x) { return x.trim(); }).filter(Boolean);
  }
  /* De standen van een toets, voor de hele school of per leerling:
       dicht       de toets is niet te zien
       open        maken: enkel de toets is zichtbaar (toetsmodus)
       bekijken    dossier + toets zichtbaar, toets niet aan te passen
       remedieren  dossier + toets zichtbaar, toets aan te passen en in te dienen
     In de instelling: "TJZ1" (open), "TJZ1:bekijken", "TJZ1:remedieren" voor
     de school, en "TJZ1+Mila:remedieren" voor één leerling ("TJZ1+Mila"
     zonder stand = open). */
  var TOETS_STANDEN = [
    { stand: "dicht", tekst: "dicht: de toets is niet te zien" },
    { stand: "open", tekst: "maken: enkel de toets is te zien en in te vullen" },
    { stand: "bekijken", tekst: "bekijken: alles te zien, de toets niet aan te passen" },
    { stand: "remedieren", tekst: "remediëren: alles te zien, de toets aan te passen en in te dienen" }
  ];
  function leesStand(x) {
    var s = String(x || "").toLowerCase();
    return s === "bekijken" || s === "remedieren" || s === "dicht" ? s : "open";
  }
  function isToetsVan(x, naam) { return x.split(/[:+]/)[0].toUpperCase() === String(naam).toUpperCase(); }
  // Een stuk "TJZ1+Mila:remedieren" ontleed: { leerling, stand }.
  function leerlingDeel(x) {
    var rest = x.slice(x.indexOf("+") + 1);
    var dp = rest.lastIndexOf(":");
    return dp === -1 ? { leerling: rest.trim(), stand: "open" } : { leerling: rest.slice(0, dp).trim(), stand: leesStand(rest.slice(dp + 1)) };
  }
  // "" = zoals de school.
  function toetsStandLeerling(naam, leerling) {
    var stand = "";
    openToetsen().forEach(function (x) {
      if (x.indexOf("+") === -1 || !isToetsVan(x, naam)) return;
      var d = leerlingDeel(x);
      if (d.leerling.toLowerCase() === String(leerling).toLowerCase()) stand = d.stand;
    });
    return stand;
  }
  function heeftLeerlingMetToets(naam) {
    return openToetsen().some(function (x) {
      if (x.indexOf("+") === -1 || !isToetsVan(x, naam)) return false;
      var st = leerlingDeel(x).stand;
      return st === "open" || st === "remedieren";
    });
  }
  function zetToetsLeerling(naam, leerling, stand) {
    var sleutel = String(leerling).toLowerCase();
    var lijst = openToetsen().filter(function (x) {
      return !(x.indexOf("+") !== -1 && isToetsVan(x, naam) && leerlingDeel(x).leerling.toLowerCase() === sleutel);
    });
    if (stand) lijst.push(naam + "+" + leerling + (stand === "open" ? "" : ":" + stand));
    model.instellingen.toetsen = lijst.join(",");
  }
  function toetsStand(naam) {
    var stand = "dicht";
    openToetsen().forEach(function (x) {
      if (x.indexOf("+") !== -1 || !isToetsVan(x, naam)) return;
      stand = leesStand(x.split(":")[1]);
    });
    return stand;
  }
  function toetsOpen(naam) { var s = toetsStand(naam); return s === "open" || s === "remedieren"; }
  function zetToets(naam, stand) {
    // De standen per leerling blijven staan.
    var lijst = openToetsen().filter(function (x) { return x.indexOf("+") !== -1 || !isToetsVan(x, naam); });
    if (stand === "open") lijst.push(naam);
    else if (stand !== "dicht") lijst.push(naam + ":" + stand);
    model.instellingen.toetsen = lijst.join(",");
  }
  function htmlStandOpties(gekozen, metSchool) {
    var html = metSchool ? '<option value=""' + (gekozen ? "" : " selected") + ">zoals de klas</option>" : "";
    TOETS_STANDEN.forEach(function (o) {
      html += '<option value="' + o.stand + '"' + (gekozen === o.stand ? " selected" : "") + ">" +
        esc(metSchool ? o.tekst.split(":")[0] : o.tekst) + "</option>";
    });
    return html;
  }

  function htmlToetsen() {
    var lijst = toetsLijst();
    if (!lijst.length) return "";
    // Een oude Code.gs kent de instelling nog niet en stuurt ze dus niet mee.
    var scriptOud = !Object.prototype.hasOwnProperty.call(model.instellingen, "toetsen");
    var html = '<div class="paneel"><h2>Toetsen</h2>';
    if (scriptOud) {
      html += '<p class="beheer-melding fout">Het script van deze school kent de toetsen nog niet. Plak eerst de nieuwe ' +
        "<em>Code.gs</em> in de Sheet en kies <em>Implementaties beheren → nieuwe versie</em>. Tot dan blijft elke toets dicht.</p>";
    }
    lijst.forEach(function (t) {
      var stand = toetsStand(t.naam);
      html += '<label class="beheer-veld"><span class="beheer-label">' + esc(t.naam) + " voor de hele klas</span>" +
        '<select data-role="toets" data-naam="' + esc(t.naam) + '"' + (scriptOud ? " disabled" : "") + ">" +
        htmlStandOpties(stand, false) + "</select></label>";
      // Per leerling een eigen stand, bv. remediëren terwijl de rest de
      // toets nog moet maken. Verschijnt meteen, zonder eerst te bewaren.
      if (!scriptOud) {
        var namen = model.klas.filter(function (l) { return l.naam && !l.weg; }).map(function (l) { return l.naam; });
        html += '<div class="beheer-veld toets-leerlingen"><span class="beheer-label">' + esc(t.naam) + " per leerling</span>";
        html += namen.length ? '<table class="beheer-tabel toets-per-leerling"><tbody>' + namen.map(function (n) {
          var eigen = toetsStandLeerling(t.naam, n);
          return "<tr" + (eigen ? ' class="toets-eigen"' : "") + "><td>" + esc(n) + "</td><td>" +
            '<select data-role="toets-leerling" data-naam="' + esc(t.naam) + '" data-leerling="' + esc(n) + '">' +
            htmlStandOpties(eigen, true) + "</select></td></tr>";
        }).join("") + "</tbody></table>" : '<span class="beheer-nog">Nog geen leerlingen.</span>';
        html += "</div>";
      }
    });
    html += '<span class="beheer-uitleg">Een toets staat standaard dicht. <em>Maken</em>: de leerling ziet enkel de toets. ' +
      "<em>Bekijken</em>: de leerling ziet het dossier én de toets, maar kan de toets niet aanpassen (bv. vóór de toets, of feedback lezen). " +
      "<em>Remediëren</em>: dossier én toets zichtbaar, de toets is aan te passen en opnieuw in te dienen. " +
      "Per leerling kan je afwijken van de klas. Dat geldt enkel voor deze school. Het werk en de inzendingen van de leerlingen blijven altijd bewaard. " +
      "Vergeet niet onderaan op <em>Bewaren</em> te klikken.</span></div>";
    return html;
  }

  /* Het oefendossier Fietsatelier Noor (noor.html) aan of uit voor deze
     school. Leeg in de Sheet telt als ja. */
  function htmlOefendossier() {
    var nu = String(model.instellingen.oefendossier || "").trim().toLowerCase() === "nee" ? "nee" : "ja";
    return '<div class="paneel">' +
      "<h2>Oefendossier Fietsatelier Noor</h2>" +
      '<label class="beheer-veld"><span class="beheer-label">Oefendossier tonen</span>' +
      '<select data-role="inst" data-sleutel="oefendossier">' +
      '<option value="ja"' + (nu === "ja" ? " selected" : "") + ">ja, de leerlingen zien het oefendossier</option>" +
      '<option value="nee"' + (nu === "nee" ? " selected" : "") + ">nee, verbergen</option>" +
      "</select>" +
      '<span class="beheer-uitleg">Bij <em>ja</em> staat in MetWear een knop naar het oefendossier. Bij <em>nee</em> is die knop weg, ' +
      "en wie het oefendossier toch opent, leest dat het voor deze school niet openstaat. Bij <em>nee</em> verdwijnen ook de taken van Noor uit dit beheer. " +
      "Het werk van de leerlingen en de ingevulde links blijven altijd bewaard. Vergeet niet onderaan op <em>Bewaren</em> te klikken.</span></label>" +
      "</div>";
  }

  /* ======================================================================
     Melding bij indienen
     ====================================================================== */

  // Wat er in het veld staat, gesplitst in geldige en ongeldige adressen.
  // Komma, puntkomma of spatie ertussen. Dezelfde regel als op de server.
  function mailAdressen(tekst) {
    var goed = [], fout = [];
    String(tekst || "").split(/[\s,;]+/).forEach(function (a) {
      a = a.trim();
      if (!a) return;
      if (/^[^@\s<>()"]+@[^@\s<>()"]+\.[^@\s<>()"]+$/.test(a)) goed.push(a); else fout.push(a);
    });
    return { goed: goed, fout: fout };
  }

  function htmlMail() {
    var m = testMelding ? '<p class="beheer-melding beheer-' + testMelding.soort + '">' + esc(testMelding.tekst) + "</p>" : "";
    return '<div class="paneel">' +
      "<h2>Melding bij indienen</h2>" +
      '<label class="beheer-veld"><span class="beheer-label">E-mailadres voor de melding</span>' +
      '<input type="text" data-role="mail" value="' + esc(model.mail || "") + '" placeholder="bv. naam@school.be" ' +
      'autocomplete="email" inputmode="email">' +
      '<span class="beheer-uitleg">Telkens een leerling van ' + esc(schoolLabel()) + " op <em>Indienen</em> klikt, " +
      "krijg je een korte mail: wie, wanneer en welke categorieën. Meer dan één adres? Zet er een komma tussen. " +
      "Leeg = geen mail. Klik daarna onderaan op <em>Bewaren</em>.</span></label>" +
      '<p class="beheer-rij"><button type="button" data-role="testmail"' + (testBezig || bezig ? " disabled" : "") + ">" +
      (testBezig ? "Bezig met versturen…" : "Testmail sturen") + "</button></p>" + m +
      "</div>";
  }

  function stuurTestmail() {
    var a = api();
    if (!a || testBezig || !ontgrendeld || !school) return;
    var adr = mailAdressen(model.mail);
    if (adr.fout.length) { testMelding = { soort: "fout", tekst: "Dit is geen geldig e-mailadres: " + adr.fout.join(", ") }; herteken(); return; }
    if (!adr.goed.length) { testMelding = { soort: "fout", tekst: "Vul eerst een e-mailadres in." }; herteken(); return; }
    var voorVestiging = school;
    testBezig = true;
    testMelding = { soort: "info", tekst: "Bezig met versturen…" };
    herteken();
    a.stuurVoor(voorVestiging, {
      actie: "beheerTestmail",
      sleutel: a.sleutelVoor(voorVestiging),
      expertcode: expertcode,
      adres: adr.goed.join(","),
    })
      .then(function (r) {
        testBezig = false;
        if (school !== voorVestiging) { herteken(); return; }
        if (r && r.ok) {
          testMelding = { soort: "ok", tekst: "Testmail verstuurd naar " + (r.adressen || adr.goed).join(", ") + ". Kijk ook even in je map met ongewenste mail." };
        } else if (r && r.fout === "onbekende actie") {
          testMelding = { soort: "fout", tekst: "Het script in de Google Sheet kent de mail nog niet. Plak de nieuwe Code.gs en maak een nieuwe implementatie." };
        } else {
          testMelding = { soort: "fout", tekst: r && r.uitleg ? r.uitleg : "De testmail kon niet vertrekken" + (r && r.fout ? " (melding van de server: " + r.fout + ")" : "") + "." };
        }
        herteken();
      })
      .catch(function (err) {
        testBezig = false;
        console.error(err);
        testMelding = { soort: "fout", tekst: a.foutUitleg(err) };
        herteken();
      });
  }

  function htmlOpen() {
    return '<h1 class="pagina-titel">Beheer</h1>' +
      '<p class="pagina-subtitel">' + esc(schoolLabel()) +
      " — deze instellingen gelden enkel voor deze vestiging</p>" +
      '<div class="paneel">' + htmlSchoolKeuze() +
      '<p class="keuze-nota">Een andere school kiezen zet dit tabblad op slot; je geeft dan de expertcode van die vestiging in. ' +
      "Wat niet bewaard is, gaat verloren.</p></div>" +
      htmlToetsen() + htmlOefendossier() + htmlKlas() + htmlTaken() + htmlTeksten() + htmlMail() +
      '<div class="paneel beheer-voet">' +
      '<button type="button" class="btn-primair" data-role="bewaren"' + (bezig ? " disabled" : "") + ">" +
      (bezig ? "Bezig met bewaren…" : "Bewaren") + "</button> " +
      '<button type="button" data-role="opnieuw"' + (bezig ? " disabled" : "") + ">Wijzigingen ongedaan maken</button>" +
      htmlMelding() +
      '<p class="keuze-nota">Alles komt in de Google Sheet van deze vestiging terecht, in de tabbladen Klas, ' +
      "Taken en Instellingen. Je kan het daar ook rechtstreeks aanpassen. De leerlingen zien de wijziging zodra " +
      "ze de app opnieuw openen.</p>" +
      "</div>";
  }

  /* ======================================================================
     Praten met de server
     ====================================================================== */

  function ontgrendel(code) {
    var a = api();
    if (bezig) return;                       // dubbelklik of Enter erbovenop
    if (!a || !school) { zegFout("Kies eerst je school."); herteken(); return; }
    if (!a.actiefVoor(school)) {
      zegFout("Voor deze vestiging is de koppeling met Google Sheets nog niet ingesteld.");
      herteken();
      return;
    }
    bezig = true;
    var voor = huidigeVestiging();
    zegBezig("Even geduld — het script van Google moet eerst wakker worden. De eerste keer duurt dat vlot tien seconden.");
    herteken();
    a.haalVoor(voor, { actie: "beheer", sleutel: a.sleutelVoor(voor), expertcode: code })
      .then(function (r) {
        if (huidigeVestiging() !== voor) return;   // intussen een andere school
        bezig = false;
        if (!r || !r.ok) {
          zegFout(r && r.uitleg ? r.uitleg : "Die code klopt niet.");
          herteken();
          return;
        }
        expertcode = code;
        ontgrendeld = true;
        melding = null;      // "Even geduld…" hoort niet meer te blijven staan
        neemOver(r);
        herteken();
      })
      .catch(function (err) {
        if (huidigeVestiging() !== voor) return;
        bezig = false;
        console.error(err);
        zegFout(a.foutUitleg(err));
        herteken();
      });
  }

  function neemOver(r) {
    model.mail = r.meldingMail || "";
    testMelding = null;
    model.instellingen = r.instellingen || {};
    model.taken = (r.taken || []).map(function (t) {
      return { categorie: t.categorie, link: t.link || "", opmerking: t.opmerking || "" };
    });
    model.klas = (r.klas || []).map(function (l) {
      return { naam: l.naam, code: l.code || "", opmerking: l.opmerking || "", weg: false };
    });
  }

  function bewaar() {
    var a = api();
    if (!a || bezig) return;                 // één keer tegelijk, nooit meer
    if (!ontgrendeld || !school) return;
    var voor = huidigeVestiging();
    var foutMail = mailAdressen(model.mail).fout;
    if (foutMail.length) {
      zegFout("Niet bewaard: dit is geen geldig e-mailadres bij Melding bij indienen: " + foutMail.join(", "));
      herteken();
      return;
    }
    bezig = true;
    testMelding = null;     // de melding van de testmail hoort niet meer bij wat nu gebeurt
    zegBezig("Bezig met bewaren…");
    herteken();

    var klas = model.klas
      .filter(function (l) { return !l.weg && String(l.naam || "").trim(); })
      .map(function (l) { return { naam: l.naam.trim(), code: l.code, opmerking: l.opmerking }; });

    var taken = taakCategorieen().map(function (cat) {
      var t = taakVoor(cat);
      return { categorie: cat, link: String(t.link || "").trim(), opmerking: t.opmerking || "" };
    });

    a.stuurVoor(voor, {
      actie: "beheerBewaren",
      sleutel: a.sleutelVoor(voor),
      expertcode: expertcode,
      instellingen: Object.assign({}, model.instellingen, { meldingMail: mailAdressen(model.mail).goed.join(", ") }),
      taken: taken,
      klas: klas,
    })
      .then(function (r) {
        // Intussen een andere school gekozen: dit antwoord hoort bij de
        // vorige. Bewaard is het daar wel; het scherm is al dicht.
        if (huidigeVestiging() !== voor) return;
        bezig = false;
        if (!r || !r.ok) {
          // De foutmelding van de server erbij: anders valt er niet te
          // achterhalen wát er misliep (een ontbrekend tabblad, een
          // verkeerde code …).
          zegFout(r && r.uitleg ? r.uitleg
            : "Bewaren lukte niet" + (r && r.fout ? " (melding van de server: " + r.fout + ")" : "") + ". Probeer het opnieuw.");
          herteken();
          return;
        }
        // De server geeft de klaslijst terug mét de codes die ze zopas
        // aangemaakt heeft, zodat de expert ze meteen kan doorgeven. De
        // ingetikte teksten en taken blijven staan zoals ze hier staan: wie
        // tijdens het bewaren nog iets wijzigde, mag dat niet kwijtspelen.
        model.klas = (r.klas || klas).map(function (l) {
          return { naam: l.naam, code: l.code || "", opmerking: l.opmerking || "", weg: false };
        });
        // De app zelf (welkomsttekst, knoppen, namenlijst) meteen bijwerken
        // met wat de server terugstuurde. Vroeger werd daarvoor nóg eens
        // opgehaald, en dat verdubbelde de wachttijd bij elke bewaarbeurt.
        a.neemBeheerOver(r, voor);
        zegOk("Bewaard. De leerlingen zien dit zodra ze de app opnieuw openen.");
        herteken();
      })
      .catch(function (err) {
        // Het verzoek is onderweg misgelopen. Dat betekent níét dat er niets
        // bewaard is: Apps Script schrijft gewoon door en laat soms enkel het
        // antwoord vallen. Voor we iets beweren, gaan we in de Sheet kijken.
        console.error(err);
        if (huidigeVestiging() !== voor) return;
        zegBezig("De verbinding viel weg. Even nakijken of het toch bewaard is…");
        herteken();
        kijkNaOfHetBewaardIs(klas, taken);
      });
  }

  /* Haalt opnieuw op wat er in de Sheet staat en vergelijkt dat met wat we
     net probeerden te bewaren. Staat het er, dan is er niets aan de hand. */
  function kijkNaOfHetBewaardIs(klas, taken) {
    var a = api();
    if (!a) { bezig = false; return; }
    var voor = huidigeVestiging();
    setTimeout(function () {
      if (huidigeVestiging() !== voor) return;
      a.haalVoor(voor, { actie: "beheer", sleutel: a.sleutelVoor(voor), expertcode: expertcode })
        .then(function (r) {
          if (huidigeVestiging() !== voor) return;
          bezig = false;
          if (r && r.ok && komtOvereen(r, klas, taken)) {
            neemOver(r);
            a.neemBeheerOver(r, voor);
            zegOk("Toch bewaard. Het antwoord van de server bleef onderweg steken, maar alles staat in de Sheet.");
          } else {
            zegFout("Bewaren is niet gelukt. Probeer het opnieuw — wat je hier ingevuld hebt, blijft staan.");
          }
          herteken();
        })
        .catch(function (err) {
          if (huidigeVestiging() !== voor) return;
          bezig = false;
          console.error(err);
          zegFout(a.foutUitleg(err) + " Kijk in de Sheet na of je wijziging er toch staat voor je opnieuw op Bewaren klikt.");
          herteken();
        });
    }, 2000);
  }

  function komtOvereen(r, klas, taken) {
    var namenDaar = (r.klas || []).map(function (l) { return sleutelNaam(l.naam); }).sort().join("|");
    var namenHier = klas.map(function (l) { return sleutelNaam(l.naam); }).sort().join("|");
    if (namenDaar !== namenHier) return false;

    var links = {};
    (r.taken || []).forEach(function (t) { links[t.categorie] = String(t.link || ""); });
    for (var i = 0; i < taken.length; i++) {
      if (String(links[taken[i].categorie] || "") !== String(taken[i].link || "")) return false;
    }
    if (String(r.meldingMail || "") !== mailAdressen(model.mail).goed.join(", ")) return false;
    var inst = r.instellingen || {};
    var sleutels = Object.keys(model.instellingen);
    for (var j = 0; j < sleutels.length; j++) {
      if (String(inst[sleutels[j]] || "") !== String(model.instellingen[sleutels[j]] || "")) return false;
    }
    return true;
  }

  /* ======================================================================
     Wat app.js van dit bestand gebruikt
     ====================================================================== */

  window.BEHEER = {
    // Het tabblad staat er zodra er een koppeling is. Wat erachter zit,
    // wordt op de server afgeschermd met de expertcode.
    beschikbaar: function () {
      var a = api();
      return !!(a && a.ingesteld());
    },

    html: function () {
      kiesStandaardSchool();
      return ontgrendeld ? htmlOpen() : htmlSlot();
    },

    naRender: function (el) {
      /* app.js bouwt de pagina telkens opnieuw op, maar altijd binnen
         hetzelfde #pagina-inhoud. De luisteraars hieronder hangen aan dát
         element en blijven dus gewoon liggen als de inhoud vervangen wordt.
         Ze hier elke keer opnieuw leggen betekende dat één klik op Bewaren
         evenveel keer verstuurd werd als de pagina intussen hertekend was —
         bij twintig leerlingen toevoegen dus twintig gelijktijdige verzoeken
         naar Google. Vandaar: één keer binden, en niet meer. */
      if (gebondenAan === el) return;
      gebondenAan = el;

      el.addEventListener("input", function (e) {
        if (!opBeheerpagina()) return;
        var t = e.target;
        var rol = t.dataset && t.dataset.role;
        if (rol === "expertcode") { expertcode = t.value; return; }
        if (rol === "mail") { model.mail = t.value; return; }
        if (rol === "inst") { model.instellingen[t.dataset.sleutel] = t.value; return; }
        if (rol === "taak") { taakVoor(t.dataset.cat).link = t.value; return; }
        if (rol === "klas-naam") { model.klas[+t.dataset.i].naam = t.value; return; }
        if (rol === "klas-opm") { model.klas[+t.dataset.i].opmerking = t.value; return; }
      });

      // Een keuzelijst meldt zich met "change" (niet overal met "input").
      el.addEventListener("change", function (e) {
        if (!opBeheerpagina()) return;
        var t = e.target;
        if (t.dataset && t.dataset.role === "beheer-school") { wisselSchool(t.value); return; }
        if (t.dataset && t.dataset.role === "toets-leerling") { zetToetsLeerling(t.dataset.naam, t.dataset.leerling, t.value); herteken(); return; }
        if (t.dataset && t.dataset.role === "toets") { zetToets(t.dataset.naam, t.value); herteken(); return; }
        if (t.tagName === "SELECT" && t.dataset && t.dataset.role === "inst") {
          model.instellingen[t.dataset.sleutel] = t.value;
          // Bij nee meteen alles van Noor van het scherm halen (en bij ja terug).
          if (t.dataset.sleutel === "oefendossier") herteken();
        }
      });

      el.addEventListener("keydown", function (e) {
        if (!opBeheerpagina()) return;
        if (e.key === "Enter" && e.target.dataset && e.target.dataset.role === "expertcode") {
          ontgrendel(e.target.value.trim());
        }
      });

      el.addEventListener("click", function (e) {
        if (!opBeheerpagina()) return;
        var knop = e.target.closest ? e.target.closest("[data-role]") : null;
        if (!knop || knop.tagName !== "BUTTON") return;
        var rol = knop.dataset.role;

        if (rol === "ontgrendel") {
          var veldje = el.querySelector('[data-role="expertcode"]');
          ontgrendel(veldje ? veldje.value.trim() : "");
          return;
        }
        if (rol === "klas-erbij") {
          model.klas.push({ naam: "", code: "", opmerking: "", weg: false });
          herteken();
          // Meteen in het nieuwe veld staan: anders is het toevoegen van
          // twintig namen twintig keer klikken en scrollen.
          var velden = document.querySelectorAll('[data-role="klas-naam"]');
          if (velden.length) velden[velden.length - 1].focus();
          return;
        }
        if (rol === "klas-weg") {
          var l = model.klas[+knop.dataset.i];
          if (l) l.weg = !l.weg;
          herteken();
          return;
        }
        if (rol === "klas-plak-doen") {
          var vak = el.querySelector('[data-role="klas-plak"]');
          if (!vak) return;
          var bestaand = {};
          model.klas.forEach(function (x) { bestaand[sleutelNaam(x.naam)] = true; });
          vak.value.split(/\r?\n/).forEach(function (regel) {
            var naam = regel.trim();
            if (!naam || bestaand[sleutelNaam(naam)]) return;
            bestaand[sleutelNaam(naam)] = true;
            model.klas.push({ naam: naam, code: "", opmerking: "", weg: false });
          });
          vak.value = "";
          melding = null;
          herteken();
          return;
        }
        if (rol === "testmail") { stuurTestmail(); return; }
        if (rol === "bewaren") { bewaar(); return; }
        if (rol === "opnieuw") { ontgrendel(expertcode); return; }
      });
    },
  };

  function sleutelNaam(n) {
    return String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }
})();
