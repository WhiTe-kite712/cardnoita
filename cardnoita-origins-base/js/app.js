/* Cardnoita · 指令魔杖·起源（基础版） — 界面与交互（无依赖，直接打开 index.html 即可游玩） */
(function () {
  'use strict';

  var E = window.Cardnoita.engine;
  var AI = window.Cardnoita.ai;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var GREEK = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ'];
  var STORAGE = { settings: 'cardnoita.settings.v1', record: 'cardnoita.record.v1', decks: 'cardnoita.decks.v1' };
  var BASE_TICK_MS = 880;   // 1× 速度下每个时刻的间隔
  var BASE_STEP_MS = 660;   // 起手 / 收尾停顿

  var App = {
    state: null,
    difficulty: 'normal',
    board: { cells: [] },     // 可编辑的程序序列（含空位 / 分裂 / 支线）
    history: [],              // 编程台的快照历史（撤销 / 重做细节见 doUndo）
    drag: null,               // 当前拖拽的来源
    dragHoverEl: null,
    lastAddedUid: null,
    view: 'program',          // 'program' | 'exec'
    exec: null,
    resultTimer: null,
    resultPending: false,
    vitals: null,
    settings: { sound: true },
    record: { wins: 0, losses: 0, draws: 0 },
    handAnim: false,
    handReasons: {},
    confirmAction: null,
    toastTimer: null,
    modalReturnFocus: null,
    deckStore: null,          // { activeId, decks:[{id,name,cards}] }，最多 5 副
    deckDraft: null,          // 卡组构筑器正在编辑的草稿 { slotId|null, name, cards }
    deckMessage: '',
    collectionTab: 'codex',
    pendingInstant: null      // 记忆 / 回流等待选择的 { uid, card, options, ... }
  };
  window.Cardnoita.app = App;

  /* ----------------------------- 小工具 ----------------------------- */

  function byId(id) { return document.getElementById(id); }
  function setText(id, value) { var el = byId(id); if (el) el.textContent = value; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function cloneV(v) { return { you: { hp: v.you.hp, shield: v.you.shield }, foe: { hp: v.foe.hp, shield: v.foe.shield } }; }
  function newSeed() {
    try {
      var arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0] >>> 0;
    } catch (err) {
      return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    }
  }
  function currentPhase() { return E.phaseForTurn(App.state.turn); }

  function resetBoard() {
    App.board = { cells: [] };
    App.history = [];
    App.lastAddedUid = null;
    App.drag = null;
    App.dragHoverEl = null;
  }

  function boardEntryCount() { return E.boardEntries(App.board).length; }

  function boardInfo() {
    var phase = currentPhase();
    var capacity = E.turnCapacity(App.state, 'you');
    var analysis = E.analyzeProgram(E.flattenBoard(App.board), {
      capacity: capacity, energy: App.state.you.energy, allowPartialBranch: true
    });
    return {
      phase: phase,
      capacity: capacity,
      analysis: analysis,
      entries: E.boardEntries(App.board),
      energyUsed: E.boardEnergyUsed(App.board),
      mainCount: E.boardMainCount(App.board),
      slotCount: E.boardSlotCount(App.board),
      gapCount: App.board.cells.filter(function (c) { return c && c.type === 'gap'; }).length,
      openBranch: E.boardFindOpenBranch(App.board),
      flat: E.flattenBoard(App.board)
    };
  }

  function loadStored() {
    try {
      var s = JSON.parse(localStorage.getItem(STORAGE.settings) || '{}');
      if (s && AI.DIFFICULTIES[s.difficulty]) App.difficulty = s.difficulty;
      if (s && typeof s.sound === 'boolean') App.settings.sound = s.sound;
    } catch (err) { /* 忽略：可能禁用了本地存储 */ }
    try {
      var r = JSON.parse(localStorage.getItem(STORAGE.record) || '{}');
      if (r && typeof r.wins === 'number') App.record.wins = r.wins;
      if (r && typeof r.losses === 'number') App.record.losses = r.losses;
      if (r && typeof r.draws === 'number') App.record.draws = r.draws;
    } catch (err) { /* ignore */ }
    loadDeckStore();
  }
  function saveSettings() {
    try { localStorage.setItem(STORAGE.settings, JSON.stringify({ difficulty: App.difficulty, sound: App.settings.sound })); } catch (err) { /* ignore */ }
  }
  function saveRecord() {
    try { localStorage.setItem(STORAGE.record, JSON.stringify(App.record)); } catch (err) { /* ignore */ }
  }

  /* ------------------------------ 图鉴与卡组 ------------------------------ */

  function defaultDeckStore() {
    return {
      activeId: 'standard',
      decks: [{ id: 'standard', name: '标准卡组 · 起源', cards: E.STANDARD_DECK.slice() }]
    };
  }

  /** 读取并清洗本地卡组：只保留合法的卡组；最多 5 副；不合法时回退到标准卡组。 */
  function normalizeDeckStore(raw) {
    if (!raw || !Array.isArray(raw.decks)) return defaultDeckStore();
    var decks = [];
    var seenIds = {};
    raw.decks.forEach(function (d, i) {
      if (!d || !Array.isArray(d.cards)) return;
      var cards = d.cards.filter(function (c) { return typeof c === 'string' && E.CARDS[c]; });
      if (!E.validateDeck(cards).ok) return;
      var id = (typeof d.id === 'string' && d.id && !seenIds[d.id]) ? d.id : ('deck-' + i + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36));
      if (seenIds[id]) return;
      seenIds[id] = true;
      decks.push({ id: id, name: (typeof d.name === 'string' && d.name.trim()) ? d.name.trim().slice(0, 24) : ('卡组 ' + (decks.length + 1)), cards: cards });
    });
    if (!decks.length) return defaultDeckStore();
    decks = decks.slice(0, E.DECK_SLOT_LIMIT);
    var activeId = raw.activeId && decks.some(function (d) { return d.id === raw.activeId; }) ? raw.activeId : decks[0].id;
    return { activeId: activeId, decks: decks };
  }

  function loadDeckStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE.decks) || 'null');
      App.deckStore = normalizeDeckStore(raw);
    } catch (err) {
      App.deckStore = defaultDeckStore();
    }
  }

  function saveDeckStore() {
    try { localStorage.setItem(STORAGE.decks, JSON.stringify(App.deckStore)); } catch (err) { /* ignore */ }
  }

  function activeDeck() {
    if (!App.deckStore) App.deckStore = defaultDeckStore();
    return App.deckStore.decks.filter(function (d) { return d.id === App.deckStore.activeId; })[0] || App.deckStore.decks[0];
  }

  function activeDeckCards() {
    var d = activeDeck();
    return d && Array.isArray(d.cards) ? d.cards.slice() : E.STANDARD_DECK.slice();
  }

  function updateTitleDeckUI() {
    var d = activeDeck();
    if (!d) return;
    var v = E.validateDeck(d.cards);
    setText('titleDeckName', d.name);
    setText('titleDeckCount', d.cards.length + ' 张');
    setText('titleDeckQuick', '即时 ' + v.quickCount);
    var btn = byId('titleDeckEditBtn');
    if (btn) btn.setAttribute('aria-label', '调整当前卡组：' + d.name);
  }

  function cardCounts(cards) {
    var out = {};
    (cards || []).forEach(function (id) { out[id] = (out[id] || 0) + 1; });
    return out;
  }

  function codexStatsHTML(c) {
    var pairs;
    if (c.quick) pairs = [['耗能', c.cost], ['占槽', '0'], ['时机', '即时'], ['来源', '手牌']];
    else if (c.id === 'split') pairs = [['耗能', c.cost], ['速度', '0'], ['支线', '2 格'], ['占槽', '0']];
    else pairs = [['耗能', c.cost], ['速度', c.speed], ['威力', c.power], ['射程', c.range], ['扩散', c.spread]];
    return pairs.map(function (p) { return '<span><small>' + p[0] + '</small><b>' + p[1] + '</b></span>'; }).join('');
  }

  function renderCodex() {
    var el = byId('codexGrid');
    if (!el) return;
    var counts = App.deckDraft ? cardCounts(App.deckDraft.cards) : {};
    el.innerHTML = E.CARD_ORDER.map(function (id, i) {
      var c = E.CARDS[id];
      var isQuick = c.quick === true;
      return '<article class="codex-card t-' + id + (isQuick ? ' is-quick' : '') + '" data-codex-card="' + id + '">' +
        '<div class="codex-card-head">' +
          '<span class="codex-glyph">' + c.glyph + '</span>' +
          '<div class="codex-card-title"><h3>' + c.name + '</h3><small>' + c.en + '</small></div>' +
          '<span class="codex-root" title="根源卡：法力消耗固定为 1（喘息为 0 消耗特例）">根源</span>' +
          '<span class="codex-kind">' + c.kindLabel + '</span>' +
          '<span class="codex-no">' + (i < 9 ? '0' : '') + (i + 1) + '</span>' +
        '</div>' +
        '<div class="codex-stats">' + codexStatsHTML(c) + '</div>' +
        '<p class="codex-desc">' + esc(c.desc) + '</p>' +
        '<p class="codex-flavor">' + esc(c.flavor) + '</p>' +
        '<div class="codex-card-foot">' +
          '<span class="codex-in-draft">草稿 ×' + (counts[id] || 0) + (isQuick ? ' · 单种上限 ' + E.QUICK_COPY_LIMIT : '') + '</span>' +
          '<button type="button" class="mini-btn codex-add-btn" data-codex-add="' + id + '">加入卡组 +</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderDeckBuilder() {
    var host = byId('deckBuilder');
    if (!host) return;
    var d = App.deckDraft;
    var store = App.deckStore;
    if (!d) { host.innerHTML = ''; return; }
    var v = E.validateDeck(d.cards);
    var counts = cardCounts(d.cards);
    var savedList = store.decks.map(function (deck) {
      var chosen = d.slotId === deck.id;
      var active = store.activeId === deck.id;
      return '<button type="button" class="deck-list-item' + (chosen ? ' selected' : '') + '" data-deck-select="' + esc(deck.id) + '">' +
        '<span class="deck-list-name">' + esc(deck.name) + '</span>' +
        '<span class="deck-list-meta">' + deck.cards.length + ' 张' + (active ? ' · 出战中' : '') + '</span>' +
      '</button>';
    }).join('');
    var rows = E.CARD_ORDER.map(function (id) {
      var c = E.CARDS[id];
      var n = counts[id] || 0;
      var max = c.quick ? E.QUICK_COPY_LIMIT : E.DECK_LIMIT;
      var countLabel = n + (c.quick ? ' / ' + max : '');
      return '<div class="deck-row t-' + id + (c.quick ? ' is-quick' : '') + '" data-deck-row="' + id + '">' +
        '<span class="deck-row-glyph">' + c.glyph + '</span>' +
        '<div class="deck-row-main">' +
        '<div class="deck-row-title"><b>' + c.name + '</b><em>根源 · ' + c.kindLabel + ' · 耗能 ' + c.cost + '</em></div>' +
          '<p>' + esc(c.brief || c.desc) + '</p>' +
        '</div>' +
        '<div class="deck-stepper">' +
          '<button type="button" class="step-btn" data-deck-remove="' + id + '" aria-label="从卡组移除一张 ' + c.name + '"' + (n <= 0 ? ' disabled' : '') + '>−</button>' +
          '<b>' + countLabel + '</b>' +
          '<button type="button" class="step-btn" data-deck-add="' + id + '" aria-label="向卡组加入一张 ' + c.name + '">＋</button>' +
        '</div>' +
      '</div>';
    }).join('');
    var totalClass = v.count > E.DECK_LIMIT ? ' is-bad' : '';
    var quickClass = v.quickCount > E.QUICK_LIMIT ? ' is-bad' : '';
    var slotId = d.slotId || '';
    var deleteBtn = d.slotId ? '<button type="button" class="btn ghost small deck-delete-btn" data-deck-action="delete">删除此卡组</button>' : '';
    host.innerHTML =
      '<div class="deck-layout">' +
        '<aside class="deck-sidebar">' +
          '<div class="deck-side-head"><span>我的卡组</span><b>' + store.decks.length + ' / ' + E.DECK_SLOT_LIMIT + '</b></div>' +
          '<div class="deck-list">' + savedList + '</div>' +
          '<button type="button" class="deck-new-btn" data-deck-action="new">＋ 新建空卡组</button>' +
          '<p class="deck-side-note">点击已保存的卡组即可编辑并设为出战。最多保存 <b>' + E.DECK_SLOT_LIMIT + '</b> 副；未保存的改动不会自动写入。</p>' +
        '</aside>' +
        '<div class="deck-main">' +
          '<div class="deck-title-row">' +
            '<input id="deckNameInput" class="deck-name-input" type="text" maxlength="24" value="' + esc(d.name) + '" aria-label="卡组名称" placeholder="卡组名称">' +
            '<span class="deck-save-state">' + (d.slotId ? '编辑已保存卡组' : '新卡组草稿 · 未保存') + '</span>' +
          '</div>' +
          '<div class="deck-metrics">' +
            '<span class="deck-metric' + totalClass + '"><small>牌库张数</small><b>' + v.count + ' / ' + E.DECK_LIMIT + '</b></span>' +
            '<span class="deck-metric' + quickClass + '"><small>即时法术合计</small><b>' + v.quickCount + ' / ' + E.QUICK_LIMIT + '</b></span>' +
            '<span class="deck-metric"><small>卡组栏</small><b>' + store.decks.length + ' / ' + E.DECK_SLOT_LIMIT + '</b></span>' +
            '<span class="deck-metric ' + (v.ok ? 'is-ok' : 'is-bad') + '"><small>校验</small><b>' + (v.ok ? '可以出战' : '尚不可用') + '</b></span>' +
          '</div>' +
          '<p class="deck-limit-note">牌库 1–25 张 · 即时法术合计 ≤10 张 · 单种即时法术 ≤2 张（当前 5 种即时法术，合计自然最多 10 张，正好等于上限）。所有 10 张卡牌均为根源卡：法力消耗固定为 1（喘息卡面明示 0 消耗）。</p>' +
          '<div class="deck-card-grid">' + rows + '</div>' +
          '<div class="deck-message" role="status">' + esc(App.deckMessage || '') + '</div>' +
          '<div class="deck-actions">' +
            '<button type="button" class="btn ghost small" data-deck-action="standard">载入标准模板（25 张）</button>' + deleteBtn +
            '<span class="deck-actions-spacer"></span>' +
            '<button type="button" class="btn primary" data-deck-action="save">保存并选用</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderCollection() {
    var tab = App.collectionTab === 'decks' ? 'decks' : 'codex';
    $$('#collectionModal .collection-tab').forEach(function (b) {
      var on = b.dataset.collectionTab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    byId('codexPanel').classList.toggle('hidden', tab !== 'codex');
    byId('deckPanel').classList.toggle('hidden', tab !== 'decks');
    if (tab === 'codex') renderCodex(); else renderDeckBuilder();
  }

  function openCollection(tab) {
    if (!App.state || document.body.dataset.screen === 'title') {
      var d = activeDeck();
      App.deckDraft = { slotId: d.id, name: d.name, cards: d.cards.slice() };
      App.deckMessage = '';
      App.collectionTab = tab === 'decks' ? 'decks' : 'codex';
      App.modalReturnFocus = document.activeElement;
      pauseTimers();
      byId('collectionModal').classList.remove('hidden');
      renderCollection();
      var cb = byId('collectionCloseBtn');
      if (cb) cb.focus();
    }
  }

  function closeCollection() {
    var m = byId('collectionModal');
    if (!m || m.classList.contains('hidden')) return;
    m.classList.add('hidden');
    App.deckDraft = null;
    App.deckMessage = '';
    resumeTimers();
    if (App.modalReturnFocus && typeof App.modalReturnFocus.focus === 'function') {
      try { App.modalReturnFocus.focus(); } catch (err) { /* ignore */ }
    }
  }

  function setCollectionTab(tab) {
    App.collectionTab = tab === 'decks' ? 'decks' : 'codex';
    renderCollection();
  }

  function draftAddCard(id) {
    if (!App.deckDraft || !E.CARDS[id]) return;
    var draft = App.deckDraft;
    var c = E.CARDS[id];
    var v = E.validateDeck(draft.cards);
    var counts = cardCounts(draft.cards);
    if (v.count >= E.DECK_LIMIT) {
      App.deckMessage = '牌库已达上限 ' + E.DECK_LIMIT + ' 张，不能再加入「' + c.name + '」。';
    } else if (c.quick && (counts[id] || 0) >= E.QUICK_COPY_LIMIT) {
      App.deckMessage = '单种即时法术最多 ' + E.QUICK_COPY_LIMIT + ' 张：「' + c.name + '」已经带满。';
    } else if (c.quick && v.quickCount >= E.QUICK_LIMIT) {
      App.deckMessage = '即时法术合计上限 ' + E.QUICK_LIMIT + ' 张，不能再加入「' + c.name + '」。';
    } else {
      draft.cards.push(id);
      App.deckMessage = '已向草稿加入 1 张「' + c.name + '」。记得「保存并选用」。';
    }
    if (App.collectionTab === 'codex') renderCodex(); else renderDeckBuilder();
  }

  function draftRemoveCard(id) {
    if (!App.deckDraft) return;
    var cards = App.deckDraft.cards;
    for (var i = cards.length - 1; i >= 0; i--) {
      if (cards[i] === id) {
        cards.splice(i, 1);
        App.deckMessage = '已从草稿移除 1 张「' + E.CARDS[id].name + '」。';
        break;
      }
    }
    renderDeckBuilder();
  }

  function draftSelectDeck(id) {
    var deck = App.deckStore.decks.filter(function (x) { return x.id === id; })[0];
    if (!deck) return;
    App.deckDraft = { slotId: deck.id, name: deck.name, cards: deck.cards.slice() };
    App.deckStore.activeId = deck.id; // 选中的已保存卡组即设为出战；编辑要保存后生效
    saveDeckStore();
    updateTitleDeckUI();
    App.deckMessage = '正在编辑「' + deck.name + '」，它已是当前出战卡组。';
    renderDeckBuilder();
  }

  function draftNewDeck() {
    if (App.deckStore.decks.length >= E.DECK_SLOT_LIMIT) {
      App.deckMessage = '卡组栏已达上限 ' + E.DECK_SLOT_LIMIT + ' 副；请先删除一副不用的卡组。';
      renderDeckBuilder();
      return;
    }
    var used = {};
    App.deckStore.decks.forEach(function (x) { used[x.name] = true; });
    var n = 1;
    while (used['新卡组 ' + n]) n++;
    App.deckDraft = { slotId: null, name: '新卡组 ' + n, cards: [] };
    App.deckMessage = '已新建空卡组草稿：从下方卡牌选牌（或到图鉴点「加入卡组」），然后保存并选用。';
    renderDeckBuilder();
  }

  function draftLoadStandard() {
    if (!App.deckDraft) return;
    var keepSlot = App.deckDraft.slotId;
    var keepName = App.deckDraft.name;
    App.deckDraft.cards = E.STANDARD_DECK.slice();
    if (!keepSlot) App.deckDraft.name = '标准卡组';
    else App.deckDraft.name = keepName;
    App.deckMessage = '已载入 25 张标准模板；点击「保存并选用」后才会写入卡组。';
    renderDeckBuilder();
  }

  function draftSaveDeck() {
    var d = App.deckDraft;
    if (!d) return;
    var v = E.validateDeck(d.cards);
    var name = (d.name || '').trim();
    if (!name) { App.deckMessage = '请先填写卡组名称。'; renderDeckBuilder(); return; }
    if (!v.ok) { App.deckMessage = '还不能保存：' + v.errors[0].message + '。'; renderDeckBuilder(); return; }
    var store = App.deckStore;
    var saved;
    if (d.slotId) {
      saved = store.decks.filter(function (x) { return x.id === d.slotId; })[0];
      if (!saved) {
        d.slotId = null;
        App.deckMessage = '原卡组已经不存在，请再次点击保存。';
        renderDeckBuilder();
        return;
      }
      saved.name = name.slice(0, 24);
      saved.cards = d.cards.slice();
    } else {
      if (store.decks.length >= E.DECK_SLOT_LIMIT) {
        App.deckMessage = '卡组栏已达上限 ' + E.DECK_SLOT_LIMIT + ' 副；无法再保存新卡组，请先删除一副不用的卡组。';
        renderDeckBuilder();
        return;
      }
      var id = 'deck-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
      saved = { id: id, name: name.slice(0, 24), cards: d.cards.slice() };
      store.decks.push(saved);
      d.slotId = id;
      d.name = saved.name;
    }
    store.activeId = saved.id;
    saveDeckStore();
    updateTitleDeckUI();
    App.deckMessage = '已保存「' + saved.name + '」并设为当前出战卡组（' + saved.cards.length + ' 张）。';
    renderDeckBuilder();
  }

  function draftDeleteDeck() {
    var d = App.deckDraft;
    if (!d || !d.slotId) { App.deckMessage = '当前是未保存的新草稿，没有可删除的已保存卡组。'; renderDeckBuilder(); return; }
    var store = App.deckStore;
    if (store.decks.length <= 1) {
      App.deckMessage = '至少保留 1 副卡组；如果要换回标准配置，可以「载入标准模板」后保存覆盖。';
      renderDeckBuilder();
      return;
    }
    store.decks = store.decks.filter(function (x) { return x.id !== d.slotId; });
    if (store.activeId === d.slotId) store.activeId = store.decks[0].id;
    saveDeckStore();
    updateTitleDeckUI();
    var next = activeDeck();
    App.deckDraft = { slotId: next.id, name: next.name, cards: next.cards.slice() };
    App.deckMessage = '已删除该卡组；当前出战的卡组为「' + next.name + '」。';
    renderDeckBuilder();
  }

  /* ------------------------------ 音效 ------------------------------ */

  var Sound = (function () {
    var ctx = null;
    var master = null;

    function ensure() {
      if (!App.settings.sound) return null;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        try {
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.16;
          master.connect(ctx.destination);
        } catch (err) { ctx = null; return null; }
      }
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (err) { /* ignore */ } }
      return ctx;
    }

    function beep(freq, at, dur, type, vol, slideTo) {
      var c = ensure();
      if (!c) return;
      try {
        var t0 = c.currentTime + at;
        var osc = c.createOscillator();
        var gain = c.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol || 0.1, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.05);
      } catch (err) { /* ignore */ }
    }

    function play(kind) {
      if (!App.settings.sound) return;
      var c = ensure();
      if (!c) return;
      switch (kind) {
        case 'pick': beep(660, 0, 0.09, 'sine', 0.09, 920); break;
        case 'undo': beep(420, 0, 0.07, 'triangle', 0.08, 300); break;
        case 'deny': beep(160, 0, 0.15, 'sawtooth', 0.055, 110); break;
        case 'start': [392, 523, 659].forEach(function (f, i) { beep(f, i * 0.07, 0.24, 'sine', 0.1); }); break;
        case 'lock': beep(140, 0, 0.16, 'triangle', 0.14, 90); beep(880, 0.05, 0.08, 'sine', 0.05); break;
        case 'shield': beep(520, 0, 0.2, 'sine', 0.09, 790); break;
        case 'heal': beep(660, 0, 0.22, 'sine', 0.085, 990); break;
        case 'quick': beep(740, 0, 0.12, 'triangle', 0.07, 1180); beep(1180, 0.07, 0.14, 'sine', 0.05, 1480); break;
        case 'hit': beep(190, 0, 0.13, 'sawtooth', 0.11, 70); break;
        case 'pierce': beep(1100, 0, 0.09, 'square', 0.045, 260); beep(180, 0.02, 0.16, 'sawtooth', 0.11, 70); break;
        case 'hurt': beep(160, 0, 0.13, 'triangle', 0.11, 85); break;
        case 'erosion': beep(100, 0, 0.34, 'sawtooth', 0.08, 55); beep(50, 0.05, 0.36, 'sine', 0.1); break;
        case 'turn': beep(523, 0, 0.12, 'sine', 0.065); beep(784, 0.1, 0.18, 'sine', 0.065); break;
        case 'win': [523, 659, 784, 1047].forEach(function (f, i) { beep(f, i * 0.11, 0.32, 'sine', 0.105); }); break;
        case 'lose': [330, 262, 196].forEach(function (f, i) { beep(f, i * 0.14, 0.36, 'sine', 0.095); }); break;
        case 'draw': beep(440, 0, 0.25, 'sine', 0.085); beep(440, 0.17, 0.3, 'sine', 0.075); break;
      }
    }
    return { play: play };
  })();

  /* ------------------------------ 提示 / 弹窗 ------------------------------ */

  /** 打开任何遮罩层时暂停读取动画与结算弹窗的倒计时；关闭后从暂停处继续。 */
  function pauseTimers() {
    var ex = App.exec;
    if (ex && ex.timer && !ex.done) {
      clearTimeout(ex.timer);
      ex.timer = null;
      ex.paused = true;
    }
    if (App.resultTimer) {
      clearTimeout(App.resultTimer);
      App.resultTimer = null;
      App.resultPending = true;
    }
  }

  function resumeTimers() {
    var ex = App.exec;
    if (ex && ex.paused && !ex.done) {
      ex.paused = false;
      ex.timer = setTimeout(stepExec, 320);
    }
    if (App.resultPending) {
      App.resultPending = false;
      if (App.state && App.state.status === 'over') {
        App.resultTimer = setTimeout(function () { App.resultTimer = null; openResult(); }, 180);
      }
    }
  }

  function showToast(msg, isWarn) {
    var el = byId('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-warn', !!isWarn);
    el.classList.add('show');
    clearTimeout(App.toastTimer);
    App.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function closeRulebook() {
    var m = byId('rulebookModal');
    if (!m || m.classList.contains('hidden')) return;
    m.classList.add('hidden');
    resumeTimers();
    if (App.modalReturnFocus && typeof App.modalReturnFocus.focus === 'function') {
      try { App.modalReturnFocus.focus(); } catch (err) { /* ignore */ }
    }
  }

  function openRulebook() {
    var m = byId('rulebookModal');
    if (!m) return;
    App.modalReturnFocus = document.activeElement;
    pauseTimers();
    m.classList.remove('hidden');
    var body = byId('rulebookBody');
    if (body) body.scrollTop = 0;
    setRuleNavActive('rule-overview');
    var closeBtn = byId('rulebookCloseBtn');
    if (closeBtn) closeBtn.focus();
  }

  function setRuleNavActive(id) {
    $$('.rule-nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.rule === id); });
  }

  function openConfirm(title, text, okLabel, action) {
    byId('confirmTitle').textContent = title;
    byId('confirmText').textContent = text;
    byId('confirmOkBtn').textContent = okLabel || '确认';
    App.confirmAction = action;
    byId('confirmModal').classList.remove('hidden');
    pauseTimers();
    var cancel = byId('confirmCancelBtn');
    if (cancel) cancel.focus();
  }
  function closeConfirm() {
    byId('confirmModal').classList.add('hidden');
    App.confirmAction = null;
    resumeTimers();
  }

  /* ------------------------------ 标题页 ------------------------------ */

  function updateSoundUI() {
    $$('.js-sound').forEach(function (b) {
      b.setAttribute('aria-pressed', App.settings.sound ? 'true' : 'false');
      b.classList.toggle('is-off', !App.settings.sound);
      b.title = App.settings.sound ? '音效：开' : '音效：关';
    });
  }

  function updateDifficultyUI() {
    $$('#difficultySeg button').forEach(function (b) {
      b.setAttribute('aria-checked', b.dataset.diff === App.difficulty ? 'true' : 'false');
    });
    var blurb = byId('diffBlurb');
    if (blurb && AI.DIFFICULTIES[App.difficulty]) blurb.textContent = AI.DIFFICULTIES[App.difficulty].tagline;
  }

  function updateRecordUI() {
    var r = App.record;
    var total = r.wins + r.losses + r.draws;
    var el = byId('titleRecord');
    if (el) el.textContent = total ? ('战绩 ' + r.wins + ' 胜 · ' + r.losses + ' 负 · ' + r.draws + ' 平') : '尚无战绩';
  }

  function showTitle() {
    if (App.exec && App.exec.timer) clearTimeout(App.exec.timer);
    if (App.resultTimer) { clearTimeout(App.resultTimer); App.resultTimer = null; }
    App.resultPending = false;
    App.state = null;
    resetBoard();
    App.exec = null;
    App.view = 'program';
    App.handReasons = {};
    App.pendingInstant = null;
    App.deckDraft = null;
    ['rulebookModal', 'confirmModal', 'resultModal', 'collectionModal', 'instantChoiceModal'].forEach(function (id) { var m = byId(id); if (m) m.classList.add('hidden'); });
    byId('duelScreen').classList.add('hidden');
    byId('titleScreen').classList.remove('hidden');
    document.body.dataset.screen = 'title';
    updateDifficultyUI();
    updateRecordUI();
    updateTitleDeckUI();
    updateSoundUI();
  }

  /* ------------------------------ 开局 / 新回合 ------------------------------ */

  function syncVitals() {
    App.vitals = { you: { hp: App.state.you.hp, shield: App.state.you.shield }, foe: { hp: App.state.foe.hp, shield: App.state.foe.shield } };
  }

  function startDuel() {
    if (App.exec && App.exec.timer) clearTimeout(App.exec.timer);
    if (App.resultTimer) { clearTimeout(App.resultTimer); App.resultTimer = null; }
    App.resultPending = false;
    ['rulebookModal', 'confirmModal', 'resultModal', 'collectionModal', 'instantChoiceModal'].forEach(function (id) { var m = byId(id); if (m) m.classList.add('hidden'); });
    App.pendingInstant = null;
    var deckCards = activeDeckCards();
    if (!E.validateDeck(deckCards).ok) {
      deckCards = E.STANDARD_DECK.slice();
      showToast('当前卡组不合法，已改用标准卡组。', true);
    }
    App.state = E.createDuel({ seed: newSeed(), deck: deckCards });
    resetBoard();
    App.view = 'program';
    App.exec = null;
    App.handReasons = {};
    App.handAnim = true;
    syncVitals();
    byId('titleScreen').classList.add('hidden');
    byId('duelScreen').classList.remove('hidden');
    document.body.dataset.screen = 'duel';
    renderAll();
    Sound.play('start');
    if (App.state.status === 'over') openResult();
  }

  function continueTurn() {
    if (!App.state || App.state.status !== 'resolved') return;
    if (App.exec && !App.exec.done) return;
    if (App.resultTimer) { clearTimeout(App.resultTimer); App.resultTimer = null; }
    App.resultPending = false;
    try { E.advanceTurn(App.state); } catch (err) { showToast(err.message, true); return; }
    var burnedHeals = (App.state.turnInfo && App.state.turnInfo.healBurned && App.state.turnInfo.healBurned.you) || [];
    resetBoard();
    App.exec = null;
    App.view = 'program';
    App.handAnim = true;
    syncVitals();
    renderAll();
    Sound.play('turn');
    if (burnedHeals.length) showToast('治疗 ×' + burnedHeals.length + ' 连续 3 回合未打出，已烧毁并移出本局。', true);
    else if (App.state.turnInfo && App.state.turnInfo.handLimitBonus.you > 0) {
      showToast('冥想生效：手牌上限 +' + App.state.turnInfo.handLimitBonus.you + '（至 ' + App.state.turnInfo.handLimit.you + '），已按该上限补抽。', false);
    }
    if (App.state.status === 'over') openResult();
  }

  /* ------------------------------ 查询辅助 ------------------------------ */

  function visibleHand() {
    if (!App.state) return [];
    var used = {};
    E.boardEntries(App.board).forEach(function (t) { used[t.uid] = true; });
    return App.state.you.hand.filter(function (h) { return !used[h.uid]; });
  }

  /** 复制一张牌为“未指定位置”的令牌，并保留治疗牌当前的成长值。 */
  function handToken(entry) {
    var t = { uid: entry.uid, card: entry.card };
    if (entry.card === 'heal') t.healAmount = E.healAmountOf(entry);
    return t;
  }
  function handCell(entry) {
    var t = handToken(entry);
    t.type = 'card';
    return t;
  }

  /** 点击手牌能否快速装填；返回不可用原因（空串 = 可用）。 */
  function handPlacementError(entry, info) {
    info = info || boardInfo();
    var def = E.CARDS[entry.card];
    if (!def) return '未知的指令牌';
    if (def.quick) {
      // 即时法术只能使用扣除魔杖已装填能耗后的剩余能量。
      var remainingEnergy = App.state.you.energy - (info ? info.energyUsed : E.boardEnergyUsed(App.board));
      return remainingEnergy < def.cost ? '能量不足' : '';
    }
    // v1.1.4：点击普通牌会先填开放支线；支线牌能耗 −1（最低 0）。分裂本身仍是原价。
    var addCost = entry.card === 'split' ? def.cost : E.cardEnergyCost(entry.card, !!info.openBranch);
    if (info.energyUsed + addCost > App.state.you.energy) return '能量不足';
    if (entry.card !== 'split') {
      // 槽位被主指令 + 等待占满时：若还有等待可替换，仍允许拖动过去（但点击会提示）。
    if (!info.openBranch && info.slotCount >= info.capacity && info.gapCount === 0) return '主指令槽已满';
    }
    return '';
  }

  function explainErrors(errors) {
    if (!errors || !errors.length) return '无法写入';
    if (errors.some(function (e) { return e.code === 'ENERGY'; })) return '能量不足';
    if (errors.some(function (e) { return e.code === 'CAPACITY'; })) return '主指令槽已满';
    if (errors.some(function (e) { return e.code === 'NESTED_SPLIT'; })) return '支线里不能再写分裂';
    return errors[0].message || '无法写入';
  }

  /* ------------------------------ 渲染：顶栏 / 区域 ------------------------------ */

  function renderTopbar() {
    var state = App.state;
    var idx = state.phase === 'develop' ? 0 : (state.phase === 'mature' ? 1 : 2);
    $$('.phase-node').forEach(function (el, i) {
      el.classList.toggle('active', i === idx);
      el.classList.toggle('passed', i < idx);
    });
  }

  function renderStageHead() {
    var state = App.state;
    var ph = currentPhase();
    setText('turnNumber', (state.turn < 10 ? '0' : '') + state.turn);
    var chip = byId('phaseChip');
    chip.textContent = ph.name;
    chip.className = 'phase-chip ' + ph.id;
    var drawnNow = (state.turnInfo && state.turnInfo.drawCount && state.turnInfo.drawCount.you) || ph.draw;
    var capNow = E.turnCapacity(state, 'you');
    var handCapNow = (state.turnInfo && state.turnInfo.handLimit && state.turnInfo.handLimit.you) || E.baseHandLimitForTurn(state.turn);
    var hasHandBonus = !!(state.turnInfo && state.turnInfo.handLimitBonus && state.turnInfo.handLimitBonus.you > 0);
    var stats = '<span class="stat-pill">抽牌<b>' + drawnNow + '</b></span>' +
      '<span class="stat-pill">能量<b>' + ph.energy + '</b></span>' +
      '<span class="stat-pill">编程上限<b>' + capNow + '</b></span>' +
      '<span class="stat-pill' + (hasHandBonus ? ' quick-pill' : '') + '" title="v1.1.2：基础手牌上限 = 魔杖基础长度 + 2（4 / 6 / 8），不吃冥想惩罚；冥想的下回合加成另叠加">手牌上限<b>' + handCapNow + '</b></span>';
    if (state.you.nextTurnHandBonus > 0) {
      var nextCap = E.baseHandLimitForTurn(state.turn + 1) + state.you.nextTurnHandBonus;
      stats += '<span class="stat-pill quick-pill" title="冥想：下回合手牌上限提高，并于下回合抽牌至该上限">下回合手牌<b>' + nextCap + '</b></span>';
    }
    if (state.you.wandPenalty > 0) {
      stats += '<span class="stat-pill penalty-pill" title="冥想：本回合法杖长度缩减">冥想惩罚<b>−' + state.you.wandPenalty + '</b></span>';
    }
    if (state.you.respitePenalty > 0) {
      stats += '<span class="stat-pill penalty-pill" title="喘息：本回合最后一个时点无法编译">喘息惩罚<b>−' + state.you.respitePenalty + '</b></span>';
    }
    if (ph.id === 'deathmatch') {
      stats += '<span class="stat-pill" style="color:#ffb1a9;border-color:rgba(255,122,122,.25)">死斗侵蚀<b>' + (state.turn - 10) + '</b></span>';
    }
    byId('phaseStats').innerHTML = stats;
    updateStageHint();
  }

  function updateStageHint() {
    var state = App.state;
    var el = byId('stageHint');
    if (!el) return;
    if (!state) { el.textContent = ''; return; }
    if (App.view === 'exec' && App.exec) {
      if (App.exec.done) el.textContent = App.exec.result.winner ? '对局结束' : '本回合结算完毕';
      else if (App.exec.idx >= 0 && App.exec.frames[App.exec.idx]) {
        var fr = App.exec.frames[App.exec.idx];
        el.textContent = fr.type === 'erosion' ? '死斗侵蚀结算中' : ('同时读取 · t' + fr.tick);
      } else el.textContent = '双方同时读取指令…';
      return;
    }
    if (state.status === 'over') { el.textContent = '对局结束'; return; }
    if (boardEntryCount()) el.textContent = '继续编写，或确认读取';
    else el.textContent = '同时编程 · 对手看不到你的内容';
  }

  function renderZone(side) {
    var state = App.state;
    var s = state[side];
    var v = App.vitals[side];
    var p = side;

    setText(p + 'Hp', String(v.hp));
    setText(p + 'MaxHp', String(state.maxHp));
    var fill = byId(p + 'HpFill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, (v.hp / state.maxHp) * 100)) + '%';
    var zone = byId(p + 'Zone');
    if (zone) zone.classList.toggle('is-low', v.hp > 0 && v.hp <= state.maxHp * 0.25);

    setText(p + 'Shield', String(v.shield));
    var badge = byId(p + 'ShieldBadge');
    if (badge) badge.classList.toggle('active', v.shield > 0);

    var handCount = s.hand.length;
    if (side === 'you' && state.status === 'programming' && App.view === 'program') handCount -= boardEntryCount();
    setText(p + 'HandCount', String(handCount));
    setText(p + 'DeckCount', String(s.deck.length));
    setText(p + 'DiscardCount', String(s.discard.length));
    setText(p + 'BurnedCount', String((s.burned || []).length));

    var energyShown = s.energy;
    if (side === 'you' && state.status === 'programming' && App.view === 'program') energyShown = s.energy - E.boardEnergyUsed(App.board);
    setText(p + 'Energy', String(Math.max(0, energyShown)));
    setText(p + 'EnergyCap', String(s.energyCap));
    var eb = byId(p + 'EnergyBadge');
    if (eb) eb.classList.toggle('is-low', energyShown <= 1);

    if (side === 'foe') {
      if (AI.DIFFICULTIES[App.difficulty]) setText('foeDiffTag', AI.DIFFICULTIES[App.difficulty].name);
    }

    var statusEl = byId(p + 'Status');
    if (statusEl) {
      var text = '';
      var thinking = false;
      if (App.view === 'exec' && App.exec && !App.exec.done) {
        text = '读取指令中';
      } else if (state.status === 'over') {
        if (state.winner === 'draw') text = '平局';
        else if (side === 'you') text = state.winner === 'you' ? '胜利' : '魔杖熄灭';
        else text = state.winner === 'foe' ? '胜利' : '魔杖折断';
      } else if (App.view === 'exec' && App.exec) {
        text = App.exec.done ? '读取完毕' : '读取指令中';
      } else if (state.status === 'resolved') {
        text = '等待下一回合';
      } else {
        if (side === 'foe') { text = '正在编译'; thinking = true; }
        else text = '编写指令中';
      }
      statusEl.textContent = text;
      statusEl.classList.toggle('thinking', thinking);
    }
  }

  /* ------------------------------ 渲染：手牌 ------------------------------ */

  function cardHTML(entry, index, total, enabled, reason, deal) {
    var c = E.CARDS[entry.card];
    var isHeal = entry.card === 'heal';
    var isQuick = c.quick === true;
    var isMeditate = entry.card === 'meditate';
    var medBonus = isMeditate && App.state ? E.meditateHandBonusFor(App.state.turn + 1) : 0;
    var medPenalty = isMeditate && App.state ? E.meditateWandPenaltyFor(App.state.turn) : 0;
    var healAmt = isHeal ? E.healAmountOf(entry) : 0;
    var heldTurns = isHeal ? E.healHeldTurnsOf(entry) : 0;
    var displayName = isHeal ? c.name + ' +' + healAmt : c.name;
    var displayDesc = isHeal
      ? '恢复 ' + healAmt + ' 点生命。持有 ' + heldTurns + '/3；3 回合未打出会烧毁。'
      : (isMeditate
        ? '下回合手牌上限 +' + medBonus + '，并抽牌至该上限；本回合法杖长度 −' + medPenalty + '。'
        : (isQuick ? c.brief : c.desc));
    var longDesc = isHeal
      ? '恢复 ' + healAmt + ' 点生命（不超过上限）。已持有 ' + heldTurns + '/3 回合；连续 3 回合未打出会烧毁。'
      : (isMeditate
        ? '下回合手牌上限 +' + medBonus + '（按下一回合阶段：+2/+3/+4），并抽牌至该手牌上限；本回合法杖长度 −' + medPenalty + '（按当前阶段：−1/−2/−3），法杖后方对应槽位无法使用。'
        : c.desc);
    var displayKind = isHeal ? c.kindLabel + ' · ' + heldTurns + '/3' : c.kindLabel;
    var mid = (total - 1) / 2;
    var tilt = ((index - mid) * 1.15).toFixed(2);
    var lift = Math.min(8, Math.abs(index - mid) * 1.4).toFixed(2);
    var playHow = isQuick ? '点击直接释放，或拖出手牌区松手释放' : '点击快速装填，或拖动到任意位置';
    var aria = displayName + '，耗能 ' + c.cost + '，' + longDesc + (enabled ? '，' + playHow : '，不可用：' + reason);
    var title = displayName + ' · ' + longDesc + (isHeal ? '\n每个新回合开始时治疗量 +1（抽到回合不变）' : '') + (enabled ? '\n' + playHow : '\n不可用：' + reason);
    var statsHtml;
    if (isQuick) {
      var quickCells;
      if (c.id === 'scripture') quickCells = [['抽牌', '2'], ['占槽', '0'], ['时机', '即时'], ['来源', '手牌']];
      else if (c.id === 'meditate') quickCells = [['手牌上限', '+' + medBonus], ['法杖长度', '−' + medPenalty], ['占槽', '0'], ['时机', '即时']];
      else if (c.id === 'memory') quickCells = [['牌库顶', '3'], ['选', '1'], ['占槽', '0'], ['时机', '即时']];
      else if (c.id === 'respite') quickCells = [['抽牌', '1'], ['能量', '+2'], ['法杖', '−1'], ['时机', '即时']];
      else quickCells = [['回收区', '3'], ['选', '1'], ['占槽', '0'], ['时机', '即时']];
      statsHtml = quickCells.map(function (p) { return '<span><small>' + p[0] + '</small><b>' + p[1] + '</b></span>'; }).join('');
    } else {
      statsHtml = '<span><small>' + (isHeal ? '治疗量' : '威力') + '</small><b>' + (isHeal ? healAmt : c.power) + '</b></span>' +
        '<span><small>速度</small><b>' + c.speed + '</b></span>' +
        '<span><small>射程</small><b>' + c.range + '</b></span>' +
        '<span><small>扩散</small><b>' + c.spread + '</b></span>';
    }
    return '<button type="button" class="card t-' + c.id + (isQuick ? ' quick-card' : '') + (enabled ? '' : ' is-disabled') + (deal ? ' deal' : '') + '"' +
      ' data-uid="' + esc(entry.uid) + '" data-drag-source="hand"' + (isQuick ? ' data-quick="1"' : '') + (isHeal ? ' data-heal-amount="' + healAmt + '" data-heal-held="' + heldTurns + '"' : '') + (enabled ? ' draggable="true"' : '') +
      ' style="--i:' + index + ';--n:' + total + ';--tilt:' + tilt + 'deg;--lift:' + lift + 'px"' +
      ' aria-label="' + esc(aria) + '" title="' + esc(title) + '">' +
      '<span class="card-inner">' +
      '<span class="card-cost"><small>耗能</small>' + c.cost + '</span>' +
      '<span class="card-kind">' + displayKind + '</span>' +
      '<span class="card-art"><span class="card-glyph">' + c.glyph + '</span></span>' +
      '<span class="card-title">' + displayName + '</span>' +
      '<span class="card-en">' + c.en + '</span>' +
      '<span class="card-stats">' + statsHtml + '</span>' +
      '<span class="card-desc">' + esc(displayDesc) + '</span>' +
      '<span class="card-flavor">' + esc(c.flavor) + '</span>' +
      '</span></button>';
  }

  function renderHand() {
    var state = App.state;
    var active = state.status === 'programming' && App.view === 'program';
    var hand = visibleHand();
    var info = active ? boardInfo() : null;
    var reasons = {};
    var html = '';
    var deal = App.handAnim;
    if (!hand.length) {
      html = '<div class="hand-empty">' + (active && boardEntryCount() ? '手牌已全部写入魔杖。' : '手牌区空空如也……') + '</div>';
    } else {
      hand.forEach(function (h, i) {
        var reason = '';
        if (active) reason = handPlacementError(h, info);
        else reason = state.status === 'over' ? '对局已结束' : '当前不能出牌';
        var enabled = active && !reason;
        reasons[h.uid] = reason;
        html += cardHTML(h, i, hand.length, enabled, reason, deal);
      });
    }
    App.handAnim = false;
    var handEl = byId('hand');
    handEl.classList.remove('deal');
    handEl.innerHTML = html;
    App.handReasons = reasons;
    setText('handCount', hand.length + ' / ' + (state.you.handLimit || E.baseHandLimitForTurn(state.turn)));
    var hint = byId('handHint');
    if (hint) {
      if (state.status === 'programming' && App.view === 'program') hint.textContent = '普通牌：点击装填 / 拖到任意位置 · 即时法术：点击或拖出手牌区直接释放（数字键 1–8 亦可）';
      else if (state.status === 'over') hint.textContent = '对局已结束';
      else if (App.view === 'exec') hint.textContent = (App.exec && App.exec.done) ? '本回合已结算，点击「进入下一回合」继续' : '指令读取中，剩余手牌暂时封存';
      else hint.textContent = '本回合已结算，点击「进入下一回合」继续';
    }
  }

  /* ------------------------------ 渲染：编程台 ------------------------------ */

  function forkEntered(cell) {
    if (!App.lastAddedUid) return false;
    if (cell.uid === App.lastAddedUid) return true;
    if (cell.branch[0] && cell.branch[0].uid === App.lastAddedUid) return true;
    if (cell.branch[1] && cell.branch[1].uid === App.lastAddedUid) return true;
    return false;
  }

  function renderProgramArea() {
    var state = App.state;
    var execView = byId('execView');
    var programView = byId('programView');
    execView.classList.add('hidden');
    execView.innerHTML = '';
    programView.classList.remove('hidden');

    var info = boardInfo();
    var cap = info.capacity;
    var a = info.analysis;
    var cells = App.board.cells;
    var tickByUid = {};
    a.events.forEach(function (ev) { if (ev.uid != null) tickByUid[ev.uid] = ev.tick; });

    var forks = [];
    var forkLetter = {};
    cells.forEach(function (c, idx) {
      if (c && c.type === 'split') {
        var letter = forks.length < GREEK.length ? GREEK[forks.length] : ('#' + (forks.length + 1));
        forkLetter[idx] = letter;
        forks.push({ cell: c, index: idx, letter: letter });
      }
    });

    // 主指令序列：实际格子（含空位与瞬发分裂）+ 剩余空槽 + 末尾落点
    var slots = byId('mainSlots');
    slots.className = 'main-slots cap-' + cap;
    var mh = '';
    cells.forEach(function (c, idx) {
      if (c.type === 'gap') {
        mh += '<div class="slot empty gap wait-slot" data-drop data-cell-index="' + idx + '" title="等待：占 1 个槽位、不耗能；主时间前进 1，本时点不结算。点击可移除它并释放槽位"><span class="slot-gap-glyph">' + E.WAIT_INSTRUCTION.glyph + '</span><span class="slot-gap-text">等待</span></div>';
      } else if (c.type === 'card') {
        var cdef = E.CARDS[c.card];
        var tick = tickByUid[c.uid] != null ? tickByUid[c.uid] : '';
        var cname = c.card === 'heal' ? cdef.name + ' +' + E.healAmountOf(c) : cdef.name;
        var ctitle = c.card === 'heal' ? '当前治疗量 +' + E.healAmountOf(c) + ' · 点击卸下 · 拖动移动' : '点击卸下 · 拖动移动';
        mh += '<div class="slot filled t-' + cdef.id + (App.lastAddedUid === c.uid ? ' enter' : '') + '" draggable="true" data-drop data-cell-index="' + idx + '" data-drag-source="main" data-uid="' + esc(c.uid) + '" title="' + ctitle + '">' +
          '<span class="slot-edge"></span><span class="slot-tick">t' + tick + '</span>' +
          '<span class="slot-glyph">' + cdef.glyph + '</span><span class="slot-name">' + cname + '</span>' +
          '<span class="slot-cost">⚡' + cdef.cost + '</span></div>';
      } else if (c.type === 'split') {
        var sdef = E.CARDS.split;
        var stick = tickByUid[c.uid] != null ? tickByUid[c.uid] : '';
        mh += '<div class="slot filled t-split fork-slot' + (App.lastAddedUid === c.uid ? ' enter' : '') + '" draggable="true" data-drop data-cell-index="' + idx + '" data-drag-source="fork" data-uid="' + esc(c.uid) + '" title="瞬发法术 · 点击卸下分裂及整条支线 · 拖动更改位置">' +
          '<span class="slot-edge"></span><span class="slot-tick">t' + stick + '</span>' +
          '<span class="slot-fork-letter">' + forkLetter[idx] + '</span>' +
          '<span class="slot-glyph">' + sdef.glyph + '</span><span class="slot-name">分裂</span>' +
          '<span class="slot-instant">瞬发</span></div>';
      }
    });
    var ghosts = Math.max(0, cap - info.slotCount);
    for (var g = 0; g < ghosts; g++) {
      mh += '<div class="slot empty ghost" data-drop data-append="true" title="未编程槽：点击填入等待（占 1 槽、主时间 +1、本时点不结算）；也可把卡牌拖到这里追加到末尾"><span class="empty-plus">+</span><span>未编程</span></div>';
    }
    mh += '<div class="slot-end" data-drop data-append-end="true" title="把分裂拖到这里：在主指令序列末尾开启支线">⇥</div>';
    slots.innerHTML = mh;
    setText('capMeter', '占槽 ' + info.slotCount + '/' + cap + (info.gapCount ? ' · 等待 ' + info.gapCount : '') + (state.you.wandPenalty ? ' · 冥想 −' + state.you.wandPenalty : '') + (state.you.respitePenalty ? ' · 喘息 −' + state.you.respitePenalty : '') + (a.branches.length ? ' · 支线 ×' + a.branches.length : ''));

    // 支线区
    var bh = '';
    if (!forks.length) {
      bh = '<div class="branch-hint"><b>⑂ 分裂</b>　瞬发法术（速度 0）：开启 2 格并行支线，不占主指令槽。点击手牌可快速追加，拖动可放入任意位置。</div>';
    } else {
      forks.forEach(function (f) {
        var c = f.cell;
        var hasEmpty = c.branch[0] == null || c.branch[1] == null;
        var full = !hasEmpty;
        var stateText = full ? '已填满' : (c.closed ? '已提前结算' : '等待装填');
        bh += '<div class="branch-row' + (c.closed ? ' closed-fork' : '') + ((!c.closed && hasEmpty) ? ' open-fork' : '') + (forkEntered(c) ? ' enter' : '') + '">' +
          '<div class="branch-head"><span class="branch-tag">⑂ 支线 ' + f.letter + '</span><span class="branch-state">' + stateText + '</span>';
        if (!full) {
          bh += '<button type="button" class="branch-btn" data-action="toggle-branch" data-cell-index="' + f.index + '" title="' + (c.closed ? '恢复支线：重新允许装填空位' : '提前结算分支：剩余空位读取时跳过，也不再自动装填') + '">' + (c.closed ? '恢复支线' : '提前结算') + '</button>';
        }
        bh += '</div><div class="branch-cards">';
        for (var j = 0; j < 2; j++) {
          var bc = c.branch[j];
          if (bc) {
            var cd = E.CARDS[bc.card];
            var bt = tickByUid[bc.uid] != null ? tickByUid[bc.uid] : '';
            var bname = bc.card === 'heal' ? cd.name + ' +' + E.healAmountOf(bc) : cd.name;
        bh += '<div class="bslot filled t-' + cd.id + (App.lastAddedUid === bc.uid ? ' enter' : '') + '" draggable="true" data-drop data-bfork-index="' + f.index + '" data-bslot="' + j + '" data-drag-source="branch" data-uid="' + esc(bc.uid) + '" title="点击卸下 · 拖动移动（支线能耗 −1，当前为 ' + E.cardEnergyCost(bc.card, true) + ' 费）">' +
          '<span class="bslot-tick">t' + bt + '</span><span class="bslot-glyph">' + cd.glyph + '</span><span class="bslot-name">' + bname + '</span><span class="bslot-cost">⚡' + E.cardEnergyCost(bc.card, true) + '</span></div>';
          } else if (c.closed) {
            bh += '<div class="bslot empty skipped"><span>已跳过</span></div>';
          } else {
            bh += '<div class="bslot empty" data-drop data-bfork-index="' + f.index + '" data-bslot="' + j + '" title="把卡牌拖到这里，填入这个支线格"><span>空位</span></div>';
          }
        }
        bh += '</div></div>';
      });
    }
    byId('branchArea').innerHTML = bh;

    // 编译预演
    var pb = byId('previewBody');
    var ps = byId('previewSummary');
    if (!info.entries.length) {
      pb.innerHTML = '<div class="preview-empty">尚未装填任何可结算的指令。<br><span>可直接点击「确认编程」空过；等待仍占槽、会消耗 1 个时点但不结算。</span></div>';
      ps.innerHTML = '';
    } else {
      var pv = E.previewSolo(state, info.flat, 'you');
      var fh = '';
      if (!pv.frames.length) {
        fh = '<div class="preview-empty">这条程序暂无生效的指令。</div>';
      }
      pv.frames.forEach(function (fr) {
        var evs = '';
        fr.events.forEach(function (ev) {
          if (ev.side !== 'you') return;
          var def = E.CARDS[ev.card] || (ev.card === 'wait' ? E.WAIT_INSTRUCTION : null);
          var o = ev.outcome;
          if (o.type === 'wait') {
            evs += '<span class="pv-ev wait">' + def.glyph + ' 等待 <em>跳过本时点</em></span>';
          } else if (o.type === 'instant') {
            evs += '<span class="pv-ev instant">' + def.glyph + ' 分裂 <em>瞬发</em></span>';
          } else if (o.type === 'shield') {
            evs += '<span class="pv-ev shield">' + def.glyph + ' 护盾 <b>+' + o.shield + '</b></span>';
          } else if (o.type === 'heal') {
            evs += '<span class="pv-ev heal">' + def.glyph + ' 治疗 <b>+' + o.healed + '</b></span>';
          } else if (o.type === 'attack') {
            var txt = def.glyph + ' ' + def.name + ' <b>→ ' + o.damage + '</b>';
            if (o.armorTriggered) txt += '<span class="ap">穿甲 ×3</span>';
            if (o.armorTriggered && o.shieldBroken) txt += '<span class="ap">破盾溢出 ÷3↑ = ' + o.hpDamage + '</span>';
            evs += '<span class="pv-ev attack">' + txt + '</span>';
          }
        });
        fh += '<div class="pv-tick"><span class="pv-tick-no">t' + fr.tick + '</span><div class="pv-events">' + evs + '</div></div>';
      });
      pb.innerHTML = fh;
      pb.scrollTop = pb.scrollHeight;

      var parts = [];
      if (pv.hpDamage > 0) parts.push('<b>' + pv.hpDamage + '</b> 点生命伤害');
      if (pv.shieldDamage > 0) parts.push('<b>' + pv.shieldDamage + '</b> 点护盾伤害');
      if (pv.shieldGain > 0) parts.push('护盾 <b>+' + pv.shieldGain + '</b>');
      if (pv.heal > 0) parts.push('治疗 <b>+' + pv.heal + '</b>');
      var sum = '';
      if (pv.lethal) sum += '<span class="pv-lethal">⚔ 若对手不行动：可击杀</span>　';
      sum += parts.length ? ('预计：' + parts.join(' · ')) : '预计：暂无效果';
      sum += '<span class="pv-note">预演假设对手本回合不行动；实际以双方同时结算为准。</span>';
      ps.innerHTML = sum;
    }
  }

  /* ------------------------------ 渲染：执行视图 ------------------------------ */

  function instructionChipsHTML(analysis, tick) {
    var evs = analysis.events.filter(function (e) { return e.tick === tick; });
    if (!evs.length) return '<span class="tick-empty-text">— 无指令 —</span>';
    return evs.map(function (ev) {
      var def = E.CARDS[ev.card] || (ev.card === 'wait' ? E.WAIT_INSTRUCTION : null);
      var cls = 'exec-chip ' + def.id + (ev.line === 'branch' ? ' fork' : '') + (ev.line === 'instant' ? ' instant' : '') + (ev.line === 'wait' ? ' wait' : '');
      var lead = ev.line === 'branch' ? '<span class="ct">⑂</span>' : (ev.line === 'instant' ? '<span class="ct">瞬发</span>' : (ev.line === 'wait' ? '<span class="ct">等待</span>' : ''));
      return '<span class="' + cls + '">' + lead + def.name + (ev.card === 'heal' ? ' +' + (ev.healAmount != null ? ev.healAmount : def.heal) : '') + '</span>';
    }).join('');
  }

  /**
   * v1.0.1 结算视图：每个「同一时刻」是一个方框；框内先「你」后「对手」两行上下紧贴，
   * 再给出此刻之后的数值结果。全部时刻一次性列出，执行时逐框点亮，结束后可回看。
   */
  function renderExecSkeleton() {
    var ex = App.exec;
    var res = ex.result;

    var boxes = '';
    res.frames.forEach(function (frame, i) {
      var isEro = frame.type === 'erosion';
      var tickText = isEro ? ('☠ ' + (frame.amount != null ? ('侵蚀 ' + frame.amount) : '侵蚀')) : ('t' + frame.tick);
      var badgeCls = 'tick-badge' + (isEro ? ' erosion' : '') + (!isEro && frame.tick === 0 ? ' instant' : '');
      var kind = isEro ? '死斗侵蚀' : (frame.tick === 0 ? '瞬发时刻' : '同一时刻');
      var rows;
      if (isEro) {
        rows = '<div class="tick-side both"><span class="tick-side-label">双方</span><div class="tick-instructions"><span class="tick-empty-text">死斗侵蚀（无视护盾）· 生命 −' + frame.amount + '</span></div></div>';
      } else {
        rows = '<div class="tick-side you"><span class="tick-side-label">你</span><div class="tick-instructions">' + instructionChipsHTML(res.analyses.you, frame.tick) + '</div></div>' +
          '<div class="tick-side foe"><span class="tick-side-label">对手</span><div class="tick-instructions">' + instructionChipsHTML(res.analyses.foe, frame.tick) + '</div></div>';
      }
      boxes += '<section class="tick-group' + (isEro ? ' erosion' : '') + '" data-frame="' + i + '">' +
        '<div class="tick-group-head"><span class="' + badgeCls + '">' + tickText + '</span><span class="tick-kind">' + kind + '</span></div>' +
        rows +
        '<div class="tick-result" data-filled="0"><span class="fr-wait">… 等待读取</span></div>' +
        '</section>';
    });

    var groupsHTML = boxes || '<div class="tick-empty">本回合没有任何需要结算的指令（双方空过）。</div>';
    byId('execView').innerHTML =
      '<div class="exec-toolbar">' +
      '<div class="exec-status-text" id="execStatusText">双方同时读取指令…</div>' +
      '<div class="exec-btns">' +
      '<button type="button" class="mini-btn" id="execSpeedBtn">速度 1×</button>' +
      '<button type="button" class="mini-btn" id="execSkipBtn">跳过动画 ⏭</button>' +
      '</div></div>' +
      '<div class="tick-groups" id="execGroups">' + groupsHTML + '</div>';

    byId('programView').classList.add('hidden');
    byId('execView').classList.remove('hidden');
    ex.boxEls = $$('#execGroups .tick-group');
    updateExecState();
    paintExecFrame(-1, false);
  }

  function renderExec() {
    renderExecSkeleton();
  }

  /** 一个时刻方框里的结果行：只列数值变化；若没有数值变化则列出无效果 / 已满 / 瞬发说明。 */
  function buildFrameResultHTML(frame) {
    if (!frame) return '';
    if (frame.type === 'erosion') {
      var ero = '<span class="fr-label">此刻之后</span> 你 HP <b>' + frame.before.you.hp + '</b>→<b>' + frame.after.you.hp + '</b> HP<span class="fr-sep">｜</span>对手 HP <b>' + frame.before.foe.hp + '</b>→<b>' + frame.after.foe.hp + '</b> HP';
      if (frame.lethal) ero += ' <span class="feed-lethal">⚑ 死斗侵蚀 · 对局结束</span>';
      return ero;
    }
    var b = frame.before, a = frame.after;
    var parts = [];
    ['you', 'foe'].forEach(function (side) {
      if (a[side].hp !== b[side].hp || a[side].shield !== b[side].shield) {
        var nm = side === 'you' ? '你' : '对手';
        parts.push(nm + ' HP <b>' + b[side].hp + '</b>→<b>' + a[side].hp + '</b> · 盾 <b>' + b[side].shield + '</b>→<b>' + a[side].shield + '</b>');
      }
    });
    var notes = [];
    if (!parts.length) {
      frame.events.forEach(function (ev) {
        var o = ev.outcome;
        var nm = ev.side === 'you' ? '你' : '对手';
        if (o.type === 'instant') notes.push(nm + ' 分裂瞬发（开启支线）');
        else if (o.type === 'heal' && o.healed === 0) notes.push(nm + ' 治疗 +0（生命已满）');
        else if (o.type === 'shield' && frame.applied[ev.side === 'you' ? 'foe' : 'you'].shieldLost > 0) notes.push(nm + ' 护盾 +' + o.shield + '（随后被吸收）');
      });
      parts = notes.length ? notes : ['无状态变化'];
    }
    var html = '<span class="fr-label">此刻之后</span> ' + parts.join('<span class="fr-sep">｜</span>');
    // 等待说明始终显示（即使对手同刻有数值变化），否则玩家看不出这个时点为何被跳过。
    var waitNotes = [];
    frame.events.forEach(function (ev) {
      if (ev.outcome.type === 'wait') waitNotes.push((ev.side === 'you' ? '你' : '对手') + ' 等待（本时点不结算）');
    });
    if (waitNotes.length) html += ' <span class="feed-wait">' + waitNotes.join('；') + '</span>';
    var hasArmor = frame.events.some(function (ev) { return ev.kind === 'attack' && ev.outcome.armorTriggered; });
    if (hasArmor) html += ' <em class="feed-armor">穿甲 ×3 已触发</em>';
    if (frame.lethal) html += ' <span class="feed-lethal">⚑ 致命一击 · 对局结束</span>';
    return html;
  }

  function pulseClass(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function playFrameSounds(frame) {
    if (!frame) return;
    if (frame.type === 'erosion') { Sound.play('erosion'); return; }
    var youShield = frame.shieldGained.you > 0;
    var youHeal = frame.healed.you > 0;
    var foeShield = frame.shieldGained.foe > 0;
    var foeHeal = frame.healed.foe > 0;
    var youAttack = frame.events.filter(function (e) { return e.side === 'you' && e.kind === 'attack' && e.outcome.damage > 0; });
    var foeAttack = frame.events.filter(function (e) { return e.side === 'foe' && e.kind === 'attack' && e.outcome.damage > 0; });
    if (youShield || foeShield) Sound.play('shield');
    if (youHeal || foeHeal) Sound.play('heal');
    if (youAttack.length) Sound.play(youAttack.some(function (e) { return e.outcome.armorTriggered; }) ? 'pierce' : 'hit');
    if (foeAttack.length) Sound.play('hurt');
  }

  function updateExecState() {
    var ex = App.exec;
    if (!ex) return;
    var boxes = ex.boxEls || [];
    boxes.forEach(function (box, i) {
      box.classList.toggle('done', ex.done || i < ex.idx);
      box.classList.toggle('active', !ex.done && i === ex.idx);
    });
    var st = byId('execStatusText');
    if (st) {
      var text;
      if (ex.idx < 0) text = ex.done ? '本回合结算完毕' : '双方同时读取指令…';
      else if (ex.done) text = ex.result.winner ? '读取完毕 · 对局结束' : '本回合结算完毕 · 等待进入下一回合';
      else {
        var fr = ex.frames[ex.idx];
        text = fr.type === 'erosion' ? '死斗侵蚀结算中…' : ('同时读取 · t' + fr.tick + ' / 共 ' + ex.frames.length + ' 个时刻');
      }
      st.textContent = text;
      st.classList.toggle('active', !ex.done && ex.idx >= 0);
    }
    var sp = byId('execSpeedBtn');
    if (sp) sp.textContent = '速度 ' + ex.speed + '×';
    var sk = byId('execSkipBtn');
    if (sk) sk.disabled = !!ex.done;
  }

  function paintExecFrame(idx, animate) {
    var ex = App.exec;
    if (!ex) return;
    ex.idx = idx;
    if (idx >= 0 && ex.frames[idx]) {
      var frame = ex.frames[idx];
      App.vitals = cloneV(frame.after);
      renderZone('foe');
      renderZone('you');
      if (frame.shieldGained.you > 0) pulseClass(byId('youShieldBadge'), 'pop');
      if (frame.shieldGained.foe > 0) pulseClass(byId('foeShieldBadge'), 'pop');
      if (frame.after.you.hp !== frame.before.you.hp) pulseClass(byId('youHpText'), 'bump');
      if (frame.after.foe.hp !== frame.before.foe.hp) pulseClass(byId('foeHpText'), 'bump');
      if (animate) playFrameSounds(frame);
    }
    // 所有已经过的时刻（或已结束时全部时刻）都保留结果，可以随时向上滚动回看。
    var boxes = ex.boxEls || [];
    for (var i = 0; i < boxes.length; i++) {
      var resEl = boxes[i].querySelector('.tick-result');
      if (!resEl) continue;
      var shouldFill = ex.done || i <= idx;
      var filled = resEl.getAttribute('data-filled');
      if (shouldFill && filled !== '1') {
        resEl.innerHTML = buildFrameResultHTML(ex.frames[i]);
        resEl.setAttribute('data-filled', '1');
      } else if (!shouldFill && filled !== '0') {
        resEl.innerHTML = '<span class="fr-wait">… 等待读取</span>';
        resEl.setAttribute('data-filled', '0');
      }
    }
    if (animate && idx >= 0 && boxes[idx]) {
      var groups = byId('execGroups');
      if (groups) {
        var left = boxes[idx].offsetLeft;
        if (left < groups.scrollLeft + 4 || left + boxes[idx].offsetWidth > groups.scrollLeft + groups.clientWidth - 4) {
          groups.scrollTo({ left: Math.max(0, left - 4), behavior: 'smooth' });
        }
      }
    }
    updateExecState();
    updateStageHint();
  }

  /* ------------------------------ 执行流程 ------------------------------ */

  function scheduleStep(ms) {
    var ex = App.exec;
    if (!ex || ex.done) return;
    if (ex.timer) clearTimeout(ex.timer);
    ex.timer = setTimeout(stepExec, Math.max(30, Math.round(ms / ex.speed)));
  }

  function stepExec() {
    var ex = App.exec;
    if (!ex || ex.done) return;
    ex.timer = null;
    if (ex.idx >= ex.frames.length - 1) { finishExec(); return; }
    ex.idx += 1;
    paintExecFrame(ex.idx, true);
    if (ex.idx >= ex.frames.length - 1) {
      ex.timer = setTimeout(finishExec, Math.round(BASE_STEP_MS / ex.speed));
    } else {
      ex.timer = setTimeout(stepExec, Math.round(BASE_TICK_MS / ex.speed));
    }
  }

  function finishExec() {
    var ex = App.exec;
    if (!ex || ex.done) return;
    ex.done = true;
    if (ex.timer) { clearTimeout(ex.timer); ex.timer = null; }
    App.vitals = cloneV(ex.result.final);
    ex.idx = ex.frames.length ? ex.frames.length - 1 : -1;
    paintExecFrame(ex.idx, false);
    renderZone('foe');
    renderZone('you');
    updateStageHint();
    renderActionBar();
    if (ex.result.winner) {
      if (App.resultTimer) clearTimeout(App.resultTimer);
      App.resultTimer = setTimeout(function () { App.resultTimer = null; openResult(); }, 700);
    }
  }

  function skipExec() {
    var ex = App.exec;
    if (!ex || ex.done) return;
    finishExec();
  }

  function toggleSpeed() {
    var ex = App.exec;
    if (!ex || ex.done) return;
    ex.speed = ex.speed === 1 ? 2 : 1;
    updateExecState();
    if (ex.timer) scheduleStep(BASE_TICK_MS);
  }

  /* ------------------------------ 渲染：底栏 / 操作 ------------------------------ */

  function renderActionBar() {
    var state = App.state;
    var programing = state.status === 'programming' && App.view === 'program';
    var ex = App.exec;
    var done = !!(ex && ex.done);

    byId('confirmBtn').classList.toggle('hidden', !programing);
    var showContinue = state.status === 'resolved' && done;
    byId('continueBtn').classList.toggle('hidden', !showContinue);

    byId('undoBtn').disabled = !programing || App.history.length === 0;
    byId('clearBtn').disabled = !programing || App.board.cells.length === 0;

    var info = programing ? boardInfo() : null;
    byId('confirmBtn').disabled = !programing || !info || !info.analysis.ok;

    var hint = byId('actionHint');
    if (hint) {
      var text = '';
      if (programing) {
        var remainingQuickEnergy = state.you.energy - info.energyUsed;
        var quickReady = state.you.hand.filter(function (h) { return E.isQuickCard(h) && E.CARDS[h.card].cost <= remainingQuickEnergy; }).length;
        if (!info.entries.length) {
          if (quickReady) text = '有 <b>' + quickReady + '</b> 张可用的即时法术（点击或拖出手牌区释放）· 也可以装填魔杖或直接空过';
          else text = info.gapCount > 0
            ? '当前只有等待指令（占槽、消耗 1 个时点，不结算）· 点击手牌装填，或直接确认空过'
            : '点击手牌快速装填，或把卡牌拖到任意位置；也可直接「确认编程」空过。';
        } else if (info.openBranch) {
          var letter = '';
          var fi = 0;
          App.board.cells.forEach(function (c) {
            if (c && c.type === 'split') {
              if (c === info.openBranch.cell) letter = fi < GREEK.length ? GREEK[fi] : ('#' + (fi + 1));
              fi += 1;
            }
          });
          text = '支线 <b>' + letter + '</b> 等待装填：点击手牌会优先填入 · 也可点「提前结算」';
        } else {
          text = '占槽 <b>' + info.slotCount + '/' + info.capacity + '</b>' + (info.gapCount ? '（含等待 ' + info.gapCount + '）' : '') + (state.you.wandPenalty ? '（冥想 −' + state.you.wandPenalty + '）' : '') + (state.you.respitePenalty ? '（喘息 −' + state.you.respitePenalty + '）' : '') + ' · 已用能量 <b>' + info.energyUsed + '/' + state.you.energy + '</b> · 卡牌 <b>' + info.entries.length + '</b> 张';
        }
      } else if (state.status === 'over') {
        text = '对局结束';
      } else if (ex && !done) {
        text = '双方同时读取指令…';
      } else if (state.status === 'resolved') {
        text = '本回合结算完毕 · 检查时间轴后进入下一回合';
      }
      hint.innerHTML = text;
    }

    if (showContinue) {
      var next = currentPhaseOfTurn(state.turn + 1).name;
      byId('continueBtn').querySelector('span').textContent = '进入第 ' + (state.turn + 1) + ' 回合 · ' + next + ' ▶';
    }
  }

  function currentPhaseOfTurn(turn) { return E.phaseForTurn(turn); }

  function renderAll() {
    if (!App.state) return;
    renderTopbar();
    renderZone('foe');
    renderZone('you');
    renderStageHead();
    if (App.view === 'exec' && App.exec) renderExec();
    else renderProgramArea();
    renderHand();
    renderActionBar();
    updateStageHint();
  }

  /* ------------------------------ 玩家操作 ------------------------------ */

  function cardNamesOf(ids) {
    return (ids || []).map(function (id) { return E.CARDS[id] ? E.CARDS[id].name : id; }).join('、');
  }

  /** 记忆 / 回流：展示候选牌。卡牌已经耗能并移出手牌，必须选一张才能继续。 */
  function showInstantChoice(res) {
    App.pendingInstant = res;
    var isMemory = res.card === 'memory';
    setText('instantChoiceKicker', isMemory ? 'MEMORY · DECK TOP 3' : 'RECALL · DISCARD TOP 3');
    setText('instantChoiceTitle', isMemory ? '记忆 · 选择一张加入手牌' : '回流 · 选择一张加入手牌');
    setText('instantChoiceSub', isMemory
      ? '从牌库顶的至多 3 张牌中选择 1 张；其余放入回收区。'
      : '从回收区最近的至多 3 张牌中选择 1 张；其余放回回收区。');
    setText('instantChoiceNote', '必须选择一张；按数字键 1–3 也可选择。选到「治疗」时为全新的 4 点 / 持有 0 实例。');
    byId('instantChoiceOptions').innerHTML = res.options.map(function (id, i) {
      var d = E.CARDS[id];
      var desc = d.desc + (id === 'heal' ? '（加入手牌时为全新的 4 点 / 持有 0 实例。）' : '');
      return '<button type="button" class="instant-option t-' + d.id + '" data-choice-index="' + i + '">' +
        '<span class="instant-option-key">' + (i + 1) + '</span>' +
        '<span class="instant-option-glyph">' + d.glyph + '</span>' +
        '<span class="instant-option-main"><small>' + d.kindLabel + ' · 耗能 ' + d.cost + '</small><b>' + d.name + '</b><span>' + esc(desc) + '</span></span>' +
        '</button>';
    }).join('');
    byId('instantChoiceModal').classList.remove('hidden');
    var first = byId('instantChoiceOptions').querySelector('button');
    if (first) first.focus();
  }

  function chooseInstantOption(index) {
    if (!App.pendingInstant || !App.state) return;
    var pending = App.pendingInstant;
    var res;
    try {
      res = E.resolveInstantChoice(App.state, 'you', index);
    } catch (err) {
      showToast(err.message, true);
      Sound.play('deny');
      return;
    }
    App.pendingInstant = null;
    byId('instantChoiceModal').classList.add('hidden');
    renderAll();
    Sound.play('quick');
    showToast((pending.card === 'memory' ? '记忆' : '回流') + '：选择 ' + E.CARDS[res.chosen].name + ' 加入手牌。', false);
  }

  /**
   * 从手牌直接释放一张即时法术：点击、数字键或拖出手牌区都会走到这里。
   * 被释放的牌立刻耗能并移出手牌；记忆 / 回流会弹窗等待选择。
   */
  function releaseInstantUid(uid) {
    var state = App.state;
    if (!state || state.status !== 'programming' || App.view !== 'program') return;
    if (App.pendingInstant) return;
    var entry = state.you.hand.filter(function (h) { return h.uid === uid; })[0];
    if (!entry) return;
    var def = E.CARDS[entry.card];
    if (!def || !def.quick) return;
    if (state.you.energy - E.boardEnergyUsed(App.board) < def.cost) {
      showToast('能量不足：' + def.name + ' 需要 ' + def.cost + ' 点可用能量（已装填的魔杖牌占用了本回合能量）。', true);
      Sound.play('deny');
      return;
    }
    var capPenalty = entry.card === 'meditate' ? E.meditateWandPenaltyFor(state.turn)
      : (entry.card === 'respite' ? E.RESPITE_CAPACITY_PENALTY : 0);
    if (capPenalty > 0) {
      // 冥想 / 喘息会缩短本回合法杖；如果当前已装填的槽位放不进缩短后的法杖，先要求玩家卸下。
      var capAfter = Math.max(0, E.turnCapacity(state, 'you') - capPenalty);
      if (E.boardSlotCount(App.board) > capAfter) {
        showToast(def.name + '会让本回合法杖缩短至 ' + capAfter + ' 格，而当前已占槽 ' + E.boardSlotCount(App.board) + '；请先卸下超出的牌。', true);
        Sound.play('deny');
        return;
      }
    }
    var res;
    try {
      res = E.castInstant(state, 'you', uid);
    } catch (err) {
      showToast(def.name + ' 无法释放：' + err.message, true);
      Sound.play('deny');
      return;
    }
    Sound.play('quick');
    if (res.needsChoice) {
      renderAll();
      showInstantChoice(res);
      return;
    }
    renderAll();
    if (res.fizzled) {
      showToast(def.name + '：' + (res.text || '没有可以选择的牌，法术空发。'), true);
    } else if (res.card === 'scripture') {
      showToast('经文：抽到 ' + (res.drawn && res.drawn.length ? cardNamesOf(res.drawn) : '0 张牌') + '。', false);
    } else if (res.card === 'meditate') {
      showToast('冥想：下回合手牌上限 +' + res.nextTurnHandBonus + '（至 ' + res.nextTurnHandLimit + '），本回合法杖 −' + res.wandPenalty + '（剩 ' + res.capacity + ' 格）。', false);
    } else if (res.card === 'respite') {
      showToast('喘息：抽到 ' + (res.drawn && res.drawn.length ? cardNamesOf(res.drawn) : '0 张牌') + '；本回合能量 +' + res.energyGain + '（现 ' + state.you.energy + '，可超过上限 ' + state.you.energyCap + '），本回合法杖 −' + res.respitePenalty + '（剩 ' + res.capacity + ' 格）。', false);
    }
  }

  function addCardByUid(uid) {
    var state = App.state;
    if (!state || state.status !== 'programming' || App.view !== 'program') return;
    var entry = visibleHand().filter(function (h) { return h.uid === uid; })[0];
    if (!entry) return;
    if (E.isQuickCard(entry.card)) { releaseInstantUid(uid); return; }
    var before = E.cloneBoard(App.board);
    var res = E.boardQuickAdd(App.board, entry, { capacity: E.turnCapacity(state, 'you'), energy: state.you.energy });
    if (!res.ok) {
      showToast(E.CARDS[entry.card].name + ' 无法装填：' + res.message, true);
      Sound.play('deny');
      return;
    }
    App.history.push(before);
    App.lastAddedUid = uid;
    Sound.play('pick');
    renderAll();
  }

  function doUndo() {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    if (!App.history.length) return;
    App.board = App.history.pop();
    App.lastAddedUid = null;
    Sound.play('undo');
    renderAll();
  }

  function doClear() {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    if (!App.board.cells.length) return;
    App.history.push(E.cloneBoard(App.board));
    App.board = { cells: [] };
    App.lastAddedUid = null;
    Sound.play('undo');
    renderAll();
  }

  function confirmProgram() {
    var state = App.state;
    if (!state || state.status !== 'programming' || App.view !== 'program') return;
    if (App.pendingInstant) return;
    var info = boardInfo();
    if (!info.analysis.ok) { showToast('程序还有问题：' + info.analysis.errors[0].message, true); return; }

    var youTokens = info.flat;
    var foeTokens;
    try {
      foeTokens = AI.chooseProgram(state, App.difficulty, { rng: AI.makeRng(newSeed()) });
    } catch (err) {
      showToast('对手的魔杖出了点问题：' + err.message, true);
      return;
    }
    if (!foeTokens) foeTokens = []; // 即时法术释放后没有魔杖牌可写，合法空过
    var foeInstantPlays = (state.turnInfo && state.turnInfo.instantPlays && state.turnInfo.instantPlays.foe) || [];

    var result;
    try {
      result = E.playTurn(state, youTokens, foeTokens);
    } catch (err) {
      showToast(err.message, true);
      return;
    }

    resetBoard();
    App.view = 'exec';
    App.exec = {
      result: result,
      youTokens: youTokens,
      foeTokens: foeTokens,
      frames: result.frames,
      idx: -1,
      done: false,
      speed: 1,
      timer: null,
      paused: false
    };
    App.vitals = result.frames.length ? cloneV(result.frames[0].before) : cloneV(result.final);
    Sound.play('lock');
    renderAll();
    if (foeInstantPlays.length) showToast('对手释放了即时法术：' + foeInstantPlays.map(function (p) { return p.name; }).join('、') + '。', false);
    scheduleStep(BASE_STEP_MS);
  }

  /* ------------------------------ 点击卸下 / 拖动放置 ------------------------------ */

  function clearDragHover() {
    if (App.dragHoverEl) {
      App.dragHoverEl.classList.remove('drop-active');
      App.dragHoverEl = null;
    }
  }

  function clearDragUI() {
    clearDragHover();
    App.drag = null;
    document.body.classList.remove('instant-dragging');
    var dz = byId('instantDropZone');
    if (dz) dz.classList.remove('show', 'drop-active');
    $$('.dragging').forEach(function (el) { el.classList.remove('dragging'); });
  }

  function removeLoadedUid(uid) {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    var before = E.cloneBoard(App.board);
    if (E.boardRemoveUid(App.board, uid)) {
      App.history.push(before);
      App.lastAddedUid = null;
      Sound.play('undo');
      renderAll();
    }
  }

  function toggleBranchAt(cellIndex) {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    var before = E.cloneBoard(App.board);
    if (E.boardToggleBranch(App.board, cellIndex)) {
      App.history.push(before);
      App.lastAddedUid = null;
      Sound.play('pick');
      renderAll();
    }
  }

  function compactGapAt(cellIndex) {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    var c = App.board.cells[cellIndex];
    if (!c || c.type !== 'gap') return;
    App.history.push(E.cloneBoard(App.board));
    App.board.cells.splice(cellIndex, 1);
    App.lastAddedUid = null;
    Sound.play('undo');
    renderAll();
  }

  /** 点击尚未编程的槽位：填入一条等待指令。等待占 1 个槽位、不耗能；主时间 +1，本时点不结算。 */
  function fillEmptyInstruction() {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    var info = boardInfo();
    if (info.slotCount >= info.capacity) return;
    App.history.push(E.cloneBoard(App.board));
    App.board.cells.push({ type: 'gap' });
    App.lastAddedUid = null;
    Sound.play('pick');
    renderAll();
  }

  function parseDropTarget(el) {
    if (!el || !el.dataset) return null;
    if (el.dataset.appendEnd !== undefined || el.dataset.append !== undefined) return { kind: 'end' };
    if (el.dataset.cellIndex !== undefined) return { kind: 'cell', index: parseInt(el.dataset.cellIndex, 10) };
    if (el.dataset.bforkIndex !== undefined) return { kind: 'branch', forkIndex: parseInt(el.dataset.bforkIndex, 10), slot: parseInt(el.dataset.bslot, 10) };
    return null;
  }

  /**
   * 在 Board 的副本上执行一次拖放。纯计算，不修改 App.board。
   * source: {from:'hand'|'main'|'fork'|'branch', uid?/cellIndex?/slot?}
   */
  function performDrop(source, target) {
    var state = App.state;
    var ph = { capacity: E.turnCapacity(state, 'you') }; // 当前回合有效法杖长度（含冥想缩短）
    var before = E.cloneBoard(App.board);
    var b = E.cloneBoard(App.board);
    function fail(msg) { return { ok: false, message: msg }; }

    var src;
    if (source.from === 'hand') {
      var h = state.you.hand.filter(function (x) { return x.uid === source.uid; })[0];
      if (!h) return fail('手牌不存在');
      if (E.boardEntries(b).some(function (t) { return t.uid === h.uid; })) return fail('这张牌已经装填');
      src = { kind: 'hand', token: handToken(h) };
    } else if (source.from === 'main') {
      var mc = b.cells[source.cellIndex];
      if (!mc || mc.type !== 'card') return fail('这张牌已经不在原位');
      src = { kind: 'board', token: handToken(mc), origin: 'main', cellIndex: source.cellIndex, slot: null };
    } else if (source.from === 'fork') {
      var fc = b.cells[source.cellIndex];
      if (!fc || fc.type !== 'split') return fail('这张分裂已经不在原位');
      src = { kind: 'fork', cell: fc, cellIndex: source.cellIndex };
    } else if (source.from === 'branch') {
      var f = b.cells[source.cellIndex];
      if (!f || f.type !== 'split' || !f.branch[source.slot]) return fail('这张牌已经不在原位');
      var bt = f.branch[source.slot];
      src = { kind: 'board', token: handToken(bt), origin: 'branch', cellIndex: source.cellIndex, slot: source.slot };
    } else return fail('无法拖动');

    // 目标对象在移除源之前先取引用
    var targetCell = null, targetFork = null;
    if (target.kind === 'cell') {
      targetCell = b.cells[target.index];
      if (!targetCell) return fail('目标位置不存在');
    } else if (target.kind === 'branch') {
      targetFork = b.cells[target.forkIndex];
      if (!targetFork || targetFork.type !== 'split') return fail('目标支线不存在');
    }

    // 分裂：瞬发法术，只能插到主指令序列的某个格子之前，或拖到末尾
    if (src.kind === 'fork') {
      if (target.kind === 'end') {
        if (b.cells.indexOf(src.cell) === b.cells.length - 1) return { ok: true, noop: true };
        b.cells.splice(src.cellIndex, 1);
        b.cells.push(src.cell);
        return { ok: true, board: b, before: before, addedUid: src.cell.uid };
      }
      if (target.kind !== 'cell') return fail('分裂只能放到主指令序列的位置（或末尾）');
      if (targetCell === src.cell) return { ok: true, noop: true };
      if (targetCell.type === 'gap') return fail('分裂不占空位：请拖到某个指令之前，或拖到末尾');
      b.cells.splice(src.cellIndex, 1);
      var ti = b.cells.indexOf(targetCell);
      if (ti < 0) return fail('目标位置不存在');
      b.cells.splice(ti, 0, src.cell);
      return { ok: true, board: b, before: before, addedUid: src.cell.uid };
    }

    var token = src.token;
    if (src.kind === 'hand') {
      var cost = E.CARDS[token.card].cost;
      if (target.kind === 'branch' && token.card !== 'split') cost = E.cardEnergyCost(token.card, true);
      if (E.boardEnergyUsed(b) + cost > state.you.energy) return fail('能量不足：' + E.CARDS[token.card].name + ' 需要 ' + cost + ' 点能量');
    }

    if (src.kind === 'board' && target.kind === 'cell' && src.origin === 'main' && b.cells[src.cellIndex] === targetCell) return { ok: true, noop: true };
    if (src.kind === 'board' && target.kind === 'branch' && src.origin === 'branch' && src.cellIndex === target.forkIndex && src.slot === target.slot) return { ok: true, noop: true };

    // 源牌先离位：主指令留下空位；支线格清空
    if (src.kind === 'board') {
      if (src.origin === 'main') b.cells[src.cellIndex] = { type: 'gap' };
      else b.cells[src.cellIndex].branch[src.slot] = null;
    }

    if (target.kind === 'end') {
      if (E.boardSlotCount(b) >= ph.capacity) return fail('槽位已满（等待也占槽）；请先点击等待移除，或把它作为替换目标');
      b.cells.push(handCell(token));
      return { ok: true, board: b, before: before, addedUid: token.uid };
    }

    if (target.kind === 'branch') {
      if (targetFork.closed) return fail('支线已提前结算，请先点「恢复支线」');
      var occ = targetFork.branch[target.slot];
      if (occ) {
        if (src.kind === 'hand') return fail('这个支线格已有指令，请先点击它卸下');
        targetFork.branch[target.slot] = handToken(token);
        if (src.origin === 'main') {
          b.cells[src.cellIndex] = handCell(occ);
        } else {
          var sf = b.cells[src.cellIndex];
          if (!sf || sf.type !== 'split') return fail('源位置异常');
          sf.branch[src.slot] = handToken(occ);
        }
        return { ok: true, board: b, before: before, addedUid: token.uid };
      }
      targetFork.branch[target.slot] = handToken(token);
      return { ok: true, board: b, before: before, addedUid: token.uid };
    }

    if (target.kind === 'cell') {
      if (targetCell.type === 'gap') {
        var gi = b.cells.indexOf(targetCell);
        if (gi < 0) return fail('目标位置不存在');
        b.cells[gi] = handCell(token);
        if (E.boardSlotCount(b) > ph.capacity) return fail('槽位已满');
        return { ok: true, board: b, before: before, addedUid: token.uid };
      }
      if (targetCell.type === 'split') {
        if (E.boardSlotCount(b) >= ph.capacity) return fail('槽位已满（等待也占槽）；请先点击等待移除');
        var si = b.cells.indexOf(targetCell);
        if (si < 0) return fail('目标位置不存在');
        b.cells.splice(si, 0, handCell(token));
        return { ok: true, board: b, before: before, addedUid: token.uid };
      }
      if (targetCell.type === 'card') {
        if (src.kind === 'hand') {
          if (E.boardSlotCount(b) >= ph.capacity) return fail('槽位已满（等待也占槽）；请先点击等待移除');
          var ci = b.cells.indexOf(targetCell);
          if (ci < 0) return fail('目标位置不存在');
          b.cells.splice(ci, 0, handCell(token));
          return { ok: true, board: b, before: before, addedUid: token.uid };
        }
        // 已装填牌放到另一张主牌上 → 交换
        var displaced = handToken(targetCell);
        var di = b.cells.indexOf(targetCell);
        if (di < 0) return fail('目标位置不存在');
        b.cells[di] = handCell(token);
        if (src.origin === 'main') {
          b.cells[src.cellIndex] = handCell(displaced);
        } else {
          var sfc = b.cells[src.cellIndex];
          if (!sfc || sfc.type !== 'split') return fail('源位置异常');
          sfc.branch[src.slot] = handToken(displaced);
        }
        return { ok: true, board: b, before: before, addedUid: token.uid };
      }
    }
    return fail('不能放到这里');
  }

  function onDragStart(e) {
    if (!App.state || App.state.status !== 'programming' || App.view !== 'program') return;
    var el = e.target.closest ? e.target.closest('[data-drag-source]') : null;
    if (!el) return;
    if (el.classList.contains('is-disabled')) { e.preventDefault(); return; }
    var source = null;
    if (el.dataset.dragSource === 'hand') source = { from: 'hand', uid: el.dataset.uid };
    else if (el.dataset.dragSource === 'main') source = { from: 'main', cellIndex: parseInt(el.dataset.cellIndex, 10) };
    else if (el.dataset.dragSource === 'fork') source = { from: 'fork', cellIndex: parseInt(el.dataset.cellIndex, 10) };
    else if (el.dataset.dragSource === 'branch') source = { from: 'branch', cellIndex: parseInt(el.dataset.bforkIndex, 10), slot: parseInt(el.dataset.bslot, 10) };
    if (!source) return;
    // 即时法术：拖起时显示全屏释放区，松手即释放（不经过魔杖）。
    if (source.from === 'hand' && el.dataset.quick === '1') {
      source.quick = true;
      document.body.classList.add('instant-dragging');
      var dropZone = byId('instantDropZone');
      if (dropZone) dropZone.classList.add('show');
    }
    clearDragHover();
    App.drag = source;
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', el.dataset.uid || 'card');
    } catch (err) { /* ignore */ }
    el.classList.add('dragging');
  }

  function onDragOver(e) {
    if (!App.drag) return;
    if (App.drag.quick) {
      var overHand = e.target.closest ? e.target.closest('#dock, #hand') : null;
      var quickZone = byId('instantDropZone');
      if (overHand) {
        // 拖动经过手牌 / 底栏时不高亮释放区，也不接受 drop（松手即取消）。
        if (quickZone) quickZone.classList.remove('drop-active');
        return;
      }
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* ignore */ }
      if (quickZone) quickZone.classList.add('drop-active');
      return;
    }
    var el = e.target.closest ? e.target.closest('[data-drop]') : null;
    if (!el) { clearDragHover(); return; }
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* ignore */ }
    if (App.dragHoverEl !== el) {
      clearDragHover();
      App.dragHoverEl = el;
      el.classList.add('drop-active');
    }
  }

  function onDrop(e) {
    if (!App.drag) return;
    // 即时法术：拖出手牌区（或进入释放区）松手即可释放；拖回手牌 / 底栏则取消。
    if (App.drag.quick) {
      var inHand = e.target.closest ? e.target.closest('#dock, #hand') : null;
      if (inHand) { clearDragUI(); renderAll(); return; }
      e.preventDefault();
      e.stopPropagation();
      var quickUid = App.drag.uid;
      clearDragUI();
      releaseInstantUid(quickUid);
      return;
    }
    var el = e.target.closest ? e.target.closest('[data-drop]') : null;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    var source = App.drag;
    var target = parseDropTarget(el);
    clearDragUI();
    if (!target) return;
    App.lastDropAt = Date.now();
    var res;
    try { res = performDrop(source, target); } catch (err) { res = { ok: false, message: err.message }; }
    if (!res.ok) {
      showToast(res.message || '不能放到这里', true);
      Sound.play('deny');
      renderAll();
      return;
    }
    if (res.noop) { renderAll(); return; }
    if (E.boardEnergyUsed(res.board) > App.state.you.energy) {
      showToast('能量不足：这次拖动会让已装填能耗超过当前能量。', true);
      Sound.play('deny');
      renderAll();
      return;
    }
    App.history.push(res.before);
    App.board = res.board;
    App.lastAddedUid = res.addedUid || null;
    Sound.play('pick');
    renderAll();
  }

  function onDragEnd() { clearDragUI(); }

  /* ------------------------------ 结算弹窗 ------------------------------ */

  function resultCopy(state) {
    var w = state.winner, r = state.winReason;
    if (w === 'you') {
      if (r === 'erosion') return { cls: 'win', emblem: '✦', title: '胜利', sub: '死斗侵蚀先一步吞没了对手。你在时间的尽头走出了自己的路。', kicker: 'VICTORY · DUEL COMPLETE' };
      if (r === 'no_playable') return { cls: 'win', emblem: '✦', title: '胜利', sub: '对手无牌可编，魔杖沉默了。', kicker: 'VICTORY · DUEL COMPLETE' };
      return { cls: 'win', emblem: '✦', title: '胜利', sub: '你击穿了镜影术士的最后一道防线。', kicker: 'VICTORY · DUEL COMPLETE' };
    }
    if (w === 'foe') {
      if (r === 'erosion') return { cls: 'lose', emblem: '☠', title: '败北', sub: '死斗侵蚀先一步吞没了你。下一次，把结束写得更早一点。', kicker: 'DEFEAT · DUEL COMPLETE' };
      if (r === 'no_playable') return { cls: 'lose', emblem: '☠', title: '败北', sub: '你无牌可编，魔杖沉默了。', kicker: 'DEFEAT · DUEL COMPLETE' };
      return { cls: 'lose', emblem: '☠', title: '败北', sub: '你的生命归零，魔杖熄灭了。调整一下指令的次序，再试一次。', kicker: 'DEFEAT · DUEL COMPLETE' };
    }
    return { cls: 'draw', emblem: '◐', title: '平局', sub: '同一时刻，两柄魔杖一同折断。', kicker: 'DRAW · DUEL COMPLETE' };
  }

  function openResult() {
    var state = App.state;
    if (!state || state.status !== 'over') return;
    if (App.resultTimer) { clearTimeout(App.resultTimer); App.resultTimer = null; }
    App.resultPending = false;
    var c = resultCopy(state);
    var card = byId('resultCard');
    card.classList.remove('win', 'lose', 'draw');
    card.classList.add(c.cls);
    setText('resultKicker', c.kicker);
    setText('resultEmblem', c.emblem);
    setText('resultTitle', c.title);
    setText('resultSub', c.sub);
    var st = state.stats.you;
    byId('resultStats').innerHTML =
      '<div><span>回合数</span><b>' + state.turn + '</b></div>' +
      '<div><span>造成生命伤害</span><b>' + st.hpDamageDealt + '</b></div>' +
      '<div><span>削减护盾</span><b>' + st.shieldsBroken + '</b></div>' +
      '<div><span>获得护盾</span><b>' + st.shieldGained + '</b></div>' +
      '<div><span>恢复生命</span><b>' + st.healed + '</b></div>' +
      '<div><span>剩余生命</span><b>' + state.you.hp + '</b></div>';
    if (!App.resultRecorded) {
      App.resultRecorded = true;
      if (state.winner === 'you') App.record.wins += 1;
      else if (state.winner === 'foe') App.record.losses += 1;
      else App.record.draws += 1;
      saveRecord();
      updateRecordUI();
    }
    byId('resultModal').classList.remove('hidden');
    Sound.play(c.cls === 'win' ? 'win' : c.cls === 'lose' ? 'lose' : 'draw');
    var again = byId('resultAgainBtn');
    if (again) again.focus();
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  function bindEvents() {
    byId('startBtn').addEventListener('click', startDuel);
    byId('titleRulesBtn').addEventListener('click', openRulebook);
    byId('heroRulesBtn').addEventListener('click', openRulebook);
    byId('titleCodexBtn').addEventListener('click', function () { openCollection('codex'); });
    byId('titleDecksBtn').addEventListener('click', function () { openCollection('decks'); });
    byId('titleDeckEditBtn').addEventListener('click', function () { openCollection('decks'); });
    byId('collectionCloseBtn').addEventListener('click', closeCollection);
    byId('collectionModal').addEventListener('click', function (e) {
      if (e.target === byId('collectionModal')) { closeCollection(); return; }
      var tabBtn = e.target.closest('[data-collection-tab]');
      if (tabBtn) { setCollectionTab(tabBtn.dataset.collectionTab); return; }
      var addFromCodex = e.target.closest('[data-codex-add]');
      if (addFromCodex) {
        draftAddCard(addFromCodex.dataset.codexAdd);
        if (App.collectionTab === 'codex') setCollectionTab('decks');
        return;
      }
      var addBtn = e.target.closest('[data-deck-add]');
      if (addBtn) { draftAddCard(addBtn.dataset.deckAdd); return; }
      var removeBtn = e.target.closest('[data-deck-remove]');
      if (removeBtn) { draftRemoveCard(removeBtn.dataset.deckRemove); return; }
      var selectBtn = e.target.closest('[data-deck-select]');
      if (selectBtn) { draftSelectDeck(selectBtn.dataset.deckSelect); return; }
      var actionBtn = e.target.closest('[data-deck-action]');
      if (actionBtn) {
        var action = actionBtn.dataset.deckAction;
        if (action === 'new') draftNewDeck();
        else if (action === 'standard') draftLoadStandard();
        else if (action === 'save') draftSaveDeck();
        else if (action === 'delete') draftDeleteDeck();
        return;
      }
    });
    byId('collectionModal').addEventListener('input', function (e) {
      if (e.target && e.target.id === 'deckNameInput' && App.deckDraft) {
        App.deckDraft.name = e.target.value;
        App.deckMessage = '卡组名称已修改；点击「保存并选用」后生效。';
      }
    });
    byId('instantChoiceModal').addEventListener('click', function (e) {
      var choiceBtn = e.target.closest('[data-choice-index]');
      if (!choiceBtn) return;
      chooseInstantOption(parseInt(choiceBtn.dataset.choiceIndex, 10));
    });
    byId('rulesBtn').addEventListener('click', openRulebook);
    byId('rulebookCloseBtn').addEventListener('click', closeRulebook);

    $$('.js-sound').forEach(function (btn) {
      btn.addEventListener('click', function () {
        App.settings.sound = !App.settings.sound;
        saveSettings();
        updateSoundUI();
        if (App.settings.sound) Sound.play('pick');
      });
    });

    byId('difficultySeg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-diff]');
      if (!b) return;
      if (!AI.DIFFICULTIES[b.dataset.diff]) return;
      App.difficulty = b.dataset.diff;
      saveSettings();
      updateDifficultyUI();
      Sound.play('pick');
    });

    byId('hand').addEventListener('click', function (e) {
      var btn = e.target.closest('.card');
      if (!btn) return;
      addCardByUid(btn.dataset.uid);
    });

    byId('mainSlots').addEventListener('click', function (e) {
      var slotEl = e.target.closest('.slot');
      if (!slotEl) return;
      if (slotEl.classList.contains('ghost')) { fillEmptyInstruction(); return; }
      if (slotEl.dataset.cellIndex == null) return;
      var idx = parseInt(slotEl.dataset.cellIndex, 10);
      var cell = App.board.cells[idx];
      if (!cell) return;
      if (cell.type === 'gap') compactGapAt(idx);
      else if (cell.type === 'card' || cell.type === 'split') removeLoadedUid(cell.uid);
    });

    byId('branchArea').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-action="toggle-branch"]');
      if (btn) {
        e.preventDefault();
        toggleBranchAt(parseInt(btn.dataset.cellIndex, 10));
        return;
      }
      var bslot = e.target.closest('.bslot.filled');
      if (bslot) {
        removeLoadedUid(bslot.dataset.uid);
      }
    });

    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    document.addEventListener('dragend', onDragEnd);

    byId('undoBtn').addEventListener('click', function () { doUndo(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    byId('clearBtn').addEventListener('click', function () { doClear(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    byId('confirmBtn').addEventListener('click', confirmProgram);
    byId('continueBtn').addEventListener('click', continueTurn);

    byId('execView').addEventListener('click', function (e) {
      if (e.target.closest('#execSpeedBtn')) { toggleSpeed(); return; }
      if (e.target.closest('#execSkipBtn')) { skipExec(); return; }
    });

    byId('brandHome').addEventListener('click', function () {
      if (!App.state) return;
      openConfirm('返回标题？', '当前对局进度将丢失。', '返回标题', function () { closeConfirm(); showTitle(); });
    });
    byId('restartBtn').addEventListener('click', function () {
      if (!App.state) return;
      openConfirm('重新开始？', '当前对局进度将丢失，对手与你会从第 1 回合重新开始。', '重新开始', function () { closeConfirm(); startDuel(); });
    });

    byId('confirmCancelBtn').addEventListener('click', closeConfirm);
    byId('confirmOkBtn').addEventListener('click', function () {
      var action = App.confirmAction;
      App.confirmAction = null;
      byId('confirmModal').classList.add('hidden');
      if (typeof action === 'function') action();
    });
    byId('confirmModal').addEventListener('click', function (e) { if (e.target === byId('confirmModal')) closeConfirm(); });

    byId('resultAgainBtn').addEventListener('click', function () {
      byId('resultModal').classList.add('hidden');
      startDuel();
    });
    byId('resultBackBtn').addEventListener('click', function () {
      byId('resultModal').classList.add('hidden');
      showTitle();
    });

    byId('rulebookModal').addEventListener('click', function (e) {
      if (e.target === byId('rulebookModal')) closeRulebook();
    });
    $$('.rule-nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sec = byId(btn.dataset.rule);
        var body = byId('rulebookBody');
        if (!sec || !body) return;
        var top = sec.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 6;
        body.scrollTo({ top: top, behavior: 'smooth' });
        setRuleNavActive(btn.dataset.rule);
        btn.blur();
      });
    });
    byId('rulebookBody').addEventListener('scroll', function () {
      var body = byId('rulebookBody');
      var secs = $$('#rulebookBody .rule-sec');
      var current = secs.length ? secs[0].id : null;
      var bodyTop = body.getBoundingClientRect().top;
      for (var i = 0; i < secs.length; i++) {
        if (secs[i].getBoundingClientRect().top - bodyTop <= 80) current = secs[i].id;
      }
      if (current) setRuleNavActive(current);
    });

    document.addEventListener('keydown', onKeyDown);
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var active = document.activeElement;
    var tag = active && active.tagName;

    // 即时法术的候选牌选择必须先完成（没有取消键）
    if (!byId('instantChoiceModal').classList.contains('hidden')) {
      if (e.key >= '1' && e.key <= '3') {
        e.preventDefault();
        chooseInstantOption(parseInt(e.key, 10) - 1);
      }
      return;
    }
    // 图鉴 / 卡组构筑（标题页）
    if (!byId('collectionModal').classList.contains('hidden')) {
      var cTag = active && active.tagName;
      if (e.key === 'Escape') { e.preventDefault(); closeCollection(); }
      else if (e.key === 'Enter' && cTag === 'INPUT') { e.preventDefault(); draftSaveDeck(); }
      return;
    }

    // 规则书优先
    if (!byId('rulebookModal').classList.contains('hidden')) {
      if (e.key === 'Escape') { e.preventDefault(); closeRulebook(); }
      return;
    }
    if (!byId('confirmModal').classList.contains('hidden')) {
      if (e.key === 'Escape') { e.preventDefault(); closeConfirm(); }
      return;
    }
    if (!byId('resultModal').classList.contains('hidden')) {
      if (e.key === 'Enter' && tag !== 'BUTTON') { e.preventDefault(); byId('resultAgainBtn').click(); }
      return;
    }
    if (document.body.dataset.screen !== 'duel' || !App.state) {
      if (e.key === 'Enter' && tag !== 'BUTTON' && document.body.dataset.screen === 'title') { e.preventDefault(); startDuel(); }
      return;
    }

    var state = App.state;
    var ex = App.exec;

    if (state.status === 'programming' && App.view === 'program') {
      if (e.key >= '1' && e.key <= '8' && !e.shiftKey) {
        var hand = visibleHand();
        var idx = parseInt(e.key, 10) - 1;
        if (hand[idx]) { e.preventDefault(); addCardByUid(hand[idx].uid); }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        doUndo();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        doClear();
        return;
      }
      if (e.key === 'Enter' && tag !== 'BUTTON') {
        e.preventDefault();
        confirmProgram();
        return;
      }
      return;
    }

    if (state.status === 'resolved' && ex && ex.done) {
      if (e.key === 'Enter' && tag !== 'BUTTON') {
        e.preventDefault();
        continueTurn();
      }
      return;
    }

    if (App.view === 'exec' && ex && !ex.done) {
      if (e.key === ' ' || e.key === 's' || e.key === 'S') { e.preventDefault(); skipExec(); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleSpeed(); }
    }
  }

  /* ------------------------------ 启动 ------------------------------ */

  // 给自动化验收用的小钩子（不影响正常玩法）
  App._debug = { renderAll: renderAll, syncVitals: syncVitals };

  function init() {
    loadStored();
    updateSoundUI();
    updateDifficultyUI();
    updateRecordUI();
    bindEvents();
    showTitle();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
