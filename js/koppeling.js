/* koppeling.js — Boekhoudapp Kern 8, De MET
 *
 * Alles wat met de Google Sheet praat. Dit bestand staat bewust los van
 * app.js: zonder koppeling (of bij een storing) blijft de app gewoon
 * werken, met de vertrouwde opslag in de browser.
 *
 * Drie dingen gebeuren hier:
 *
 *   1. Aanmelden   de leerling kiest de eigen naam uit de lijst en tikt de
 *                  persoonlijke code. Die code wordt op de server gecheckt,
 *                  want in dit bestand mag ze niet staan (het is publiek
 *                  leesbaar). Eenmaal goed, onthoudt de browser ze.
 *
 *   2. Bewaren     het volledige werk gaat op de achtergrond naar een map
 *                  in de Drive van de vakexpert. Leerlingen hebben daar
 *                  zelf geen toegang toe: het script draait onder het account
 *                  van de vakexpert en geeft alleen terug wat bij de
 *                  aanmelding hoort. Zo kan een leerling op eender welke
 *                  computer verder werken.
 *
 *   3. Indienen    de leerling kiest zelf welke categorieën doorgestuurd
 *                  worden ter nakijking, en haalt achteraf de feedback op.
 *
 * app.js roept hier twee dingen aan, meer niet:
 *   window.KOPPELING_HOOKS.naWijziging()   telkens er bewaard wordt
 *   window.feedbackVoor(ref)               om feedback te tonen
 */

(function () {
  "use strict";

  var cfg = typeof KOPPELING !== "undefined" ? KOPPELING : {};

  /* De vestigingen uit config-koppeling.js. Elke vestiging heeft een eigen
     Sheet, een eigen web-app-URL en een eigen klaslijst; de app is voor alle
     drie dezelfde. */
  var vestigingen = (typeof VESTIGINGEN !== "undefined" && VESTIGINGEN && VESTIGINGEN.length)
    ? VESTIGINGEN
    : [];

  // De gekozen vestiging (een object uit de lijst hierboven).
  var vestiging = vestigingen.length === 1 ? vestigingen[0] : null;

  /* Het dossier van deze pagina (js/dossier.js of js/noor/dossier.js).
     De aanmelding (school, naam, code) delen de dossiers: dezelfde Sheet,
     dezelfde klaslijst, en zo hoeft niemand zich bij het wisselen opnieuw
     aan te melden. De feedback heeft het eigen voorvoegsel van het dossier,
     net als het werk in app.js. */
  var DOS = (typeof DOSSIER !== "undefined" && DOSSIER) ? DOSSIER : {};
  var DOSSIER_CODE = DOS.code || "";
  // Wat er in de Sheet voor de ref en de categorie komt: NOOR-AK01 en
  // "Noor · Aankopen 1 · kortingen". MetWear heeft geen voorvoegsel.
  var REF_PREFIX = DOSSIER_CODE ? DOSSIER_CODE + "-" : "";
  var CAT_PREFIX = DOSSIER_CODE ? (DOS.categoriePrefix || DOSSIER_CODE + " · ") : "";
  var AANMELD_KEY = "boekhoudapp_aanmelding";
  // De laatst opgehaalde klaslijst, teksten en taken per vestiging, gedeeld
  // door beide dossiers (zelfde Sheet). Zie haalInstellingen().
  var INSTELLINGEN_KEY_PREFIX = "boekhoudapp_instellingen_";
  var FEEDBACK_KEY_PREFIX = (DOS.opslag || "boekhoudapp") + "_feedback_";

  /* Kent het script van deze vestiging dit dossier? Een script van vóór de
     dossiers zou het werk van Noor in het werkbestand van MetWear schrijven.
     Zolang dat niet zeker is, gaat er van een dossier met een code niets naar
     de server: het werk blijft dan enkel in de browser. MetWear (zonder code)
     werkt altijd zoals vroeger.
       null   nog niet gevraagd   true  ja   false  nee, script te oud */
  var dossierOk = DOSSIER_CODE ? null : true;

  // Wat de vakexpert als "in orde" aanduidt, gaat op slot: het wordt niet
  // meer meegestuurd bij een volgende inzending. Deze tekst moet exact
  // overeenkomen met BEOORDELINGEN in Code.gs en met IN_ORDE in app.js.
  var IN_ORDE = "In orde";

  // Aanmelding van deze browser: { vestiging, naam, code }
  var aanmelding = null;
  // Stand van het werk in de browser bij het aanmelden (zie naAanmelding).
  var lokaalBijAanmelding = null;
  // Feedback per verrichting, nieuwste eerst:
  // { REF: [ { beoordeling, feedback, ingediend }, … ] }
  var feedback = {};
  // Er is werk gewijzigd sinds de laatste keer bewaren naar de Drive.
  var teBewaren = false;
  var bezigMetBewaren = false;

  // Wat de vakexpert in de Sheet ingesteld heeft (teksten, links), de taken
  // in Classroom per categorie, en de klaslijst zoals de server ze geeft.
  // Zolang die er niet zijn, valt de app terug op js/data-klas.js en op de
  // standaardteksten in app.js.
  var instellingen = {};
  var taken = {};
  var klasServer = null;        // { code: "LEU", namen: [...] }
  var vulNamenFn = null;        // bouwAanmeldUI zet die hier klaar
  var laatsteFeedbackTijd = 0;
  var instellingenBezig = false;   // er loopt al een ophaalronde
  var eersteRondeKlaar = false;    // de eerste ophaalronde van de namen is voorbij
  var meldingNamen = false;        // er staat een melding dat de namen ontbreken
  var namenBezig = false;          // (enkel apps met een aparte namenronde)

  /* ======================================================================
     Kleine hulpjes
     ====================================================================== */

  // De web-app en het sleutelwoord van de gekozen vestiging.
  function webAppUrl() { return (vestiging && vestiging.webAppUrl) || ""; }
  function sleutelwoord() { return (vestiging && vestiging.sleutel) || ""; }

  // Is er iets om mee te praten? actief() kijkt naar de gekozen vestiging,
  // ingesteld() naar de app als geheel (voor de knoppen bovenaan).
  function actief() { return !!webAppUrl(); }
  function ingesteld() {
    return vestigingen.some(function (v) { return !!v.webAppUrl; });
  }

  /* Is er op deze computer iemand aangemeld bij de gekozen school? Bepaalt
     welke knop er staat: Aanmelden of Afmelden, nooit allebei. */
  function isAangemeld() {
    return !!(aanmelding && aanmelding.naam && vestiging && aanmelding.vestiging === vestiging.code);
  }

  function vestigingMet(code) {
    for (var i = 0; i < vestigingen.length; i++) {
      if (String(vestigingen[i].code) === String(code)) return vestigingen[i];
    }
    return null;
  }

  function vestigingLabel(v) {
    if (!v) return "";
    return v.naam ? v.naam : v.code;
  }

  // De klaslijst van één vestiging. KLASLIJSTEN staat in data-klas.js.
  function klaslijstVoor(code) {
    // De Sheet is de enige plaats waar de klaslijst bijgehouden wordt: daar
    // staan de namen én de codes bij elkaar. js/data-klas.js blijft als
    // noodoplossing bestaan voor als de server onbereikbaar is.
    if (klasServer && klasServer.code === code && klasServer.namen.length) {
      return klasServer.namen;
    }
    if (typeof KLASLIJSTEN !== "undefined" && KLASLIJSTEN && KLASLIJSTEN[code]) {
      return KLASLIJSTEN[code] || [];
    }
    return [];
  }

  function normaliseerNaam(n) {
    return String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function status(tekst, soort) {
    var el = document.getElementById("koppeling-status");
    if (!el) return;
    el.textContent = tekst || "";
    el.className = "koppeling-status" + (soort ? " " + soort : "");
  }

  function lees(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function schrijf(key, waarde) {
    try { localStorage.setItem(key, waarde); } catch (e) { /* vol of geblokkeerd */ }
  }

  function datumTekst(iso) {
    if (!iso) return "onbekend";
    var d = new Date(iso);
    if (isNaN(d)) return "onbekend";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " om " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  /* ======================================================================
     Verkeer met de web-app
     ====================================================================== */

  /* Hoe lang we op Google wachten voor we het opgeven. Een koud script doet
     er vlot tien seconden over; blijft het na een minuut stil, dan komt er
     ook niets meer. Zonder deze grens bleef een verzoek dat nergens meer
     heen ging voor altijd hangen, en bleef de knop grijs. */
  var WACHT_MS = 60000;

  /* Eén plaats waar er met de web-app gepraat wordt. Ze doet drie dingen die
     een kale fetch niet doet:

       • ze geeft op na WACHT_MS in plaats van eeuwig te blijven wachten;
       • ze kijkt naar de HTTP-status én naar wat er terugkomt. Apps Script
         antwoordt bij een storing met een HTML-pagina, en JSON.parse maakte
         daar een nietszeggende fout van ("Unexpected token <");
       • ze onthoudt in de fout wát er misging, zodat foutUitleg() de
         gebruiker iets bruikbaars kan tonen in plaats van altijd
         "geen verbinding". */
  function verzoek(url, opts) {
    var controle = typeof AbortController === "function" ? new AbortController() : null;
    var klok = setTimeout(function () { if (controle) controle.abort(); }, WACHT_MS);
    var instellingenFetch = { method: opts.method, redirect: "follow" };
    if (opts.headers) instellingenFetch.headers = opts.headers;
    if (opts.body) instellingenFetch.body = opts.body;
    if (controle) instellingenFetch.signal = controle.signal;

    return fetch(url, instellingenFetch)
      .then(function (r) {
        // r.ok en r.text() bestaan niet in elk testharnas; valt terug op
        // r.json() zoals vroeger.
        if (typeof r.text !== "function") return r.json();
        if (r.ok === false) throw soortFout("http", "De server antwoordde met foutcode " + r.status + ".");
        return r.text().then(function (tekst) {
          try {
            return JSON.parse(tekst);
          } catch (e) {
            // Bijna altijd de aanmeldpagina of een storingspagina van Google.
            throw soortFout("geenJson",
              "De server stuurde geen antwoord terug dat de app begrijpt. " +
              "Meestal betekent dat dat het script van Google opnieuw aangemeld moet worden of even overbelast is.");
          }
        });
      })
      .then(function (antw) { clearTimeout(klok); return antw; })
      .catch(function (err) {
        clearTimeout(klok);
        if (err && err.soort) throw err;
        if (err && err.name === "AbortError") {
          throw soortFout("traag", "De server antwoordde niet binnen de minuut.");
        }
        throw soortFout("netwerk", "Geen verbinding met de server.");
      });
  }

  function soortFout(soort, tekst) {
    var e = new Error(tekst);
    e.soort = soort;
    return e;
  }

  /* Wat we de gebruiker tonen als een verzoek misliep. Vroeger stond er
     altijd "Geen verbinding met de server", ook als de server wél antwoordde
     maar met een storingspagina — en dan ging je op de verkeerde plaats
     zoeken. */
  function foutUitleg(err) {
    if (err && err.soort === "traag") {
      return "De server antwoordde niet binnen de minuut. Meestal is ze even overbelast; probeer het zo dadelijk opnieuw.";
    }
    if (err && err.soort === "geenJson") return err.message;
    if (err && err.soort === "http") return err.message + " Probeer het zo dadelijk opnieuw.";
    return "Geen verbinding met de server.";
  }

  function haal(params) {
    var url = webAppUrl() + "?" + Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
    }).join("&");
    return verzoek(url, { method: "GET" });
  }

  // Bewust text/plain: bij application/json stuurt de browser eerst een
  // OPTIONS-verzoek, en daar antwoordt Apps Script niet op. De verzending
  // zou dan altijd stuklopen op CORS.
  function stuur(data) {
    return verzoek(webAppUrl(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
  }

  // Het sleutelwoord van de vestiging en de aanmelding van deze browser bij
  // een verzoek zetten. Zowel GET (als queryparameters) als POST (in de
  // body) hebben ze nodig, dus één functie voor allebei.
  function metAanmelding(data) {
    data.sleutel = sleutelwoord();
    data.naam = aanmelding ? aanmelding.naam : "";
    data.code = aanmelding ? aanmelding.code : "";
    if (DOSSIER_CODE) data.dossier = DOSSIER_CODE;
    return data;
  }

  function foutTekst(antwoord) {
    if (!antwoord) return "geen antwoord van de server";
    if (antwoord.fout === "code") return "die code klopt niet";
    if (antwoord.fout === "naam onbekend") return "die naam staat niet in de klaslijst";
    if (antwoord.fout === "sleutel") {
      return "het sleutelwoord van de app komt niet overeen met dat van het script — " +
        "verwittig je vakexpert (SLEUTEL in Code.gs tegenover sleutel in config-koppeling.js)";
    }
    return antwoord.fout || "onbekende fout";
  }

  /* ======================================================================
     Aanmelden
     ====================================================================== */

  function bouwAanmeldUI() {
    var vestSelect = document.getElementById("vestiging-select");
    var select = document.getElementById("leerling-select");
    var naamInput = document.getElementById("leerling-naam-input");
    var codeVeld = document.getElementById("leerling-code");
    var knop = document.getElementById("btn-aanmelden");
    if (!select || !naamInput) return;

    // De vestigingskeuze verschijnt enkel als er meer dan één is. Bij één
    // vestiging blijft het scherm even eenvoudig als vroeger.
    if (vestSelect) {
      vestSelect.hidden = vestigingen.length < 2;
      if (vestigingen.length > 1) {
        vestSelect.innerHTML = '<option value="">— kies je school —</option>' +
          vestigingen.map(function (v) {
            return '<option value="' + esc(v.code) + '">' + esc(vestigingLabel(v)) + "</option>";
          }).join("");
        if (vestiging) vestSelect.value = vestiging.code;
        vestSelect.addEventListener("change", function () {
          vestiging = vestigingMet(vestSelect.value);
          status("");
          // Elke vestiging heeft haar eigen Sheet, en dus haar eigen
          // klaslijst, teksten en taken.
          instellingen = {}; taken = {}; klasServer = null;
          if (DOSSIER_CODE) dossierOk = null;
          window.INSTELLINGEN = instellingen;
          vulNamen();
          // Meteen hertekenen: stond er een open beheertabblad van de vorige
          // school, dan moet dat nu dicht (beheer.js ziet de wissel).
          if (window.APP && APP.renderAlles) APP.renderAlles();
          haalInstellingen();
        });
      }
    }

    knop.addEventListener("click", meldAan);
    codeVeld.addEventListener("keydown", function (e) { if (e.key === "Enter") meldAan(); });
    select.addEventListener("change", function () { status(""); });

    vulNamenFn = vulNamen;
    vulNamen();

    /* De namenlijst hangt af van de gekozen vestiging, dus ze wordt telkens
       opnieuw opgebouwd. Een leerling kiest haar naam altijd uit de lijst:
       met een vrij naamveld typten leerlingen zelf hun naam als de lijst
       traag binnenkwam, en dan liep het aanmelden mis. Tot de namen er zijn,
       blijven de keuzelijst, het codeveld en de knop grijs. Enkel als er
       helemaal geen koppeling ingesteld is, blijft het vrije naamveld van
       app.js in dienst (de app werkt dan volledig lokaal). */
    function vulNamen() {
      var label = document.querySelector('label[for="leerling-naam-input"], label[for="leerling-select"]');
      if (!ingesteld()) {
        select.hidden = true;
        codeVeld.hidden = true;
        knop.hidden = true;
        naamInput.hidden = false;
        if (label) label.setAttribute("for", "leerling-naam-input");
        return;
      }
      naamInput.hidden = true;
      select.hidden = false;
      if (label) label.setAttribute("for", "leerling-select");

      // Aangemeld: de naam blijft staan, maar codeveld en Aanmelden zijn weg.
      // Wisselen van leerling of school kan pas na Afmelden.
      var aangemeld = isAangemeld();
      codeVeld.hidden = aangemeld;
      knop.hidden = aangemeld;
      if (vestSelect) { vestSelect.disabled = aangemeld; vestSelect.classList.toggle("aangemeld", aangemeld); }
      select.classList.toggle("aangemeld", aangemeld);
      if (aangemeld) {
        var namen = klaslijstVoor(vestiging.code);
        if (namen.indexOf(aanmelding.naam) === -1) namen = [aanmelding.naam];
        select.innerHTML = namen.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + "</option>"; }).join("");
        select.value = aanmelding.naam;
        select.disabled = true;
        select.setAttribute("data-vestiging", vestiging.code);
        if (meldingNamen) { status(""); meldingNamen = false; }
        return;
      }

      var lijst = vestiging ? klaslijstVoor(vestiging.code) : [];
      if (!lijst.length) {
        var tekst, melding = "";
        if (!vestiging) {
          tekst = "— kies eerst je school —";
        } else if (!actief()) {
          tekst = "Geen namen gevonden";
          melding = "Voor " + vestigingLabel(vestiging) + " is de koppeling nog niet ingesteld — verwittig je vakexpert.";
        } else if (!eersteRondeKlaar || namenBezig || instellingenBezig) {
          tekst = "Namen worden geladen…";
        } else {
          tekst = "Geen namen gevonden";
          melding = "De namenlijst kon niet geladen worden. Herlaad de pagina; lukt het dan nog niet, verwittig je vakexpert.";
        }
        zetGrijs(true);
        select.innerHTML = '<option value="">' + esc(tekst) + "</option>";
        select.removeAttribute("data-vestiging");
        if (melding) { status(melding, "fout"); meldingNamen = true; }
        return;
      }
      if (meldingNamen) { status(""); meldingNamen = false; }

      // Komt de verse lijst binnen terwijl de leerling al een naam koos (uit
      // de bewaarde lijst), dan blijven die naam en de code gewoon staan.
      var gekozen = select.disabled ? "" : select.value;
      var zelfdeSchool = select.getAttribute("data-vestiging") === (vestiging ? vestiging.code : "");
      zetGrijs(false);
      select.innerHTML = '<option value="">— kies je naam —</option>' +
        lijst.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + "</option>"; }).join("");
      select.setAttribute("data-vestiging", vestiging ? vestiging.code : "");

      if (gekozen && zelfdeSchool && lijst.indexOf(gekozen) !== -1) {
        select.value = gekozen;
      } else if (aanmelding && vestiging && aanmelding.vestiging === vestiging.code) {
        select.value = aanmelding.naam;
        codeVeld.value = aanmelding.code;
      } else {
        select.value = "";
        codeVeld.value = "";
      }
    }

    function zetGrijs(grijs) {
      select.disabled = grijs;
      codeVeld.disabled = grijs;
      knop.disabled = grijs;
    }
  }

  function meldAan() {
    var naam = document.getElementById("leerling-select").value;
    var code = document.getElementById("leerling-code").value.trim();
    if (!vestiging) { status("Kies eerst je school.", "fout"); return; }
    if (!actief()) {
      status("Voor " + vestigingLabel(vestiging) + " is de koppeling nog niet ingesteld — verwittig je vakexpert.", "fout");
      return;
    }
    if (!naam) { status("Kies eerst je naam.", "fout"); return; }

    status("Bezig met aanmelden…");
    haal({ actie: "aanmelden", sleutel: sleutelwoord(), naam: naam, code: code })
      .then(function (r) {
        if (!r || !r.ok) { status("Aanmelden lukt niet: " + foutTekst(r), "fout"); return; }
        aanmelding = { vestiging: vestiging.code, naam: r.leerling || naam, code: code };
        schrijf(AANMELD_KEY, JSON.stringify(aanmelding));
        status("Aangemeld.", "ok");
        if (vulNamenFn) vulNamenFn();
        naAanmelding();
      })
      .catch(function (err) {
        status(foutUitleg(err) + " Je werk wordt wel gewoon in deze browser bewaard.", "fout");
        console.error(err);
      });
  }

  /**
   * Na een geslaagde aanmelding: het lokale werk van deze browser en het
   * bewaarde werk in de Drive naast elkaar leggen. Er wordt nooit zomaar
   * overschreven zonder datumvergelijking — de recentste versie wint.
   */
  function naAanmelding() {
    // Twee vestigingen kunnen een gelijknamige leerling hebben. De
    // bewaarsleutel in de browser krijgt daarom de code van de vestiging
    // erbij, zodat ze op een gedeelde computer niet in elkaars werk komen.
    if (APP.zetOpslagPrefix) APP.zetOpslagPrefix(aanmelding.vestiging || "");
    APP.laadStudent(aanmelding.naam);
    // Hoe het werk in deze browser eruitzag op het moment van aanmelden. Het
    // antwoord van Google kan seconden op zich laten wachten; typt de
    // leerling intussen al iets, dan is de lokale versie plots "nieuwer" en
    // zou ze het volledige werk op de Drive overschrijven. Daarom wordt
    // vergeleken met deze momentopname, niet met de stand bij het antwoord.
    lokaalBijAanmelding = { leeg: !Object.keys(APP.getState().boekingen || {}).length, gewijzigd: APP.getState().gewijzigd || null };
    laadFeedbackUitBrowser();
    APP.renderAlles();

    zekerVanDossier(function (ok) {
      if (!ok) { status(TEKST_SCRIPT_TE_OUD, "fout"); return; }
      haalWerkVanServer();
      if (cfg.feedbackBijOpstart) haalFeedback(true);
    });
  }

  var TEKST_SCRIPT_TE_OUD = "Het oefendossier is nog niet ingesteld voor jouw school: je werk wordt enkel in deze " +
    "browser bewaard en je kan nog niet indienen. Verwittig je vakexpert (Code.gs bijwerken).";

  /* Roept daarna(true) op als er voor dit dossier met de server gepraat mag
     worden. Voor MetWear meteen; voor een ander dossier pas als het script
     van de vestiging laten weten heeft dat het het dossier kent. */
  function zekerVanDossier(daarna) {
    if (dossierOk !== null) { daarna(dossierOk); return; }
    haalInstellingen(function () { daarna(dossierOk === true); });
  }

  function haalWerkVanServer() {
    haal(metAanmelding({ actie: "werk" }))
      .then(function (r) {
        if (!r || !r.ok) { status(foutTekst(r), "fout"); return; }
        // Geen melding over welke versie het wordt: de recentste wint gewoon,
        // en "Aangemeld." blijft staan.
        if (!r.gevonden) { startAutoBewaren(); return; }

        var lokaalLeeg = lokaalBijAanmelding.leeg;
        var lokaalGewijzigd = lokaalBijAanmelding.gewijzigd;

        if (lokaalLeeg) { neemOver(r); return; }
        if (lokaalGewijzigd && r.gewijzigd && new Date(lokaalGewijzigd) >= new Date(r.gewijzigd)) {
          startAutoBewaren();
          return;
        }
        // De versie op de server is de jongste (bv. verder gewerkt op een
        // andere computer): die nemen we zonder te vragen. De leerling koos
        // toch altijd het recentste, en de oudere versie kan de vakexpert
        // nog terugzetten.
        neemOver(r);
      })
      .catch(function (err) {
        status("Geen verbinding — je werk blijft in deze browser bewaard.", "fout");
        console.error(err);
        startAutoBewaren();
      });
  }

  function neemOver(r) {
    APP.setState(r.state, aanmelding.naam);
    APP.saveState();
    APP.renderAlles();
    startAutoBewaren();
  }

  /* ======================================================================
     Werk bewaren op de server
     ====================================================================== */

  function startAutoBewaren() {
    if (startAutoBewaren.gestart) return;
    startAutoBewaren.gestart = true;
    var ms = Math.max(1, cfg.bewaarIntervalMinuten || 2) * 60000;
    setInterval(function () { bewaarNaarServer(false); }, ms);

    // Wie de laptop dichtklapt of het tabblad sluit, mag niets kwijtspelen.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") bewaarViaBeacon();
    });
    window.addEventListener("pagehide", bewaarViaBeacon);
  }

  function bewaarNaarServer(altijd) {
    if (!actief() || !aanmelding || dossierOk !== true) return Promise.resolve(false);
    if (!altijd && !teBewaren) return Promise.resolve(false);
    if (bezigMetBewaren) return Promise.resolve(false);

    bezigMetBewaren = true;
    teBewaren = false;
    status("Bezig met bewaren…");

    return stuur(metAanmelding({ actie: "bewaren", state: APP.getState() }))
      .then(function (r) {
        bezigMetBewaren = false;
        if (r && r.ok) { status("Bewaard op de server om " + datumTekst(r.gewijzigd), "ok"); return true; }
        teBewaren = true;
        status("Bewaren lukte niet: " + foutTekst(r), "fout");
        return false;
      })
      .catch(function (err) {
        bezigMetBewaren = false;
        teBewaren = true;   // opnieuw proberen bij de volgende ronde
        status("Even geen verbinding — je werk staat wel veilig in deze browser.", "fout");
        console.error(err);
        return false;
      });
  }

  // Bij het sluiten van het tabblad is er geen tijd meer voor een gewoon
  // verzoek. sendBeacon vertrekt ook als de pagina al aan het afsluiten is.
  function bewaarViaBeacon() {
    if (!actief() || !aanmelding || !teBewaren || dossierOk !== true) return;
    try {
      var pakket = JSON.stringify(metAanmelding({ actie: "bewaren", state: APP.getState() }));
      var blob = new Blob([pakket], { type: "text/plain;charset=utf-8" });
      if (navigator.sendBeacon(webAppUrl(), blob)) teBewaren = false;
    } catch (e) { console.error(e); }
  }


  /* ======================================================================
     Instellingen uit de Sheet

     De teksten, de links, de taken in Classroom en de namen van de klaslijst
     staan sinds deze versie in de Google Sheet van de vestiging, en niet
     meer in de bestanden op GitHub. De vakexpert past ze aan in het
     beheertabblad van de app; hier worden ze opgehaald.

     Ze worden opgehaald zodra de vestiging bekend is, dus vóór de leerling
     aangemeld is: de namenlijst is er nu net voor nodig.
     ====================================================================== */

  function haalInstellingen(daarna) {
    if (!actief()) { if (daarna) daarna(); return; }
    // Loopt er al een ronde, dan is een tweede verspilling: Google krijgt
    // twee keer dezelfde vraag en de app moet twee keer wachten.
    if (instellingenBezig) { if (daarna) daarna(); return; }
    instellingenBezig = true;
    if (vulNamenFn) vulNamenFn();
    var voorVestiging = vestiging.code;
    /* Google laat een web-app soms seconden wachten voor ze antwoordt. De
       versie van de vorige keer staat al in de browser: die verschijnt
       meteen, zodat de leerling haar naam al kan kiezen. Het verse antwoord
       vervangt ze zodra het binnen is. Enkel na het leegmaken van de cache
       (of de allereerste keer) is er dus nog te wachten. */
    if (!klasServer || klasServer.code !== voorVestiging) {
      try {
        var bewaard = JSON.parse(lees(INSTELLINGEN_KEY_PREFIX + voorVestiging) || "null");
        if (bewaard) zetInstellingen(voorVestiging, bewaard.instellingen, bewaard.taken, bewaard.klas);
      } catch (e) { /* kapotte kopie: gewoon wachten op de server */ }
    }
    haal({ actie: "instellingen", sleutel: sleutelwoord() })
      .then(function (r) {
        instellingenBezig = false;
        eersteRondeKlaar = true;
        // Intussen een andere school gekozen? Dan is dit antwoord verouderd.
        if (!vestiging || vestiging.code !== voorVestiging) return;
        if (!r || !r.ok) { if (vulNamenFn) vulNamenFn(); if (daarna) daarna(); return; }
        if (DOSSIER_CODE) dossierOk = Array.isArray(r.dossiers) && r.dossiers.indexOf(DOSSIER_CODE) !== -1;
        zetInstellingen(voorVestiging, r.instellingen, r.taken, r.klas);
        if (daarna) daarna();
      })
      .catch(function (err) {
        instellingenBezig = false;
        eersteRondeKlaar = true;
        // Onbereikbaar? Dan valt de app terug op js/data-klas.js en op de
        // standaardteksten. Geen foutmelding: de leerling kan hier niets aan
        // doen en de app werkt gewoon verder.
        if (vulNamenFn) vulNamenFn();
        console.error(err);
        if (daarna) daarna();
      });
  }

  /* Instellingen, taken en klaslijst van één vestiging in de app zetten en
     het scherm bijwerken. Wordt gevoed vanuit twee kanten: de gewone
     ophaalronde hierboven, en het beheertabblad dat net bewaard heeft (die
     kreeg alles al terug van de server en hoeft het dus niet nog eens op te
     halen).

     De twee antwoorden zien er lichtjes anders uit: het publieke antwoord
     geeft de taken als { categorie: link } en de klas als lijst namen, het
     beheerantwoord geeft rijen met meer erin. Allebei worden ze hier op
     dezelfde vorm gebracht. */
  function zetInstellingen(code, nieuweInstellingen, nieuweTaken, nieuweKlas) {
    instellingen = nieuweInstellingen || {};
    taken = takenAlsMap(nieuweTaken);
    klasServer = { code: code, namen: (nieuweKlas || []).map(function (l) {
      return typeof l === "string" ? l : String((l && l.naam) || "");
    }).filter(Boolean) };
    window.INSTELLINGEN = instellingen;
    // Enkel de namen, nooit de codes (het beheerantwoord heeft die erbij).
    schrijf(INSTELLINGEN_KEY_PREFIX + code, JSON.stringify({
      instellingen: instellingen, taken: taken, klas: klasServer.namen,
    }));
    zetTopbarLinks();
    if (vulNamenFn) vulNamenFn();
    APP.renderAlles();
  }

  function takenAlsMap(ruw) {
    if (!ruw) return {};
    if (!Array.isArray(ruw)) return ruw;
    var uit = {};
    ruw.forEach(function (t) {
      if (t && t.categorie && t.link) uit[t.categorie] = t.link;
    });
    return uit;
  }

  // De knoppen Cursus en Handleiding bovenaan. Staat er geen link ingevuld,
  // dan verdwijnt de knop — beter geen knop dan een knop die niets doet.
  function zetTopbarLinks() {
    [["link-cursus", instellingen.cursusUrl], ["link-handleiding", instellingen.handleidingUrl]]
      .forEach(function (paar) {
        var el = document.getElementById(paar[0]);
        if (!el) return;
        var url = String(paar[1] || "").trim();
        el.hidden = !url;
        if (url) el.href = url;
      });
  }

  /* De link naar de taak in Classroom die bij een categorie hoort. In het
     tabblad Taken van de Sheet staat er één rij per categorie; eindbalans en
     resultaatverwerking delen er één ("Resultaatverwerking & Eindbalans").

     Daar hoort de volledige link uit Classroom in te staan (taak openen → ⋮ →
     Link kopiëren). Staat er iets anders — bv. enkel het ID van de taak — dan
     toont de app de herinnering zonder knop: liever geen knop dan een knop
     die op een foutmelding uitkomt. */
  function taakLink(categorie) {
    // In de Sheet staan de taken van beide dossiers; die van het oefendossier
    // beginnen met "Noor · ". Enkel de eigen rijen tellen.
    var ruw = taken[CAT_PREFIX + categorie];
    if (!ruw) {
      var sleutels = Object.keys(taken);
      for (var i = 0; i < sleutels.length; i++) {
        var sleutel = sleutels[i];
        var vanAnderDossier = CAT_PREFIX ? sleutel.indexOf(CAT_PREFIX) !== 0 : /^\S+ · /.test(sleutel);
        if (vanAnderDossier) continue;
        var delen = sleutel.slice(CAT_PREFIX.length).split("&").map(function (d) { return d.trim().toLowerCase(); });
        if (delen.indexOf(String(categorie).toLowerCase()) !== -1) { ruw = taken[sleutel]; break; }
      }
    }
    ruw = String(ruw || "").trim();
    return /^https?:\/\//i.test(ruw) ? ruw : "";
  }

  /* Het blokje dat de leerling eraan herinnert dat indienen in de app niet
     hetzelfde is als indienen in Classroom. Zonder ingevulde links blijft de
     herinnering staan, maar dan zonder knoppen. */
  function htmlClassroom(categorieen) {
    var links = [];
    categorieen.forEach(function (cat) {
      var url = taakLink(cat);
      if (!url) return;
      if (links.some(function (l) { return l.url === url; })) return;   // gedeelde taak
      links.push({ cat: cat, url: url });
    });
    var html = '<div class="classroom-blok">' +
      "<p><strong>Dien de taak nu ook in in Classroom.</strong> Je kan dan pas feedback krijgen.</p>";
    if (links.length) {
      html += '<p class="classroom-knoppen">' + links.map(function (l) {
        return '<a class="btn-classroom" href="' + esc(l.url) + '" target="_blank" rel="noopener">' +
          esc(l.cat) + " in Classroom ↗</a>";
      }).join("") + "</p>";
    }
    return html + "</div>";
  }

  /* ======================================================================
     Indienen ter nakijking
     ====================================================================== */

  /* refs   = alles wat bij het indienen meegaat
     telRefs = waarop de tellers "geboekt" en "in orde" slaan: de
               verantwoordingsstukken zelf. Zo staan beide kolommen in het
               indienvenster op dezelfde noemer (7/9 en 6/9). */
  function maakCategorie(naam, refs, geboekt, telRefs) {
    // Verrichtingen die al in orde bevonden zijn, gaan niet meer mee. Zo
    // hoeft de vakexpert niet telkens hetzelfde opnieuw na te kijken.
    // Wat nog niet afgerond is (niet geboekt, half ingevuld), gaat ook niet
    // mee: de vakexpert krijgt enkel wat de leerling zelf af vond.
    var teSturen = refs.filter(function (r) { return !isInOrde(r) && isAfgerond(r); });
    var stand = typeof window.controleStandVoor === "function"
      ? window.controleStandVoor(naam)
      : { totaal: 0, af: 0, ok: true };
    var tel = telRefs || refs;
    return {
      naam: naam,
      totaal: tel.length,
      geboekt: geboekt,
      inOrde: tel.filter(function (r) { return isInOrde(r); }).length,
      refs: teSturen,
      // Begonnen maar niet geboekt: die gaan niet mee, maar de leerling
      // krijgt ze te zien in de bevestigingsstap (als die categorie
      // aangevinkt is).
      begonnen: refs.filter(function (r) { return APP.isBegonnenNietGeboekt && APP.isBegonnenNietGeboekt(r); }),
      controles: stand,
      // Alles wat bij deze categorie hoort, ook wat al in orde is: daarmee
      // zet de Sheet OK in het klasoverzicht als alles in orde is.
      alleRefs: refs.slice(),
    };
  }

  // De kop van de kolom in het tabblad Klas (zie CATEGORIE_KORT).
  function kortVoor(cat) {
    return (typeof CATEGORIE_KORT !== "undefined" && CATEGORIE_KORT[cat]) || cat;
  }

  /* Wat er bij het indienen meegaat naast de verrichtingen zelf:
       controles   per aangevinkte categorie: hoeveel controles er zijn,
                   hoeveel de leerling afvinkte en of er daarna nog een
                   boeking heropend werd. Komt in de kolom "controles
                   leerling" van Inzendingen.
       categorieen alle categorieën met hun verrichtingen, voor de kolommen
                   OK per categorie in het tabblad Klas.
                   Met het voorvoegsel van het dossier, net als de
                   verrichtingen zelf. */
  function extraBijIndienen(categorieen, overzicht) {
    var controles = {};
    categorieen.forEach(function (cat) {
      var c = overzicht.filter(function (x) { return x.naam === cat; })[0];
      if (!c) return;
      controles[CAT_PREFIX + cat] = {
        totaal: c.controles.totaal || 0,
        af: c.controles.af || 0,
        herbekijken: typeof window.controlesHerbekijkenVoor === "function" && window.controlesHerbekijkenVoor(cat),
      };
    });
    return {
      controles: controles,
      categorieen: overzicht.map(function (c) {
        return { categorie: CAT_PREFIX + c.naam, kort: kortVoor(c.naam), refs: c.alleRefs.map(function (r) { return REF_PREFIX + r; }) };
      }),
    };
  }

  // Afgerond = geboekt (een verrichting) of volledig ingevuld (de open
  // vragen, de berekening van de resultaatverwerking, de eindbalans).
  function isAfgerond(ref) {
    var st = maakItem(ref, "").status;
    return st === "geboekt" || st === "ingevuld";
  }

  function categorieOverzicht() {
    var st = APP.getState();
    var lijst = [];

    CATEGORIE_VOLGORDE.forEach(function (cat) {
      var items = OPDRACHTEN.filter(function (o) { return o.categorie === cat; });
      if (!items.length) return;
      var geboekt = items.filter(function (o) {
        var b = st.boekingen[o.ref];
        return b && b.geboekt;
      }).length;
      var stukken = items.map(function (o) { return o.ref; });
      var refs = stukken.slice();

      // De pagina Klanten & leveranciers hoort bij één categorie en gaat
      // daar dus in één keer mee, met de twee open vragen erbij. Ze telt ook
      // mee in de twee kolommen: anders zou een categorie 9/9 en 9/9 tonen
      // terwijl die vragen nog openstaan of nog nagekeken moeten worden.
      // "Geboekt" betekent hier: allebei de vragen ingevuld.
      if (cat === CATEGORIE_RELATIES) {
        refs.push("RELATIES");
        stukken.push("RELATIES");
        var vragen = st.relatieVragen || {};
        if (vragen.klanten && vragen.leveranciers) geboekt++;
      }

      // Of de controles afgevinkt zijn, gaat mee bij het indienen (zie
      // extraBijIndienen): de vakexpert ziet het in de kolom "controles
      // leerling". De controles zelf blijven zelfcontrole.

      lijst.push(maakCategorie(cat, refs, geboekt, stukken));
    });

    // De resultaatverwerking: de vijf berekende getallen én de boekingen
    // BELASTING en RESULTAAT. Die twee staan niet in CATEGORIE_VOLGORDE (ze
    // hebben een eigen pagina), dus zonder dit gingen ze nooit mee.
    var resIngevuld = Object.keys(st.resultaat.stap || {}).some(function (k) { return st.resultaat.stap[k]; });
    var resRefs = ["RESULTAATVERWERKING", "BELASTING", "RESULTAAT"];
    var resGeboekt = (resIngevuld ? 1 : 0) + ["BELASTING", "RESULTAAT"].filter(function (r) {
      return st.boekingen[r] && st.boekingen[r].geboekt;
    }).length;
    lijst.push(maakCategorie("Resultaatverwerking", resRefs, resGeboekt));
    lijst.push(maakCategorie("Eindbalans", ["EINDBALANS"], Object.keys(st.eindbalans || {}).length ? 1 : 0));

    // De toetsen (js/data-toets.js) die voor deze school openstaan: elk als
    // eigen categorie, achteraan. Een toets voor een andere school verschijnt
    // hier niet, en dus ook niet als kolom in het tabblad Klas.
    var toetsen = typeof window.zichtbareToetsen === "function" ? window.zichtbareToetsen() : [];
    // Toetsmodus (maken): enkel de toets kan ingediend worden. Bij
    // remediëren komt de toets gewoon bij de rest van het dossier.
    if (toetsen.length && typeof window.toetsModus === "function" && window.toetsModus()) lijst = [];
    toetsen.forEach(function (naam) {
      var items = OPDRACHTEN.filter(function (o) { return o.toets === naam; });
      if (!items.length) return;
      var refs = items.map(function (o) { return o.ref; });
      var geboekt = items.filter(function (o) { var b = st.boekingen[o.ref]; return b && b.geboekt; }).length;
      lijst.push(maakCategorie(naam, refs, geboekt));
    });
    return lijst;
  }

  function openIndienVenster() {
    if (!actief()) {
      toonMelding("Indienen", vestiging
        ? "Voor " + esc(vestigingLabel(vestiging)) + " is de koppeling met Google Sheets nog niet ingesteld."
        : "Kies bovenaan eerst je school en meld je aan.");
      return;
    }
    if (!aanmelding) {
      toonMelding("Indienen", "Meld je eerst bovenaan aan met je naam en je code.");
      return;
    }
    if (dossierOk !== true) {
      zekerVanDossier(function (ok) {
        if (ok) openIndienVenster();
        else toonMelding("Indienen", esc(TEKST_SCRIPT_TE_OUD));
      });
      return;
    }

    var overzicht = categorieOverzicht();
    var html =
      '<div class="modal-body">' +
      "<p>Vink aan wat je wil doorsturen. Wat je niet aanvinkt, blijft van jou.</p>" +
      '<div class="indien-lijst">' +
      // Per categorie precies drie dingen: de naam, hoeveel er geboekt is en
      // hoeveel er al in orde bevonden is — die twee als aparte kolommen,
      // telkens op dezelfde noemer. Wat de leerling zelf afvinkte (de
      // controles) stond hier vroeger ook nog bij, maar dat maakte de rij
      // onleesbaar; die vraag komt nu in de bevestigingsstap.
      '<div class="indien-kop"><span></span><span>geboekt</span><span>in orde</span></div>' +
      overzicht.map(function (c) {
        // Ook aan te vinken als er enkel stukken staan die begonnen maar niet
        // geboekt zijn: dan zegt de bevestigingsstap welke dat zijn.
        var niets = c.refs.length === 0 && c.begonnen.length === 0;
        return '<label class="indien-rij' + (niets ? " uit" : "") + '">' +
          '<span class="indien-naam">' +
          '<input type="checkbox" data-cat="' + esc(c.naam) + '"' + (niets ? " disabled" : "") + "> " +
          esc(c.naam) + "</span>" +
          '<span class="indien-telling' + (c.geboekt === c.totaal ? " volledig" : "") + '">' +
          c.geboekt + "/" + c.totaal + "</span>" +
          '<span class="indien-inorde' + (c.inOrde === c.totaal ? " volledig" : "") + '">' +
          c.inOrde + "/" + c.totaal + "</span>" +
          "</label>";
      }).join("") +
      "</div>" +
      '<p class="keuze-nota">Enkel wat je geboekt of volledig ingevuld hebt, gaat mee. ' +
      "Wat nog niet af is, of al in orde bevonden werd, blijft hier.</p>" +
      "</div>" +
      '<div class="modal-voet">' +
      '<button type="button" id="btn-indienen-bevestig" class="btn-primair" disabled>Indienen</button>' +
      "</div>";

    maakModal("Indienen ter nakijking", html, function (venster, sluit) {
      var vinkjes = venster.querySelectorAll("[data-cat]");
      var knop = venster.querySelector("#btn-indienen-bevestig");
      vinkjes.forEach(function (v) {
        v.addEventListener("change", function () {
          knop.disabled = !venster.querySelectorAll("[data-cat]:checked").length;
        });
      });
      knop.addEventListener("click", function () {
        var gekozen = [];
        vinkjes.forEach(function (v) { if (v.checked) gekozen.push(v.dataset.cat); });
        toonBevestiging(gekozen, venster);
      });
    });
  }

  /* Eén tussenstap vóór het verzenden. Bewust geen blokkade: wie wil
     indienen zonder na te kijken, kan dat. Maar het moet wel een bewuste
     keuze zijn, en niet iets dat per ongeluk gebeurt. */
  function toonBevestiging(categorieen, venster) {
    var overzicht = categorieOverzicht();
    var gekozen = overzicht.filter(function (c) { return categorieen.indexOf(c.naam) !== -1; });
    var open = gekozen.filter(function (c) { return c.controles.totaal && !c.controles.ok; });
    // Categorieën waar een boeking heropend is nadat de controles al
    // afgevinkt waren. De vinkjes blijven staan (zie app.js), maar hier
    // wordt er wel nog eens naar gevraagd.
    var herbekijken = gekozen.filter(function (c) {
      return typeof window.controlesHerbekijkenVoor === "function" &&
        window.controlesHerbekijkenVoor(c.naam);
    });

    var html = '<div class="modal-body">';
    html += "<p>Je dient in: <strong>" + gekozen.map(function (c) { return esc(c.naam); }).join(", ") + "</strong>.</p>";

    if (herbekijken.length) {
      html += '<div class="bevestig-waarschuwing">';
      html += "<p><strong>Heb je de controles hiervan opnieuw nagekeken?</strong></p><ul>";
      herbekijken.forEach(function (c) {
        html += "<li>" + esc(c.naam) + ": je hebt hier een boeking heropend nadat je de controles afvinkte</li>";
      });
      html += "</ul><p>Je vinkjes zijn blijven staan. Kijk op de controlepagina van die categorie " +
        "nog eens na of alles nog klopt met je nieuwe boeking.</p></div>";
    }

    // Stukken in de aangevinkte categorieën waar al iets in staat, maar
    // waarbij de leerling nog niet op Boeken drukte. Enkel van wat
    // aangevinkt is: de rest heeft hier niets mee te maken.
    var nietGeboekt = [];
    gekozen.forEach(function (c) { nietGeboekt = nietGeboekt.concat(c.begonnen || []); });
    if (nietGeboekt.length) {
      html += '<div class="bevestig-waarschuwing">';
      html += "<p><strong>Nog niet geboekt — deze stukken gaan niet mee:</strong></p><ul>" +
        nietGeboekt.map(function (ref) {
          return '<li><button type="button" class="link-knop" data-role="naar-stuk" data-ref="' + esc(ref) + '">' + esc(ref) + "</button></li>";
        }).join("") +
        "</ul><p>Je vulde er al iets in, maar drukte nog niet op <strong>Bewaren</strong>. Klik op een stuk om het na te kijken en te bewaren, " +
        "of dien nu in zonder deze stukken.</p></div>";
    }

    if (open.length) {
      html += '<div class="bevestig-waarschuwing">';
      html += "<p><strong>Je hebt nog niet alles nagekeken.</strong></p><ul>";
      open.forEach(function (c) {
        html += "<li>" + esc(c.naam) + ": " + (c.controles.totaal - c.controles.af) +
          " van de " + c.controles.totaal + " controles nog niet afgevinkt</li>";
      });
      html += "</ul><p>Ga eerst naar de controlepagina van die categorie — daar vind je vaak zelf nog wat er misloopt.</p></div>";
    } else if (!herbekijken.length && gekozen.some(function (c) { return c.controles.totaal; })) {
      html += '<p class="bevestig-ok">✓ Je controles zijn nagekeken.</p>';
    }

    html += '<p class="keuze-nota">Na het indienen kan je gewoon verder werken. Wat je vakexpert daarna "in orde" noemt, gaat op slot. ' +
      "Vergeet daarna de taak ook niet in Classroom in te dienen — anders kan je geen feedback krijgen.</p>";
    html += "</div>";
    html += '<div class="modal-voet">' +
      '<button type="button" class="btn-secundair" data-role="bevestig-terug">Terug</button>' +
      '<button type="button" class="btn-primair" data-role="bevestig-ja">' +
      (open.length || herbekijken.length || nietGeboekt.length ? "Toch indienen" : "Ja, indienen") + "</button></div>";

    zetModalInhoud(venster, html);
    venster.querySelector('[data-role="bevestig-terug"]').addEventListener("click", function () {
      // Opnieuw opbouwen met dezelfde keuzes al aangevinkt.
      var sluit = function () { if (venster.parentNode) venster.parentNode.removeChild(venster); };
      sluit();
      openIndienVenster();
      var nieuw = document.querySelector(".koppeling-overlay");
      if (!nieuw) return;
      categorieen.forEach(function (naam) {
        var v = nieuw.querySelector('[data-cat="' + naam.replace(/"/g, '\\"') + '"]');
        if (v && !v.disabled) { v.checked = true; v.dispatchEvent(new Event("change")); }
      });
    });
    Array.prototype.forEach.call(venster.querySelectorAll('[data-role="naar-stuk"]'), function (knop) {
      knop.addEventListener("click", function () {
        if (venster.parentNode) venster.parentNode.removeChild(venster);
        if (APP.toonOpdracht) APP.toonOpdracht(knop.dataset.ref);
      });
    });
    venster.querySelector('[data-role="bevestig-ja"]').addEventListener("click", function () {
      dienIn(categorieen, venster);
    });
  }

  // Tijdens het verzenden wordt de inhoud van het venster vervangen door een
  // wachtboodschap, en daarna door een duidelijke bevestiging. De leerling
  // moet zwart op wit zien dat het gelukt is — een klein regeltje bovenaan
  // wordt te makkelijk gemist.
  function dienIn(categorieen, venster) {
    var overzicht = categorieOverzicht();
    var items = [];
    categorieen.forEach(function (cat) {
      var c = overzicht.filter(function (x) { return x.naam === cat; })[0];
      if (!c) return;
      c.refs.forEach(function (ref) { items.push(maakItem(ref, cat)); });
    });

    if (!items.length) {
      zetModalInhoud(venster, htmlMelding("info", "Niets te versturen",
        "In de categorieën die je aanvinkte staat niets dat af is en nog nagekeken moet worden."));
      return;
    }

    zetModalInhoud(venster, htmlBezig("Even geduld, je werk wordt verzonden…"));

    // In de Sheet staan beide dossiers door elkaar: de ref en de categorie
    // krijgen er het dossier vóór (NOOR-AK01). MetWear blijft zoals het was.
    items.forEach(function (it) {
      it.ref = REF_PREFIX + it.ref;
      it.categorie = CAT_PREFIX + it.categorie;
    });

    var extra = extraBijIndienen(categorieen, overzicht);
    stuur(metAanmelding({ actie: "indienen", items: items, controles: extra.controles, categorieen: extra.categorieen }))
      .then(function (r) {
        if (r && r.ok) {
          zetModalInhoud(venster, htmlMelding("ok", "Ingediend",
            "Je stuurde " + r.aantal + " verrichting(en) door. Je vakexpert kijkt ze na; de feedback verschijnt " +
            "vanzelf in de app zodra ze vrijgegeven is.",
            htmlClassroom(categorieen)));
          status("Ingediend om " + datumTekst(new Date().toISOString()), "ok");
          // De vraag "heb je dat deel opnieuw nagekeken?" is gesteld en de
          // leerling heeft toch ingediend. Ze blijft dus niet terugkomen.
          if (typeof window.controlesNagekeken === "function") {
            categorieen.forEach(function (cat) { window.controlesNagekeken(cat); });
          }
          bewaarNaarServer(true);
        } else {
          zetModalInhoud(venster, htmlMelding("fout", "Niet gelukt", esc(foutTekst(r))));
        }
      })
      .catch(function (err) {
        console.error(err);
        zetModalInhoud(venster, htmlMelding("fout", "Geen verbinding",
          "Je werk is niet verzonden. Controleer je internetverbinding en probeer het straks opnieuw. " +
          "Je werk zelf is niet verloren: het staat bewaard."));
      });
  }

  function maakItem(ref, categorie) {
    if (ref === "RESULTAATVERWERKING") return maakResultaatItem(categorie);
    if (ref === "EINDBALANS") return maakBalansItem(categorie);
    if (ref === "RELATIES") return maakRelatieItem(categorie);

    var def = OPDRACHTEN.filter(function (o) { return o.ref === ref; })[0] || {};
    var boeking = APP.getState().boekingen[ref];
    var rows = (boeking && boeking.rows) || [];
    var ingevuld = rows.filter(function (r) {
      return r.bedrag || r.rekening || r.dc || r.redenering;
    });

    var st = "niet begonnen";
    if (boeking && boeking.geboekt) st = "geboekt";
    else if (ingevuld.length) st = "onafgewerkt";

    return {
      ref: ref,
      categorie: categorie,
      titel: def.titel || ref,
      status: st,
      boeking: leesbareBoeking(ingevuld),
      lijnen: ingevuld.map(function (r) {
        var mar = APP.marBij(r.rekening);
        return {
          bedrag: r.bedrag, rekening: r.rekening, omschrijving: mar ? mar.naam : "",
          dc: r.dc, relatie: r.relatie, redenering: r.redenering,
          apko: r.apko, stijgtDaalt: r.stijgtDaalt,
        };
      }),
    };
  }

  // De volledige boeking in de Sheet, één boekingslijn per regel — zoals ze
  // in een dagboek staat:
  //
  //     704000    22.000  C
  //     451100     4.320  C
  //     400000    26.320  D  [winkel]
  //
  // Zo lees je de boeking in de kolom zelf en moet je het tabblad Detail
  // enkel nog openen als je wil uitpluizen wát de leerling geredeneerd heeft.
  function leesbareBoeking(rows) {
    if (!rows.length) return "";
    return rows.map(function (r) {
      var regel = (r.rekening || "??") + "  " + bedragTekst(r.bedrag) + "  " + (r.dc || "?");
      if (r.relatie) regel += "  [" + r.relatie + "]";
      return regel;
    }).join("\n");
  }

  // Bedragen in de Sheet zoals de leerling ze op papier zou schrijven:
  // 22.000 en 1.234,50. Wat niet als bedrag te lezen valt, gaat ongewijzigd
  // mee — dan zie je meteen wat er getikt staat.
  function bedragTekst(bedrag) {
    if (bedrag === null || bedrag === undefined || String(bedrag).trim() === "") return "?";
    var n = APP.parseBedrag ? APP.parseBedrag(bedrag) : null;
    if (n === null || isNaN(n)) return String(bedrag);
    return APP.formatBedrag(n);
  }

  // De twee open vragen over de openstaande facturen. Ze gaan samen door als
  // één verrichting: opsplitsen zou het nakijken alleen maar omslachtiger
  // maken.
  function maakRelatieItem(categorie) {
    var v = APP.getState().relatieVragen || {};
    var stukken = [];
    if (v.klanten) stukken.push("KLANTEN: " + v.klanten);
    if (v.leveranciers) stukken.push("LEVERANCIERS: " + v.leveranciers);

    return {
      ref: "RELATIES",
      categorie: categorie,
      titel: "Klanten & leveranciers",
      status: stukken.length === 2 ? "ingevuld" : (stukken.length ? "onafgewerkt" : "niet begonnen"),
      boeking: stukken.join("\n"),
      lijnen: [
        { redenering: "Openstaande facturen van klanten", omschrijving: v.klanten || "" },
        { redenering: "Openstaande facturen van leveranciers", omschrijving: v.leveranciers || "" },
      ],
    };
  }

  function maakResultaatItem(categorie) {
    var st = APP.getState().resultaat || {};
    var stap = st.stap || {};
    var velden = [
      ["Opbrengsten", stap.opbrengsten], ["Kosten", stap.kosten], ["Winst", stap.winst],
      ["Belasting", stap.belasting], ["Winst na belasting", stap.restwinst],
    ].filter(function (v) { return v[1]; });

    return {
      ref: "RESULTAATVERWERKING",
      categorie: categorie,
      titel: "Resultaatverwerking",
      status: velden.length === 5 ? "ingevuld" : (velden.length ? "onafgewerkt" : "niet begonnen"),
      boeking: velden.map(function (v) { return v[0] + ": " + v[1]; }).join("\n"),
      lijnen: velden.map(function (v) { return { redenering: v[0], bedrag: v[1] }; }),
    };
  }

  function maakBalansItem(categorie) {
    var plaatsing = APP.getState().eindbalans || {};
    var perVak = {};
    Object.keys(plaatsing).forEach(function (rubriek) {
      var vak = plaatsing[rubriek];
      if (!perVak[vak]) perVak[vak] = [];
      perVak[vak].push(rubriek);
    });
    var namen = vakNamen();
    var stukken = Object.keys(perVak).map(function (vak) {
      return (namen[vak] || vak) + ": " + perVak[vak].sort().join(", ");
    });

    return {
      ref: "EINDBALANS",
      categorie: categorie,
      titel: "Eindbalans",
      // Pas ingevuld als elke rubriek een plaats kreeg.
      status: stukken.length ? (APP.eindbalansVolledig && !APP.eindbalansVolledig() ? "onafgewerkt" : "ingevuld") : "niet begonnen",
      boeking: stukken.join("\n"),
      lijnen: Object.keys(perVak).map(function (vak) {
        return { rekening: namen[vak] || vak, redenering: perVak[vak].sort().join(", ") };
      }),
    };
  }

  function vakNamen() {
    var namen = {};
    Object.keys(BALANS_STRUCTUUR).forEach(function (deel) {
      (BALANS_STRUCTUUR[deel].kolommen || []).forEach(function (kol) {
        (kol.groepen || []).forEach(function (groep) {
          (groep.vakken || []).forEach(function (vak) { namen[vak.id] = vak.naam; });
        });
      });
    });
    return namen;
  }

  /* ======================================================================
     Feedback ophalen en tonen
     ====================================================================== */

  function feedbackKey() {
    var vest = aanmelding && aanmelding.vestiging ? aanmelding.vestiging + "_" : "";
    return FEEDBACK_KEY_PREFIX + vest +
      normaliseerNaam(aanmelding ? aanmelding.naam : APP.getState().student);
  }

  function laadFeedbackUitBrowser() {
    feedback = {};
    try {
      var ruw = lees(feedbackKey());
      if (!ruw) return;
      var bewaard = JSON.parse(ruw) || {};
      // Vroeger stond er per verrichting één enkele beoordeling in plaats van
      // een lijst met alle ronden. Oud bewaard werk mag daar niet op vastlopen.
      Object.keys(bewaard).forEach(function (ref) {
        feedback[ref] = sorteerNieuwsteEerst(Array.isArray(bewaard[ref]) ? bewaard[ref] : [bewaard[ref]]);
      });
    } catch (e) { feedback = {}; }
  }

  /* Nieuwste ronde eerst. De server sorteert ook al, maar daar niet blind op
     vertrouwen: de eerste ronde bepaalt de kleur in het menu en of een
     verrichting op slot gaat. Staat ze verkeerd, dan blijft een verbeterde
     boeking op "Te remediëren" staan.
     Volgorde: tijdstip van de inzending, dan de rij in de Sheet (lager =
     later ingediend), en anders de volgorde waarin ze binnenkwamen — het
     tabblad Inzendingen groeit van boven naar onder, dus later = nieuwer. */
  function sorteerNieuwsteEerst(lijst) {
    return lijst
      .map(function (f, i) { return { f: f, i: i, t: tijdVan(f) }; })
      .sort(function (a, b) {
        if (a.t !== b.t) return b.t - a.t;
        var ra = Number(a.f.rij) || 0, rb = Number(b.f.rij) || 0;
        if (ra !== rb) return rb - ra;
        return b.i - a.i;
      })
      .map(function (x) { return x.f; });
  }

  function tijdVan(f) {
    var t = Number(f && f.tijdstip);
    if (t > 0) return t;
    // Oudere antwoorden hadden enkel de datum, als d/MM/yyyy.
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String((f && f.ingediend) || "").trim());
    return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0;
  }

  function haalFeedback(stil) {
    laatsteFeedbackTijd = Date.now();
    if (!actief() || !aanmelding) {
      if (!stil) toonMelding("Feedback ophalen", "Meld je eerst bovenaan aan met je naam en je code.");
      return;
    }
    if (dossierOk !== true) {
      zekerVanDossier(function (ok) {
        if (ok) haalFeedback(stil);
        else if (!stil) toonMelding("Feedback ophalen", esc(TEKST_SCRIPT_TE_OUD));
      });
      return;
    }

    var venster = null;
    if (!stil) {
      venster = maakModal("Feedback ophalen", htmlBezig("Even geduld, je feedback wordt opgehaald…"));
    }
    status("Feedback ophalen…");

    haal(metAanmelding({ actie: "feedback" }))
      .then(function (r) {
        if (!r || !r.ok) {
          status(foutTekst(r), "fout");
          if (venster) zetModalInhoud(venster.el, htmlMelding("fout", "Niet gelukt", esc(foutTekst(r))));
          return;
        }

        var vorigAantal = tel(feedback);
        var nieuw = {};
        (r.feedback || []).forEach(function (f) {
          var ref = refVanDitDossier(f.ref);
          if (ref === null) return;
          if (!nieuw[ref]) nieuw[ref] = [];
          nieuw[ref].push(f);
        });
        Object.keys(nieuw).forEach(function (ref) { nieuw[ref] = sorteerNieuwsteEerst(nieuw[ref]); });
        feedback = nieuw;
        schrijf(feedbackKey(), JSON.stringify(feedback));
        APP.renderAlles();

        var aantal = Object.keys(nieuw).length;
        var erbij = tel(nieuw) - vorigAantal;
        status(aantal ? aantal + " verrichting(en) met feedback." : "Nog geen feedback klaar.", "ok");

        if (!venster) return;
        if (!aantal) {
          zetModalInhoud(venster.el, htmlMelding("info", "Nog niets klaar",
            "Je vakexpert heeft je werk nog niet nagekeken, of de feedback staat nog niet vrij. Probeer het later opnieuw."));
        } else {
          zetModalInhoud(venster.el, htmlMelding("ok", "Feedback opgehaald",
            "Er staat feedback bij " + aantal + " verrichting(en)" +
            (erbij > 0 ? ", waarvan " + erbij + " nieuw" : "") +
            ". Je vindt ze bovenaan elke verrichting; in het menu links zie je aan de kleur hoe het ervoor staat."));
        }
      })
      .catch(function (err) {
        console.error(err);
        status(foutUitleg(err), "fout");
        if (venster) zetModalInhoud(venster.el, htmlMelding("fout", "Niet gelukt",
          esc(foutUitleg(err)) + " Je feedback kon niet opgehaald worden — probeer het straks opnieuw."));
      });
  }

  /* De Sheet geeft de feedback van alle dossiers. Hoort de ref bij dit
     dossier, dan komt ze terug zonder voorvoegsel (NOOR-AK01 → AK01);
     anders null. MetWear-refs hebben geen voorvoegsel: een ref als NOOR-AK01
     hoort dus nooit bij MetWear. */
  function refVanDitDossier(ref) {
    ref = String(ref || "");
    if (REF_PREFIX) return ref.indexOf(REF_PREFIX) === 0 ? ref.slice(REF_PREFIX.length) : null;
    // Een stuk van dit dossier zelf, zoals de toets (TJZ1-01), hoort er altijd
    // bij, ook al lijkt de ref op die van een ander dossier (NOOR-AK01).
    if (isEigenRef(ref)) return ref;
    return /^[A-Z][A-Z0-9]*-/.test(ref) ? null : ref;
  }

  function isEigenRef(ref) {
    return typeof OPDRACHTEN !== "undefined" && OPDRACHTEN.some(function (o) { return o.ref === ref; });
  }

  // Hoeveel feedbackronden er in totaal zijn (niet: hoeveel verrichtingen).
  function tel(perRef) {
    return Object.keys(perRef).reduce(function (n, ref) { return n + perRef[ref].length; }, 0);
  }

  // app.js gebruikt dit om de feedback bij de juiste verrichting te tonen.
  // Altijd een lijst, nieuwste eerst.
  window.feedbackVoor = function (ref) {
    return feedback[ref] || [];
  };

  function laatsteBeoordeling(ref) {
    var lijst = feedback[ref];
    return lijst && lijst.length ? String(lijst[0].beoordeling || "") : "";
  }

  function isInOrde(ref) {
    return laatsteBeoordeling(ref) === IN_ORDE;
  }

  /* ======================================================================
     Een venster in de stijl van de app
     ====================================================================== */

  function maakModal(titel, binnenHtml, naOpbouw) {
    var overlay = document.createElement("div");
    overlay.className = "mar-modal-overlay koppeling-overlay";
    overlay.innerHTML =
      '<div class="mar-modal koppeling-modal">' +
      '<div class="mar-modal-header"><strong>' + esc(titel) + "</strong>" +
      '<button type="button" data-role="sluit" title="Sluiten">✕</button></div>' +
      '<div class="koppeling-modal-inhoud">' + binnenHtml + "</div></div>";
    document.body.appendChild(overlay);

    function sluit() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
    overlay.querySelector('[data-role="sluit"]').addEventListener("click", sluit);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) sluit(); });
    if (naOpbouw) naOpbouw(overlay, sluit);
    return { el: overlay, sluit: sluit };
  }

  function zetModalInhoud(overlay, html) {
    var vak = overlay.querySelector(".koppeling-modal-inhoud");
    if (!vak) return;
    vak.innerHTML = html;
    var knop = vak.querySelector('[data-role="modal-sluit"]');
    if (knop) {
      knop.addEventListener("click", function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      });
      knop.focus();
    }
  }

  function htmlBezig(tekst) {
    return '<div class="modal-body modal-bezig"><span class="spinner" aria-hidden="true"></span>' +
      "<p>" + esc(tekst) + "</p>" +
      '<p class="keuze-nota">Dat duurt meestal een paar seconden.</p></div>';
  }

  function htmlMelding(soort, titel, tekstHtml, extraHtml) {
    var teken = soort === "ok" ? "✓" : (soort === "fout" ? "!" : "i");
    return '<div class="modal-body modal-melding melding-' + soort + '">' +
      '<div class="melding-teken" aria-hidden="true">' + teken + "</div>" +
      "<h3>" + esc(titel) + "</h3><p>" + tekstHtml + "</p>" + (extraHtml || "") + "</div>" +
      '<div class="modal-voet"><button type="button" class="btn-primair" data-role="modal-sluit">Sluiten</button></div>';
  }

  function toonMelding(titel, tekstHtml) {
    var v = maakModal(titel, "");
    zetModalInhoud(v.el, htmlMelding("info", titel, tekstHtml));
    return v;
  }

  /* ======================================================================
     Opstarten
     ====================================================================== */

  // app.js meldt hier elke wijziging, zodat we weten dat er iets te bewaren
  // valt. Zonder deze haak zouden we elke twee minuten hetzelfde versturen.
  window.KOPPELING_HOOKS = {
    naWijziging: function () { teBewaren = true; },
    // Voor de knop Afmelden in app.js: enkel zichtbaar als er iemand
    // aangemeld is. Zonder koppeling volstaat een ingevulde naam.
    aangemeld: function () { return ingesteld() ? isAangemeld() : !!APP.getState().student; },
    // De knop Afmelden in app.js: eerst het laatste werk naar de Drive, dan
    // vergeet deze browser wie er aangemeld is. Geeft false als de leerling
    // liever aangemeld blijft omdat het bewaren niet lukte.
    afmelden: function () {
      var bewaren = (actief() && aanmelding) ? bewaarVoorAfmelden(20) : Promise.resolve(true);
      return bewaren.then(function (ok) {
        if (!ok && !window.confirm("Je werk kon niet op de server bewaard worden. " +
            "Het blijft wel in deze browser staan.\n\nToch afmelden?")) return false;
        aanmelding = null;
        teBewaren = false;
        try { localStorage.removeItem(AANMELD_KEY); } catch (e) { /* geblokkeerd */ }
        return true;
      });
    },
  };

  // Loopt er nog een bewaarronde, dan wachten we die af (hoogstens even).
  function bewaarVoorAfmelden(pogingen) {
    if (!teBewaren && !bezigMetBewaren) return Promise.resolve(true);
    if (bezigMetBewaren) {
      if (pogingen <= 0) return Promise.resolve(false);
      return new Promise(function (r) { setTimeout(r, 500); })
        .then(function () { return bewaarVoorAfmelden(pogingen - 1); });
    }
    return bewaarNaarServer(true);
  }

  /* Het luikje voor js/beheer.js. Dat bestand bouwt het beheertabblad voor
     de vakexperten; het praat met dezelfde web-app, maar met de expertcode
     in plaats van een leerlingnaam. Ontbreekt beheer.js, dan merkt de app er
     niets van. */
  window.KOPPELING_API = {
    actief: actief,
    ingesteld: ingesteld,
    vestigingLabel: function () { return vestigingLabel(vestiging); },
    vestigingCode: function () { return vestiging ? String(vestiging.code) : ""; },
    haal: function (params) { return haal(params); },
    stuur: function (data) { return stuur(data); },
    sleutel: sleutelwoord,
    foutUitleg: foutUitleg,
    categoriePrefix: CAT_PREFIX,
    // Het beheertabblad heeft net bewaard en kreeg alles terug: de app
    // meteen bijwerken, zonder er nóg een verzoek voor te doen.
    // Enkel als het over de school gaat die bovenaan gekozen is: het
    // beheertabblad kiest zijn school apart (zie hieronder).
    neemBeheerOver: function (r, code) {
      if (!r || !vestiging) return;
      if (code && code !== vestiging.code) return;
      zetInstellingen(vestiging.code, r.instellingen, r.taken, r.klas);
    },

    /* Het beheertabblad kiest zijn eigen school, los van de keuze bovenaan
       (die is voor de leerlingen). Daarom praat het met een vestiging die
       het zelf meegeeft, en niet met de "gekozen" vestiging. */
    vestigingen: function () {
      return vestigingen.map(function (v) { return { code: v.code, naam: vestigingLabel(v) }; });
    },
    labelVan: function (code) { return vestigingLabel(vestigingMet(code)); },
    actiefVoor: function (code) { return !!urlVoor(code); },
    sleutelVoor: function (code) {
      var v = vestigingMet(code);
      return (v && v.sleutel) || "";
    },
    haalVoor: function (code, params) {
      params.vestiging = code;
      var url = urlVoor(code) + "?" + Object.keys(params).map(function (k) {
        return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
      }).join("&");
      return verzoek(url, { method: "GET" });
    },
    stuurVoor: function (code, data) {
      data.vestiging = code;
      return verzoek(urlVoor(code), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(data),
      });
    },
  };

  function urlVoor(code) {
    var v = vestigingMet(code);
    return (v && v.webAppUrl) || "";
  }

  function init() {
    try {
      var ruw = lees(AANMELD_KEY);
      if (ruw) aanmelding = JSON.parse(ruw);
    } catch (e) { aanmelding = null; }

    // De vestiging van de vorige keer terughalen. Staat ze er niet meer in
    // config-koppeling.js, dan begint de leerling opnieuw met kiezen.
    if (aanmelding && aanmelding.vestiging) {
      vestiging = vestigingMet(aanmelding.vestiging) || vestiging;
      if (!vestiging || vestiging.code !== aanmelding.vestiging) aanmelding = null;
    } else if (aanmelding && vestigingen.length === 1) {
      aanmelding.vestiging = vestigingen[0].code;
    }

    bouwAanmeldUI();

    var btnIndienen = document.getElementById("btn-indienen");
    var btnFeedback = document.getElementById("btn-feedback");
    if (btnIndienen) btnIndienen.addEventListener("click", openIndienVenster);
    if (btnFeedback) btnFeedback.addEventListener("click", function () { haalFeedback(false); });

    if (!ingesteld()) {
      // Geen koppeling ingesteld: de app werkt zoals vroeger, volledig lokaal.
      if (btnIndienen) btnIndienen.hidden = true;
      if (btnFeedback) btnFeedback.hidden = true;
      return;
    }

    // De instellingen (teksten, links, klaslijst, taken) horen bij de
    // vestiging en worden dus opgehaald zodra die bekend is — nog vóór de
    // leerling aangemeld is, want de namenlijst komt er ook uit.
    haalInstellingen();

    // Feedback stil verversen als de leerling terugkomt naar dit tabblad.
    // Hoogstens één keer per twee minuten, en niet terwijl er beheerd wordt.
    document.addEventListener("visibilitychange", function () {
      if (document.hidden || !aanmelding || !actief()) return;
      if (APP.huidigePagina && APP.huidigePagina() === "beheer") return;
      if (Date.now() - laatsteFeedbackTijd < 120000) return;
      haalFeedback(true);
    });

    if (aanmelding && aanmelding.naam && actief()) {
      naAanmelding();
    }
  }

  // Na app.js, zodat window.APP bestaat en de eerste render al gebeurd is.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 0); });
  } else {
    setTimeout(init, 0);
  }
})();
