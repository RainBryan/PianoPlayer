/* ═══════════════════════════════════════════════════════════════════════════
   PIANO PLAYER · APP
   Frontend logic. Talks to Python via window.pywebview.api.<method>
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

/* ─── State ──────────────────────────────────────────────────────────── */
const state = {
  songs:    [],
  filter:   'all',          // 'all' | 'favorites' | 'sheet' | 'midi'
  search:   '',
  selected: -1,
  current:  null,           // full record of the SELECTED song
  settings: null,
  appInfo:  null,
  filtered: [],
  queue:    [],
  playing:  false,
  paused:   false,
  playingKind:  null,       // 'sheet' | 'midi' | null
  playingIndex: -1,         // song index the engine is playing
  countingDown: false,
  page: 'play',
  update: null,             // last check_for_updates result
  updateBusy: false,        // download/install in flight
  compact: false,           // window is in compact (over-the-game) mode
  popSection: 'appearance', // last-viewed Settings/Help popout section
  nativeDialog: false,      // a native file dialog is open (ignore blur)
};

const el = {};

/* ─── Custom dialog (replaces native confirm/alert) ──────────────────── */
const dialogState = { resolve: null };

function showDialog(opts) {
  // opts: { title, message, kind: 'confirm'|'alert', danger: bool,
  //         confirmText, cancelText }
  const dlg = document.getElementById('dialog');
  if (!dlg) return Promise.resolve(opts.kind === 'alert' ? true : false);
  const card  = dlg.querySelector('.dialog-card');
  const icon  = document.getElementById('dialog-icon');
  const titleEl = document.getElementById('dialog-title');
  const msgEl   = document.getElementById('dialog-message');
  const okBtn   = document.getElementById('dialog-confirm');
  const cancelBtn = document.getElementById('dialog-cancel');

  titleEl.textContent = opts.title || 'Are you sure?';
  msgEl.textContent   = opts.message || '';
  msgEl.style.display = opts.message ? '' : 'none';

  const isAlert = opts.kind === 'alert';
  cancelBtn.style.display = isAlert ? 'none' : '';
  card.classList.toggle('alert-only', isAlert);

  // Icon style: danger vs default
  if (opts.danger) {
    icon.classList.add('danger');
    // exclamation triangle for destructive actions
    icon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="1.8">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
        <line x1="12" y1="9" x2="12" y2="13"/>
        <circle cx="12" cy="17" r=".8" fill="currentColor"/>
      </svg>`;
  } else {
    icon.classList.remove('danger');
    icon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="1.8">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="13"/>
        <circle cx="12" cy="16.5" r=".8" fill="currentColor"/>
      </svg>`;
  }

  okBtn.textContent = opts.confirmText || (isAlert ? 'OK' : 'Confirm');
  cancelBtn.textContent = opts.cancelText || 'Cancel';
  okBtn.classList.toggle('btn-danger', !!opts.danger);
  okBtn.classList.toggle('btn-primary', !opts.danger);

  dlg.classList.add('show');

  return new Promise((resolve) => {
    const cleanup = () => {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      document.removeEventListener('keydown', onKey);
      dlg.querySelector('.modal-backdrop')
         .removeEventListener('click', onCancel);
      dlg.classList.remove('show');
    };
    const onOk = () => { cleanup(); resolve(true); };
    const onCancel = () => { cleanup(); resolve(false); };
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onOk(); }
      else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    };
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dlg.querySelector('.modal-backdrop')
       .addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey);
    // Focus the confirm button so Enter/Esc work immediately
    setTimeout(() => okBtn.focus(), 50);
  });
}

function showConfirm(title, message, opts = {}) {
  return showDialog({
    kind: 'confirm', title, message,
    danger: opts.danger,
    confirmText: opts.confirmText,
    cancelText: opts.cancelText,
  });
}

function showAlert(title, message = '') {
  return showDialog({
    kind: 'alert', title, message,
    confirmText: 'OK',
  });
}

/* ─── Toasts ─────────────────────────────────────────────────────────── */
function showToast(text, kind = '', ms = 2600) {
  if (!el['toasts']) return;
  const t = document.createElement('div');
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.textContent = text;
  el['toasts'].appendChild(t);
  // keep at most 3 on screen
  while (el['toasts'].children.length > 3) el['toasts'].firstChild.remove();
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 320);
  }, ms);
}

/* ─── Boot ───────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  cacheDom();
  setupUiOnlyListeners();
  initViz();
  waitForApi().then(boot).catch(showApiError);
});

function cacheDom() {
  const ids = [
    'lib-count', 'search-input', 'song-list', 'list-empty',
    'btn-new-song', 'btn-import-midi',
    'btn-min', 'btn-close', 'btn-pin', 'btn-update-badge',
    'nav', 'nav-indicator', 'brand-version',
    'status-dot', 'status-text', 'title-text', 'title-meta', 'title-fav',
    'hero-kind', 'stage', 'stage-label', 'strip-host', 'np-strip',
    'viz-host', 'viz-canvas', 'empty-view',
    'viz-layout-seg', 'viz-keys-seg',
    'bottom-bar', 'bb-title', 'bb-sub', 'btn-play', 'btn-stop', 'btn-next',
    'bb-play-icon', 'bb-pause-icon',
    'progress-fill', 'elapsed', 'duration',
    'played-count', 'total-count', 'countdown-label',
    'ed-name', 'ed-bpm', 'ed-notation', 'ed-sheet', 'ed-status',
    'btn-save', 'btn-delete-sheet',
    'md-name', 'md-transpose', 'md-transpose-val',
    'btn-save-midi', 'btn-delete-midi',
    'midi-name', 'midi-file', 'midi-stats',
    'theme-segmented', 'theme-grid',
    'accent-picker', 'accent-hex', 'accent-reset',
    'custom-accent-section',
    'tg-reduce-motion', 'set-viz-layout', 'set-viz-keys', 'tg-key-labels',
    'tg-on-top',
    'cd-minus', 'cd-val', 'cd-plus',
    'gap-minus', 'gap-val', 'gap-plus',
    'queue-list', 'queue-empty', 'queue-picker',
    'btn-queue-start', 'btn-queue-clear',
    'path-data', 'path-midi', 'btn-open-data', 'btn-open-midi',
    'hk-play', 'hk-pause', 'hk-stop',
    'hk-play-btn', 'hk-pause-btn', 'hk-stop-btn', 'hk-error',
    'about-card', 'about-version', 'install-hint', 'btn-get-installer',
    'update-status', 'update-dot', 'update-text',
    'update-progress', 'update-progress-fill', 'update-progress-text',
    'update-actions', 'btn-update-install', 'btn-update-download',
    'btn-update-check',
    'countdown-overlay', 'countdown-number', 'countdown-arc',
    'toasts',
    'midi-modal', 'mm-close', 'mm-cancel', 'mm-confirm',
    'mm-name', 'mm-stats', 'mm-songname', 'mm-transpose', 'mm-transpose-val',
    'btn-help', 'btn-settings', 'btn-compact', 'btn-prev', 'compact-title',
    'popout', 'popout-backdrop', 'popout-close', 'popout-nav', 'pn-update-dot',
    'tg-compact-playing', 'compact-tabs', 'compact-queue', 'cq-list',
    'cq-empty', 'cq-count',
  ];
  for (const id of ids) el[id] = document.getElementById(id);
  el.editSheet = document.getElementById('edit-sheet');
  el.editMidi  = document.getElementById('edit-midi');
}

function waitForApi() {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (ok, err) => {
      if (done) return;
      done = true;
      ok ? resolve() : reject(err);
    };
    const tryPing = async () => {
      if (!window.pywebview || !window.pywebview.api) return false;
      try { return await window.pywebview.api.ping() === 'pong'; }
      catch { return false; }
    };
    window.addEventListener('pywebviewready', async () => {
      if (await tryPing()) finish(true);
    });
    const start = Date.now();
    const poll = setInterval(async () => {
      if (done) { clearInterval(poll); return; }
      if (await tryPing()) { clearInterval(poll); finish(true); return; }
      if (Date.now() - start > 30000) {
        clearInterval(poll);
        finish(false, new Error('Python bridge never attached after 30s.'));
      }
    }, 150);
  });
}

function showApiError(err) {
  console.error('[pianoplayer]', err);
  document.body.classList.remove('booting');
  const banner = document.createElement('div');
  banner.style.cssText =
    'position:fixed;top:56px;left:24px;right:24px;'
    + 'padding:14px 18px;border-radius:10px;'
    + 'background:#e5484d;color:#fff;font:13px Inter,system-ui;'
    + 'z-index:9999;box-shadow:0 8px 32px rgba(0,0,0,.4);';
  banner.textContent = 'Backend connection failed: ' + err.message;
  document.body.appendChild(banner);
}

async function boot() {
  state.appInfo  = await window.pywebview.api.app_info();
  state.settings = await window.pywebview.api.get_settings();
  state.songs    = await window.pywebview.api.list_songs();
  state.queue    = await window.pywebview.api.get_queue();

  // Migrate any stale preset names from older saves to the new set
  const VALID_PRESETS = ['blue', 'green', 'red', 'pink', 'custom'];
  let preset = state.settings.preset || 'blue';
  if (preset === 'default') preset = 'blue';
  if (!VALID_PRESETS.includes(preset)) preset = 'blue';
  state.settings.preset = preset;

  applyTheme(state.settings.theme || 'system');
  watchSystemTheme();
  applyPreset(preset);
  if (preset === 'custom' && state.settings.accent) {
    applyAccent(state.settings.accent);
  }
  applyReduceMotion(!!state.settings.reduce_motion);
  vizThemeChanged();

  // Visualizer preferences
  if (Array.isArray(state.appInfo.piano_keys)) {
    viz.chars = state.appInfo.piano_keys;
  }
  viz.layout = state.settings.viz_layout === 'roll' ? 'roll' : 'waterfall';
  viz.keys   = ['piano', 'glow', 'both'].includes(state.settings.viz_keys)
                 ? state.settings.viz_keys : 'both';
  viz.labels = state.settings.key_labels !== false;
  syncVizControls();
  setToggle(el['tg-on-top'], !!state.settings.always_on_top);
  setToggle(el['tg-compact-playing'],
            state.settings.compact_while_playing !== false);
  document.body.dataset.ctab = 'queue';
  el['btn-pin'].setAttribute('aria-pressed',
    state.settings.always_on_top ? 'true' : 'false');

  el['cd-val'].textContent  = (state.settings.countdown ?? 3) + 's';
  el['gap-val'].textContent = (state.settings.autoplay_gap ?? 2) + 's';
  el['path-data'].textContent = state.appInfo.data_dir;
  el['path-midi'].textContent = state.appInfo.midi_dir;
  el['about-version'].textContent = 'v' + state.appInfo.version
    + ({ installed: ' · installed', portable: ' · portable' }[state.appInfo.install_mode] || '');
  el['brand-version'].textContent = 'v' + state.appInfo.version;

  setupListeners();
  setupEngineEvents();
  refreshLibrary(true);
  refreshQueueUI();
  syncThemeSegmented(state.settings.theme || 'system');
  refreshHotkeyUI(await window.pywebview.api.get_hotkeys());
  renderSelectedSong();

  document.body.classList.remove('booting');
  moveNavIndicator();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(moveNavIndicator);
  }

  // Kick off a non-blocking update check (don't await — UI is interactive
  // immediately, the result updates the About card when it arrives)
  checkForUpdates(true);
}

/* ─── Library ─────────────────────────────────────────────────────────── */
function refreshLibrary(animate = false) {
  const q = state.search.toLowerCase();
  state.filtered = state.songs.map((s, i) => i).filter(i => {
    const s = state.songs[i];
    if (state.filter === 'favorites' && !s.favorite) return false;
    if (state.filter === 'sheet' && s.kind !== 'sheet') return false;
    if (state.filter === 'midi'  && s.kind !== 'midi')  return false;
    if (q && !s.name.toLowerCase().includes(q)) return false;
    return true;
  });

  el['song-list'].innerHTML = '';
  state.filtered.forEach((i, n) => {
    const s = state.songs[i];
    const item = document.createElement('div');
    item.className = 'song-item' + (s.kind === 'midi' ? ' midi' : '')
      + (i === state.selected ? ' active' : '')
      + (state.playing && i === state.playingIndex ? ' playing' : '')
      + (animate ? ' anim-in' : '');
    if (animate) item.style.animationDelay = Math.min(n, 24) * 18 + 'ms';
    item.dataset.index = i;
    item.setAttribute('role', 'option');
    item.innerHTML = `
      <span class="song-icon">
        <span class="glyph">${s.kind === 'midi' ? '♬' : '♪'}</span>
        <span class="eq"><i></i><i></i><i></i></span>
      </span>
      <span class="song-name"></span>
      <button class="song-q ${state.queue.includes(i) ? 'in-queue' : ''}"
              title="${state.queue.includes(i) ? 'Remove from queue' : 'Add to queue'}">
        ${state.queue.includes(i) ? '✓' : '+'}</button>
      <button class="song-fav ${s.favorite ? 'is-fav' : ''}"
              title="${s.favorite ? 'Remove from favorites' : 'Add to favorites'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.7">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
        </svg>
      </button>`;
    item.querySelector('.song-name').textContent = s.name;
    item.addEventListener('click', (e) => {
      if (e.target.closest('.song-fav, .song-q')) return;
      selectSong(i);
    });
    item.addEventListener('dblclick', (e) => {
      if (e.target.closest('.song-fav, .song-q')) return;
      selectSong(i).then(play);
    });
    item.querySelector('.song-q').addEventListener('click', async (e) => {
      e.stopPropagation();
      await toggleQueued(i);
    });
    item.querySelector('.song-fav').addEventListener('click',
      async (e) => {
        e.stopPropagation();
        await window.pywebview.api.toggle_favorite(i);
        state.songs = await window.pywebview.api.list_songs();
        refreshLibrary();
        if (state.current && state.current._index === i) {
          state.current.favorite = state.songs[i].favorite;
          syncTitleFav();
        }
      });
    el['song-list'].appendChild(item);
  });
  el['lib-count'].textContent = state.filtered.length;
  el['list-empty'].style.display =
    state.filtered.length || !state.songs.length ? 'none' : '';
  refreshQueuePicker();
}

async function selectSong(i) {
  state.selected = i;
  state.current  = await window.pywebview.api.select_song(i);
  refreshLibrary();
  renderSelectedSong();
}

function renderSelectedSong() {
  const s = state.current;
  const swap = el['title-text'];
  swap.classList.remove('swap'); void swap.offsetWidth; swap.classList.add('swap');

  if (!s || s._index === undefined || s._index < 0) {
    el['title-text'].textContent = 'No song selected';
    el['title-meta'].textContent = 'Choose a song from the library';
    el['title-fav'].style.display = 'none';
    el['hero-kind'].textContent = 'Library';
    el['hero-kind'].className = 'kind-badge';
    if (!state.playing) setVizSong(null);
    renderTransportInfo();
    return;
  }

  el['title-fav'].style.display = '';
  syncTitleFav();

  const isMidi = s.kind === 'midi';
  el['title-text'].textContent = s.name;
  el['hero-kind'].textContent = isMidi ? 'MIDI' : 'Sheet';
  el['hero-kind'].className = 'kind-badge ' + (isMidi ? 'midi' : 'sheet');
  const dur = formatTime(s._duration_seconds || 0);
  if (isMidi) {
    el['title-meta'].textContent =
      `${s._cluster_count || 0} clusters · ${dur} · original MIDI timing`;
  } else {
    el['title-meta'].textContent =
      `${s._notes_count || 0} notes · ${s._chord_count || 0} chords · `
      + `${s.bpm} BPM · ${dur}`;
  }

  // While a song is playing, the stage keeps showing THAT song.
  if (!state.playing && !state.countingDown) setVizSong(s);
  renderTransportInfo();
  syncEditorToSong(s);
}

/* Bottom bar shows the playing song while playing, else the selection. */
function renderTransportInfo() {
  const s = (state.playing || state.countingDown) && viz.song
    ? viz.song : state.current;
  if (!s || s._index === undefined || s._index < 0) {
    el['bb-title'].textContent = 'No song selected';
    el['bb-sub'].textContent = '—';
    el['total-count'].textContent = '0';
    el['duration'].textContent = '0:00';
    if (!state.playing) { el['played-count'].textContent = '0'; resetProgress(); }
    return;
  }
  const isMidi = s.kind === 'midi';
  el['bb-title'].textContent = s.name;
  el['total-count'].textContent = isMidi ? (s._cluster_count || 0)
                                         : (s._notes_count || 0);
  el['duration'].textContent = formatTime(s._duration_seconds || 0);
  if (state.playing) {
    el['bb-sub'].textContent = state.paused ? 'paused'
      : (state.queue.length ? `playing · queue of ${state.queue.length}`
                            : 'playing');
  } else {
    el['bb-sub'].textContent = isMidi ? 'MIDI · ready' : `Sheet · ${s.bpm} BPM`;
    el['played-count'].textContent = '0';
    resetProgress();
  }
}

function syncTitleFav() {
  const fav = state.current && state.current.favorite;
  el['title-fav'].classList.toggle('is-fav', !!fav);
}

function syncEditorToSong(s) {
  const isMidi = s.kind === 'midi';
  el.editSheet.style.display = isMidi ? 'none' : '';
  el.editMidi.style.display  = isMidi ? '' : 'none';
  if (isMidi) {
    el['md-name'].value = s.name;
    const tr = s.midi_transpose ?? 0;
    el['md-transpose'].value = tr;
    el['md-transpose-val'].textContent = (tr > 0 ? '+' : '') + tr + ' st';
    el['midi-name'].textContent = s.name;
    el['midi-file'].textContent = s.midi_file || '—';
    el['midi-stats'].textContent =
      `${s._cluster_count || 0} clusters · `
      + `${formatTime(s._duration_seconds || 0)} · file BPM: ${s.bpm}`;
  } else {
    el['ed-name'].value  = s.name || '';
    el['ed-bpm'].value   = s.bpm || 200;
    el['ed-sheet'].value = s.sheet || '';
    setToggle(el['ed-notation'], !!s.notation);
    setSlider('sustain', s.sustain ?? 1.0);
    setSlider('gap',     s.gap     ?? 1.0);
    setSlider('swing',   s.swing   ?? 0.0);
    setSlider('human',   s.human   ?? 0.0);
    updateSheetStatus();
  }
}

/* ─── Sheet token strip ──────────────────────────────────────────────── */
let sheetStrip = { tokens: [], activeIdx: -1 };

function renderSheetStrip(song) {
  el['np-strip'].innerHTML = '';
  el['np-strip'].style.transform = '';     // reset scroll
  sheetStrip = { tokens: [], activeIdx: -1 };
  if (!song || song.kind === 'midi') return;

  // Preferred: event-aligned tokens from the bridge (index i from
  // sheet_event maps 1:1, even with repeats expanded).
  if (Array.isArray(song._strip_tokens) && song._strip_tokens.length) {
    const frag = document.createDocumentFragment();
    for (const tok of song._strip_tokens) {
      const span = document.createElement('span');
      span.className = 'np-token'
        + (tok.cls && tok.cls !== 'note' ? ' ' + tok.cls : '');
      span.textContent = tok.t;
      frag.appendChild(span);
      sheetStrip.tokens.push(span);
    }
    el['np-strip'].appendChild(frag);
    return;
  }

  // Fallback: split raw text (only correct for sheets without repeats)
  const text = song.sheet || '';
  const parts = text.split(/\s+/).filter(Boolean);
  for (const p of parts) {
    const span = document.createElement('span');
    span.className = 'np-token';
    if (p.startsWith('[')) span.classList.add('chord');
    else if (/^[-]+$/.test(p)) span.classList.add('rest');
    else if (p === '|') span.classList.add('bar');
    else if (/^\(\d+\)$/.test(p)) span.classList.add('tempo');
    span.textContent = p;
    el['np-strip'].appendChild(span);
    sheetStrip.tokens.push(span);
  }
}

function setSheetActive(idx) {
  if (sheetStrip.activeIdx >= 0 &&
      sheetStrip.tokens[sheetStrip.activeIdx]) {
    sheetStrip.tokens[sheetStrip.activeIdx].classList.remove('active');
    sheetStrip.tokens[sheetStrip.activeIdx].classList.add('recent');
  }
  sheetStrip.activeIdx = idx;
  const t = sheetStrip.tokens[idx];
  if (!t) return;
  t.classList.add('active');
  t.classList.remove('recent');
  const strip = el['np-strip'];
  const host = strip.parentElement;
  const targetX = t.offsetLeft - host.offsetWidth / 3;
  strip.style.transform = `translateX(${-Math.max(0, targetX)}px)`;
}

function resetSheetStrip() {
  sheetStrip.tokens.forEach(t => t.classList.remove('active', 'recent'));
  sheetStrip.activeIdx = -1;
  if (el['np-strip']) el['np-strip'].style.transform = '';
}

/* ═══════════════════════════════════════════════════════════════════════════
   VISUALIZER
   One canvas draws the whole stage. Two layouts × three keyboard styles:
     layout  'waterfall'  notes fall onto a horizontal keyboard
             'roll'       FL-Studio style: notes slide left past a playhead,
                          vertical keyboard / text gutter on the left
     keys    'piano'      real piano keys that press down
             'glow'       no key graphics — glowing hit line, light beams,
                          text-only C labels
             'both'       piano keys + glow effects
   Notes come from song._roll (bridge.roll_payload) sorted by start time.
   The song clock (seconds) starts at 'started', pauses/resumes with the
   engine, pre-rolls through the countdown, and gently re-syncs on every
   sheet_event / midi_event so drawn notes land when keys are pressed.
   ═══════════════════════════════════════════════════════════════════════════ */
const PIANO_LOW = 36, PIANO_HIGH = 96;              // Roblox 61-key range
const BLACK_PC = [false, true, false, true, false, false,
                  true, false, true, false, true, false];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F',
                    'F#', 'G', 'G#', 'A', 'A#', 'B'];
const isBlack  = (m) => BLACK_PC[((m % 12) + 12) % 12];
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);

const viz = {
  canvas: null, ctx: null, dpr: 1, w: 0, h: 0,
  song: null,          // full record of the song on stage
  roll: null,          // song._roll
  layout: 'waterfall', keys: 'both', labels: true,
  chars: [],           // Roblox key char per pitch (from app_info)
  C: {},               // cached theme colors
  g: null,             // cached geometry for the current layout/size
  anim: 0, lastTs: 0,
  particles: [],
  level: new Map(),    // midi pitch -> light level 0..1 (fades on release)
  activePrev: new Set(),
  lastSec: -1,         // last whole second written to #elapsed
};

/* ── Song clock ── */
const clock = { base: 0, at: 0, running: false };
function clockNow() {
  return clock.running
    ? clock.base + (performance.now() - clock.at) / 1000
    : clock.base;
}
function clockSet(t, running) {
  clock.base = t; clock.at = performance.now(); clock.running = running;
}
function clockPause()  { clock.base = clockNow(); clock.running = false; }
function clockResume() { clock.at = performance.now(); clock.running = true; }
function clockNudge(delta) { clock.base += delta; }

/* Soft re-sync toward an authoritative time from the engine. */
function clockSync(target, snapOver, deadband, gain) {
  if (!clock.running || typeof target !== 'number') return;
  const diff = target - clockNow();
  if (Math.abs(diff) > snapOver) clockNudge(diff);
  else if (Math.abs(diff) > deadband) clockNudge(diff * gain);
}

function initViz() {
  viz.canvas = el['viz-canvas'];
  viz.ctx = viz.canvas.getContext('2d');
  vizThemeChanged();                       // colors must exist before any draw
  const ro = new ResizeObserver(() => resizeViz());
  ro.observe(el['viz-host']);
  // Bring the stage up to date the moment the window regains focus
  document.addEventListener('visibilitychange', vizKick);
}

function resizeViz() {
  const host = el['viz-host'];
  const w = host.clientWidth, h = host.clientHeight;
  if (w < 2 || h < 2) return;
  viz.dpr = window.devicePixelRatio || 1;
  viz.w = w; viz.h = h;
  viz.canvas.width  = Math.round(w * viz.dpr);
  viz.canvas.height = Math.round(h * viz.dpr);
  viz.ctx.setTransform(viz.dpr, 0, 0, viz.dpr, 0, 0);
  buildVizGeom();
  drawViz(clockNow(), 0);
}

function setVizSong(song) {
  const valid = song && song._index !== undefined && song._index >= 0;
  viz.song = valid ? song : null;
  viz.roll = valid ? (song._roll || null) : null;
  viz.particles.length = 0;
  viz.level.clear();
  viz.activePrev.clear();
  el['empty-view'].classList.toggle('show', !valid);
  const isSheet = valid && song.kind !== 'midi';
  el['strip-host'].style.display = isSheet ? '' : 'none';
  renderSheetStrip(isSheet ? song : null);
  // The strip toggling changes the canvas height; the ResizeObserver
  // redraws then. Build now too so a same-size swap redraws immediately.
  buildVizGeom();
  if (!clock.running) clockSet(0, false);
  updateStageLabel();
  drawViz(clockNow(), 0);
}

async function loadVizSongByIndex(index) {
  if (viz.song && viz.song._index === index) return;
  if (state.current && state.current._index === index) {
    setVizSong(state.current);
    return;
  }
  const s = await callApi('get_song', index);
  if (s) setVizSong(s);
}

function updateStageLabel() {
  const s = viz.song;
  const lbl = el['stage-label'];
  if (!s) { lbl.textContent = ''; return; }
  const name = escapeHtml(s.name);
  if (state.countingDown) lbl.innerHTML = `Get ready · <strong>${name}</strong>`;
  else if (state.playing && state.paused) lbl.innerHTML = `Paused · <strong>${name}</strong>`;
  else if (state.playing) lbl.innerHTML = `Now playing · <strong>${name}</strong>`;
  else lbl.textContent = 'Preview — press play or ' + hotkeyName('play');
  el['stage'].classList.toggle('live', state.playing && !state.paused);
}

function hotkeyName(action) {
  const k = el['hk-' + action];
  return k ? k.textContent : '';
}

/* ── Theme colors (read once per theme change, never per frame) ── */
function vizThemeChanged() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fb) => css.getPropertyValue(name).trim() || fb;
  viz.C = {
    accent:   v('--accent', '#4a9eff'),
    accentH:  v('--accent-h', '#6db1ff'),
    accentD:  v('--accent-d', '#2d7dd2'),
    bgTop:    v('--viz-bg-top', '#0b0b10'),
    bgBot:    v('--viz-bg-bot', '#121219'),
    grid:     v('--viz-grid', 'rgba(255,255,255,.05)'),
    white:    v('--key-white', '#f3f3f6'),
    white2:   v('--key-white-2', '#d6d6de'),
    whiteEdge:v('--key-white-edge', '#a9a9b5'),
    black:    v('--key-black', '#16161c'),
    black2:   v('--key-black-2', '#34343f'),
    label:    v('--key-label', '#7a7a88'),
    labelBlk: v('--key-label-black', '#9a9aa8'),
    text3:    v('--text-3', '#6c6c78'),
    line:     v('--line-1', '#272731'),
    bandA:    v('--note-band-a', '#121218'),
    bandB:    v('--note-band-b', '#0e0e13'),
    done:     v('--note-done', '#2a4863'),
    light:    document.documentElement.getAttribute('data-theme') === 'light',
  };
  buildVizGeom();
  drawViz(clockNow(), 0);
}

function rgba(color, a) {
  if (!color) return 'rgba(0,0,0,0)';
  let hex = String(color).trim();
  if (hex.startsWith('#')) {
    hex = hex.slice(1);
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  const m = hex.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map(x => x.trim());
    return `rgba(${p[0]},${p[1]},${p[2]},${a})`;
  }
  return color;
}

/* ── Geometry ── */
function layoutKeysHorizontal(x0, width, lo, hi) {
  let whites = 0;
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites++;
  const ww = width / whites;
  const bw = ww * 0.6;
  const TWEAK = { 1: -0.14, 3: 0.14, 6: -0.16, 8: 0, 10: 0.16 };
  const keys = [];
  let wi = 0;
  for (let m = lo; m <= hi; m++) {
    if (!isBlack(m)) {
      keys[m - lo] = { m, x: x0 + wi * ww, w: ww, black: false };
      wi++;
    } else {
      const t = TWEAK[m % 12] || 0;
      keys[m - lo] = { m, x: x0 + wi * ww - bw / 2 + t * bw, w: bw,
                       black: true };
    }
  }
  return { keys, ww };
}

function rollRange() {
  const r = viz.roll;
  let lo = r && r.notes && r.notes.length ? r.lo : 60;
  let hi = r && r.notes && r.notes.length ? r.hi : 83;
  lo = Math.max(PIANO_LOW, Math.floor(lo / 12) * 12);
  hi = Math.min(PIANO_HIGH, Math.floor(hi / 12) * 12 + 11);
  while (hi - lo + 1 < 25) {
    if (lo - 12 >= PIANO_LOW) lo -= 12;
    else if (hi + 12 <= PIANO_HIGH) hi += 12;
    else break;
  }
  return { lo, hi };
}

function buildVizGeom() {
  const { w, h } = viz;
  if (w < 2 || h < 2) { viz.g = null; return; }
  const ctx = viz.ctx;
  const showPiano = viz.keys !== 'glow';
  if (viz.layout === 'waterfall') {
    const kbH = showPiano ? Math.round(Math.max(64, Math.min(124, h * 0.24)))
                          : 30;
    const hitY = h - kbH;
    const { keys, ww } = layoutKeysHorizontal(0, w, PIANO_LOW, PIANO_HIGH);
    const pps = Math.max(70, hitY / 2.6);
    const whiteGrad = ctx.createLinearGradient(0, hitY, 0, h);
    whiteGrad.addColorStop(0, viz.C.white2 || '#ddd');
    whiteGrad.addColorStop(0.12, viz.C.white || '#fff');
    whiteGrad.addColorStop(1, viz.C.white2 || '#ddd');
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, viz.C.bgTop || '#0b0b10');
    bgGrad.addColorStop(1, viz.C.bgBot || '#121219');
    viz.g = { kind: 'waterfall', kbH, hitY, keys, ww, pps, whiteGrad, bgGrad,
              look: hitY / pps };
  } else {
    const { lo, hi } = rollRange();
    const gutter = showPiano ? 66 : 42;
    const top = 6, bot = 6;
    const rows = hi - lo + 1;
    const rowH = (h - top - bot) / rows;
    const contentW = w - gutter;
    const anchor = gutter + contentW * 0.26;
    const pps = Math.max(40, contentW / 7);
    const keyGrad = ctx.createLinearGradient(0, 0, gutter, 0);
    keyGrad.addColorStop(0, viz.C.white2 || '#ddd');
    keyGrad.addColorStop(1, viz.C.white || '#fff');
    viz.g = { kind: 'roll', lo, hi, gutter, top, rows, rowH, contentW,
              anchor, pps, keyGrad,
              rowY: (m) => top + (hi - m) * rowH };
  }
}

/* ── Animation loop ── */
function vizKick() {
  if (!viz.anim) viz.anim = requestAnimationFrame(vizFrame);
}

function vizFrame(ts) {
  viz.anim = 0;
  const now = clockNow();
  if (state.playing) updateTransportClock(now);
  drawViz(now, ts);
  const busy = clock.running || viz.particles.length || viz.level.size;
  if (busy) viz.anim = requestAnimationFrame(vizFrame);
}

function updateTransportClock(now) {
  const s = viz.song;
  const t = Math.max(0, now);
  const sec = Math.floor(t);
  if (sec !== viz.lastSec) {
    viz.lastSec = sec;
    el['elapsed'].textContent = formatTime(t);
  }
  const dur = s ? (s._duration_seconds || 0) : 0;
  if (dur > 0) setProgress(t / dur);
}

/* Iterate notes overlapping [t0, t1). Notes are sorted by start time. */
function forVisibleNotes(t0, t1, fn) {
  const r = viz.roll;
  if (!r || !r.notes || !r.notes.length) return;
  const notes = r.notes;
  let lo = 0, hi = notes.length;
  while (lo < hi) {                       // first note with t >= t1
    const mid = (lo + hi) >> 1;
    if (notes[mid].t < t1) lo = mid + 1; else hi = mid;
  }
  const maxD = r.max_d || 0;
  for (let i = lo - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.t + maxD < t0) break;
    if (n.t + n.d > t0) fn(n, i);
  }
}

function drawViz(now, ts) {
  const ctx = viz.ctx, g = viz.g;
  if (!ctx || !g || viz.w < 2) return;
  const dt = viz.lastTs && ts ? Math.min(0.05, (ts - viz.lastTs) / 1000) : 0;
  if (ts) viz.lastTs = ts;
  // Skip painting while the Play page is hidden; transport still updates.
  if (state.page !== 'play' || document.hidden) {
    viz.particles.length = 0;
    viz.activePrev.clear();
    decayLights(new Set(), dt, true);
    return;
  }

  const glow = viz.keys !== 'piano';
  const piano = viz.keys !== 'glow';
  const fx = glow && !document.body.classList.contains('reduce-motion');

  // Which pitches are sounding right now (+ note-on detection)
  const lit = new Set();
  const activeNow = new Set();
  const onsets = [];
  // Idle preview sits at t=0 — don't show the first chord as pressed
  const started = clock.running || now > 0;
  if (started) forVisibleNotes(now, now + 0.0001, (n, i) => {
    if (n.t <= now) {
      lit.add(n.m); activeNow.add(i);
      if (!viz.activePrev.has(i) && now - n.t < 0.25) onsets.push(n);
    }
  });
  viz.activePrev = activeNow;
  decayLights(lit, dt, false);

  ctx.save();
  if (g.kind === 'waterfall') drawWaterfall(ctx, g, now, glow, piano);
  else drawRoll(ctx, g, now, glow, piano);

  if (fx && clock.running) for (const n of onsets) spawnSparks(n, g);
  if (fx || viz.particles.length) drawParticles(ctx, dt);
  ctx.restore();
}

function decayLights(lit, dt, hiddenOnly) {
  for (const m of lit) viz.level.set(m, 1);
  for (const [m, v] of viz.level) {
    if (lit.has(m)) continue;
    const nv = hiddenOnly ? 0 : v - dt / 0.22;
    if (nv <= 0) viz.level.delete(m); else viz.level.set(m, nv);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ── Waterfall ── */
function drawWaterfall(ctx, g, now, glow, piano) {
  const { w, h } = viz;
  const started = clock.running || now > 0;
  const C = viz.C;
  const { hitY, keys, pps } = g;

  ctx.fillStyle = g.bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Lane guides: a faint line at every C, slightly stronger shading
  // behind black-key lanes
  ctx.fillStyle = C.grid;
  for (const k of keys) {
    if (!k) continue;
    if (k.m % 12 === 0) ctx.fillRect(Math.round(k.x), 0, 1, hitY);
  }

  // Notes
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, hitY); ctx.clip();
  forVisibleNotes(now, now + g.look, (n) => {
    const k = keys[n.m - PIANO_LOW];
    if (!k) return;
    let yBot = hitY - (n.t - now) * pps;
    const yTop = hitY - (n.t + n.d - now) * pps;
    if (yBot > hitY) yBot = hitY;
    const nh = yBot - yTop;
    if (nh < 1) return;
    const active = started && n.t <= now;
    const pad = k.black ? 0.5 : Math.max(1, k.w * 0.1);
    const x = k.x + pad, nw = k.w - pad * 2;
    const base = k.black ? C.accentD : C.accent;
    if (active && glow) {
      ctx.shadowColor = C.accentH;
      ctx.shadowBlur = 16;
    }
    ctx.fillStyle = active ? C.accentH : base;
    roundRect(ctx, x, yTop, nw, Math.max(3, nh), Math.min(4, nw / 3));
    ctx.fill();
    ctx.shadowBlur = 0;
    // top highlight sliver
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.fillRect(x + 1.5, yTop + 1, Math.max(0, nw - 3), 1);
  });
  ctx.restore();

  // Glow: hit line + light beams rising from sounding keys
  if (glow) {
    ctx.save();
    ctx.globalCompositeOperation = C.light ? 'source-over' : 'lighter';
    for (const [m, lv] of viz.level) {
      const k = keys[m - PIANO_LOW];
      if (!k) continue;
      const cx = k.x + k.w / 2;
      const bw = Math.max(k.w * 2.2, 14);
      const grad = ctx.createLinearGradient(0, hitY, 0, hitY - 110);
      grad.addColorStop(0, rgba(C.accentH, 0.42 * lv));
      grad.addColorStop(1, rgba(C.accentH, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(cx - bw / 2, hitY - 110, bw, 110);
    }
    const line = ctx.createLinearGradient(0, 0, w, 0);
    line.addColorStop(0, rgba(C.accent, 0));
    line.addColorStop(0.5, rgba(C.accentH, 0.9));
    line.addColorStop(1, rgba(C.accent, 0));
    ctx.shadowColor = C.accent;
    ctx.shadowBlur = 12;
    ctx.fillStyle = line;
    ctx.fillRect(0, hitY - 1, w, 2);
    ctx.restore();
  }

  if (piano) drawHorizontalKeyboard(ctx, g, glow);
  else drawGlowBand(ctx, g);
}

function drawHorizontalKeyboard(ctx, g, glow) {
  const { w, h } = viz;
  const C = viz.C;
  const { hitY, keys, kbH } = g;
  const y0 = hitY;

  // felt strip
  ctx.fillStyle = C.light ? '#2a2a33' : '#050507';
  ctx.fillRect(0, y0, w, 4);
  ctx.fillStyle = rgba(C.accent, 0.5);
  ctx.fillRect(0, y0 + 3, w, 1);

  const ky = y0 + 4, kh = h - ky;
  const bh = Math.round(kh * 0.62);
  const labels = viz.labels;

  // Key bed — shows through the 1px gaps between white keys
  ctx.fillStyle = C.light ? '#b4b4bf' : '#000000';
  ctx.fillRect(0, ky - 2, w, kh + 2);

  // White keys
  for (const k of keys) {
    if (!k || k.black) continue;
    const lv = viz.level.get(k.m) || 0;
    const press = lv > 0 ? 1.5 * Math.min(1, lv * 1.5) : 0;
    const x = k.x + 0.5, kw = k.w - 1;
    ctx.fillStyle = g.whiteGrad;
    roundRect(ctx, x, ky - 2, kw, kh + 2 - 4 + press, 3);
    ctx.fill();
    if (lv > 0) {
      ctx.fillStyle = rgba(C.accent, 0.78 * lv);
      roundRect(ctx, x, ky - 2, kw, kh + 2 - 4 + press, 3);
      ctx.fill();
    }
    // bottom lip — shrinks when the key goes down
    ctx.fillStyle = C.whiteEdge;
    ctx.fillRect(x + 1, ky + kh - 4 + press, kw - 2, 4 - press);
    if (labels && k.w >= 11) {
      const ch = viz.chars[k.m - PIANO_LOW] || '';
      ctx.font = `600 ${Math.min(11, Math.max(8, k.w * 0.42))}px ` +
                 'ui-monospace, "Cascadia Mono", monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = lv > 0.3 ? '#ffffff' : C.label;
      ctx.fillText(ch, k.x + k.w / 2, ky + kh - 9 + press);
    } else if (!labels && k.m % 12 === 0 && k.w >= 14) {
      ctx.font = '600 8.5px Inter, system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = lv > 0.3 ? '#ffffff' : C.label;
      ctx.fillText(noteName(k.m), k.x + k.w / 2, ky + kh - 9 + press);
    }
  }

  // Black keys
  for (const k of keys) {
    if (!k || !k.black) continue;
    const lv = viz.level.get(k.m) || 0;
    const press = lv > 0 ? 2 : 0;
    ctx.fillStyle = 'rgba(0,0,0,.35)';                       // drop shadow
    ctx.fillRect(k.x + 1, ky, k.w, bh + 2);
    ctx.fillStyle = C.black;
    roundRect(ctx, k.x, ky - 2, k.w, bh + press, 2.5);
    ctx.fill();
    if (lv > 0) {
      ctx.fillStyle = rgba(C.accentD, 0.9 * lv);
      roundRect(ctx, k.x, ky - 2, k.w, bh + press, 2.5);
      ctx.fill();
    }
    // top bevel highlight (smaller when pressed)
    ctx.fillStyle = lv > 0 ? rgba(C.accentH, 0.55 * lv) : C.black2;
    ctx.fillRect(k.x + 1.5, ky + bh - 6 + press, k.w - 3, lv > 0 ? 2 : 4);
    if (labels && k.w >= 9) {
      const ch = viz.chars[k.m - PIANO_LOW] || '';
      ctx.font = `600 ${Math.min(9.5, Math.max(7, k.w * 0.48))}px ` +
                 'ui-monospace, "Cascadia Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = lv > 0.3 ? '#ffffff' : C.labelBlk;
      ctx.fillText(ch, k.x + k.w / 2, ky + bh - 10 + press);
    }
  }

  // Glow pools on pressed keys
  if (glow && viz.level.size) {
    ctx.save();
    ctx.globalCompositeOperation = C.light ? 'source-over' : 'lighter';
    for (const [m, lv] of viz.level) {
      const k = keys[m - PIANO_LOW];
      if (!k) continue;
      const cx = k.x + k.w / 2;
      const rad = ctx.createRadialGradient(cx, ky, 0, cx, ky, k.w * 1.6);
      rad.addColorStop(0, rgba(C.accentH, 0.55 * lv));
      rad.addColorStop(1, rgba(C.accentH, 0));
      ctx.fillStyle = rad;
      ctx.fillRect(cx - k.w * 1.6, ky - k.w * 1.6, k.w * 3.2, k.w * 3.2);
    }
    ctx.restore();
  }
}

/* Glow-only band under the hit line: text C labels, no key graphics. */
function drawGlowBand(ctx, g) {
  const { w, h } = viz;
  const C = viz.C;
  const { hitY, keys } = g;
  ctx.fillStyle = C.light ? 'rgba(0,0,0,.03)' : 'rgba(0,0,0,.25)';
  ctx.fillRect(0, hitY + 1, w, h - hitY - 1);
  ctx.save();
  ctx.globalCompositeOperation = C.light ? 'source-over' : 'lighter';
  for (const [m, lv] of viz.level) {
    const k = keys[m - PIANO_LOW];
    if (!k) continue;
    ctx.fillStyle = rgba(C.accentH, 0.85 * lv);
    ctx.shadowColor = C.accentH; ctx.shadowBlur = 10;
    roundRect(ctx, k.x + 1, hitY + 3, Math.max(2, k.w - 2), 4, 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.font = '600 9px ui-monospace, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const k of keys) {
    if (!k || k.m % 12 !== 0) continue;
    const lv = viz.level.get(k.m) || 0;
    ctx.fillStyle = lv > 0.3 ? C.accentH : C.text3;
    ctx.fillText(noteName(k.m), k.x + k.w / 2, hitY + (h - hitY) / 2 + 3);
  }
}

/* ── FL-Studio style roll ── */
function drawRoll(ctx, g, now, glow, piano) {
  const { w, h } = viz;
  const started = clock.running || now > 0;
  const C = viz.C;
  const { lo, hi, gutter, rowH, anchor, pps, rowY } = g;

  ctx.fillStyle = C.bgTop;
  ctx.fillRect(0, 0, w, h);

  // Row bands (black-key rows darker) + octave lines
  for (let m = lo; m <= hi; m++) {
    const y = rowY(m);
    ctx.fillStyle = isBlack(m) ? C.bandB : C.bandA;
    ctx.fillRect(gutter, y, w - gutter, rowH);
  }
  ctx.fillStyle = C.line;
  for (let m = lo; m <= hi; m++) {
    if (m % 12 === 0) ctx.fillRect(gutter, Math.round(rowY(m) + rowH), w - gutter, 1);
  }

  // Time grid: one faint line per second, scrolling with the song
  const t0 = now - (anchor - gutter) / pps;
  const t1 = now + (w - anchor) / pps;
  ctx.fillStyle = C.grid;
  for (let s = Math.ceil(t0); s <= t1; s++) {
    const x = anchor + (s - now) * pps;
    if (x > gutter) ctx.fillRect(Math.round(x), g.top, 1, h - g.top * 2);
  }

  // Notes
  ctx.save();
  ctx.beginPath(); ctx.rect(gutter, 0, w - gutter, h); ctx.clip();
  forVisibleNotes(t0, t1, (n) => {
    if (n.m < lo || n.m > hi) return;
    const x0 = anchor + (n.t - now) * pps;
    const x1 = anchor + (n.t + n.d - now) * pps;
    const y = rowY(n.m) + 1;
    const nh = Math.max(2, rowH - 2);
    const active = started && n.t <= now && now < n.t + n.d;
    const done = n.t + n.d <= now;
    if (active && glow) { ctx.shadowColor = C.accentH; ctx.shadowBlur = 14; }
    ctx.fillStyle = active ? C.accentH : (done ? rgba(C.accent, 0.28) : C.accent);
    roundRect(ctx, x0, y, Math.max(2, x1 - x0), nh, Math.min(3, nh / 2));
    ctx.fill();
    ctx.shadowBlur = 0;
    if (!done && nh >= 5) {
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.fillRect(x0 + 2, y + 1, Math.max(0, x1 - x0 - 4), 1);
    }
  });
  ctx.restore();

  // Playhead
  ctx.save();
  if (glow) { ctx.shadowColor = C.accent; ctx.shadowBlur = 12; }
  ctx.fillStyle = C.accent;
  ctx.fillRect(Math.round(anchor) - 1, 0, 2, h);
  ctx.beginPath();
  ctx.moveTo(anchor - 5, 0); ctx.lineTo(anchor + 5, 0); ctx.lineTo(anchor, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // Glow flares where sounding rows cross the playhead
  if (glow && viz.level.size) {
    ctx.save();
    ctx.globalCompositeOperation = C.light ? 'source-over' : 'lighter';
    for (const [m, lv] of viz.level) {
      if (m < lo || m > hi) continue;
      const cy = rowY(m) + rowH / 2;
      const r = Math.max(10, rowH * 2.2);
      const rad = ctx.createRadialGradient(anchor, cy, 0, anchor, cy, r);
      rad.addColorStop(0, rgba(C.accentH, 0.6 * lv));
      rad.addColorStop(1, rgba(C.accentH, 0));
      ctx.fillStyle = rad;
      ctx.fillRect(anchor - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  if (piano) drawVerticalKeyboard(ctx, g, glow);
  else drawRollGutter(ctx, g);
}

function drawVerticalKeyboard(ctx, g, glow) {
  const C = viz.C;
  const { lo, hi, gutter, rowH, rowY, top } = g;
  const h = viz.h;
  const labels = viz.labels;
  const bw = Math.round(gutter * 0.6);

  ctx.fillStyle = g.keyGrad;
  ctx.fillRect(0, top, gutter, (hi - lo + 1) * rowH);

  // Lit white keys: tint the full white-key area that row owns
  for (let m = lo; m <= hi; m++) {
    if (isBlack(m)) continue;
    const lv = viz.level.get(m) || 0;
    if (!lv) continue;
    const y = rowY(m);
    const ext = (pc) => (BLACK_PC[(pc + 12) % 12] ? rowH / 2 : 0);
    const yTop = y - ext((m % 12) + 1), yBot = y + rowH + ext((m % 12) - 1);
    ctx.fillStyle = rgba(C.accent, 0.8 * lv);
    ctx.fillRect(0, yTop, gutter - 2, yBot - yTop);
  }

  // White-key separators: at E/F and B/C boundaries full width,
  // elsewhere through the middle of the black key
  ctx.fillStyle = C.whiteEdge;
  for (let m = lo; m <= hi; m++) {
    const pc = m % 12;
    const y = rowY(m);
    if (pc === 0 || pc === 5) ctx.fillRect(0, Math.round(y + rowH), gutter, 1);
    if (isBlack(m)) ctx.fillRect(bw, Math.round(y + rowH / 2), gutter - bw, 1);
  }
  // Black keys
  for (let m = lo; m <= hi; m++) {
    if (!isBlack(m)) continue;
    const y = rowY(m);
    const lv = viz.level.get(m) || 0;
    ctx.fillStyle = C.black;
    roundRect(ctx, 0, y + 0.5, bw + (lv ? 0 : 2), rowH - 1, 2);
    ctx.fill();
    if (lv) {
      ctx.fillStyle = rgba(C.accentD, 0.9 * lv);
      roundRect(ctx, 0, y + 0.5, bw, rowH - 1, 2);
      ctx.fill();
    }
    ctx.fillStyle = lv ? rgba(C.accentH, 0.6 * lv) : C.black2;
    ctx.fillRect(bw - 3 + (lv ? 0 : 2), y + 1.5, 2, Math.max(0, rowH - 3));
  }
  // Labels
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let m = lo; m <= hi; m++) {
    const y = rowY(m) + rowH / 2;
    const lv = viz.level.get(m) || 0;
    const black = isBlack(m);
    if (labels && rowH >= 9) {
      ctx.font = `600 ${Math.min(10, rowH * 0.8)}px ui-monospace, monospace`;
      ctx.fillStyle = lv > 0.3 ? '#fff' : (black ? C.labelBlk : C.label);
      if (black) { ctx.textAlign = 'left'; ctx.fillText(viz.chars[m - PIANO_LOW] || '', 4, y); }
      else { ctx.textAlign = 'right'; ctx.fillText(viz.chars[m - PIANO_LOW] || '', gutter - 6, y); }
    } else if (m % 12 === 0) {
      ctx.font = `600 ${Math.max(7, Math.min(9, rowH))}px ui-monospace, monospace`;
      ctx.textAlign = 'right';
      ctx.fillStyle = lv > 0.3 ? '#fff' : C.label;
      ctx.fillText(noteName(m), gutter - 5, y);
    }
  }
  // Edge shadow between keyboard and grid
  const sh = ctx.createLinearGradient(gutter, 0, gutter + 10, 0);
  sh.addColorStop(0, 'rgba(0,0,0,.35)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(gutter, 0, 10, h);
}

/* Glow-only gutter: text C labels, lit rows glow — no key graphics. */
function drawRollGutter(ctx, g) {
  const C = viz.C;
  const { lo, hi, gutter, rowH, rowY } = g;
  ctx.fillStyle = C.bgBot;
  ctx.fillRect(0, 0, gutter, viz.h);
  ctx.fillStyle = C.line;
  ctx.fillRect(gutter - 1, 0, 1, viz.h);
  for (const [m, lv] of viz.level) {
    if (m < lo || m > hi) continue;
    ctx.fillStyle = rgba(C.accent, 0.35 * lv);
    ctx.fillRect(0, rowY(m), gutter - 1, rowH);
  }
  ctx.font = '600 9px ui-monospace, monospace';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let m = lo; m <= hi; m++) {
    const lv = viz.level.get(m) || 0;
    const show = m % 12 === 0 || (lv > 0 && rowH >= 9);
    if (!show) continue;
    ctx.fillStyle = lv > 0.3 ? C.accentH : C.text3;
    ctx.fillText(noteName(m), gutter - 7, rowY(m) + rowH / 2);
  }
}

/* ── Particles ── */
function spawnSparks(n, g) {
  if (viz.particles.length > 360) return;
  let x, y, vx0, vy0;
  if (g.kind === 'waterfall') {
    const k = g.keys[n.m - PIANO_LOW];
    if (!k) return;
    x = k.x + k.w / 2; y = g.hitY; vx0 = 0; vy0 = -1;
  } else {
    if (n.m < g.lo || n.m > g.hi) return;
    x = g.anchor; y = g.rowY(n.m) + g.rowH / 2; vx0 = -0.6; vy0 = -0.6;
  }
  for (let i = 0; i < 6; i++) {
    const sp = 50 + Math.random() * 130;
    const ang = (Math.random() - 0.5) * 1.3;
    viz.particles.push({
      x: x + (Math.random() - 0.5) * 6, y,
      vx: (vx0 + Math.sin(ang)) * sp * 0.6,
      vy: (vy0 * Math.cos(ang)) * sp,
      life: 0, max: 0.45 + Math.random() * 0.5,
      r: 0.8 + Math.random() * 1.8,
    });
  }
}

function drawParticles(ctx, dt) {
  const C = viz.C;
  const ps = viz.particles;
  ctx.save();
  ctx.globalCompositeOperation = C.light ? 'source-over' : 'lighter';
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life += dt;
    if (p.life >= p.max) { ps.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 40 * dt;                                    // slight gravity
    const a = 1 - p.life / p.max;
    ctx.fillStyle = rgba(C.accentH, 0.9 * a);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.6 + a * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ── Visualizer options (stage mini-controls + Settings stay in sync) ── */
function setVizOption(key, value) {
  if (key === 'viz_layout') viz.layout = value;
  if (key === 'viz_keys')   viz.keys = value;
  if (key === 'key_labels') viz.labels = !!value;
  if (state.settings) state.settings[key] = value;
  syncVizControls();
  buildVizGeom();
  viz.particles.length = 0;
  drawViz(clockNow(), 0);
  callApi('update_setting', key, value);
}

function syncVizControls() {
  document.querySelectorAll('[data-viz-layout]').forEach(b =>
    b.classList.toggle('active', b.dataset.vizLayout === viz.layout));
  document.querySelectorAll('[data-viz-keys]').forEach(b =>
    b.classList.toggle('active', b.dataset.vizKeys === viz.keys));
  setToggle(el['tg-key-labels'], viz.labels);
}

/* ─── Engine events ──────────────────────────────────────────────────── */
function setupEngineEvents() {
  const setPlayingIcon = (isPlaying) => {
    el['bb-play-icon'].style.display  = isPlaying ? 'none' : '';
    el['bb-pause-icon'].style.display = isPlaying ? '' : 'none';
  };
  const setQueueButton = (visible) => {
    el['btn-next'].style.display = visible ? '' : 'none';
  };
  const setStatus = (cls, text) => {
    el['status-dot'].classList.remove('playing', 'paused');
    if (cls) el['status-dot'].classList.add(cls);
    el['status-text'].textContent = text;
    el['bottom-bar'].classList.toggle('is-playing', state.playing);
    el['bottom-bar'].classList.toggle('is-paused', state.paused);
  };

  window.addEventListener('piano:playback_state', (e) => {
    const d = e.detail;
    const kind = d.kind;   // 'sheet' | 'midi' | null
    if (d.state === 'started') {
      state.playing = true; state.paused = false;
      state.countingDown = false;
      state.playingKind = kind;
      if (typeof d.index === 'number') state.playingIndex = d.index;
      el['countdown-overlay'].classList.remove('show');
      el['countdown-label'].textContent = '';
      viz.lastSec = -1;
      resetSheetStrip();
      clockSet(0, true);
      loadVizSongByIndex(state.playingIndex).then(() => {
        renderTransportInfo(); updateStageLabel();
      });
      setStatus('playing', 'Playing');
      setPlayingIcon(true);
      setQueueButton(state.queue.length > 0);
      renderCompactQueue();
      maybeAutoCompact();
      refreshLibrary();
      refreshQueueUI();
      renderTransportInfo();
      updateStageLabel();
      vizKick();
    }
    if (d.state === 'paused') {
      state.paused = true;
      clockPause();
      setStatus('paused', 'Paused');
      setPlayingIcon(false);
      renderTransportInfo();
      updateStageLabel();
      vizKick();
    }
    if (d.state === 'resumed') {
      state.paused = false;
      clockResume();
      setStatus('playing', 'Playing');
      setPlayingIcon(true);
      renderTransportInfo();
      updateStageLabel();
      vizKick();
    }
    if (d.state === 'finished' || d.state === 'stopped') {
      state.playing = false; state.paused = false;
      state.countingDown = false;
      state.playingKind = null;
      state.playingIndex = -1;
      el['countdown-label'].textContent = '';
      el['countdown-overlay'].classList.remove('show');
      setStatus(null, d.state === 'finished' ? 'Finished' : 'Ready');
      setPlayingIcon(false);
      clockSet(0, false);
      resetSheetStrip();
      el['elapsed'].textContent = '0:00';
      // Stage returns to the selected song
      if (state.current && (!viz.song
          || viz.song._index !== state.current._index)) {
        setVizSong(state.current);
      }
      renderTransportInfo();
      if (d.state === 'finished') el['bb-sub'].textContent = 'finished';
      refreshLibrary();
      renderCompactQueue();
      updateStageLabel();
      vizKick();
    }
  });

  window.addEventListener('piano:countdown', (e) => {
    const n = e.detail.value;
    if (n > 0) {
      if (!state.countingDown && state.current) setVizSong(state.current);
      state.countingDown = true;
      maybeAutoCompact();
      el['countdown-overlay'].classList.add('show');
      el['countdown-number'].textContent = n;
      el['countdown-label'].textContent = `starting in ${n}s`;
      // restart number pop + ring sweep
      for (const node of [el['countdown-number'], el['countdown-arc']]) {
        node.style.animation = 'none';
        void node.getBoundingClientRect();
        node.style.animation = '';
      }
      el['countdown-arc'].classList.add('run');
      // Pre-roll the stage so the first notes arrive exactly at start
      clockSet(-n, true);
      renderTransportInfo();
      updateStageLabel();
      vizKick();
    } else {
      el['countdown-overlay'].classList.remove('show');
      el['countdown-arc'].classList.remove('run');
      el['countdown-label'].textContent = '';
      if (state.countingDown && !state.playing) {
        state.countingDown = false;
        updateStageLabel();
      }
    }
  });

  window.addEventListener('piano:sheet_event', (e) => {
    const d = e.detail;
    el['played-count'].textContent = d.note_idx;
    setSheetActive(d.i);
    const r = viz.roll;
    if (r && r.events_t && state.playingKind === 'sheet') {
      clockSync(r.events_t[d.i], 0.35, 0.012, 0.35);
    }
  });

  window.addEventListener('piano:midi_event', (e) => {
    const d = e.detail;
    el['played-count'].textContent = d.cluster_idx;
    if (state.playingKind === 'midi') clockSync(d.time, 0.4, 0.06, 0.5);
  });

  window.addEventListener('piano:autoplay_advancing', (e) => {
    const idx = e.detail.index;
    selectSong(idx);
  });

  window.addEventListener('piano:queue_finished', () => {
    el['bb-sub'].textContent = 'queue finished';
    showToast('Queue finished', 'success');
  });

  window.addEventListener('piano:update_progress', (e) => onUpdateProgress(e.detail));
}

/* ─── UI-only listeners (work before bridge is ready) ────────────────── */
function setupUiOnlyListeners() {
  document.querySelectorAll('.nav-btn').forEach(tab => {
    tab.addEventListener('click', () => switchPage(tab.dataset.tab));
  });
  window.addEventListener('resize', moveNavIndicator);
  el['btn-min'].addEventListener('click', () => callApi('minimize'));
  // Settings + Help popout
  el['btn-settings'].addEventListener('click', () =>
    openPopout(state.popSection.startsWith('help') ? 'appearance'
                                                    : state.popSection));
  el['btn-help'].addEventListener('click', () =>
    openPopout(state.popSection.startsWith('help') ? state.popSection
                                                    : 'help-notation'));
  el['popout-nav'].querySelectorAll('.pn-btn').forEach(b =>
    b.addEventListener('click', () => showPopSection(b.dataset.pop)));
  el['popout-close'].addEventListener('click', closePopout);
  el['popout-backdrop'].addEventListener('click', closePopout);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || hkCapture) return;
    if (document.querySelector('.modal.show')) return;   // dialog owns Esc
    if (el['popout'].classList.contains('show')) {
      e.preventDefault();
      closePopout();
    }
  });
  el['btn-close'].addEventListener('click', () => {
    callApi('close_window').then(() => { try { window.close(); } catch(e){} });
  });
  document.querySelectorAll('.chip').forEach(c => {
    c.addEventListener('click', () => insertAtCursor(c.dataset.insert));
  });

  // Titlebar drag — anywhere on the bar that isn't a control
  const bar = document.querySelector('.titlebar');
  if (bar) {
    bar.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, .nav, input')) return;
      startDrag(e);
    });
  }
  document.querySelectorAll('.resize-edge').forEach(edge => {
    edge.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startResize(e, edge.dataset.edge);
    });
  });
}

function setupListeners() {
  // Library
  el['search-input'].addEventListener('input', () => {
    state.search = el['search-input'].value;
    refreshLibrary();
  });
  document.querySelectorAll('.filter-pill').forEach(p => {
    p.addEventListener('click', () => {
      document.querySelectorAll('.filter-pill').forEach(x =>
        x.classList.toggle('active', x === p));
      state.filter = p.dataset.filter;
      refreshLibrary(true);
    });
  });

  // Sidebar actions
  el['btn-new-song'].addEventListener('click', newSong);
  el['btn-import-midi'].addEventListener('click', openMidiDialog);

  // Transport
  el['btn-play'].addEventListener('click', () => {
    if (state.playing) togglePause();
    else play();
  });
  el['btn-stop'].addEventListener('click', stop);
  el['btn-next'].addEventListener('click', skipToNextInQueue);
  el['btn-prev'].addEventListener('click', restartSong);

  // Compact mode
  el['btn-compact'].addEventListener('click', () => setCompact(!state.compact));
  el['compact-tabs'].querySelectorAll('.ct-btn').forEach(b =>
    b.addEventListener('click', () => setCompactTab(b.dataset.ctab)));
  el['tg-compact-playing'].addEventListener('click', () => {
    const v = state.settings.compact_while_playing === false;
    state.settings.compact_while_playing = v;
    setToggle(el['tg-compact-playing'], v);
    callApi('update_setting', 'compact_while_playing', v);
  });
  // Clicking into Roblox mid-song → shrink to the compact player.
  window.addEventListener('blur', maybeAutoCompact);

  // Space = play / pause while the app is focused (not while typing)
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || hkCapture) return;
    if (e.target.closest('input, textarea, button, [contenteditable]')) return;
    if (document.querySelector('.modal.show')) return;
    if (el['popout'].classList.contains('show')) return;
    e.preventDefault();
    if (state.playing) togglePause(); else play();
  });

  // Title favorite
  el['title-fav'].addEventListener('click', async () => {
    if (state.selected < 0) return;
    await window.pywebview.api.toggle_favorite(state.selected);
    state.songs = await window.pywebview.api.list_songs();
    state.current.favorite = state.songs[state.selected].favorite;
    syncTitleFav();
    const b = el['title-fav'];
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    refreshLibrary();
  });

  // Visualizer quick controls (stage) + Settings segmented controls
  document.querySelectorAll('[data-viz-layout]').forEach(b =>
    b.addEventListener('click', () => setVizOption('viz_layout', b.dataset.vizLayout)));
  document.querySelectorAll('[data-viz-keys]').forEach(b =>
    b.addEventListener('click', () => setVizOption('viz_keys', b.dataset.vizKeys)));
  el['tg-key-labels'].addEventListener('click', () =>
    setVizOption('key_labels', !viz.labels));

  // Window: always on top (titlebar pin + Settings toggle)
  el['btn-pin'].addEventListener('click', () =>
    setOnTop(!(state.settings && state.settings.always_on_top)));
  el['tg-on-top'].addEventListener('click', () =>
    setOnTop(!(state.settings && state.settings.always_on_top)));

  // Reduce motion
  el['tg-reduce-motion'].addEventListener('click', () => {
    const v = !(state.settings && state.settings.reduce_motion);
    state.settings.reduce_motion = v;
    applyReduceMotion(v);
    callApi('update_setting', 'reduce_motion', v);
  });

  // Sheet editor
  el['ed-name'].addEventListener('input', updateSheetStatus);
  el['ed-bpm'].addEventListener('input', updateSheetStatus);
  el['ed-sheet'].addEventListener('input', updateSheetStatus);
  el['ed-notation'].addEventListener('click', () => {
    const v = !(el['ed-notation'].getAttribute('aria-checked') === 'true');
    setToggle(el['ed-notation'], v);
    updateSheetStatus();
  });
  document.querySelectorAll('.slider-row input[type="range"]').forEach(r => {
    const row = r.closest('.slider-row');
    const key = row.dataset.key;
    r.addEventListener('input', () => updateSliderLabel(row, key, +r.value));
  });
  el['btn-save'].addEventListener('click', saveSheetSong);
  el['btn-delete-sheet'].addEventListener('click', deleteSelected);

  // MIDI editor
  el['md-transpose'].addEventListener('input', () => {
    const v = +el['md-transpose'].value;
    el['md-transpose-val'].textContent = (v > 0 ? '+' : '') + v + ' st';
  });
  el['btn-save-midi'].addEventListener('click', saveMidiSong);
  el['btn-delete-midi'].addEventListener('click', deleteSelected);

  // Theme segmented
  el['theme-segmented'].querySelectorAll('.seg').forEach(seg => {
    seg.addEventListener('click', () => {
      const mode = seg.dataset.themeMode;
      state.settings.theme = mode;
      applyTheme(mode);
      syncThemeSegmented(mode);
      callApi('update_setting', 'theme', mode);
      vizThemeChanged();
    });
  });

  // Theme preset cards
  el['theme-grid'].querySelectorAll('.theme-card').forEach(card => {
    card.addEventListener('click', () => {
      const preset = card.dataset.themePreset;
      applyPreset(preset);
      callApi('update_setting', 'preset', preset);
      // If switching AWAY from custom, also clear the saved accent
      if (preset !== 'custom') {
        if (state.settings) state.settings.accent = null;
        callApi('update_setting', 'accent', null);
      }
      vizThemeChanged();
    });
  });

  // Custom accent picker — only persists when Custom preset is active
  el['accent-picker'].addEventListener('input', () => {
    applyAccent(el['accent-picker'].value);
    vizThemeChanged();
  });
  el['accent-picker'].addEventListener('change', () => {
    // Picking a color implies the user wants Custom mode
    const hex = el['accent-picker'].value;
    if (state.settings) {
      state.settings.preset = 'custom';
      state.settings.accent = hex;
    }
    applyPreset('custom');
    applyAccent(hex);
    callApi('update_setting', 'preset', 'custom');
    callApi('update_setting', 'accent', hex);
    vizThemeChanged();
  });
  el['accent-reset'].addEventListener('click', () => {
    // Reset Custom back to the blue default
    if (state.settings) {
      state.settings.preset = 'blue';
      state.settings.accent = null;
    }
    applyPreset('blue');
    callApi('update_setting', 'preset', 'blue');
    callApi('update_setting', 'accent', null);
    vizThemeChanged();
  });

  // Updates
  el['btn-update-check'].addEventListener('click', () => checkForUpdates());
  el['btn-update-install'].addEventListener('click', updateAndRestart);
  el['btn-get-installer'].addEventListener('click', () => {
    const url = el['btn-get-installer'].dataset.url;
    if (url) callApi('open_url', url);
  });
  el['btn-update-download'].addEventListener('click', () => {
    const url = el['btn-update-download'].dataset.url;
    if (url) callApi('open_url', url);
  });
  el['btn-update-badge'].addEventListener('click', () => openPopout('about'));

  // Hotkey change buttons
  document.querySelectorAll('.hk-change').forEach(btn => {
    btn.addEventListener('click', () => {
      if (hkCapture && hkCapture.btn === btn) {
        cancelHotkeyCapture();       // clicking again cancels
      } else {
        beginHotkeyCapture(btn.dataset.action, btn);
      }
    });
  });

  // Countdown + gap steppers
  el['cd-minus'].addEventListener('click', () => adjustCountdown(-1));
  el['cd-plus'].addEventListener('click',  () => adjustCountdown(+1));
  el['gap-minus'].addEventListener('click', () => adjustGap(-1));
  el['gap-plus'].addEventListener('click',  () => adjustGap(+1));

  // Storage actions
  el['btn-open-data'].addEventListener('click',
    () => callApi('open_data_folder'));
  el['btn-open-midi'].addEventListener('click',
    () => callApi('open_midi_folder'));

  // About links — open in the user's default external browser, not in
  // the embedded WebView (which would replace the app)
  document.querySelectorAll('.about-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const url = link.dataset.url;
      if (url) callApi('open_url', url);
    });
  });

  // Queue actions
  el['btn-queue-start'].addEventListener('click', startQueue);
  el['btn-queue-clear'].addEventListener('click', clearQueue);

  // Modal
  el['mm-close'].addEventListener('click', closeMidiModal);
  el['mm-cancel'].addEventListener('click', closeMidiModal);
  el['mm-confirm'].addEventListener('click', confirmMidiImport);
  el['mm-transpose'].addEventListener('input', () => {
    const v = +el['mm-transpose'].value;
    el['mm-transpose-val'].textContent = (v > 0 ? '+' : '') + v + ' st';
  });
}

/* ─── Actions ────────────────────────────────────────────────────────── */
function switchPage(name) {
  state.page = name;
  document.querySelectorAll('.page').forEach(p =>
    p.classList.toggle('active', p.dataset.page === name));
  document.querySelectorAll('.nav-btn').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === name));
  moveNavIndicator();
  if (name === 'play') requestAnimationFrame(() => { resizeViz(); vizKick(); });
  if (name === 'queue') refreshQueueUI();
}

function moveNavIndicator() {
  const active = document.querySelector('.nav-btn.active');
  const ind = el['nav-indicator'];
  if (!active || !ind) return;
  ind.style.width = active.offsetWidth + 'px';
  ind.style.transform = `translateX(${active.offsetLeft}px)`;
}

async function setOnTop(on) {
  const v = await callApi('set_always_on_top', !!on);
  const pinned = v === null ? !!on : !!v;
  if (state.settings) state.settings.always_on_top = pinned;
  el['btn-pin'].setAttribute('aria-pressed', pinned ? 'true' : 'false');
  setToggle(el['tg-on-top'], pinned);
  showToast(pinned ? 'Pinned — staying on top' : 'Unpinned');
}

function applyReduceMotion(on) {
  document.body.classList.toggle('reduce-motion', !!on);
  setToggle(el['tg-reduce-motion'], !!on);
  if (on) viz.particles.length = 0;
}

async function newSong() {
  const rec = await window.pywebview.api.new_song();
  state.current = rec;
  state.selected = -1;
  refreshLibrary();
  syncEditorToSong(rec);
  switchPage('edit');
  el['ed-name'].focus();
  el['ed-name'].select();
}

async function play() {
  if (state.selected < 0) {
    showToast('Pick a song from the library first');
    return;
  }
  await window.pywebview.api.play(state.selected);
}
async function togglePause() {
  if (!state.playing) return;
  await window.pywebview.api.toggle_pause();
}
async function stop() {
  await window.pywebview.api.stop();
}

async function saveSheetSong() {
  const v = (k) => +document.querySelector(
    `.slider-row[data-key="${k}"] input`).value;
  const record = {
    _index:   state.selected,
    name:     el['ed-name'].value.trim() || 'Untitled',
    bpm:      Math.max(20, Math.min(800, +el['ed-bpm'].value || 200)),
    sheet:    el['ed-sheet'].value,
    notation: el['ed-notation'].getAttribute('aria-checked') === 'true',
    sustain:  v('sustain') / 100,
    gap:      v('gap') / 100,
    swing:    v('swing'),
    human:    v('human') / 100,
  };
  state.songs = await window.pywebview.api.save_song(record);
  if (state.selected < 0) state.selected = state.songs.length - 1;
  await selectSong(state.selected);
  refreshLibrary();
  flash(el['ed-status'], 'Saved ✓');
  showToast(`Saved "${record.name}"`, 'success');
}

async function saveMidiSong() {
  const record = {
    _index:         state.selected,
    name:           el['md-name'].value.trim() || 'Imported MIDI',
    bpm:            state.current?.bpm || 120,
    midi_transpose: +el['md-transpose'].value,
  };
  state.songs = await window.pywebview.api.save_song(record);
  await selectSong(state.selected);
  refreshLibrary();
  showToast(`Saved "${record.name}"`, 'success');
}

async function deleteSelected() {
  if (state.selected < 0) return;
  const ok = await showConfirm(
    'Delete this song?',
    `"${state.current?.name}" will be permanently removed. This can't be undone.`,
    { danger: true, confirmText: 'Delete' }
  );
  if (!ok) return;
  const deleted = state.selected;
  state.songs = await window.pywebview.api.delete_song(deleted);
  state.selected = -1;
  state.current  = null;
  if (state.playingIndex === deleted) state.playingIndex = -1;
  else if (state.playingIndex > deleted) state.playingIndex -= 1;
  renderSelectedSong();
  refreshLibrary();
  refreshQueueUI();
  switchPage('play');
  showToast('Song deleted');
}

/* ─── MIDI import modal ──────────────────────────────────────────────── */
async function openMidiDialog() {
  state.nativeDialog = true;
  let path;
  try { path = await window.pywebview.api.open_midi_dialog(); }
  finally { state.nativeDialog = false; }
  if (!path) return;
  const info = await window.pywebview.api.midi_preview(path);
  if (info.error) {
    await showAlert('Could not preview MIDI', info.error);
    return;
  }
  el['mm-name'].textContent = info.filename;
  el['mm-stats'].textContent =
    `${info.note_count} notes · ${info.cluster_count} clusters · `
    + `${formatTime(info.duration_seconds)} · ${info.default_bpm} BPM`;
  el['mm-songname'].value = info.filename.replace(/\.[^.]+$/, '');
  el['mm-transpose'].value = info.suggested_transpose;
  el['mm-transpose-val'].textContent =
    (info.suggested_transpose > 0 ? '+' : '')
    + info.suggested_transpose + ' st';
  el['midi-modal'].dataset.path = path;
  el['midi-modal'].classList.add('show');
}
function closeMidiModal() { el['midi-modal'].classList.remove('show'); }
async function confirmMidiImport() {
  const path = el['midi-modal'].dataset.path;
  if (!path) return;
  const name = el['mm-songname'].value.trim();
  const transpose = +el['mm-transpose'].value;
  const res = await window.pywebview.api.midi_import_native(
    path, name, transpose);
  if (res.error) {
    await showAlert('Import failed', res.error);
    return;
  }
  state.songs = res.songs;
  closeMidiModal();
  refreshLibrary();
  await selectSong(res.index);
  switchPage('play');
  showToast('MIDI imported', 'success');
}

/* ─── Settings + Help popout ─────────────────────────────────────────── */
function openPopout(section) {
  if (state.compact) setCompact(false);
  cancelHotkeyCapture();
  showPopSection(section || state.popSection);
  el['popout'].classList.add('show');
  el['popout'].setAttribute('aria-hidden', 'false');
}
function closePopout() {
  cancelHotkeyCapture();
  el['popout'].classList.remove('show');
  el['popout'].setAttribute('aria-hidden', 'true');
}
function showPopSection(name) {
  const sec = document.querySelector(`.pop-section[data-pop-section="${name}"]`);
  if (!sec) return;
  if (hkCapture && name !== 'hotkeys') cancelHotkeyCapture();
  state.popSection = name;
  document.querySelectorAll('.pop-section').forEach(p =>
    p.classList.toggle('active', p === sec));
  el['popout-nav'].querySelectorAll('.pn-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.pop === name));
  document.getElementById('popout-body').scrollTop = 0;
}

/* ─── Compact mode (small player pinned over the game) ───────────────── */
async function setCompact(on) {
  on = !!on;
  if (on === state.compact) return;
  if (on) closePopout();
  const r = await callApi('set_compact', on);
  state.compact = on;
  document.body.classList.toggle('compact', on);
  el['btn-compact'].setAttribute('aria-pressed', on ? 'true' : 'false');
  el['btn-compact'].title = on ? 'Expand' : 'Compact player';
  const pinned = r ? !!r.on_top : (on || !!state.settings.always_on_top);
  el['btn-pin'].setAttribute('aria-pressed', pinned ? 'true' : 'false');
  renderCompactQueue();
  requestAnimationFrame(() => {
    moveNavIndicator();
    resizeViz();
    vizKick();
  });
}
function maybeAutoCompact() {
  if (state.compact || state.nativeDialog) return;
  if (!state.settings || state.settings.compact_while_playing === false) return;
  if (!(state.playing || state.countingDown)) return;
  if (document.hasFocus()) return;          // still in the app
  setCompact(true);
}
function setCompactTab(name) {
  document.body.dataset.ctab = name;
  el['compact-tabs'].querySelectorAll('.ct-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.ctab === name));
  if (name === 'songs') {
    const sel = el['song-list'].querySelector('.song-item.active');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
}
function renderCompactQueue() {
  const list = el['cq-list'];
  if (!list) return;
  list.innerHTML = '';
  el['cq-count'].textContent = state.queue.length;
  el['cq-empty'].style.display = state.queue.length ? 'none' : '';
  state.queue.forEach((songIdx, pos) => {
    const s = state.songs[songIdx];
    if (!s) return;
    const item = document.createElement('div');
    item.className = 'queue-item' + (s.kind === 'midi' ? ' midi' : '')
      + ((state.playing || state.countingDown) && state.playingIndex === songIdx
          ? ' now-playing' : '');
    item.title = 'Double-click to play';
    item.innerHTML = `
      <span class="queue-item-pos">${pos + 1}</span>
      <span class="queue-item-name"></span>
      <div class="queue-item-actions">
        <button class="qi-btn" title="Move up"><svg viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="2"><path
          d="M18 15l-6-6-6 6"/></svg></button>
        <button class="qi-btn" title="Move down"><svg viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="2"><path
          d="M6 9l6 6 6-6"/></svg></button>
        <button class="qi-btn qi-remove" title="Remove"><svg viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="2"><line x1="18"
          y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>`;
    item.querySelector('.queue-item-name').textContent = s.name;
    const btns = item.querySelectorAll('.qi-btn');
    btns[0].addEventListener('click', () => queueMove(pos, pos - 1));
    btns[1].addEventListener('click', () => queueMove(pos, pos + 1));
    btns[2].addEventListener('click', () => queueRemove(songIdx));
    item.addEventListener('dblclick', (e) => {
      if (e.target.closest('.qi-btn')) return;
      selectSong(songIdx).then(play);
    });
    list.appendChild(item);
  });
}
function syncSongQueueMarks() {
  el['song-list'].querySelectorAll('.song-item').forEach(item => {
    const i = +item.dataset.index;
    const b = item.querySelector('.song-q');
    if (!b) return;
    const q = state.queue.includes(i);
    b.classList.toggle('in-queue', q);
    b.textContent = q ? '✓' : '+';
    b.title = q ? 'Remove from queue' : 'Add to queue';
  });
}
async function toggleQueued(i) {
  if (state.queue.includes(i)) await window.pywebview.api.queue_remove(i);
  else                         await window.pywebview.api.queue_add(i);
  await refreshQueueUI();
}
async function restartSong() {
  const idx = (state.playing || state.countingDown) ? state.playingIndex
                                                    : state.selected;
  if (idx < 0) return;
  await window.pywebview.api.play(idx);
}

/* ─── Queue ──────────────────────────────────────────────────────────── */
async function refreshQueueUI() {
  state.queue = await window.pywebview.api.get_queue();
  el['queue-list'].innerHTML = '';
  if (state.queue.length === 0) {
    el['queue-list'].appendChild(el['queue-empty']);
    el['queue-empty'].style.display = '';
  } else {
    el['queue-empty'].style.display = 'none';
    state.queue.forEach((songIdx, pos) => {
      const s = state.songs[songIdx];
      if (!s) return;
      const item = document.createElement('div');
      item.className = 'queue-item'
        + (s.kind === 'midi' ? ' midi' : '')
        + (state.playing && state.playingIndex === songIdx ? ' now-playing' : '');
      item.style.animationDelay = Math.min(pos, 12) * 25 + 'ms';
      item.innerHTML = `
        <span class="queue-item-pos">${pos + 1}</span>
        <span class="queue-item-icon">${s.kind === 'midi' ? '♬' : '♪'}</span>
        <span class="queue-item-name"></span>
        <div class="queue-item-actions">
          <button class="qi-btn" title="Move up">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="2"><path d="M18 15l-6-6-6 6"/></svg>
          </button>
          <button class="qi-btn" title="Move down">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <button class="qi-btn qi-remove" title="Remove">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>`;
      item.querySelector('.queue-item-name').textContent = s.name;
      const btns = item.querySelectorAll('.qi-btn');
      btns[0].addEventListener('click', () => queueMove(pos, pos - 1));
      btns[1].addEventListener('click', () => queueMove(pos, pos + 1));
      btns[2].addEventListener('click', () => queueRemove(songIdx));
      el['queue-list'].appendChild(item);
    });
  }
  refreshQueuePicker();
  renderCompactQueue();
  syncSongQueueMarks();
}

function refreshQueuePicker() {
  if (!el['queue-picker']) return;
  el['queue-picker'].innerHTML = '';
  for (const s of state.songs) {
    const i = s.index;
    const item = document.createElement('div');
    const inQueue = state.queue.includes(i);
    item.className = 'qp-item' + (s.kind === 'midi' ? ' midi' : '');
    item.innerHTML = `
      <span class="qp-icon">${s.kind === 'midi' ? '♬' : '♪'}</span>
      <span class="qp-name"></span>
      <button class="qp-add ${inQueue ? 'in-queue' : ''}"
              title="${inQueue ? 'Remove from queue' : 'Add to queue'}">
        ${inQueue ? '−' : '+'}
      </button>`;
    item.querySelector('.qp-name').textContent = s.name;
    item.querySelector('.qp-add').addEventListener('click', async () => {
      if (inQueue) await window.pywebview.api.queue_remove(i);
      else         await window.pywebview.api.queue_add(i);
      await refreshQueueUI();
    });
    el['queue-picker'].appendChild(item);
  }
}

async function queueMove(from, to) {
  if (to < 0 || to >= state.queue.length) return;
  await window.pywebview.api.queue_move(from, to);
  await refreshQueueUI();
}
async function queueRemove(songIdx) {
  await window.pywebview.api.queue_remove(songIdx);
  await refreshQueueUI();
}
async function clearQueue() {
  if (state.queue.length === 0) return;
  const ok = await showConfirm(
    'Clear the queue?',
    `Remove all ${state.queue.length} song${state.queue.length === 1 ? '' : 's'} from the autoplay queue.`,
    { danger: true, confirmText: 'Clear' }
  );
  if (!ok) return;
  await window.pywebview.api.queue_clear();
  await refreshQueueUI();
}
async function startQueue() {
  if (state.queue.length === 0) {
    await showAlert('Queue is empty',
      'Add some songs to the queue first using the + buttons in the song picker below.');
    return;
  }
  await window.pywebview.api.queue_play(
    state.settings.autoplay_gap ?? 2);
  switchPage('play');
}
async function skipToNextInQueue() {
  if (state.queue.length === 0) return;
  // Uses a dedicated bridge method that advances the queue WITHOUT
  // killing autoplay (a plain stop() would disable auto-advance).
  await window.pywebview.api.queue_skip_next();
}

/* ─── Hotkey configuration ───────────────────────────────────────────── */
function refreshHotkeyUI(hk) {
  if (!hk) return;
  el['hk-play'].textContent  = hk.play;
  el['hk-pause'].textContent = hk.pause;
  el['hk-stop'].textContent  = hk.stop;
  el['btn-play'].title = `Play / Pause (${hk.play})`;
  el['btn-stop'].title = `Stop (${hk.stop})`;
  // Live kbds on the Guide page
  document.querySelectorAll('.hk-live-play')
    .forEach(k => k.textContent = hk.play);
  document.querySelectorAll('.hk-live-pause')
    .forEach(k => k.textContent = hk.pause);
  document.querySelectorAll('.hk-live-stop')
    .forEach(k => k.textContent = hk.stop);
  updateStageLabel();
}

let hkCapture = null;   // { action, btn } while waiting for a keypress

function beginHotkeyCapture(action, btn) {
  cancelHotkeyCapture();
  hkCapture = { action, btn, original: btn.textContent };
  btn.textContent = 'Press a key…';
  btn.classList.add('capturing');
  el['hk-error'].style.display = 'none';
  document.addEventListener('keydown', onHotkeyCaptureKey, true);
}

function cancelHotkeyCapture() {
  if (!hkCapture) return;
  hkCapture.btn.textContent = hkCapture.original;
  hkCapture.btn.classList.remove('capturing');
  document.removeEventListener('keydown', onHotkeyCaptureKey, true);
  hkCapture = null;
}

function jsKeyToCanonical(e) {
  if (/^F\d{1,2}$/.test(e.key)) return e.key.toUpperCase();
  if (e.key === ' ') return 'SPACE';
  if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) {
    return null;                       // bare modifiers can't be hotkeys
  }
  if (e.key.length === 1) return e.key.toLowerCase();
  if (e.key.length <= 12) return e.key.toUpperCase();  // ENTER, TAB, …
  return null;
}

async function onHotkeyCaptureKey(e) {
  if (!hkCapture) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') { cancelHotkeyCapture(); return; }
  const name = jsKeyToCanonical(e);
  if (!name) return;                   // ignore bare modifiers, keep waiting
  const { action } = hkCapture;
  cancelHotkeyCapture();
  const r = await callApi('set_hotkey', action, name);
  if (r && r.ok) {
    refreshHotkeyUI(r.hotkeys);
    showToast(`${action[0].toUpperCase() + action.slice(1)} hotkey set to ${name}`,
              'success');
  } else {
    el['hk-error'].textContent = (r && r.error) || 'Could not set hotkey';
    el['hk-error'].style.display = '';
    setTimeout(() => { el['hk-error'].style.display = 'none'; }, 3000);
  }
}

/* ─── Updates: check → (one click) download → install → restart ─────── */
async function checkForUpdates(silent = false) {
  if (state.updateBusy) return;
  el['update-dot'].className = 'update-dot checking';
  el['update-text'].textContent = 'Checking for updates…';
  el['update-actions'].style.display = 'none';
  el['update-progress'].style.display = 'none';

  let result;
  try {
    result = await callApi('check_for_updates');
  } catch (e) {
    console.error('[updates]', e);
    result = null;
  }
  state.update = result;

  el['btn-update-install'].style.display = 'none';
  el['btn-update-download'].style.display = 'none';
  el['update-actions'].style.display = '';

  if (!result || !result.ok) {
    el['update-dot'].className = 'update-dot error';
    el['update-text'].textContent =
      result?.error || 'Could not check for updates';
    el['btn-update-check'].textContent = 'Try Again';
    el['btn-update-badge'].style.display = 'none';
    return;
  }

  const { current, latest, up_to_date, download_url, release_url } = result;
  el['btn-update-check'].textContent = 'Check Again';
  // Portable exe users get pointed at the installer (Python picked the URL)
  const showHint = result.install_mode === 'portable' && !!result.installer_url;
  el['install-hint'].style.display = showHint ? '' : 'none';
  el['btn-get-installer'].dataset.url = showHint ? result.installer_url : '';

  if (up_to_date) {
    el['update-dot'].className = 'update-dot uptodate';
    el['update-text'].innerHTML =
      `You're up to date — <strong>v${escapeHtml(current)}</strong>`;
    el['btn-update-badge'].style.display = 'none';
    el['pn-update-dot'].style.display = 'none';
    if (!silent) showToast('Piano Player is up to date', 'success');
    return;
  }

  el['update-dot'].className = 'update-dot available';
  el['update-text'].innerHTML =
    `Version <strong>v${escapeHtml(latest)}</strong> is available! `
    + `<span style="color:var(--text-3)">`
    + `(you're on v${escapeHtml(current)})</span>`;
  el['btn-update-badge'].style.display = '';
  el['btn-update-badge'].title = `Version v${latest} is available`;
  el['pn-update-dot'].style.display = '';
  const manual = release_url || download_url;
  if (result.can_self_update) {
    el['btn-update-install'].style.display = '';
    if (manual) {
      el['btn-update-download'].style.display = '';
      el['btn-update-download'].dataset.url = manual;
      el['btn-update-download'].lastChild.textContent = ' Release Notes';
    }
  } else {
    // Running from source / macOS: notify only, link to the download
    el['btn-update-download'].style.display = '';
    el['btn-update-download'].dataset.url = download_url || release_url;
    el['btn-update-download'].lastChild.textContent = ' Download Update';
  }
  if (silent) showToast(`Update v${latest} is available`);
}

async function updateAndRestart() {
  if (state.updateBusy) return;
  if (state.playing || state.countingDown) {
    const ok = await showConfirm('Stop playback and update?',
      'The song will stop, the update installs, and Piano Player restarts '
      + 'by itself.', { confirmText: 'Update & Restart' });
    if (!ok) return;
  }
  state.updateBusy = true;
  el['btn-update-install'].disabled = true;
  el['btn-update-check'].disabled = true;
  el['update-dot'].className = 'update-dot downloading';
  el['update-text'].textContent = 'Starting download…';
  el['update-progress'].style.display = '';
  el['update-progress-fill'].classList.add('indeterminate');
  el['update-progress-text'].textContent = '';
  const r = await callApi('download_update');
  if (!r || r.error) {
    onUpdateProgress({ state: 'error',
                       error: (r && r.error) || 'Could not start the download' });
  }
}

async function onUpdateProgress(d) {
  if (!d) return;
  const fill = el['update-progress-fill'];
  if (d.state === 'downloading') {
    el['update-progress'].style.display = '';
    const mb = (b) => (b / 1048576).toFixed(1);
    if (d.total > 0) {
      const pct = Math.min(100, Math.round(d.received / d.total * 100));
      fill.classList.remove('indeterminate');
      fill.style.width = pct + '%';
      el['update-progress-text'].textContent = pct + '%';
      el['update-text'].textContent =
        `Downloading update… ${mb(d.received)} / ${mb(d.total)} MB`;
    } else {
      fill.classList.add('indeterminate');
      el['update-progress-text'].textContent = '';
      el['update-text'].textContent = `Downloading update… ${mb(d.received)} MB`;
    }
  } else if (d.state === 'ready') {
    fill.classList.remove('indeterminate');
    fill.style.width = '100%';
    el['update-progress-text'].textContent = '100%';
    el['update-text'].textContent = 'Installing — Piano Player will restart…';
    showToast('Update downloaded — restarting', 'success');
    const r = await callApi('install_update');
    if (!r || r.error) {
      onUpdateProgress({ state: 'error',
                         error: (r && r.error) || 'Install failed' });
    }
  } else if (d.state === 'error') {
    state.updateBusy = false;
    fill.classList.remove('indeterminate');
    el['update-progress'].style.display = 'none';
    el['btn-update-install'].disabled = false;
    el['btn-update-check'].disabled = false;
    el['update-dot'].className = 'update-dot error';
    el['update-text'].textContent = 'Update failed: ' + (d.error || 'unknown error');
    const u = state.update;
    const manual = u && (u.release_url || u.download_url);
    if (manual) {
      el['btn-update-download'].style.display = '';
      el['btn-update-download'].dataset.url = manual;
      el['btn-update-download'].lastChild.textContent = ' Download Manually';
    }
    showToast('Update failed — you can download it manually', 'error', 4000);
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ─── Theme ──────────────────────────────────────────────────────────── */
function applyTheme(t) {
  let effective = t;
  if (!t || t === 'system') {
    effective = (window.matchMedia
                  && window.matchMedia('(prefers-color-scheme: light)').matches)
      ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', effective);
}
function watchSystemTheme() {
  if (!window.matchMedia) return;
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const onChange = () => {
    if (state.settings && (state.settings.theme === 'system'
                             || !state.settings.theme)) {
      applyTheme('system');
      vizThemeChanged();
    }
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}
function syncThemeSegmented(mode) {
  el['theme-segmented'].querySelectorAll('.seg').forEach(seg => {
    seg.classList.toggle('active', seg.dataset.themeMode === (mode || 'system'));
  });
}
function applyPreset(name) {
  if (!name) name = 'blue';
  // Custom keeps the user's saved hex; presets clear it so the CSS rule
  // can take over.
  if (name === 'custom') {
    document.documentElement.setAttribute('data-preset', 'custom');
    if (state.settings && state.settings.accent) {
      applyAccent(state.settings.accent);
    }
  } else {
    document.documentElement.setAttribute('data-preset', name);
    // Wipe any inline overrides so the preset's CSS rule wins
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-h');
    document.documentElement.style.removeProperty('--accent-d');
    document.documentElement.style.removeProperty('--accent-sub');
    document.documentElement.style.removeProperty('--note-now');
  }
  // Card visual selection
  el['theme-grid'].querySelectorAll('.theme-card').forEach(c =>
    c.classList.toggle('active', c.dataset.themePreset === name));
  // Toggle the Custom Accent section's visibility
  el['custom-accent-section'].style.display = name === 'custom' ? '' : 'none';
  // Sync the color input to the current accent
  const css = getComputedStyle(document.documentElement);
  const hex = css.getPropertyValue('--accent').trim();
  if (hex) {
    el['accent-picker'].value = hex.startsWith('#') ? hex : '#4a9eff';
    el['accent-hex'].textContent = el['accent-picker'].value.toUpperCase();
  }
  // Persist
  if (state.settings) state.settings.preset = name;
}
function applyAccent(hex) {
  if (!hex) return;
  document.documentElement.style.setProperty('--accent', hex);
  document.documentElement.style.setProperty('--accent-h', shadeHex(hex, +18));
  document.documentElement.style.setProperty('--accent-d', shadeHex(hex, -28));
  document.documentElement.style.setProperty('--accent-sub', hexToRgba(hex, 0.14));
  document.documentElement.style.setProperty('--note-now', hex);
  el['accent-picker'].value = hex;
  el['accent-hex'].textContent = hex.toUpperCase();
}
function shadeHex(hex, pct) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  let r = parseInt(hex.slice(0, 2), 16);
  let g = parseInt(hex.slice(2, 4), 16);
  let b = parseInt(hex.slice(4, 6), 16);
  const amt = Math.round(2.55 * pct);
  r = Math.max(0, Math.min(255, r + amt));
  g = Math.max(0, Math.min(255, g + amt));
  b = Math.max(0, Math.min(255, b + amt));
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
function hexToRgba(hex, alpha) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ─── Drag & resize ──────────────────────────────────────────────────── */
let gesture = null;

function startDrag(e) {
  if (!window.pywebview || !window.pywebview.api) return;
  window.pywebview.api.get_window_rect().then(rect => {
    if (!rect) return;
    gesture = { kind: 'drag',
      startScreenX: e.screenX, startScreenY: e.screenY,
      origX: rect.x, origY: rect.y,
      origW: rect.w, origH: rect.h, pending: false };
    document.body.classList.add('dragging');
    document.addEventListener('mousemove', onGestureMove);
    document.addEventListener('mouseup', endGesture);
  });
}
function startResize(e, edge) {
  if (!window.pywebview || !window.pywebview.api) return;
  window.pywebview.api.get_window_rect().then(rect => {
    if (!rect) return;
    gesture = { kind: 'resize', edge,
      startScreenX: e.screenX, startScreenY: e.screenY,
      origX: rect.x, origY: rect.y,
      origW: rect.w, origH: rect.h, pending: false };
    document.body.classList.add('resizing');
    document.body.dataset.resizeEdge = edge;
    document.addEventListener('mousemove', onGestureMove);
    document.addEventListener('mouseup', endGesture);
  });
}
function onGestureMove(e) {
  if (!gesture) return;
  const dx = e.screenX - gesture.startScreenX;
  const dy = e.screenY - gesture.startScreenY;
  if (gesture.kind === 'drag') {
    if (gesture.pending) return;
    gesture.pending = true;
    requestAnimationFrame(() => {
      gesture.pending = false;
      if (!gesture) return;
      window.pywebview.api.move_window(
        gesture.origX + dx, gesture.origY + dy);
    });
  } else if (gesture.kind === 'resize') {
    let newX = gesture.origX, newY = gesture.origY;
    let newW = gesture.origW, newH = gesture.origH;
    const edge = gesture.edge;
    const MIN_W = state.compact ? 260 : 820, MIN_H = state.compact ? 360 : 540;
    if (edge.includes('e')) newW = Math.max(MIN_W, gesture.origW + dx);
    if (edge.includes('w')) {
      newW = Math.max(MIN_W, gesture.origW - dx);
      newX = gesture.origX + (gesture.origW - newW);
    }
    if (edge.includes('s')) newH = Math.max(MIN_H, gesture.origH + dy);
    if (edge.includes('n')) {
      newH = Math.max(MIN_H, gesture.origH - dy);
      newY = gesture.origY + (gesture.origH - newH);
    }
    if (gesture.pending) return;
    gesture.pending = true;
    requestAnimationFrame(() => {
      gesture.pending = false;
      if (!gesture) return;
      if (edge.includes('n') || edge.includes('w')) {
        window.pywebview.api.move_resize(newX, newY, newW, newH);
      } else {
        window.pywebview.api.resize_window(newW, newH);
      }
    });
  }
}
function endGesture() {
  document.removeEventListener('mousemove', onGestureMove);
  document.removeEventListener('mouseup', endGesture);
  document.body.classList.remove('dragging', 'resizing');
  delete document.body.dataset.resizeEdge;
  gesture = null;
}

/* ─── Helpers ────────────────────────────────────────────────────────── */
function callApi(method, ...args) {
  if (!window.pywebview || !window.pywebview.api
      || typeof window.pywebview.api[method] !== 'function') {
    console.warn('[pianoplayer] api not ready, ignoring', method);
    return Promise.resolve(null);
  }
  return window.pywebview.api[method](...args);
}

function setToggle(elem, on) {
  elem.setAttribute('aria-checked', on ? 'true' : 'false');
}
function setSlider(key, val) {
  const row = document.querySelector(`.slider-row[data-key="${key}"]`);
  if (!row) return;
  const input = row.querySelector('input');
  if (key === 'swing') input.value = val;
  else input.value = Math.round(val * 100);
  updateSliderLabel(row, key, +input.value);
}
function updateSliderLabel(row, key, v) {
  const label = row.querySelector('.slider-val');
  if (key === 'sustain' || key === 'gap')
    label.textContent = '×' + (v / 100).toFixed(2);
  else if (key === 'swing') label.textContent = v + '%';
  else if (key === 'human') label.textContent = v === 0 ? 'off' : v + '%';
}
function setProgress(p) {
  el['progress-fill'].style.width = (Math.max(0, Math.min(1, p)) * 100) + '%';
}
function resetProgress() {
  setProgress(0);
  el['elapsed'].textContent = '0:00';
  viz.lastSec = -1;
}
function formatTime(s) {
  if (!s || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s) % 60;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}
async function updateSheetStatus() {
  const sheet = el['ed-sheet'].value;
  const bpm   = +el['ed-bpm'].value || 200;
  const notation = el['ed-notation'].getAttribute('aria-checked') === 'true';
  const r = await callApi('preview_sheet', sheet, notation, bpm);
  if (!r) return;
  el['ed-status'].textContent =
    `${r.notes} notes · ${r.chords} chords · ${r.rests} rests · `
    + `${r.duration_text} @ ${bpm} BPM`;
}
function insertAtCursor(text) {
  const ta = el['ed-sheet'];
  const s = ta.selectionStart, e = ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + text.length;
  ta.focus();
  updateSheetStatus();
}
function adjustCountdown(d) {
  let v = (state.settings.countdown ?? 3) + d;
  v = Math.max(0, Math.min(10, v));
  state.settings.countdown = v;
  el['cd-val'].textContent = v + 's';
  callApi('update_setting', 'countdown', v);
}
function adjustGap(d) {
  let v = (state.settings.autoplay_gap ?? 2) + d;
  v = Math.max(0, Math.min(30, v));
  state.settings.autoplay_gap = v;
  el['gap-val'].textContent = v + 's';
  callApi('update_setting', 'autoplay_gap', v);
}
function flash(elem, text) {
  const original = elem.textContent;
  elem.textContent = text;
  elem.style.color = 'var(--success)';
  setTimeout(() => {
    elem.textContent = original;
    elem.style.color = '';
  }, 1400);
}
