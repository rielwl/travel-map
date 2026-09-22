/* App: state, filtering and the side column.
 *
 * The map is read-only. Places come from data/places.json and nowhere else —
 * edit that file and commit, and the page rebuilds itself from it. There is no
 * in-page editor: a static page has nowhere to save to, so anything added in
 * the browser could only ever live in that one browser until it was pasted
 * back into the file by hand.
 *
 * localStorage is used for one thing, the theme toggle, and every access is
 * wrapped: some browsers block storage for third-party iframes, and the page
 * has to keep working when it does.
 */
(function () {
  "use strict";

  var THEME_KEY = "pm-theme";
  var COUNTRY_TOTAL = 195;

  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  var app = $("#app");
  var els = {
    sub: $("[data-sub]"),
    stats: $("[data-stats]"),
    year: $("[data-year]"),
    mapwrap: $("[data-mapwrap]"),
    tip: $("[data-tip]"),
    card: $("[data-card]"),
    listcount: $("[data-listcount]"),
    list: $("[data-list]"),
    summary: $("[data-summary]")
  };

  var state = {
    selectedId: null,
    year: "all"
  };

  // The one array everything derives from. Assigned once, so it is
  // referentially stable — js/map.js compares it by identity to decide whether
  // the pin layer needs a full rebuild.
  var places = [];
  var map = null;

  /* ---------- storage ---------- */

  function readStore(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeStore(key, val) {
    try { localStorage.setItem(key, val); return true; } catch (e) { return false; }
  }

  /* ---------- data ---------- */

  function filtered() { return places.filter(matches); }

  // Sentinel for the "no year" filter. Safe against collision because a real
  // year is always four digits, and unlike a control character it survives
  // being written into an HTML attribute.
  var NO_YEAR = "none";

  function matches(p) {
    return state.year === "all"
      || (state.year === NO_YEAR ? undated(p) : p.from === state.year);
  }

  function visitCounts(list) {
    var v = {};
    list.forEach(function (p) { if (p.iso3) v[p.iso3] = (v[p.iso3] || 0) + 1; });
    return v;
  }

  function stats(list) {
    var countries = {};
    list.forEach(function (p) { if (p.iso3) countries[p.iso3] = 1; });
    var n = Object.keys(countries).length;
    return { countries: n, cities: list.length, pct: Math.round((n / COUNTRY_TOTAL) * 100) };
  }

  /* ---------- helpers ---------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* A place can have no year at all — "I know I went, I can't remember when".
     `from` is "" in that case, and every label built from it has to cope. */
  function undated(p) { return !p.from; }

  function dates(p) {
    if (undated(p)) return "";
    return p.to ? p.from + " – " + p.to : p.from;
  }

  // Undated places sort to the bottom of the list rather than to 1970.
  function byYearDesc(a, b) {
    if (undated(a) !== undated(b)) return undated(a) ? 1 : -1;
    return b.from.localeCompare(a.from) || a.city.localeCompare(b.city);
  }

  function byId(id) {
    for (var i = 0; i < places.length; i++) if (places[i].id === id) return places[i];
    return null;
  }

  /* ---------- render ---------- */

  function render() {
    var list = filtered();
    var empty = places.length === 0;

    els.sub.textContent = empty
      ? "A map that fills in as you go."
      : "A slow record of the cities I've been to.";

    renderStats(list, empty);
    renderYears();
    renderCard(empty);
    renderList(list, empty);
    renderSummary(list, empty);
    renderMapNote(empty);

    if (map) {
      map.update({
        visits: visitCounts(list),
        places: places,
        selectedId: state.selectedId,
        isDim: function (p) { return !matches(p); }
      });
    }
  }

  function renderStats(list, empty) {
    var s = stats(list);
    var vals = { countries: s.countries, cities: s.cities, pct: s.pct + "%" };
    $$("[data-stat]", els.stats).forEach(function (el) {
      el.textContent = empty ? "—" : vals[el.getAttribute("data-stat")];
    });
  }

  function renderYears() {
    var years = {};
    var anyUndated = false;
    places.forEach(function (p) {
      if (undated(p)) anyUndated = true; else years[p.from] = 1;
    });
    var sorted = Object.keys(years).sort().reverse();
    var want = "all|" + sorted.join("|") + (anyUndated ? "|none" : "");
    if (els.year.getAttribute("data-built") === want) {
      els.year.value = state.year;
      return;
    }
    els.year.setAttribute("data-built", want);
    els.year.innerHTML = '<option value="all">All years</option>' +
      sorted.map(function (y) { return '<option value="' + esc(y) + '">' + esc(y) + "</option>"; }).join("") +
      // Only offered when something is actually undated, so the control does
      // not advertise a filter that would always come back empty.
      (anyUndated ? '<option value="' + esc(NO_YEAR) + '">No year</option>' : "");
    els.year.value = state.year;
  }

  function renderMapNote(empty) {
    var note = $(".pm-mapnote", els.mapwrap);
    if (empty && !note) {
      note = document.createElement("div");
      note.className = "pm-mapnote";
      note.textContent = "countries tint in as places are added";
      els.mapwrap.appendChild(note);
    } else if (!empty && note) {
      note.remove();
    }
  }

  function renderList(list, empty) {
    if (empty) {
      els.listcount.textContent = "0 places";
      els.list.innerHTML = "";
      return;
    }
    els.listcount.textContent = list.length + " place" + (list.length === 1 ? "" : "s");

    if (!list.length) {
      els.list.innerHTML = '<p class="pm-listempty">Nothing matches this filter.</p>';
      return;
    }

    els.list.innerHTML = list.slice().sort(byYearDesc).map(function (p) {
      var said = p.city + ", " + p.country +
                 (undated(p) ? ", year unknown" : ", " + dates(p));
      return '<button class="pm-row' + (p.id === state.selectedId ? " is-sel" : "") + '"' +
             ' type="button" data-place="' + esc(p.id) + '"' +
             ' aria-label="' + esc(said) + '">' +
               '<span class="pm-dot"></span>' +
               '<span class="pm-rowmain">' +
                 '<span class="pm-rowcity">' + esc(p.city) + "</span>" +
                 '<span class="pm-rowc">' + esc(p.country) + "</span>" +
               "</span>" +
               // An em dash keeps the column aligned for undated places.
               '<span class="pm-rowyear">' + (undated(p) ? "—" : esc(p.from)) + "</span>" +
             "</button>";
    }).join("");
  }

  function renderSummary(list, empty) {
    if (empty) { els.summary.textContent = "No places recorded yet."; return; }
    var s = stats(list);
    els.summary.textContent =
      "Map of " + s.cities + " place" + (s.cities === 1 ? "" : "s") +
      " in " + s.countries + " countr" + (s.countries === 1 ? "y" : "ies") + ". " +
      list.slice().sort(byYearDesc)
        .map(function (p) {
          return p.city + ", " + p.country +
                 (undated(p) ? " — year unknown." : " — " + dates(p) + ".");
        }).join(" ");
  }

  /* ---------- the card: a selected place, or the empty state ---------- */

  function renderCard(empty) {
    var sel = state.selectedId && byId(state.selectedId);
    if (sel) { els.card.innerHTML = detailCard(sel); return; }
    els.card.innerHTML = empty ? emptyCard() : "";
  }

  function detailCard(p) {
    return '<div class="pm-detail' + (undated(p) ? " no-kicker" : "") + '">' +
      '<button class="pm-x" type="button" data-act="close" aria-label="Close">×</button>' +
      (undated(p) ? "" : '<div class="pm-kicker">' + esc(dates(p)) + "</div>") +
      '<h3 class="pm-dcity">' + esc(p.city) + "</h3>" +
      '<div class="pm-dcountry">' + esc(p.country) + "</div>" +
      (p.note ? '<p class="pm-note">' + esc(p.note) + "</p>" : "") +
    "</div>";
  }

  function emptyCard() {
    return '<div class="pm-empty">' +
      '<div class="pm-emptymark" aria-hidden="true">◍</div>' +
      '<h3 class="pm-emptyh">No places yet</h3>' +
      '<p class="pm-emptyp">This map is built from <code>data/places.json</code>. ' +
      'Add an entry there and the country fills in behind it — pins, stats and ' +
      'years all build themselves from the list.</p>' +
    "</div>";
  }

  /* ---------- theme ---------- */

  function currentTheme() { return document.documentElement.getAttribute("data-theme"); }

  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    writeStore(THEME_KEY, t);
    syncThemeButton();
  }

  function syncThemeButton() {
    var b = $('[data-act="theme"]');
    if (!b) return;
    var dark = currentTheme() === "dark";
    b.textContent = dark ? "☾" : "☀";
    b.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }

  /* ---------- events ---------- */

  function select(id) {
    state.selectedId = id;
    render();
    var row = $('[data-place="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]', els.list);
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  function clearSelection() {
    if (state.selectedId === null) return;
    state.selectedId = null;
    render();
  }

  app.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act], [data-place], [data-zoom]");
    if (!t) return;

    var place = t.getAttribute("data-place");
    if (place) { select(place); return; }

    var zoom = t.getAttribute("data-zoom");
    if (zoom && map) {
      if (zoom === "in") map.zoomBy(1.6);
      else if (zoom === "out") map.zoomBy(1 / 1.6);
      else map.resetZoom();
      return;
    }

    switch (t.getAttribute("data-act")) {
      case "close": clearSelection(); break;
      case "theme": setTheme(currentTheme() === "dark" ? "light" : "dark"); break;
    }
  });

  els.year.addEventListener("change", function () { state.year = els.year.value; render(); });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") clearSelection();
  });

  /* ---------- boot ---------- */

  function showTip(p, pos) {
    if (!p) { els.tip.hidden = true; return; }
    if (p.cluster) {
      els.tip.innerHTML = "<b>" + p.count + " places</b> <span>" +
        esc(p.names.slice(0, 3).join(", ")) +
        (p.count > 3 ? " +" + (p.count - 3) : "") + "</span>";
    } else {
      els.tip.innerHTML = "<b>" + esc(p.city) + "</b>" +
        (undated(p) ? "" : " <span>" + esc(dates(p)) + "</span>");
    }
    // Keep the tip inside the map box when the pin is near an edge.
    els.tip.style.left = Math.max(10, Math.min(90, pos.x)) + "%";
    els.tip.style.top = pos.y + "%";
    els.tip.hidden = false;
  }

  function fail(msg, err) {
    console.error(msg, err);
    els.list.innerHTML = '<p class="pm-listempty">' + esc(msg) + "</p>";
  }

  syncThemeButton();

  // A theme the viewer has not pinned follows the OS.
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: light)");
    if (mq.addEventListener) {
      mq.addEventListener("change", function () {
        var forced = new URLSearchParams(location.search).get("theme");
        if (forced || readStore(THEME_KEY)) return;
        document.documentElement.setAttribute("data-theme", mq.matches ? "light" : "dark");
        syncThemeButton();
      });
    }
  }

  fetch("data/places.json").then(function (r) {
    return r.json();
  }).then(function (data) {
    places = data;

    map = PlaceMap.create(els.mapwrap, {
      onPinClick: select,
      onPinHover: showTip,
      onZoom: function () { els.tip.hidden = true; }
    });

    render();
    return map.ready;
  }).then(function () {
    render();
    /* Inspection handles for the browser console. If a country will not tint,
       __pmmap.hasCountry("SGP") says whether the map can draw it at all,
       __pmmap.stepOf("PRT") says which fill it ended up with, and
       __pmmap.countryAt([lon, lat]) says which country a point falls in. */
    window.__pmmap = map;
    window.__pmplaces = places;
  }).catch(function (err) {
    fail("Could not load the map. If you opened this file directly, serve it over http instead.", err);
  });
})();
