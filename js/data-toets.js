// data-toets.js — toetsen onderaan het menu, net boven "Voor vakexperten".
//
// Een toets hoort niet bij het dossier van de eindopdracht: de boekingen
// staan NIET in de T-rekeningen, de proef- en saldibalans, Klanten &
// leveranciers, de controles of de eindbalans, en ze tellen niet mee in de
// voortgangsbalk. De leerling dient een toets apart in (ze staat als eigen
// categorie in het indienvenster) en krijgt er gewone feedback op.
//
// Velden per toets:
//   naam         de titel in het menu én de categorie in de Sheet (Inzendingen,
//                kolom in Klas, taak in Classroom)
//
// Een toets staat standaard DICHT. De vakexpert zet ze per school open in het
// tabblad Beheer (instelling "toetsen" in de Sheet van die school). Pas dan
// verschijnt ze bij de leerlingen van die school, in het menu en bij het
// indienen.
//   uitleg       tekst in een kader boven elke opdracht van de toets
//   relaties     de klanten en leveranciers in de keuzelijst bij 400000/440000
//   opdrachten   zoals in data-opdrachten.js; "groep" is het tussenkopje in
//                het menu. "doc" staat in documenten/ (hier documenten/tjz1/).
//
// De documenten en de sleutel maakt het script maak-tjz1.js. Dat staat bewust
// niet in deze (publieke) repo, want de sleutel zit erin: zie de projectmap TJZ1.

const TOETSEN = [
  {
    naam: "TJZ1",
    uitleg: "Dit is een toets. Boek elk document zoals je dat in de eindopdracht doet. " +
      "Je boekingen komen niet in je T-rekeningen en hebben niets te maken met je eindopdracht. " +
      "Dien op het einde de categorie TJZ1 in.",
    relaties: {
      klanten: ["Boetiek Lumen bv", "Concept Store Nova bv", "Modehuis Vandeputte bv", "Sportclub De Kern vzw"],
      leveranciers: ["Denim Depot nv", "Garage Delvaux bv", "Groene Draad bvba", "Textura nv", "Winkelbouw Peeters nv"],
    },
    opdrachten: [
      { ref: "TJZ1-01", groep: "Aankopen", navLabel: "1 · Aankoop", titel: "TJZ1 · Aankoopfactuur TX-2026/702", doc: "tjz1/TJZ1-01" },
      { ref: "TJZ1-02", groep: "Aankopen", navLabel: "2 · Creditnota", titel: "TJZ1 · Creditnota TX-2026/CN-93", doc: "tjz1/TJZ1-02" },
      { ref: "TJZ1-03", groep: "Aankopen", navLabel: "3 · Aankoop", titel: "TJZ1 · Aankoopfactuur DD/26/2391", doc: "tjz1/TJZ1-03" },
      { ref: "TJZ1-04", groep: "Aankopen", navLabel: "4 · Bank", titel: "TJZ1 · Bankuittreksel nr. 15", doc: "tjz1/TJZ1-04" },
      { ref: "TJZ1-05", groep: "Aankopen", navLabel: "5 · Aankoop", titel: "TJZ1 · Aankoopfactuur WP-26-0147", doc: "tjz1/TJZ1-05" },
      { ref: "TJZ1-06", groep: "Verkopen", navLabel: "6 · Verkoop", titel: "TJZ1 · Verkoopfactuur 2026-21", doc: "tjz1/TJZ1-06" },
      { ref: "TJZ1-07", groep: "Verkopen", navLabel: "7 · Verkoop", titel: "TJZ1 · Verkoopfactuur 2026-22", doc: "tjz1/TJZ1-07" },
      { ref: "TJZ1-08", groep: "Verkopen", navLabel: "8 · Bank", titel: "TJZ1 · Bankuittreksel nr. 16", doc: "tjz1/TJZ1-08" },
    ],
  },
];
