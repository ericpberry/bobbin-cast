// Page Reader's TV page (SPEC.md C2, C4; the repo and the Cast namespace keep the name bobbin), on the family's TV page
// kit (kit/kit.js: the Cast start, the last-sender ask (D-120), the 2 s finish hold (D-114), the keys, touch from the
// device's capabilities, the 960 x 540 stage, the heartbeat and phone lost, the 5-minute rest). Plays each chunk's audio
// from the phone and draws the text being read with both highlight layers, from the page's own audio clock. Messages
// on urn:x-cast:app.bobbin, mirrored in core/src/main/kotlin/com/vediapps/pagereader/core/cast/TvMessages.kt:
//   doc     phone → TV  the item's outline: id, title, site, sections [{title, ms}], speed, next, scale, underline
//   chunk   phone → TV  the chunk's text, sentences and words [{start, end, from, to}], section, progress
//   status  phone → TV  speed, paused, voicing, scale, underline
//   end     phone → TV  the item finished; next (a title), nextId, nextKind, nextLine (an older app sends the title alone)
//   want / ended / next / previous / toggle   TV → phone; play {id}: the end page's next item
// and the kit's envelope: hello {v, tvName}, ping and pong both ways. scale is the TV text size (0.85 Small, 1 Medium,
// 1.2 Large) and underline the phone's "Underline the spoken word" switch; without them, Medium and on. The page
// decides when a chunk starts from its own player and asks for it by id (D-113). ES2017 only (old Cast firmware).
(() => {
  const NAMESPACE = "urn:x-cast:app.bobbin";
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.get("preview");
  // Preview only: &at=SECONDS holds the clock at one moment; ?preview=still holds it on the mockup's moment ("memory").
  const AT = PREVIEW && params.get("at") != null ? Number(params.get("at")) : null;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  let kit = null;
  /** Milliseconds into the playing chunk; in preview, a clock that loops. */
  const now = () => (kit && kit.player ? kit.time() * 1000 : AT != null ? AT * 1000 : PREVIEW === "still" ? 4100 : (Date.now() % 9000));

  let doc = null;       // the last doc message
  let chunk = null;     // the chunk being shown
  let speed = 1;
  let screen = "idle";

  // The kit's pages (FAM-236 to FAM-238): the words being read, the end with what comes next, the waiting page.
  const read = VediKit.reader("text");
  const end = VediKit.endPage("endBox", {
    // OK on the card: the phone plays the item it named. If nothing comes in half a minute, the end is back.
    onPlay: (item) => { ask("play", { id: item.id }); showStarting(item.title); },
    onBack: () => { if (screen === "starting") showEnd(); }
  });
  VediKit.waitingPage("idle", { app: "Page Reader", verb: "read" });

  // The phone's icons for what an item is (the family's Globe, Document, Scan, Book, TextLines).
  const KINDS = {
    Web: "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0zM3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z",
    Pdf: "M6.5 3h7.5l4.5 4.5V21h-12zM14 3v4.5h4.5M9.5 12.5h5M9.5 16h5",
    Scan: "M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 10h8M8 14h5",
    Epub: "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19",
    Text: "M5 6h14M5 10.5h14M5 15h9"
  };
  KINDS.Docx = KINDS.Pdf;

  function show(name) {
    screen = name;
    for (const id of ["idle", "reading", "end", "starting"]) $(id).hidden = id !== name;
  }

  function ask(type, extra) { return kit ? kit.ask(type, extra) : console.log("ask", type, extra); }

  // ---- drawing ------------------------------------------------------------------------------------------------------

  function minutes(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  }

  /** What doc and status both carry: the speed (the kit's corner), the TV text size and the underline switch. */
  function settings(m) {
    if (m.speed != null) {
      // C-313: the time left goes by the speed, also while the clock stands.
      const was = speed;
      speed = Number(m.speed) || speed;
      if (speed !== was) lastSecond = -1;
      if (kit) kit.setSpeed(m.speed);
    }
    // ui-tv-text-size: Small, Medium, Large from the phone's "Text on TV" (0.85, 1, 1.2).
    if (m.scale != null && isFinite(Number(m.scale))) {
      document.documentElement.style.setProperty("--scale", String(Math.min(1.5, Math.max(0.75, Number(m.scale)))));
      lastSecond = -1;
    }
    // ui-highlight-word-underline: the phone's switch; off, a line under the sentence instead of the word.
    if (m.underline != null) read.wordMode(m.underline !== false);
  }

  function renderDoc(m) {
    doc = m;
    end.arrived();
    settings(m);
    $("title").textContent = m.title || "";
    const box = $("contents");
    // The words in their own span: a row is a flex box (dot, words), and a flex box draws no ellipsis (run 2026-11-22-rc).
    const sections = m.sections || [];
    box.replaceChildren(...sections.map((s) => { const d = el("div"); d.appendChild(el("span", null, s.title)); return d; }));
    // The column shows while there is something in it; without it the words have the whole width.
    $("contentsBox").hidden = sections.length < 2;
    VediKit.side("side", sections.length > 1 || !!m.next);
    $("nextBox").hidden = !m.next;
    $("next").textContent = m.next || "";
    const bar = $("bar");
    bar.replaceChildren(...sections.map((s) => {
      const seg = el("div");
      seg.style.flex = String(Math.max(1, s.ms));
      seg.appendChild(el("div"));
      return seg;
    }));
    lastSecond = -1;
    if (chunk) markSection();
    // An outline with nothing to read yet (a cast just started, or a new item after the end): "Starting <title>".
    if (screen !== "reading") showStarting(m.title);
  }

  /** The chunk's text for the kit's reader: its sentences, each with its own words. */
  function renderChunk(m) {
    chunk = m;
    const ws = m.words || [];
    read.set(m.text || "", (m.sentences || []).map((s) => ({ start: s.start, end: s.end, from: s.from, to: s.to,
      words: ws.filter((w) => w.from >= s.from && w.to <= s.to) })));
    lastSecond = -1;
    // Shown first: the Contents keeps the section being read in view by measuring it, which a hidden box can't.
    if (screen !== "reading") show("reading");
    markSection();
    draw();
  }

  let sideHigh = 0;
  function markSection() {
    sideHigh = $("side").clientHeight;
    for (const [i, d] of [...$("contents").children].entries()) d.classList.toggle("now", i === chunk.section);
    // A long Contents shows whole rows, as many as there is room for, with the section being read in the middle.
    const box = $("contents"), current = box.querySelector(".now");
    box.style.maxHeight = "";
    if (!current || !box.clientHeight) return;
    const row = current.offsetHeight, room = Math.max(1, Math.floor((box.clientHeight + 1) / row));
    if (box.children.length <= room) return;
    box.style.maxHeight = `${room * row}px`;
    box.scrollTop = Math.max(0, chunk.section - Math.floor((room - 1) / 2)) * row;
  }

  /** The line under the title. It wraps at its dots, and a dot at a line's end isn't drawn (PR-170; the family's row rule). */
  function drawMeta(parts) {
    const box = $("meta");
    if (box.textContent !== parts.join(" · ")) {
      const all = parts.map((p, i) => { const e = el("span", null, p); if (i < parts.length - 1) e.appendChild(el("i", null, " ·")); return e; });
      box.replaceChildren(...all.reduce((out, e) => out.concat(out.length ? [" ", e] : [e]), []));
    }
  }
  /** Looked at each time, also while paused: the font may come, and the size change, after the words. */
  function hideDots() {
    const shown = [...$("meta").children];
    shown.forEach((e, i) => { if (shown[i + 1]) e.lastChild.style.visibility = shown[i + 1].offsetTop > e.offsetTop ? "hidden" : ""; });
  }

  /**
   * Every frame: the spoken sentence and word (the kit's reader) from the page's own audio clock, the meta line, and the bar.
   */
  let lastSecond = -1;
  function tick() {
    requestAnimationFrame(tick);
    draw();
  }
  function draw() {
    if (screen !== "reading" || !chunk) return;
    const t = now();
    read.draw(t);
    const sec = Math.floor(t / 1000);
    if (sec === lastSecond) return hideDots();
    lastSecond = sec;
    const pr = chunk.progress || { heardMs: 0, totalMs: 0 };
    const heard = pr.heardMs + t;
    const sections = (doc && doc.sections) || [];
    const parts = [doc && doc.site, sections.length > 1 ? `Section ${chunk.section + 1} of ${sections.length}` : null,
      pr.totalMs ? `${minutes((pr.totalMs - heard) / (speed || 1))} left` : null].filter(Boolean);
    drawMeta(parts);
    hideDots();
    // The room beside the words changes with the line above them and with the text size.
    if ($("side").clientHeight !== sideHigh) markSection();
    let start = 0;
    for (const [i, seg] of [...$("bar").children].entries()) {
      const ms = sections[i] ? sections[i].ms : 0;
      const f = ms > 0 ? Math.min(1, Math.max(0, (heard - start) / ms)) : (i < chunk.section ? 1 : 0);
      seg.firstChild.style.width = `${(i < chunk.section ? 1 : i > chunk.section ? 0 : f) * 100}%`;
      start += ms;
    }
  }

  /** ui-tv-end: the kit's end page; the waiting screen after 5 minutes (the kit's rest). */
  function renderEnd(m) {
    end.draw({ label: "Finished", title: doc ? doc.title : "", nextLabel: "Next in your library",
      next: m.next ? { id: m.nextId || null, title: m.next, line: m.nextLine || "", icon: KINDS[m.nextKind] || KINDS.Text } : null });
    showEnd();
  }
  function showEnd() {
    show("end");
    if (kit) kit.restAfter("end");
  }

  /** ui-tv-missing-states: the first part is on its way and nothing is on screen for it yet: "Starting <title>". */
  function showStarting(title) {
    $("startTitle").textContent = title ? `Starting ${title}` : "Starting…";
    if (kit) kit.cancelRest();
    show("starting");
  }
  const mediaTitle = (media) => (media && media.metadata && media.metadata.title) || (doc && doc.title) || "";

  function onMessage(m) {
    if (!m || !m.type) return;
    if ((m.type === "doc" || m.type === "chunk") && kit) kit.cancelRest();
    if (m.type === "doc") renderDoc(m);
    else if (m.type === "chunk") {
      // A late chunk for an item that's no longer playing is dropped (D-113).
      const playing = kit && kit.playingId();
      if (!playing || m.id === playing) renderChunk(m);
    } else if (m.type === "status") {
      settings(m);
      if (kit) { kit.setPaused(!!m.paused); kit.setWaiting(!!m.voicing); }
    } else if (m.type === "end") renderEnd(m);
  }

  // ---- input: TV remote keys (the kit names them, one per press, at most every 0.7 s), smart display touch ---------

  /**
   * ui-tv-remote-keys, update plan T3: on the text, Left/Right step a sentence (the phone's step: the first Left goes to
   * the start of the sentence, another within 3 s to the one before), and so do the track and rewind/fast-forward keys;
   * OK and Play/Pause play or pause. On the end page OK plays the next item. Back is the kit's (stopOnLeave): it asks first, then stops casting.
   */
  function onKey(k) {
    if (screen === "end") return void end.key(k);
    if (screen !== "reading") return;
    const paused = kit ? kit.isPaused() : false;
    if (k === "right" || k === "next" || k === "forward") ask("next");
    else if (k === "left" || k === "previous" || k === "rewind") ask("previous");
    else if (k === "ok" || k === "playpause" || (k === "play" && paused) || (k === "pause" && !paused)) ask("toggle");
  }

  // D-113: the TV, not the phone, knows when a chunk starts and when the last one ends. A new chunk asks the phone for
  // its text; the old chunk's highlight stays until the new text arrives, so the screen never goes blank mid-read.
  function onItem(id, media) {
    lastSecond = -1;
    if (screen === "idle" || screen === "end") showStarting(mediaTitle(media));
    ask("want", { id });
  }

  // From live-threads@53ef9c4:receiver/receiver.js, adapted: this page's screens.
  /**
   * PR-151: after a long pause Android puts the app to sleep, and only opening it on the phone brings it back. While it reads
   * or voices the phone stays awake, so then it is the Wi-Fi.
   */
  function lostHelp() {
    $("lostHelp").textContent = kit && kit.isPaused() ? "Open Page Reader on your phone to go on." : "Keep Page Reader open on the same Wi-Fi. It picks up again by itself.";
  }

  // ---- start --------------------------------------------------------------------------------------------------------

  kit = VediKit.start({
    namespace: NAMESPACE,
    // Update plan T1 (FAM-82): Home on the TV ends the cast and the phone shows Paused at the TV's place; Back shows
    // "Press Back again to stop casting" and a second Back within 3 s does the same. Nothing is kept on the TV.
    stopOnLeave: true,
    mediaElement: "audio",
    onMessage: onMessage,
    onItem: onItem,
    // The queue ran out (held 2 s by the kit, D-114): the phone answers with end, or extends the queue if still preparing.
    onEnded: () => ask("ended"),
    onLoading: (media) => { if (screen === "idle" || screen === "end") showStarting(mediaTitle(media)); },
    onKey: onKey,
    onPhoneLost: (on) => { lostHelp(); $("lost").hidden = !on; },
    onPaused: () => lostHelp(),
    // The phone is gone (or the end screen has sat 5 minutes): the waiting screen, ready for the next cast.
    onRest: () => { doc = null; chunk = null; read.clear(); $("lost").hidden = true; show("idle"); },
    // Lost contact matters while something is being read or about to be, not on the waiting or end screen.
    watching: () => screen === "reading" || screen === "starting",
    // A browser with ?preview=: the kit calls this before start() returns, so the page takes the kit here.
    preview: (state, k) => { kit = k; preview(state); }
  });
  requestAnimationFrame(tick);

  // ---- preview (a browser, no Cast): the TV mockup's own content ----------------------------------------------------

  function preview(state) {
    if (state === "idle") { if (!params.get("tv")) kit.setTvName("Living Room TV"); return show("idle"); }
    if (state === "starting") return showStarting("How rivers remember their old paths");
    // &sections=N gives a long Contents (a book), &current=K puts the reading there (TvContentsTest, a lab finding).
    const many = Number(params.get("sections") || 0);
    const current = Number(params.get("current") || 1);
    const sections = many > 0
      ? Array.from({ length: many }, (_, i) => ({ title: `Chapter ${i + 1}: A long chapter title that runs past the column`, ms: 200000 }))
      : [["Introduction", 140000], ["The memory in the mud", 220000], ["Reading the floodplain", 300000], ["What the maps miss", 180000], ["Letting the river back in", 160000]]
        .map(([title, ms]) => ({ title, ms }));
    const d = { type: "doc", id: "doc:1", title: "How rivers remember their old paths", site: "harborreview.org", speed: Number(params.get("speed") || 1.25), next: "Q3 Board Packet",
      sections };
    if (params.get("scale")) d.scale = Number(params.get("scale"));
    if (params.get("underline") === "0") d.underline = false;
    onMessage(d);
    const a = "These scars are not just history.";
    const b = "Hydrologists call this channel memory, and it is one reason a river can leave its banks where every map looked safe.";
    const text = `${a} ${b}`;
    const ws = [];
    let t = 2600;
    const re = /\S+/g;
    for (let m = re.exec(b); m; m = re.exec(b)) {
      const from = a.length + 1 + m.index;
      const w = m[0].replace(/[,.]$/, "");
      ws.push({ start: t, end: t + 340, from, to: from + w.length });
      t += 360;
    }
    onMessage({ type: "chunk", id: "doc:1#12", section: many > 0 ? current : 1, text,
      sentences: [{ start: 0, end: 2400, from: 0, to: a.length }, { start: 2600, end: t, from: a.length + 1, to: text.length }],
      words: ws, progress: { heardMs: 140000 + 99000, totalMs: 1000000 } });
    if (state === "paused") kit.setPaused(true);
    else if (state === "voicing") kit.setWaiting(true);
    else if (state === "lost") kit.setLost(true, 24000);
    else if (state === "end") onMessage({ type: "end", next: "Q3 Board Packet", nextId: "doc:2", nextKind: "Pdf", nextLine: "PDF · 41 pages · 1 h 12 min" });
  }
})();
