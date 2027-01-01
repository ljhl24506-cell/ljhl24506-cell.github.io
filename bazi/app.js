(function () {
  "use strict";

  const STORAGE_KEYS = {
    todos: "bazi_compass_todos_v2",
    profile: "bazi_compass_profile_v1",
    view: "bazi_compass_active_view_v2",
    planTab: "bazi_compass_plan_tab_v2",
    vaultKey: "bazi_vault_key",
    sentinelKey: "sentinel_view_key",
  };

  const ELEMENT_COLORS = {
    "火": "#E85A42",
    "木": "#38C486",
    "土": "#C48E54",
    "金": "#F0B43B",
    "水": "#589AD0",
  };

  const CHAR_ELEMENT = {
    "甲": "木", "乙": "木", "寅": "木", "卯": "木",
    "丙": "火", "丁": "火", "巳": "火", "午": "火",
    "戊": "土", "己": "土", "辰": "土", "戌": "土", "丑": "土", "未": "土",
    "庚": "金", "辛": "金", "申": "金", "酉": "金",
    "壬": "水", "癸": "水", "亥": "水", "子": "水",
  };

  const COLD_METAL_CHARS = new Set(["庚", "辛", "申", "酉"]);

  const SYNERGY_TYPE_LABELS = {
    sanhui: "三会方局",
    sanhe: "三合局",
    tiangan_he: "天干五合",
    tongtian: "通天通地",
  };

  const CATEGORY_LABELS = {
    invest: "投资",
    work: "工作",
    spouse: "关系",
    life: "身心",
    social: "人际",
    growth: "学习",
    luck: "运势",
    health: "健康",
    wealth: "财务",
  };

  const DEFAULT_TODOS = {
    checks: {},
    customDaily: {},
    customLongTerm: [],
    stepStatusOverrides: {},
  };

  const state = {
    view: "today",
    planTab: "daily",
    date: getInitialDate(),
    calYear: 2027,
    calMonth: 1,
    curveSelectedDate: null,
    selectedYear: null,
    selectedShichen: null,
    selectedRealityId: null,
    realityViewMode: "image",
    realityProbeQuery: "",
    realityProbeManualEl: "",
    realityProbeResult: null,
    vaultAssets: {},
    serverOnline: false,
    vaultMode: false,
    unlocked: true,
    embedMode: false,
    cloudSyncUrl: "",
    cloudKey: "",
    cloudSyncStatus: "idle",
    cloudPushTimer: null,
    todos: cloneObj(DEFAULT_TODOS),
    toastTimer: null,
  };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function cloneObj(obj) {
    return JSON.parse(JSON.stringify(obj || {}));
  }

  function formatDateLocal(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function getInitialDate() {
    const now = new Date();
    const y = now.getFullYear();
    if (y >= 2021 && y <= 2037) return formatDateLocal(now);
    return "2027-01-01";
  }

  function parseDateStr(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ""));
    if (!m) return new Date(2027, 0, 1);
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function shiftDate(dateStr, deltaDays) {
    const d = parseDateStr(dateStr);
    d.setDate(d.getDate() + deltaDays);
    const y = d.getFullYear();
    if (y < 2017) return "2017-01-01";
    if (y > 2047) return "2047-12-31";
    return formatDateLocal(d);
  }

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtSigned(num, digits) {
    const n = Number(num);
    if (!Number.isFinite(n)) return "0.0";
    const d = digits == null ? 1 : digits;
    const fixed = Math.abs(n) < 1e-9 ? (0).toFixed(d) : n.toFixed(d);
    if (fixed === "-0.0" || fixed === "-0") return (0).toFixed(d);
    return n > 0 && Number(fixed) > 0 ? `+${fixed}` : fixed;
  }

  function formatScoreDisplay(val) {
    if (window.BaziModel && typeof window.BaziModel.fmtScore === "function") {
      const res = window.BaziModel.fmtScore(val);
      if (typeof res === "string") return res;
      if (Number.isFinite(Number(res))) return fmtSigned(Number(res), 1);
    }
    return fmtSigned(Number(val || 0), 1);
  }

  function getElement(ch) {
    if (window.BaziCalendar && window.BaziCalendar.ELEMENTS && window.BaziCalendar.ELEMENTS[ch]) {
      return window.BaziCalendar.ELEMENTS[ch];
    }
    return CHAR_ELEMENT[ch] || "土";
  }

  function getColor(el) {
    return ELEMENT_COLORS[el] || "#C48E54";
  }

  function isColdMetalChar(ch, warm) {
    return !warm && COLD_METAL_CHARS.has(ch);
  }

  function scoreColor(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "var(--ink)";
    if (n >= 2.5) return "var(--wood)";
    if (n >= 0) return "var(--water)";
    if (n >= -2.5) return "#B47E0F";
    return "var(--fire)";
  }

  function scoreFill(ch, warm) {
    const col = getColor(getElement(ch));
    return isColdMetalChar(ch, warm) ? "url(#hatch-cold-metal)" : col;
  }

  function segmentFill(seg) {
    if (!seg) return getColor("土");
    if (seg.yinMetal || seg.coldMetal) return "url(#hatch-cold-metal)";
    return getColor(seg.el || "土");
  }

  function splitSegmentsForGz(gz, warm) {
    if (!gz || gz.length < 2) {
      return [{ el: "土", frac: 1, yinMetal: false }];
    }
    const stem = gz[0];
    const branch = gz[1];
    return [
      { el: getElement(branch), frac: 0.7, yinMetal: isColdMetalChar(branch, warm) },
      { el: getElement(stem), frac: 0.3, yinMetal: isColdMetalChar(stem, warm) },
    ];
  }

  function renderSegmentsHtml(segments, title, thin) {
    const cls = thin ? "split-bar is-thin" : "split-bar";
    const list = Array.isArray(segments) && segments.length ? segments : [{ el: "土", frac: 1, yinMetal: false }];
    return `<div class="${cls}" title="${esc(title || "")}">${list.map((s) => {
      const pct = Math.round((s.frac != null ? s.frac : 1) * 100);
      const isCold = Boolean(s.yinMetal || s.coldMetal);
      const extra = isCold ? " cold-metal-fill" : "";
      const bg = isCold ? "" : `background:${getColor(s.el || "土")};`;
      return `<div class="split-seg${extra}" style="width:${pct}%;${bg}"></div>`;
    }).join("")}</div>`;
  }

  function renderBarSegmentsSvg(x, y, barW, barH, positive, segments, fallbackGz, fallbackWarm) {
    const list = Array.isArray(segments) && segments.length ? segments : splitSegmentsForGz(fallbackGz, fallbackWarm);
    if (list.length === 1) {
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="${segmentFill(list[0])}" rx="1"></rect>`;
    }
    const branchSeg = list[0];
    const stemSeg = list[1];
    const bFrac = Number(branchSeg.frac != null ? branchSeg.frac : 0.7);
    const brH = barH * bFrac;
    const stH = barH - brH;
    const brY = positive ? y + stH : y;
    const stY = positive ? y : y + brH;
    return `<rect x="${x.toFixed(1)}" y="${brY.toFixed(1)}" width="${barW.toFixed(1)}" height="${brH.toFixed(1)}" fill="${segmentFill(branchSeg)}" rx="1"></rect>
      <rect x="${x.toFixed(1)}" y="${stY.toFixed(1)}" width="${barW.toFixed(1)}" height="${stH.toFixed(1)}" fill="${segmentFill(stemSeg)}" rx="1"></rect>`;
  }

  function svgPatternDefs() {
    return `<defs>
      <pattern id="hatch-cold-metal" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="7" height="7" fill="#F0B43B"></rect>
        <line x1="0" y1="0" x2="0" y2="7" stroke="#0C1C15" stroke-width="2.6" stroke-opacity="0.58"></line>
      </pattern>
    </defs>`;
  }

  function showToast(msg, isError) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("is-error", Boolean(isError));
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  function safeReadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function safeReadString(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  }

  function safeWriteStorage(key, val) {
    try {
      localStorage.setItem(key, typeof val === "string" ? val : JSON.stringify(val));
    } catch {
      // Ignore quota errors.
    }
  }

  function safeRemoveStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }

  function normalizeTodos(raw) {
    const base = cloneObj(DEFAULT_TODOS);
    if (!raw || typeof raw !== "object") return base;
    if (raw.checks && typeof raw.checks === "object") base.checks = cloneObj(raw.checks);
    if (raw.customDaily && typeof raw.customDaily === "object") base.customDaily = cloneObj(raw.customDaily);
    if (Array.isArray(raw.customLongTerm)) base.customLongTerm = cloneObj(raw.customLongTerm);
    if (raw.stepStatusOverrides && typeof raw.stepStatusOverrides === "object") base.stepStatusOverrides = cloneObj(raw.stepStatusOverrides);
    if (raw.updatedAt) base.updatedAt = String(raw.updatedAt);
    return base;
  }

  function notifyParentHeight() {
    if (!state.embedMode || window.parent === window) return;
    try {
      const h = Math.max(
        document.documentElement ? document.documentElement.scrollHeight : 0,
        document.body ? document.body.scrollHeight : 0,
        640
      );
      window.parent.postMessage({ type: "bazi-resize", height: Math.ceil(h) + 8 }, location.origin);
    } catch {
      // Ignore cross-origin messaging errors.
    }
  }

  async function pullCloudTodos() {
    if (!state.vaultMode || !state.cloudSyncUrl || !state.cloudKey) return;
    state.cloudSyncStatus = "syncing";
    updateHeaderStatus();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(state.cloudSyncUrl, {
        method: "POST",
        credentials: "omit",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "get_bazi_todos", k: state.cloudKey }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.ok) {
        state.cloudSyncStatus = "local";
        updateHeaderStatus();
        return;
      }
      const remoteTs = data.todos && data.todos.updatedAt ? Date.parse(data.todos.updatedAt) || 0 : 0;
      const localTs = state.todos && state.todos.updatedAt ? Date.parse(state.todos.updatedAt) || 0 : 0;
      if (data.todos && remoteTs > localTs) {
        state.todos = normalizeTodos(data.todos);
        safeWriteStorage(STORAGE_KEYS.todos, state.todos);
        state.cloudSyncStatus = "synced";
        updateHeaderStatus();
        renderActiveView();
      } else if (localTs > remoteTs && hasAnyTodoData(state.todos)) {
        state.cloudSyncStatus = "syncing";
        updateHeaderStatus();
        await pushCloudTodosNow();
      } else {
        state.cloudSyncStatus = "synced";
        updateHeaderStatus();
      }
    } catch {
      state.cloudSyncStatus = "local";
      updateHeaderStatus();
    }
  }

  function hasAnyTodoData(todos) {
    if (!todos) return false;
    return Boolean(
      Object.keys(todos.checks || {}).length
      || Object.keys(todos.customDaily || {}).length
      || (todos.customLongTerm || []).length
      || Object.keys(todos.stepStatusOverrides || {}).length
    );
  }

  async function pushCloudTodosNow() {
    if (!state.vaultMode || !state.cloudSyncUrl || !state.cloudKey) return false;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(state.cloudSyncUrl, {
        method: "POST",
        credentials: "omit",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "save_bazi_todos", k: state.cloudKey, todos: state.todos }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.ok) {
        state.cloudSyncStatus = "synced";
        updateHeaderStatus();
        return true;
      }
      state.cloudSyncStatus = "local";
      updateHeaderStatus();
      return false;
    } catch {
      state.cloudSyncStatus = "local";
      updateHeaderStatus();
      return false;
    }
  }

  function scheduleCloudTodosPush() {
    if (!state.vaultMode || !state.cloudSyncUrl || !state.cloudKey) return;
    state.cloudSyncStatus = "syncing";
    updateHeaderStatus();
    clearTimeout(state.cloudPushTimer);
    state.cloudPushTimer = setTimeout(() => {
      pushCloudTodosNow();
    }, 450);
  }

  async function persistTodos() {
    state.todos.updatedAt = new Date().toISOString();
    safeWriteStorage(STORAGE_KEYS.todos, state.todos);
    if (state.vaultMode) {
      scheduleCloudTodosPush();
      return;
    }
    if (state.serverOnline) {
      try {
        const res = await fetch("/api/todos", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state.todos),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch {
        state.serverOnline = false;
        updateHeaderStatus();
      }
    }
  }

  function updateHeaderStatus() {
    const conn = document.getElementById("connection-label");
    const dt = document.getElementById("header-date");
    const lockBtn = document.getElementById("btn-vault-lock");
    if (conn) {
      if (state.vaultMode) {
        if (state.cloudSyncStatus === "synced") {
          conn.textContent = "云端已同步";
          conn.className = "status-text is-online";
        } else if (state.cloudSyncStatus === "syncing") {
          conn.textContent = "同步中...";
          conn.className = "status-text is-online";
        } else if (state.cloudSyncStatus === "local") {
          conn.textContent = "本地暂存";
          conn.className = "status-text is-offline";
        } else {
          conn.textContent = "加密已解锁";
          conn.className = "status-text is-online";
        }
      } else {
        conn.textContent = state.serverOnline ? "本机已连接" : "离线模式";
        conn.className = `status-text ${state.serverOnline ? "is-online" : "is-offline"}`;
      }
    }
    if (dt) dt.textContent = state.date;
    if (lockBtn) lockBtn.hidden = !state.vaultMode || state.embedMode;
  }

  function enginesReady() {
    return Boolean(window.BaziCalendar && window.BaziModel && window.LifeAdvisor);
  }

  function getProfile() {
    if (window.BaziCalibration && typeof window.BaziCalibration.getProfile === "function") {
      return window.BaziCalibration.getProfile();
    }
    return safeReadStorage(STORAGE_KEYS.profile, {});
  }

  function getPlans() {
    return window.PlansData || null;
  }

  /* WebCrypto AES-256-GCM decrypt for encrypted cloud mode */
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptVault(vaultObj, passphrase) {
    const enc = new TextEncoder();
    const salt = b64ToBytes(vaultObj.salt);
    const iv = b64ToBytes(vaultObj.iv);
    const tag = b64ToBytes(vaultObj.tag);
    const ct = b64ToBytes(vaultObj.ciphertext);
    const combined = new Uint8Array(ct.length + tag.length);
    combined.set(ct, 0);
    combined.set(tag, ct.length);

    const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), { name: "PBKDF2" }, false, ["deriveKey"]);
    const aesKey = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: Number(vaultObj.iterations || 150000), hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, combined);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function hydrateVaultPayload(payload) {
    if (payload.scripts) {
      if (payload.scripts.calendar) (new Function(payload.scripts.calendar))();
      if (payload.scripts.model) (new Function(payload.scripts.model))();
      if (payload.scripts.advisor) (new Function(payload.scripts.advisor))();
    }
    if (payload.plans) {
      window.PlansData = payload.plans;
    }
    if (payload.assets && typeof payload.assets === "object") {
      state.vaultAssets = payload.assets;
    }
    if (payload.profile && window.BaziCalibration && typeof window.BaziCalibration.setProfile === "function") {
      window.BaziCalibration.setProfile(payload.profile, { source: "vault", persist: false });
    }
    if (typeof payload.cloudSyncUrl === "string" && payload.cloudSyncUrl.startsWith("https://")) {
      state.cloudSyncUrl = payload.cloudSyncUrl;
    }
    const localTodos = safeReadStorage(STORAGE_KEYS.todos, null);
    if (localTodos && localTodos.updatedAt) {
      state.todos = normalizeTodos(localTodos);
    } else if (payload.todos) {
      state.todos = normalizeTodos(payload.todos);
      safeWriteStorage(STORAGE_KEYS.todos, state.todos);
    }
  }

  async function initEncryptedVaultMode() {
    state.vaultMode = true;
    state.unlocked = false;
    const gate = document.getElementById("vault-gate");
    const shell = document.getElementById("app-shell");
    const errEl = document.getElementById("vault-error");
    const form = document.getElementById("vault-form");
    const inp = document.getElementById("vault-passphrase");
    const cachedKeys = Array.from(new Set(
      [safeReadString(STORAGE_KEYS.vaultKey), safeReadString(STORAGE_KEYS.sentinelKey)]
        .map((k) => String(k || "").trim())
        .filter(Boolean)
    ));
    if (shell) shell.hidden = true;
    if (gate) gate.hidden = cachedKeys.length > 0;

    let vaultObj = null;
    try {
      const verMeta = document.querySelector('meta[name="bazi-vault-version"]');
      const ver = verMeta && verMeta.getAttribute ? (verMeta.getAttribute("content") || "").trim() : "";
      const vaultUrl = ver ? `vault.enc.json?v=${encodeURIComponent(ver)}` : "vault.enc.json";
      const res = await fetch(vaultUrl, { cache: ver ? "force-cache" : "no-store" });
      if (!res.ok) throw new Error(`无法加载加密数据包 (${res.status})`);
      vaultObj = await res.json();
    } catch (err) {
      if (gate) gate.hidden = false;
      if (errEl) {
        errEl.textContent = err.message || "加密数据包加载失败";
        errEl.hidden = false;
      }
      return;
    }

    const tryUnlock = async (pw, silent) => {
      try {
        const payload = await decryptVault(vaultObj, pw);
        state.cloudKey = pw;
        hydrateVaultPayload(payload);
        safeWriteStorage(STORAGE_KEYS.vaultKey, pw);
        state.unlocked = true;
        if (gate) gate.hidden = true;
        if (shell) shell.hidden = false;
        if (errEl) errEl.hidden = true;
        updateHeaderStatus();
        renderActiveView();
        notifyParentHeight();
        pullCloudTodos();
        return true;
      } catch {
        if (!silent && errEl) {
          errEl.textContent = "口令不正确或数据校验未通过";
          errEl.hidden = false;
        }
        return false;
      }
    };

    if (form && inp) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pw = inp.value;
        if (!pw) return;
        await tryUnlock(pw, false);
      });
    }

    for (const pw of cachedKeys) {
      const ok = await tryUnlock(pw, true);
      if (ok) return;
    }

    if (gate) gate.hidden = false;
  }

  async function initBackendSync() {
    state.todos = normalizeTodos(safeReadStorage(STORAGE_KEYS.todos, null));

    if (location.protocol === "file:") {
      state.serverOnline = false;
      updateHeaderStatus();
      return;
    }

    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1600);
      const res = await fetch("/api/health", { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      if (!res.ok) throw new Error("health failed");
      const info = await res.json();
      state.serverOnline = Boolean(info && info.ok);

      if (state.serverOnline) {
        const [calRes, todosRes] = await Promise.all([
          fetch("/api/calibration", { cache: "no-store" }).catch(() => null),
          fetch("/api/todos", { cache: "no-store" }).catch(() => null),
        ]);
        if (calRes && calRes.ok) {
          const prof = await calRes.json();
          if (prof && prof.charScores && window.BaziCalibration && typeof window.BaziCalibration.setProfile === "function") {
            window.BaziCalibration.setProfile(prof, { source: "server", persist: false });
          }
          safeWriteStorage(STORAGE_KEYS.profile, prof);
        }
        if (todosRes && todosRes.ok) {
          const remoteTodos = await todosRes.json();
          if (remoteTodos && typeof remoteTodos === "object") {
            const hasRemote = Object.keys(remoteTodos.checks || {}).length
              || Object.keys(remoteTodos.customDaily || {}).length
              || (remoteTodos.customLongTerm || []).length
              || Object.keys(remoteTodos.stepStatusOverrides || {}).length;
            if (hasRemote) {
              state.todos = normalizeTodos(remoteTodos);
              safeWriteStorage(STORAGE_KEYS.todos, state.todos);
            }
          }
        }
      }
    } catch {
      state.serverOnline = false;
    }
    updateHeaderStatus();
    renderActiveView();
  }

  function setView(viewName) {
    if (!["today", "calendar", "timeline", "plans"].includes(viewName)) return;
    state.view = viewName;
    safeWriteStorage(STORAGE_KEYS.view, viewName);

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      const active = btn.dataset.view === viewName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.querySelectorAll(".view-panel").forEach((panel) => {
      const active = panel.id === `view-${viewName}`;
      panel.classList.toggle("is-active", active);
      panel.hidden = !active;
    });

    if (location.hash !== `#${viewName}`) {
      history.replaceState(null, "", `#${viewName}`);
    }
    renderActiveView();
    if (state.embedMode) {
      setTimeout(notifyParentHeight, 30);
    } else {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }

  function openDateInToday(dateStr) {
    state.date = dateStr;
    const d = parseDateStr(dateStr);
    state.calYear = Math.min(2037, Math.max(2021, d.getFullYear()));
    state.calMonth = d.getMonth() + 1;
    state.curveSelectedDate = dateStr;
    state.selectedShichen = null;
    updateHeaderStatus();
    setView("today");
  }

  function openMonthInCurve(year, month) {
    state.calYear = Math.min(2037, Math.max(2021, Number(year)));
    state.calMonth = Math.min(12, Math.max(1, Number(month)));
    state.curveSelectedDate = null;
    setView("calendar");
  }

  function renderMissingEngine(container) {
    container.innerHTML = `<div class="section-block">
      <h1 class="section-title">引擎脚本尚未加载完成</h1>
      <p class="small muted" style="margin-top:8px;">请确认核心计算脚本已就绪并刷新页面。</p>
    </div>`;
  }

  function renderActiveView() {
    if (!state.unlocked) return;
    updateHeaderStatus();
    const map = {
      today: renderTodayView,
      calendar: renderCurveView,
      timeline: renderTimelineView,
      plans: renderPlansView,
    };
    const fn = map[state.view] || renderTodayView;
    const panel = document.getElementById(`view-${state.view}`);
    if (!panel) return;
    if (!enginesReady()) {
      renderMissingEngine(panel);
      return;
    }
    fn(panel);
  }

  function getLayerLabelText(layerKey, gz, bd) {
    if (layerKey === "ext") return "九运外应";
    if (gz && gz.length === 2 && window.BaziCalendar && window.BaziCalendar.TEN_GODS) {
      const stem = gz[0];
      if (window.BaziCalendar.TEN_GODS[stem]) return window.BaziCalendar.TEN_GODS[stem];
    }
    if (bd && bd.label && bd.label !== gz) return bd.label;
    return layerKey === "pers" ? "自身大运" : "";
  }

  function extractPillars(dayEval) {
    const p = dayEval.pillars || {};
    const lb = dayEval.layerBreakdowns || {};
    const sc = dayEval.scores || {};
    const w = dayEval.warmth || {};
    return [
      { key: "ext", name: "外运(10%)", gz: p.extLuck || (lb.ext && lb.ext.label) || "", warm: lb.ext ? Boolean(lb.ext.warm) : true, bd: lb.ext || null, score: sc.ext },
      { key: "pers", name: "大运(15%)", gz: p.persLuck || (lb.pers && lb.pers.label) || "", warm: lb.pers ? Boolean(lb.pers.warm) : Boolean(w.hasPFire), bd: lb.pers || null, score: sc.pers },
      { key: "year", name: "流年(20%)", gz: p.yearGz || (lb.year && lb.year.label) || "", warm: lb.year ? Boolean(lb.year.warm) : Boolean(w.hasYFire), bd: lb.year || null, score: sc.year },
      { key: "month", name: "流月(25%)", gz: p.monthGz || (lb.month && lb.month.label) || "", warm: lb.month ? Boolean(lb.month.warm) : Boolean(w.mWarm), bd: lb.month || null, score: sc.month },
      { key: "day", name: "流日(30%)", gz: p.dayGz || (lb.day && lb.day.label) || "", warm: lb.day ? Boolean(lb.day.warm) : Boolean(w.dWarm), bd: lb.day || null, score: sc.day },
    ];
  }

  function getTermSummary(pillars) {
    const parts = [];
    if (pillars.solarTerm) parts.push(pillars.solarTerm);
    const next = pillars.nextSolarTerm;
    if (next && typeof next === "object" && next.name) {
      parts.push(next.daysUntil != null ? `距${next.name} ${next.daysUntil}天` : `下节气 ${next.name}`);
    } else if (typeof next === "string" && next) {
      parts.push(`下节气 ${next}`);
    }
    return parts.join(" · ") || "节气已按天文黄经校准";
  }

  function getDailyPlanData(dateStr) {
    const plans = getPlans();
    const ym = dateStr.slice(0, 7);
    const planDay = (plans && plans.jan2027 && plans.jan2027.byDate && plans.jan2027.byDate[dateStr]) || null;
    const monthAnchor = (plans && plans.year2027 && Array.isArray(plans.year2027.months)
      ? plans.year2027.months.find((m) => m.key === ym)
      : null) || null;
    const customList = Array.isArray(state.todos.customDaily[dateStr]) ? state.todos.customDaily[dateStr] : [];
    return { planDay, monthAnchor, customList };
  }

  function renderTodoItemHtml(item, opts) {
    const checked = Boolean(state.todos.checks[item.id]);
    const isCustom = Boolean(opts && opts.custom);
    const dateKey = (opts && opts.dateKey) || "";
    const cat = item.category ? `<span class="todo-cat">${esc(item.category)}</span>` : "";
    return `<div class="todo-item${checked ? " is-done" : ""}">
      <input type="checkbox" data-todo-check="${esc(item.id)}"${checked ? " checked" : ""} aria-label="完成待办">
      <div class="todo-body">${cat}<span class="todo-text">${esc(item.text)}</span></div>
      ${isCustom ? `<button type="button" class="link-btn is-danger" data-del-custom-daily="${esc(item.id)}" data-custom-date="${esc(dateKey)}">删</button>` : ""}
    </div>`;
  }

  function renderMonthAnchorHtml(anchor) {
    if (!anchor) return "";
    const mkCol = (title, arr) => Array.isArray(arr) && arr.length
      ? `<div class="anchor-col"><h3>${title}</h3><ul>${arr.slice(0, 4).map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`
      : "";
    return `<div class="anchor-grid">
      ${mkCol(`${anchor.label} 核心主线`, anchor.workItems)}
      ${mkCol("投资与资金节点", anchor.investItems)}
      ${mkCol("生活与成长节点", anchor.nonInvestItems)}
    </div>`;
  }

  function renderElementLegend() {
    return `
      <span class="legend-item"><i class="legend-swatch" style="background:${ELEMENT_COLORS["火"]}"></i>火</span>
      <span class="legend-item"><i class="legend-swatch" style="background:${ELEMENT_COLORS["木"]}"></i>木</span>
      <span class="legend-item"><i class="legend-swatch" style="background:${ELEMENT_COLORS["土"]}"></i>土</span>
      <span class="legend-item"><i class="legend-swatch" style="background:${ELEMENT_COLORS["金"]}"></i>暖金</span>
      <span class="legend-item"><i class="legend-swatch cold-metal-fill"></i>失暖阴金</span>
      <span class="legend-item"><i class="legend-swatch" style="background:${ELEMENT_COLORS["水"]}"></i>水</span>
    `;
  }

  /* ===================== VIEW 1: 今日罗盘 ===================== */
  function renderTodayView(panel) {
    const profile = getProfile();
    const dayEval = window.BaziModel.evaluateDay(state.date, profile);
    const advice = window.LifeAdvisor.adviseDay(dayEval, profile);
    const scores = dayEval.scores || {};
    const warmth = dayEval.warmth || {};
    const pillars = dayEval.pillars || {};
    const layers = extractPillars(dayEval);
    const interactions = Array.isArray(dayEval.interactions) ? dayEval.interactions : [];
    const synergies = Array.isArray(dayEval.synergies) ? dayEval.synergies : [];
    const shichens = Array.isArray(dayEval.shichenScores) ? dayEval.shichenScores : [];
    const domains = Array.isArray(advice.domains) ? advice.domains : [];
    const displayScore = formatScoreDisplay(scores.display != null ? scores.display : (scores.total || 0));
    const baseTotal = scores.baseTotal != null ? Number(scores.baseTotal) : (Number(scores.total || 0) - Number(scores.interactionAdj || 0) - Number(scores.synergyAdj || 0));
    const synergyAdj = Number(scores.synergyAdj || 0);
    const interactionAdj = Number(scores.interactionAdj || 0);
    const synEnabled = !(profile.synergyConfig && profile.synergyConfig.enabled === false);
    const isLuckSwitch = Boolean(pillars.isLuckSwitchDay || dayEval.isLuckSwitchDay);
    const { planDay, monthAnchor, customList } = getDailyPlanData(state.date);

    const layersHtml = layers.map((ly) => {
      const isExtThree = ly.key === "ext" && ly.gz.length > 2;
      const segs = ly.bd && ly.bd.segments;
      const gzHtml = isExtThree
        ? `<span style="color:${getColor(segs && segs[0] ? segs[0].el : "火")}">${esc(ly.gz)}</span>`
        : `<span style="color:${getColor(getElement(ly.gz[0]))}">${esc(ly.gz[0] || "")}</span><span style="color:${getColor(getElement(ly.gz[1]))}">${esc(ly.gz[1] || "")}</span>`;
      const subText = getLayerLabelText(ly.key, ly.gz, ly.bd);
      const cls = ly.key === "day" ? "layer-col is-day" : "layer-col";
      const contrib = ly.bd && ly.bd.weighted != null ? ly.bd.weighted : ly.score;
      const barHtml = Array.isArray(segs) && segs.length
        ? renderSegmentsHtml(segs, `${ly.gz} 加权分 ${fmtSigned(contrib, 2)}`, true)
        : renderSegmentsHtml(splitSegmentsForGz(ly.gz, Boolean(ly.warm)), ly.gz, true);
      return `<div class="${cls}">
        <div class="layer-top"><span>${esc(ly.name)}</span><span class="layer-temp">${ly.warm ? "暖" : "寒"}</span></div>
        <div class="layer-gz-row">
          <div class="layer-gz">${gzHtml}</div>
          <span class="layer-score">${esc(fmtSigned(contrib, 2))}</span>
        </div>
        ${barHtml}
        <div class="layer-meta"><span>${esc(subText)}</span></div>
      </div>`;
    }).join("");

    const domainsHtml = domains.map((dm) => {
      const tone = ["good", "steady", "caution", "risk"].includes(dm.tone) ? dm.tone : "steady";
      const dScore = dm.score != null ? fmtSigned(dm.score, 1) : "";
      const actionLine = [dm.advice, dm.pitfall ? `忌：${dm.pitfall}` : ""].filter(Boolean).join(" ");
      return `<article class="domain-tile tone-${tone} is-compact">
        <div class="domain-head">
          <h3 class="domain-name">${esc(dm.name)}</h3>
          <span class="domain-metric">${esc(dm.toneLabel || "")}${dScore ? ` ${esc(dScore)}` : ""}</span>
        </div>
        <div class="domain-compact-row"><span class="domain-label">状态</span>${esc(dm.phenomenon)}</div>
        <div class="domain-compact-row"><span class="domain-label">动作</span>${esc(actionLine)}</div>
      </article>`;
    }).join("");

    const dayPlanItems = (planDay && Array.isArray(planDay.items) ? planDay.items : []).map((it) => renderTodoItemHtml(it)).join("");
    const customItems = customList.map((it) => renderTodoItemHtml(it, { custom: true, dateKey: state.date })).join("");
    const todoBodyHtml = (dayPlanItems || customItems)
      ? `<div class="todo-list">${dayPlanItems}${customItems}</div>`
      : `<div class="empty-state">当日无预设细化待办，可在下方随时补充。</div>`;

    const synergiesHtml = synergies.length
      ? synergies.map((sy) => {
          const cat = ["positive", "warning", "danger"].includes(sy.category) ? sy.category : "warning";
          const typeLabel = SYNERGY_TYPE_LABELS[sy.type] || sy.type || "共振";
          const sources = Array.isArray(sy.sources) ? sy.sources.join(" + ") : (sy.sources || "");
          const deltaNum = Number(sy.delta || 0);
          const ampText = sy.amplifier != null && sy.amplifier !== ""
            ? (typeof sy.amplifier === "number" ? `放大倍率 ${sy.amplifier}x` : `${sy.amplifier}`)
            : "";
          return `<div class="synergy-row">
            <div class="synergy-type cat-${cat}">${esc(typeLabel)}</div>
            <div>
              <div class="synergy-head">
                <span class="synergy-title">${esc(sy.title || sy.id || "")}</span>
                ${ampText ? `<span class="synergy-amp">${esc(ampText)}</span>` : ""}
              </div>
              ${sources ? `<div class="synergy-sources">成局来源：${esc(sources)}</div>` : ""}
              ${sy.explanation ? `<div class="synergy-desc">${esc(sy.explanation)}</div>` : ""}
            </div>
            <div class="synergy-delta" style="color:${deltaNum < 0 ? "var(--fire)" : deltaNum > 0 ? "var(--wood)" : "var(--muted)"}">${esc(fmtSigned(deltaNum, 1))}</div>
          </div>`;
        }).join("")
      : `<div class="empty-state">${synEnabled ? "今日未跨柱成局（无三会方局、三合局、天干五合或通天通地共振放大）。" : "非线性共振模块当前已关闭。"}</div>`;

    const interactionsHtml = interactions.length
      ? interactions.map((it) => {
          const sev = String(it.severity || "").toLowerCase();
          const sevClass = sev === "positive" || sev === "good" ? " sev-good"
            : (sev === "high" || sev === "risk" ? " sev-high"
            : (sev === "warning" || sev === "warn" || sev === "caution" ? " sev-warn" : ""));
          const catLabel = CATEGORY_LABELS[it.category] || it.category || it.code || "作用";
          const palaces = Array.isArray(it.palaces) ? it.palaces.join(" / ") : (it.palaces || "");
          const deltaNum = Number(it.delta || 0);
          return `<div class="interaction-row">
            <div class="interaction-cat${sevClass}">${esc(catLabel)}</div>
            <div class="interaction-body">
              <strong>${esc(it.title || it.code || "")}</strong>${palaces ? ` <span class="small muted">${esc(palaces)}</span>` : ""}
              ${it.summary ? `<div class="interaction-detail">${esc(it.summary)}</div>` : ""}
            </div>
            <div class="interaction-delta" style="color:${deltaNum < 0 ? "var(--fire)" : deltaNum > 0 ? "var(--wood)" : "var(--muted)"}">${deltaNum === 0 ? "性质" : esc(fmtSigned(deltaNum, 1))}</div>
          </div>`;
        }).join("")
      : `<div class="empty-state">今日无明显刑冲合害穿触发，五层能量按底盘平稳运行。</div>`;

    const risksHtml = (advice.risks || []).map((r) => {
      const isHigh = r.severity === "high" || r.severity === "risk";
      const sevCls = isHigh ? " is-high" : (r.severity === "low" ? " is-low" : " is-med");
      return `<li class="compact-risk-item${sevCls}"><strong>${esc(r.title || "风险")}</strong>：${esc(r.detail || "")}</li>`;
    }).join("");
    const doHtml = (advice.doList || []).map((x) => `<li>${esc(x)}</li>`).join("");
    const avoidHtml = (advice.avoidList || []).map((x) => `<li>${esc(x)}</li>`).join("");

    const shichenSvg = buildShichenSvg(shichens, state.selectedShichen);
    const activeSc = shichens.find((s) => s.index === state.selectedShichen) || shichens.find((s) => s.best) || shichens[0];
    const bw = advice.bestWindows;
    const bestWinText = bw && typeof bw === "object" && !Array.isArray(bw)
      ? (bw.bestShichen ? bw.bestShichen.join("、") : (bw.bestSummary || ""))
      : (Array.isArray(bw) ? bw.join("、") : (bw || ""));
    const avoidWinText = bw && typeof bw === "object" && !Array.isArray(bw) && bw.avoidShichen
      ? bw.avoidShichen.join("、")
      : shichens.filter((s) => s.avoid).map((s) => `${s.label || s.branch + "时"} ${s.range || ""}`).join("、");
    const activeScName = activeSc ? (activeSc.label || `${activeSc.branch}时`) : "";
    const shortBestWin = bestWinText ? bestWinText.split("、")[0] : "辰巳午未";

    const isDayWarm = Boolean(warmth.mWarm && warmth.dWarm) || Number(scores.total || 0) >= 2.5;
    const fb = (getPlans() && getPlans().fireBoosters) || null;
    let fireBoostersHtml = "";
    if (fb && Array.isArray(fb.items) && fb.items.length) {
      const posItems = fb.items.filter((x) => Number(x.score || 0) >= 0);
      const negItems = fb.items.filter((x) => Number(x.score || 0) < 0);
      const posSum = posItems.reduce((acc, x) => acc + Number(x.score || 0), 0);
      const negSum = negItems.reduce((acc, x) => acc + Number(x.score || 0), 0);
      const netSum = posSum + negSum;
      const selItem = fb.items.find((x) => x.id === state.selectedRealityId) || fb.items[0];
      const selIsNeg = Number(selItem.score || 0) < 0;
      const chartImgSrc = (state.vaultAssets && state.vaultAssets.realityWuxingChart)
        || (!state.vaultMode && fb.chartImageSrc ? fb.chartImageSrc : "");
      const showImageMode = Boolean(chartImgSrc) && state.realityViewMode !== "interactive";
      const visualBodyHtml = showImageMode
        ? `<div class="reality-img-wrap"><img id="reality-chart-img" class="reality-chart-img" src="${esc(chartImgSrc)}" alt="${esc(fb.title || "环境五行图谱")}"></div>`
        : `<div class="reality-legend-row">
            <div class="chart-legend">${renderElementLegend()}</div>
            <span class="small muted">左偏扣分 · 零轴基准 · 右偏提分</span>
          </div>
          <div class="chart-scroll reality-chart-wrap">${buildRealityWuxingSvg(fb.items, selItem.id)}</div>
          <div class="reality-detail-bar${selIsNeg ? " is-neg" : " is-pos"}" role="status" aria-live="polite">
            <span class="reality-detail-score">${esc(fmtSigned(selItem.score, 1))}分</span>
            <div class="reality-detail-body">
              <strong>${esc(selItem.title || "")}</strong>
              <span class="reality-detail-meta">${esc(selItem.tag || "")} · ${esc(selItem.ratioText || "")}</span>
              <div class="reality-detail-text">${esc(selItem.detail || "")}</div>
            </div>
          </div>`;
      const probeExamples = Array.isArray(fb.probeExamples) && fb.probeExamples.length
        ? fb.probeExamples
        : ["深圳", "哈尔滨", "东京", "绿色", "游泳", "7楼"];
      const probeChipsHtml = probeExamples.map((ex) => `<button type="button" class="reality-probe-chip" data-probe-chip="${esc(ex)}">${esc(ex)}</button>`).join("");
      if (state.realityProbeQuery && window.LifeAdvisor && typeof window.LifeAdvisor.evaluateRealityFactor === "function") {
        state.realityProbeResult = window.LifeAdvisor.evaluateRealityFactor(
          state.realityProbeQuery,
          dayEval,
          profile,
          fb.items,
          state.realityProbeManualEl
        );
      }
      const probeResultHtml = state.realityProbeResult
        ? renderRealityProbeResultHtml(state.realityProbeResult)
        : `<div class="reality-probe-empty">输入任意地点、方位、行业、颜色、生肖、楼层或日常事项，即刻按当前命盘与今日干支判定吉凶分值。</div>`;
      fireBoostersHtml = `<section class="section-block fire-boosters-section">
          <div class="section-head reality-head">
            <div>
              <h2 class="section-title">🔥 ${esc(fb.title || "环境五行图谱")}</h2>
              ${fb.subtitle ? `<div class="section-meta" style="margin-top:3px;">${esc(fb.subtitle)}</div>` : ""}
            </div>
            <div class="reality-summary-pills">
              <span class="reality-pill is-pos">有利 ${posItems.length} 项 ${esc(fmtSigned(posSum, 1))}分</span>
              <span class="reality-pill is-neg">有害 ${negItems.length} 项 ${esc(fmtSigned(negSum, 1))}分</span>
              <span class="reality-pill is-net">净增益 ${esc(fmtSigned(netSum, 1))}分</span>
              ${chartImgSrc ? `<button type="button" class="reality-mode-btn" id="btn-toggle-reality-view">${showImageMode ? "切换交互明细" : "切回高清总图"}</button>` : ""}
            </div>
          </div>
          <div class="fire-day-banner${isDayWarm ? " is-warm" : " is-cold"}">
            <span class="fire-banner-lead">${isDayWarm ? "暖局顺推" : "寒局补火"}</span>
            <span>${esc(isDayWarm ? (fb.warmDayTip || "") : (fb.coldDayTip || ""))}</span>
          </div>
          ${visualBodyHtml}
          <div class="reality-probe-box">
            <div class="reality-probe-head">
              <h3 class="reality-probe-title">五行吉凶速测</h3>
              <span class="small muted">支持中英文输入 · 实时联动今日能量</span>
            </div>
            <form class="reality-probe-form" id="reality-probe-form">
              <input type="text" class="ctrl-input reality-probe-input" id="reality-probe-input" value="${esc(state.realityProbeQuery)}" placeholder="输入地点、方位、行业、颜色、生肖、楼层或日常事项（如：深圳、哈尔滨、绿色、7楼）..." autocomplete="off">
              <button type="submit" class="ctrl-btn is-primary">测算反馈</button>
              <button type="button" class="ctrl-btn" id="btn-probe-clear"${state.realityProbeQuery ? "" : " hidden"}>清空</button>
            </form>
            <div class="reality-probe-chips">${probeChipsHtml}</div>
            <div id="reality-probe-result" aria-live="polite">${probeResultHtml}</div>
          </div>
        </section>`;
    }

    const statusLine = [scores.tierLabel || "", warmth.statusLabel || (warmth.mWarm ? "暖局解冻" : "寒局防守")].filter(Boolean).join(" · ");
    const compactBreakdown = `底盘 ${fmtSigned(baseTotal, 1)} · 共振 ${fmtSigned(synergyAdj, 1)} · 作用 ${fmtSigned(interactionAdj, 1)}`;
    const metaParts = [advice.dayArchetype || "", getTermSummary(pillars), pillars.weekday || ""].filter(Boolean);
    const monthLine = monthAnchor ? `${monthAnchor.label}${monthAnchor.coreLine ? ` · ${monthAnchor.coreLine}` : ""}` : "";

    panel.innerHTML = `
      <div class="date-bar is-compact">
        <div class="date-nav-group">
          <button type="button" class="ctrl-btn" id="btn-prev-day" aria-label="前一天">&lt; 前一天</button>
          <input type="date" class="ctrl-input date-input" id="input-date" value="${esc(state.date)}" min="2017-01-01" max="2047-12-31">
          <button type="button" class="ctrl-btn" id="btn-today-day">今天</button>
          <button type="button" class="ctrl-btn" id="btn-next-day" aria-label="后一天">后一天 &gt;</button>
        </div>
      </div>

      <section class="today-summary is-compact">
        <div>
          <h1 class="today-headline">${esc(advice.headline || "今日能量罗盘")}</h1>
          <div class="today-subline">${metaParts.map((m) => `<span>${esc(m)}</span>`).join("")}</div>
          ${isLuckSwitch ? `<div class="luck-switch-notice">换运节点提示：今日正式交入新一步大运（${esc(pillars.persLuck || "")}），宜留意阶段节奏切换并沉淀关键决定。</div>` : ""}
        </div>
        <div class="score-readout is-compact">
          <div class="score-big" style="color:${scoreColor(scores.total)}">${esc(displayScore)}</div>
          <div class="score-status-line">${esc(statusLine)}</div>
          <div class="score-compact-breakdown">${esc(compactBreakdown)}</div>
        </div>
      </section>

      <div class="layers-grid is-compact" aria-label="五层八字能量拆解">${layersHtml}</div>

      <section class="section-block is-compact">
        <div class="section-head is-tight">
          <h2 class="section-title">六大生活维度指引</h2>
          <span class="section-meta">木顺 / 水稳 / 金缓 / 火警</span>
        </div>
        <div class="domains-grid is-compact">${domainsHtml}</div>
      </section>

      <section class="compact-action-grid">
        <div class="compact-action-pane is-do">
          <h2 class="editorial-subhead is-do">✓ 今日宜</h2>
          <ul class="compact-bullet-list">${doHtml}</ul>
        </div>
        <div class="compact-action-pane is-avoid">
          <h2 class="editorial-subhead is-avoid">✕ 今日慎</h2>
          ${risksHtml ? `<ul class="compact-risk-list">${risksHtml}</ul>` : ""}
          <ul class="compact-bullet-list">${avoidHtml}</ul>
        </div>
      </section>

      <section class="section-block is-compact">
        <div class="section-head is-tight">
          <h2 class="section-title">今日待办</h2>
          <span class="section-meta">${planDay && planDay.tag ? esc(planDay.tag) : "支持自定义追加"}</span>
        </div>
        ${todoBodyHtml}
        <form class="todo-add-row" id="today-todo-form">
          <input type="text" class="ctrl-input" id="today-todo-input" placeholder="添加 ${esc(state.date)} 自定义待办...">
          <button type="submit" class="ctrl-btn is-primary">添加待办</button>
        </form>
        ${monthLine ? `<div class="compact-anchor-bar">
          <span class="small muted">${esc(monthLine)}</span>
          <button type="button" class="link-btn" id="btn-goto-month-plan">查看完整月度规划 →</button>
        </div>` : ""}
      </section>

      <details class="tech-drawer" id="tech-drawer">
        <summary class="tech-drawer-summary">
          <span>底层拆解与十二时辰（共振 ${synergies.length} 项 · 刑冲 ${interactions.length} 项 · 首选时段 ${esc(shortBestWin)}）</span>
          <span class="tech-drawer-chevron" aria-hidden="true">展开</span>
        </summary>
        <div class="tech-drawer-body">
          <div class="tech-sub-block">
            <div class="section-head is-tight">
              <h3 class="section-title">合化 · 方局 · 通天通地（非线性共振）</h3>
              <span class="section-meta">${synEnabled ? `已启用 · 修正 ${esc(fmtSigned(synergyAdj, 1))} 分（上限 ±${esc(String((profile.synergyConfig && profile.synergyConfig.maxAdj) != null ? profile.synergyConfig.maxAdj : 4.5))}）` : "已关闭"}</span>
            </div>
            <div class="synergy-list">${synergiesHtml}</div>
          </div>

          <div class="tech-sub-block">
            <div class="section-head is-tight">
              <h3 class="section-title">今日触发的刑冲合害穿</h3>
              <span class="section-meta">作用修正 ${esc(fmtSigned(interactionAdj, 1))} 分</span>
            </div>
            <div class="interactions-list">${interactionsHtml}</div>
          </div>

          <div class="tech-sub-block">
            <div class="section-head is-tight">
              <h3 class="section-title">十二时辰能量分布</h3>
              <div class="chart-legend">${renderElementLegend()}</div>
            </div>
            <div class="chart-scroll">${shichenSvg}</div>
            <div class="shichen-windows">
              <span><strong>首选时段：</strong>${esc(bestWinText || "辰巳午未优先")}</span>
              <span><strong>回避时段：</strong>${esc(avoidWinText || "无极端凶时")}</span>
              ${activeSc ? `<span class="muted"><strong>${esc(activeScName)}(${esc(activeSc.gz || "")})：</strong>${esc(activeSc.tip || "")}</span>` : ""}
            </div>
          </div>
        </div>
      </details>

      ${fireBoostersHtml}
    `;

    bindTodayEvents(panel, Boolean(monthAnchor));
  }

  function bindTodayEvents(panel, hasMonthAnchor) {
    document.getElementById("btn-prev-day").addEventListener("click", () => openDateInToday(shiftDate(state.date, -1)));
    document.getElementById("btn-next-day").addEventListener("click", () => openDateInToday(shiftDate(state.date, 1)));
    document.getElementById("btn-today-day").addEventListener("click", () => openDateInToday(getInitialDate()));
    document.getElementById("input-date").addEventListener("change", (e) => {
      if (e.target.value) openDateInToday(e.target.value);
    });

    const gotoPlanBtn = document.getElementById("btn-goto-month-plan");
    if (gotoPlanBtn) {
      gotoPlanBtn.addEventListener("click", () => {
        state.planTab = hasMonthAnchor ? "y2027" : "daily";
        safeWriteStorage(STORAGE_KEYS.planTab, state.planTab);
        setView("plans");
      });
    }

    const drawer = document.getElementById("tech-drawer");
    if (drawer) {
      drawer.addEventListener("toggle", () => {
        const chev = drawer.querySelector(".tech-drawer-chevron");
        if (chev) chev.textContent = drawer.open ? "收起" : "展开";
        if (state.embedMode) setTimeout(notifyParentHeight, 30);
      });
    }

    const realityToggleBtn = document.getElementById("btn-toggle-reality-view");
    if (realityToggleBtn) {
      realityToggleBtn.addEventListener("click", () => {
        state.realityViewMode = state.realityViewMode === "interactive" ? "image" : "interactive";
        renderTodayView(panel);
        if (state.embedMode) setTimeout(notifyParentHeight, 30);
      });
    }

    const realityImg = document.getElementById("reality-chart-img");
    if (realityImg && state.embedMode) {
      realityImg.addEventListener("load", () => setTimeout(notifyParentHeight, 30));
    }

    panel.querySelectorAll("[data-reality-id]").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedRealityId = node.dataset.realityId;
        renderTodayView(panel);
        if (state.embedMode) setTimeout(notifyParentHeight, 30);
      });
    });

    const probeForm = document.getElementById("reality-probe-form");
    const probeInput = document.getElementById("reality-probe-input");
    const probeClear = document.getElementById("btn-probe-clear");
    const probeResultEl = document.getElementById("reality-probe-result");
    const runRealityProbe = (rawVal, manualEl) => {
      const q = String(rawVal == null ? "" : rawVal).trim();
      state.realityProbeQuery = q;
      state.realityProbeManualEl = manualEl || "";
      if (probeClear) probeClear.hidden = !q;
      if (!probeResultEl) return;
      if (!q && !state.realityProbeManualEl) {
        state.realityProbeResult = null;
        probeResultEl.innerHTML = `<div class="reality-probe-empty">输入任意地点、方位、行业、颜色、生肖、楼层或日常事项，即刻按当前命盘与今日干支判定吉凶分值。</div>`;
        if (state.embedMode) setTimeout(notifyParentHeight, 30);
        return;
      }
      if (!window.LifeAdvisor || typeof window.LifeAdvisor.evaluateRealityFactor !== "function") {
        probeResultEl.innerHTML = `<div class="reality-probe-empty">当前引擎暂未包含速测模块，请刷新页面后重试。</div>`;
        return;
      }
      const profile = getProfile();
      const dayEval = window.BaziModel.evaluateDay(state.date, profile);
      const fb = (getPlans() && getPlans().fireBoosters) || {};
      const res = window.LifeAdvisor.evaluateRealityFactor(q, dayEval, profile, fb.items || [], state.realityProbeManualEl);
      state.realityProbeResult = res;
      probeResultEl.innerHTML = renderRealityProbeResultHtml(res);
      if (state.embedMode) setTimeout(notifyParentHeight, 30);
    };

    if (probeForm && probeInput) {
      probeForm.addEventListener("submit", (e) => {
        e.preventDefault();
        runRealityProbe(probeInput.value, "");
      });
    }
    if (probeClear && probeInput) {
      probeClear.addEventListener("click", () => {
        probeInput.value = "";
        runRealityProbe("", "");
        probeInput.focus();
      });
    }
    panel.querySelectorAll("[data-probe-chip]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const val = chip.dataset.probeChip || "";
        if (probeInput) probeInput.value = val;
        runRealityProbe(val, "");
      });
    });
    if (probeResultEl) {
      probeResultEl.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-probe-manual]");
        if (!btn) return;
        const el = btn.dataset.probeManual || "";
        runRealityProbe(probeInput ? probeInput.value : state.realityProbeQuery, el);
      });
    }

    panel.querySelectorAll("[data-shichen-idx]").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedShichen = Number(node.dataset.shichenIdx);
        renderTodayView(panel);
        const nextDrawer = document.getElementById("tech-drawer");
        if (nextDrawer) {
          nextDrawer.open = true;
          const chev = nextDrawer.querySelector(".tech-drawer-chevron");
          if (chev) chev.textContent = "收起";
        }
        if (state.embedMode) setTimeout(notifyParentHeight, 30);
      });
    });

    bindTodoCheckboxes(panel, () => renderTodayView(panel));

    const form = document.getElementById("today-todo-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const inp = document.getElementById("today-todo-input");
        const text = (inp.value || "").trim();
        if (!text) return;
        if (!Array.isArray(state.todos.customDaily[state.date])) {
          state.todos.customDaily[state.date] = [];
        }
        state.todos.customDaily[state.date].push({
          id: `cd_${state.date}_${Date.now()}`,
          category: "自定",
          text,
        });
        await persistTodos();
        showToast("已添加今日待办");
        renderTodayView(panel);
      });
    }
  }

  function bindTodoCheckboxes(container, onRerender) {
    container.querySelectorAll("[data-todo-check]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        const id = cb.dataset.todoCheck;
        if (cb.checked) state.todos.checks[id] = true;
        else delete state.todos.checks[id];
        await persistTodos();
        const row = cb.closest(".todo-item");
        if (row) row.classList.toggle("is-done", cb.checked);
      });
    });

    container.querySelectorAll("[data-del-custom-daily]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.delCustomDaily;
        const dt = btn.dataset.customDate;
        const list = state.todos.customDaily[dt] || [];
        state.todos.customDaily[dt] = list.filter((x) => x && x.id !== id);
        delete state.todos.checks[id];
        await persistTodos();
        showToast("已删除自定义待办");
        if (onRerender) onRerender();
      });
    });
  }

  function renderRealityProbeResultHtml(res) {
    if (!res) return "";
    const isUnknown = res.confidence === "manual" || res.score == null;
    const toneCls = isUnknown ? "is-manual" : (res.score >= 0.7 ? "is-pos" : (res.score <= -0.7 ? "is-neg" : "is-neutral"));
    const scoreText = isUnknown ? "待定" : `${fmtSigned(res.score, 1)}分`;
    const segs = Array.isArray(res.segments) && res.segments.length ? res.segments : [];
    let barHtml = "";
    if (!isUnknown && segs.length) {
      const magPct = Math.min(100, (Math.abs(res.score) / 3.0) * 100);
      const halfLeft = res.score < 0 ? 50 - magPct * 0.5 : 50;
      const fillW = Math.max(2, magPct * 0.5);
      const segDivs = segs.map((s) => {
        const wPct = Math.round(Number(s.frac || 0) * 1000) / 10;
        const colCls = s.yinMetal ? " cold-metal-fill" : "";
        const styleBg = s.yinMetal ? "" : `background:${getColor(s.el || "土")};`;
        return `<span class="probe-seg${colCls}" style="width:${wPct}%;${styleBg}"></span>`;
      }).join("");
      barHtml = `<div class="reality-probe-bar-row">
        <span class="probe-axis-label">不利 -3</span>
        <div class="reality-probe-bar-track" aria-hidden="true">
          <span class="probe-zero-line"></span>
          <span class="probe-bar-fill" style="left:${halfLeft.toFixed(1)}%;width:${fillW.toFixed(1)}%;">${segDivs}</span>
        </div>
        <span class="probe-axis-label">有利 +3</span>
        <span class="probe-ratio-text">${esc(res.ratioText || "")}</span>
      </div>`;
    }
    const manualChoices = ["火", "木", "土", "暖金", "阴金", "水"];
    const manualHtml = (isUnknown || res.confidence === "medium")
      ? `<div class="reality-probe-manual-row">
          <span class="small muted">${isUnknown ? "手选属性立即测算：" : "若属性判断有偏，可手动重选："}</span>
          <div class="reality-probe-manual-btns">
            ${manualChoices.map((el) => `<button type="button" class="reality-probe-chip" data-probe-manual="${esc(el)}">${esc(el)}</button>`).join("")}
          </div>
        </div>`
      : "";
    return `<div class="reality-probe-card ${toneCls}">
      <div class="reality-probe-top">
        <div class="reality-probe-title-wrap">
          <span class="reality-probe-verdict">${esc(res.verdictLabel || "")}</span>
          <strong class="reality-probe-matched">${esc(res.matchedLabel || res.query || "")}</strong>
        </div>
        <div class="reality-probe-right">
          <span class="reality-probe-badge">${esc(res.category || "")} · ${esc(res.confidenceLabel || "")}</span>
          <span class="reality-probe-score">${esc(scoreText)}</span>
        </div>
      </div>
      ${barHtml}
      <div class="reality-probe-details">
        <p><span class="domain-label">命理判定</span>${esc(res.reason || "")}</p>
        ${res.actionTip ? `<p><span class="domain-label">实操建议</span>${esc(res.actionTip)}</p>` : ""}
        ${res.todayContext ? `<p><span class="domain-label">今日联动</span>${esc(res.todayContext)}</p>` : ""}
        ${res.compareNote ? `<p class="probe-compare-note"><span class="domain-label">基准对照</span>${esc(res.compareNote)}</p>` : ""}
      </div>
      ${manualHtml}
    </div>`;
  }

  function buildRealityWuxingSvg(items, selectedId) {
    if (!Array.isArray(items) || !items.length) return `<div class="empty-state">暂无环境五行数据</div>`;
    const posItems = items.filter((x) => Number(x.score || 0) >= 0).sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
    const negItems = items.filter((x) => Number(x.score || 0) < 0).sort((a, b) => Number(a.score || 0) - Number(b.score || 0));
    const W = 1100;
    const x0 = 656;
    const maxScale = 3.0;
    const halfW = 240;
    const rowH = 36;
    const barH = 20;
    const topY = 48;
    const gapY = negItems.length ? 40 : 0;
    const rowsH = posItems.length * rowH + gapY + negItems.length * rowH;
    const H = topY + rowsH + 18;

    const ticks = [-3, -2, -1, 0, 1, 2, 3];
    const gridHtml = ticks.map((tv) => {
      const tx = x0 + (tv / maxScale) * halfW;
      const isZero = tv === 0;
      return `<line x1="${tx.toFixed(1)}" y1="${topY - 8}" x2="${tx.toFixed(1)}" y2="${H - 12}" stroke="${isZero ? "#F4F7F2" : "rgba(128,206,168,0.18)"}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? "" : "3,4"}"></line>
        <text x="${tx.toFixed(1)}" y="${topY - 14}" text-anchor="middle" font-size="11" font-weight="${isZero ? "700" : "500"}" fill="${isZero ? "#F4F7F2" : "#9FC0AE"}">${isZero ? "0" : fmtSigned(tv, 1)}</text>`;
    }).join("");

    const headZones = `
      <text x="${x0 - halfW * 0.52}" y="18" text-anchor="middle" font-size="11.5" font-weight="700" fill="#E85A42">◀ 有害泄耗（扣分项）</text>
      <text x="${x0 + halfW * 0.52}" y="18" text-anchor="middle" font-size="11.5" font-weight="700" fill="#38C486">有利增益（提分项）▶</text>
      <text x="14" y="18" text-anchor="start" font-size="11.5" font-weight="600" fill="#9FC0AE">现实项目 · 分类</text>
      <text x="${W - 14}" y="18" text-anchor="end" font-size="11.5" font-weight="600" fill="#9FC0AE">五行占比</text>
    `;

    const drawRow = (item, cy) => {
      const sc = Number(item.score || 0);
      const isNeg = sc < 0;
      const barLen = Math.max(8, (Math.min(maxScale, Math.abs(sc)) / maxScale) * halfW);
      const barStart = isNeg ? x0 - barLen : x0;
      const y = cy - barH / 2;
      const isSel = item.id === selectedId;
      const segs = Array.isArray(item.segments) && item.segments.length ? item.segments : [{ el: item.el || "火", frac: 1 }];

      let cursor = barStart;
      const segRects = segs.map((seg, i) => {
        const w = i === segs.length - 1 ? (barStart + barLen - cursor) : barLen * Number(seg.frac || 0);
        const rx = segs.length === 1 ? 3 : 0;
        const fill = seg.yinMetal ? "url(#hatch-cold-metal)" : getColor(seg.el || "土");
        const rect = `<rect x="${cursor.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, w).toFixed(1)}" height="${barH}" fill="${fill}" rx="${rx}"></rect>`;
        cursor += w;
        return rect;
      }).join("");

      const scoreX = isNeg ? barStart - 7 : barStart + barLen + 7;
      const scoreAnchor = isNeg ? "end" : "start";
      const scoreCol = isNeg ? "#E85A42" : "#38C486";
      const rowBg = isSel ? "rgba(240,180,59,0.12)" : "transparent";
      const selStroke = isSel ? "#F0B43B" : "rgba(244,247,242,0.14)";

      return `<g class="reality-bar-hit${isSel ? " is-selected" : ""}" data-reality-id="${esc(item.id || "")}">
        <rect class="reality-row-bg" x="4" y="${(cy - rowH / 2 + 1).toFixed(1)}" width="${W - 8}" height="${rowH - 2}" rx="4" fill="${rowBg}" stroke="${isSel ? "rgba(240,180,59,0.42)" : "transparent"}" stroke-width="1"></rect>
        <text x="14" y="${(cy + 4).toFixed(1)}" font-size="12" font-weight="${isSel ? "700" : "500"}" fill="#F4F7F2">${esc(item.title || "")}</text>
        <text x="352" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${isNeg ? "#E88B7A" : "#8CCEB1"}">${esc(item.tag || "")}</text>
        ${segRects}
        <rect x="${barStart.toFixed(1)}" y="${y.toFixed(1)}" width="${barLen.toFixed(1)}" height="${barH}" fill="none" stroke="${selStroke}" stroke-width="${isSel ? 1.5 : 0.7}" rx="2"></rect>
        <text x="${scoreX.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="${scoreAnchor}" font-size="11.5" font-weight="700" fill="${scoreCol}">${esc(fmtSigned(sc, 1))}分</text>
        <text x="${W - 14}" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#C4D8CC">${esc(item.ratioText || "")}</text>
      </g>`;
    };

    let curY = topY + rowH / 2;
    const posSvg = posItems.map((it) => {
      const s = drawRow(it, curY);
      curY += rowH;
      return s;
    }).join("");

    let sepSvg = "";
    if (negItems.length) {
      const lineY = curY - rowH / 2 + gapY / 2;
      sepSvg = `<line x1="12" y1="${lineY.toFixed(1)}" x2="${W - 12}" y2="${lineY.toFixed(1)}" stroke="rgba(232,90,66,0.38)" stroke-width="1" stroke-dasharray="5,4"></line>
        <text x="14" y="${(lineY + 12).toFixed(1)}" font-size="10.5" font-weight="700" fill="#E85A42">以下为有害泄耗项（须主动规避或减量）</text>`;
      curY += gapY;
    }

    const negSvg = negItems.map((it) => {
      const s = drawRow(it, curY);
      curY += rowH;
      return s;
    }).join("");

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg reality-svg" role="img" aria-label="环境五行双向打分图">
      ${svgPatternDefs()}
      <rect x="0" y="0" width="${W}" height="${H}" fill="rgba(12,28,21,0.55)" rx="6"></rect>
      ${headZones}
      ${gridHtml}
      ${posSvg}
      ${sepSvg}
      ${negSvg}
    </svg>`;
  }

  function buildShichenSvg(shichens, selectedIdx) {
    if (!shichens.length) return `<div class="empty-state">暂无时辰数据</div>`;
    const W = 920;
    const H = 236;
    const padL = 44;
    const padR = 16;
    const padT = 30;
    const padB = 58;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const vals = shichens.map((s) => Number(s.score || 0));
    const maxAbs = Math.max(4, ...vals.map((v) => Math.abs(v))) * 1.18;
    const zeroY = padT + innerH / 2;
    const slotW = innerW / shichens.length;
    const barW = Math.min(44, slotW * 0.62);

    const gridHtml = [maxAbs * 0.5, 0, -maxAbs * 0.5].map((gv) => {
      const y = zeroY - (gv / maxAbs) * (innerH / 2);
      const isZero = Math.abs(gv) < 0.001;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isZero ? "#9FC0AE" : "rgba(128,206,168,0.20)"}" stroke-width="${isZero ? 1.2 : 1}" stroke-dasharray="${isZero ? "" : "3,3"}"></line>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#9FC0AE">${isZero ? "0" : fmtSigned(gv, 1)}</text>`;
    }).join("");

    const barsHtml = shichens.map((s, idx) => {
      const sc = Number(s.score || 0);
      const cx = padL + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const barH = Math.max(3, (Math.abs(sc) / maxAbs) * (innerH / 2));
      const y = sc >= 0 ? zeroY - barH : zeroY;
      const gz = s.gz || "";
      const scName = s.label || `${s.branch}时`;
      const labelY = sc >= 0 ? y - 6 : y + barH + 13;
      const isSel = selectedIdx === s.index;
      const tagText = s.best ? "宜" : (s.avoid ? "慎" : "");
      const tagCol = s.best ? "#38C486" : "#E85A42";
      const segsSvg = renderBarSegmentsSvg(x, y, barW, barH, sc >= 0, s.segments, gz, Boolean(s.warm));

      return `<g class="chart-bar-hit${isSel ? " is-selected" : ""}" data-shichen-idx="${s.index}">
        <rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 10}" width="${(slotW - 4).toFixed(1)}" height="${innerH + 54}" fill="transparent"></rect>
        ${segsSvg}
        <rect class="bar-outline" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="none" stroke="${isSel ? "#F4F7F2" : "transparent"}" stroke-width="1.6" rx="1"></rect>
        <text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${scoreColor(sc)}">${esc(formatScoreDisplay(s.display != null ? s.display : sc))}</text>
        <text x="${cx.toFixed(1)}" y="${H - 36}" text-anchor="middle" font-size="12" font-weight="600" fill="#F4F7F2">${esc(scName)}</text>
        <text x="${cx.toFixed(1)}" y="${H - 21}" text-anchor="middle" font-size="11" fill="#9FC0AE">${esc(gz)}</text>
        ${tagText ? `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="${tagCol}">${tagText}</text>` : ""}
      </g>`;
    }).join("");

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="十二时辰能量双向柱状图">
      ${svgPatternDefs()}
      ${gridHtml}
      ${barsHtml}
    </svg>`;
  }

  /* ===================== VIEW 2: 月度曲线 ===================== */
  function renderCurveView(panel) {
    const profile = getProfile();
    const y = state.calYear;
    const m = state.calMonth;
    const rawDays = window.BaziCalendar.getMonthDays(y, m) || [];
    const points = rawDays.map((dInfo) => {
      const dateStr = typeof dInfo === "string" ? dInfo : (dInfo.date || dInfo.dateStr);
      const ev = window.BaziModel.evaluateDay(dateStr, profile);
      const sc = Number((ev.scores && ev.scores.total) || 0);
      const gz = (ev.pillars && ev.pillars.dayGz) || "";
      const br = gz[1] || "土";
      const dWarm = Boolean(ev.warmth && ev.warmth.dWarm);
      const curTerm = ev.pillars && ev.pillars.currentSolarTerm;
      const term = curTerm && curTerm.dateStr === dateStr ? curTerm.name : "";
      return {
        dateStr,
        dayNum: Number(dateStr.slice(8, 10)),
        gz,
        br,
        el: getElement(br),
        coldMetal: isColdMetalChar(br, dWarm),
        score: sc,
        display: formatScoreDisplay(ev.scores && ev.scores.display != null ? ev.scores.display : sc),
        tierLabel: (ev.scores && ev.scores.tierLabel) || "",
        term,
        isSwitch: Boolean(ev.pillars && ev.pillars.isLuckSwitchDay),
      };
    });

    const posCount = points.filter((p) => p.score >= 0).length;
    const negCount = points.length - posCount;
    const avgScore = points.length ? points.reduce((a, b) => a + b.score, 0) / points.length : 0;

    if (!state.curveSelectedDate || !points.some((p) => p.dateStr === state.curveSelectedDate)) {
      const matchToday = points.find((p) => p.dateStr === state.date);
      state.curveSelectedDate = (matchToday || points[0] || {}).dateStr || null;
    }
    const selPt = points.find((p) => p.dateStr === state.curveSelectedDate) || points[0];

    const yearOptions = [];
    for (let yr = 2021; yr <= 2037; yr++) {
      yearOptions.push(`<option value="${yr}"${yr === y ? " selected" : ""}>${yr}年</option>`);
    }
    const monthOptions = [];
    for (let mo = 1; mo <= 12; mo++) {
      monthOptions.push(`<option value="${mo}"${mo === m ? " selected" : ""}>${mo}月</option>`);
    }

    const ymKey = `${y}-${pad2(m)}`;
    const plans = getPlans();
    const monthAnchor = (plans && plans.year2027 && Array.isArray(plans.year2027.months)
      ? plans.year2027.months.find((item) => item.key === ymKey)
      : null) || null;

    const pillsHtml = points.map((p) => {
      const cls = `day-pill ${p.isSwitch ? "is-switch" : (p.score >= 0 ? "is-pos" : "is-neg")}${p.dateStr === state.curveSelectedDate ? " is-selected" : ""}`;
      return `<button type="button" class="${cls}" data-curve-day="${esc(p.dateStr)}">
        <span class="day-pill-num">${p.dayNum}日${p.term ? ` ${esc(p.term)}` : ""}</span>
        <span class="day-pill-gz">${esc(p.gz)}</span>
        <span class="day-pill-sc" style="color:${p.score >= 0 ? "var(--wood)" : "var(--water)"}">${esc(p.display)}</span>
      </button>`;
    }).join("");

    panel.innerHTML = `
      <section class="section-block">
        <div class="cal-toolbar">
          <div class="cal-controls">
            <h1 class="section-title" style="margin-right:8px;">月度曲线</h1>
            <button type="button" class="ctrl-btn" id="curve-prev">&lt; 上月</button>
            <select class="ctrl-select" id="curve-year" aria-label="选择年份">${yearOptions.join("")}</select>
            <select class="ctrl-select" id="curve-month" aria-label="选择月份">${monthOptions.join("")}</select>
            <button type="button" class="ctrl-btn" id="curve-next">下月 &gt;</button>
          </div>
          <div class="chart-legend">${renderElementLegend()}</div>
        </div>

        <div class="curve-summary-strip">
          <div class="curve-stat">
            <span class="curve-stat-label">正分（横轴上方 · 宜布局）</span>
            <span class="curve-stat-val" style="color:var(--wood);">${posCount}天</span>
          </div>
          <div class="curve-stat">
            <span class="curve-stat-label">负分（横轴下方 · 守防守）</span>
            <span class="curve-stat-val" style="color:var(--water);">${negCount}天</span>
          </div>
          <div class="curve-stat">
            <span class="curve-stat-label">本月日均得分</span>
            <span class="curve-stat-val" style="color:${avgScore >= 0 ? "var(--wood)" : "var(--water)"};">${esc(fmtSigned(avgScore, 1))}</span>
          </div>
        </div>

        <div class="chart-scroll">${buildZeroAxisCurveSvg(points, state.curveSelectedDate)}</div>

        ${selPt ? `<div class="curve-detail-bar">
          <div class="curve-detail-main">
            <strong>${esc(selPt.dateStr)} ${esc(selPt.gz)}日</strong>
            <span style="font-weight:700;color:${selPt.score >= 0 ? "var(--wood)" : "var(--water)"}">${esc(selPt.display)}分</span>
            <span>${selPt.score >= 0 ? "横轴上方：可大胆投资 / 积极布局" : "横轴下方：不要硬投 / 严守防守"}</span>
            <span class="muted">${esc(selPt.tierLabel)}${selPt.term ? ` · ${esc(selPt.term)}` : ""}${selPt.isSwitch ? " · 换运切换日" : ""}</span>
          </div>
          <button type="button" class="ctrl-btn is-primary" data-open-today="${esc(selPt.dateStr)}">打开今日罗盘</button>
        </div>` : ""}

        <div class="curve-day-strip">${pillsHtml}</div>
      </section>

      ${monthAnchor ? `<section class="section-block">
        <div class="section-head">
          <h2 class="section-title">${esc(monthAnchor.label)} 规划锚点（${esc(monthAnchor.gz || "")}）</h2>
          <span class="section-meta">${esc(monthAnchor.targetWan != null ? `目标净资产 ${monthAnchor.targetWan}万` : (monthAnchor.subtitle || ""))}</span>
        </div>
        <p class="small">${esc(monthAnchor.coreLine || "")}</p>
        ${renderMonthAnchorHtml(monthAnchor)}
      </section>` : ""}
    `;

    document.getElementById("curve-prev").addEventListener("click", () => {
      if (state.calMonth === 1) {
        if (state.calYear > 2021) { state.calYear -= 1; state.calMonth = 12; }
      } else state.calMonth -= 1;
      state.curveSelectedDate = null;
      renderCurveView(panel);
    });
    document.getElementById("curve-next").addEventListener("click", () => {
      if (state.calMonth === 12) {
        if (state.calYear < 2037) { state.calYear += 1; state.calMonth = 1; }
      } else state.calMonth += 1;
      state.curveSelectedDate = null;
      renderCurveView(panel);
    });
    document.getElementById("curve-year").addEventListener("change", (e) => {
      state.calYear = Number(e.target.value);
      state.curveSelectedDate = null;
      renderCurveView(panel);
    });
    document.getElementById("curve-month").addEventListener("change", (e) => {
      state.calMonth = Number(e.target.value);
      state.curveSelectedDate = null;
      renderCurveView(panel);
    });
    panel.querySelectorAll("[data-curve-day]").forEach((el) => {
      el.addEventListener("click", () => {
        state.curveSelectedDate = el.dataset.curveDay;
        renderCurveView(panel);
      });
    });
    panel.querySelectorAll("[data-open-today]").forEach((btn) => {
      btn.addEventListener("click", () => openDateInToday(btn.dataset.openToday));
    });
  }

  /* Pure SVG zero-axis curve split strictly by zero crossings: wood green above 0, water blue below 0, NO black line! */
  function buildZeroAxisCurveSvg(points, selectedDate) {
    if (!points.length) return `<div class="empty-state">暂无月度数据</div>`;
    const W = 980;
    const H = 310;
    const padL = 48;
    const padR = 20;
    const padT = 26;
    const padB = 46;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const maxAbs = Math.max(4, ...points.map((p) => Math.abs(p.score))) * 1.18;
    const zeroY = padT + innerH / 2;

    const xOf = (idx) => padL + (points.length > 1 ? (idx / (points.length - 1)) * innerW : innerW / 2);
    const yOf = (val) => zeroY - (val / maxAbs) * (innerH / 2);

    // Split segments cleanly at zero crossings so above-0 is strictly #38C486 and below-0 is strictly #589AD0.
    const posLines = [];
    const negLines = [];
    const posAreas = [];
    const negAreas = [];

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const x1 = xOf(i);
      const y1 = yOf(a.score);
      const x2 = xOf(i + 1);
      const y2 = yOf(b.score);

      if ((a.score >= 0 && b.score >= 0) || (a.score < 0 && b.score < 0)) {
        const line = `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${a.score >= 0 ? "#38C486" : "#589AD0"}" stroke-width="2.4" stroke-linecap="round"></line>`;
        const area = `<polygon points="${x1.toFixed(1)},${zeroY.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${zeroY.toFixed(1)}" fill="${a.score >= 0 ? "rgba(56,196,134,0.22)" : "rgba(88,154,208,0.20)"}"></polygon>`;
        if (a.score >= 0) { posLines.push(line); posAreas.push(area); }
        else { negLines.push(line); negAreas.push(area); }
      } else {
        const t = a.score / (a.score - b.score);
        const mx = x1 + (x2 - x1) * t;
        const firstPos = a.score >= 0;
        const c1 = firstPos ? "#38C486" : "#589AD0";
        const c2 = firstPos ? "#589AD0" : "#38C486";
        const f1 = firstPos ? "rgba(56,196,134,0.22)" : "rgba(88,154,208,0.20)";
        const f2 = firstPos ? "rgba(88,154,208,0.20)" : "rgba(56,196,134,0.22)";

        const l1 = `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${mx.toFixed(1)}" y2="${zeroY.toFixed(1)}" stroke="${c1}" stroke-width="2.4" stroke-linecap="round"></line>`;
        const l2 = `<line x1="${mx.toFixed(1)}" y1="${zeroY.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c2}" stroke-width="2.4" stroke-linecap="round"></line>`;
        const a1 = `<polygon points="${x1.toFixed(1)},${zeroY.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)} ${mx.toFixed(1)},${zeroY.toFixed(1)}" fill="${f1}"></polygon>`;
        const a2 = `<polygon points="${mx.toFixed(1)},${zeroY.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${zeroY.toFixed(1)}" fill="${f2}"></polygon>`;
        if (firstPos) { posLines.push(l1); posAreas.push(a1); negLines.push(l2); negAreas.push(a2); }
        else { negLines.push(l1); negAreas.push(a1); posLines.push(l2); posAreas.push(a2); }
      }
    }

    const gridYs = [maxAbs * 0.5, 0, -maxAbs * 0.5];
    const gridHtml = gridYs.map((gv) => {
      const y = yOf(gv);
      const isZero = Math.abs(gv) < 0.001;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isZero ? "#9FC0AE" : "rgba(128,206,168,0.20)"}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? "" : "3,3"}"></line>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#9FC0AE">${isZero ? "0" : fmtSigned(gv, 1)}</text>`;
    }).join("");

    const dotsHtml = points.map((p, idx) => {
      const cx = xOf(idx);
      const cy = yOf(p.score);
      const isSel = p.dateStr === selectedDate;
      const fill = p.coldMetal ? "url(#hatch-cold-metal)" : getColor(p.el);
      const labelStep = points.length > 25 ? 2 : 1;
      const showDayLabel = idx === 0 || idx === points.length - 1 || p.dayNum % labelStep === 1 || isSel;
      return `<g class="chart-bar-hit" data-curve-day="${esc(p.dateStr)}">
        <rect x="${(cx - innerW / points.length / 2).toFixed(1)}" y="${padT}" width="${(innerW / points.length).toFixed(1)}" height="${innerH + 34}" fill="transparent"></rect>
        ${isSel ? `<line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${padT + innerH}" stroke="${p.score >= 0 ? "#38C486" : "#589AD0"}" stroke-width="1" stroke-dasharray="3,3" opacity="0.65"></line>` : ""}
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isSel ? 6.5 : 4.2}" fill="${fill}" stroke="#0C1C15" stroke-width="${isSel ? 2 : 1.3}"></circle>
        ${isSel ? `<text x="${cx.toFixed(1)}" y="${(p.score >= 0 ? cy - 11 : cy + 18).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${p.score >= 0 ? "#38C486" : "#589AD0"}">${esc(p.display)}</text>` : ""}
        ${showDayLabel ? `<text x="${cx.toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="11" font-weight="${isSel ? "700" : "500"}" fill="${isSel ? "#F4F7F2" : "#9FC0AE"}">${p.dayNum}</text>` : ""}
        ${p.term ? `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="10" font-weight="600" fill="#38C486">${esc(p.term)}</text>` : ""}
      </g>`;
    }).join("");

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="月度投资与运势零轴走势曲线">
      ${svgPatternDefs()}
      <rect x="${padL}" y="${padT}" width="${innerW}" height="${(innerH / 2).toFixed(1)}" fill="rgba(56,196,134,0.08)"></rect>
      <rect x="${padL}" y="${zeroY.toFixed(1)}" width="${innerW}" height="${(innerH / 2).toFixed(1)}" fill="rgba(88,154,208,0.08)"></rect>
      <text x="${padL + 10}" y="${padT + 16}" font-size="12" font-weight="600" fill="#38C486">横轴上方（&gt; 0）· 可大胆投资 / 积极布局</text>
      <text x="${padL + 10}" y="${padT + innerH - 8}" font-size="12" font-weight="600" fill="#589AD0">横轴下方（&lt; 0）· 不要硬投 / 严守防守</text>
      ${gridHtml}
      ${posAreas.join("")}
      ${negAreas.join("")}
      ${posLines.join("")}
      ${negLines.join("")}
      ${dotsHtml}
    </svg>`;
  }

  /* ===================== VIEW 3: 年度与大运 ===================== */
  function renderTimelineView(panel) {
    const profile = getProfile();
    const yearSeries = window.BaziModel.evaluateYearSeries(2021, 2037, profile) || [];
    const empYears = window.BaziModel.EMPIRICAL_YEARS || {};
    const emp2026Months = window.BaziModel.EMPIRICAL_2026_MONTHS || {};
    const m2027 = window.BaziModel.evaluateYearMonths(2027, profile) || [];
    const m2026 = window.BaziModel.evaluateYearMonths(2026, profile) || [];
    const extraYear = state.selectedYear && state.selectedYear !== 2026 && state.selectedYear !== 2027 ? state.selectedYear : null;
    const mExtra = extraYear ? (window.BaziModel.evaluateYearMonths(extraYear, profile) || []) : [];
    const plans = getPlans();
    const planMonths = (plans && plans.year2027 && Array.isArray(plans.year2027.months)) ? plans.year2027.months : [];

    panel.innerHTML = `
      <section class="section-block">
        <div class="section-head">
          <h1 class="section-title">2017至2047 双轨大运时间轴</h1>
          <div class="chart-legend">${renderElementLegend()}</div>
        </div>
        <div class="chart-scroll">${buildLuckTimelineSvg()}</div>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">2021至2037 年度穷通调候得分</h2>
          <span class="section-meta">点击任意年份查看该年12个月（默认同时展示 2027 与 2026）</span>
        </div>
        <div class="chart-scroll">${buildYearSeriesSvg(yearSeries, empYears, state.selectedYear)}</div>
      </section>

      ${extraYear ? `<section class="section-block">
        <div class="section-head">
          <h2 class="section-title">${extraYear}年 12个月穷通走势</h2>
          <span class="section-meta">点击柱条可打开对应月份的月度曲线</span>
        </div>
        <div class="chart-scroll">${buildMonthSeriesSvg(extraYear, mExtra, emp2026Months, [])}</div>
      </section>` : ""}

      <div class="compact-chart-grid">
        <section class="section-block">
          <div class="section-head">
            <h2 class="section-title">2027 丁未换运年 · 12 个月走势与规划节点</h2>
            <span class="section-meta">${plans && plans.year2027 ? `净资产目标 ${plans.year2027.netWorthStartWan}万 → ${plans.year2027.netWorthTargetWan}万` : "点击柱条打开月度曲线"}</span>
          </div>
          <div class="chart-scroll">${buildMonthSeriesSvg(2027, m2027, emp2026Months, planMonths)}</div>
        </section>

        <section class="section-block">
          <div class="section-head">
            <h2 class="section-title">2026 丙午年 · 12 个月实盘收益与 α% 对照</h2>
            <span class="section-meta">已叠加实盘月度收益与超额 α%，点击柱条打开月度曲线</span>
          </div>
          <div class="chart-scroll">${buildMonthSeriesSvg(2026, m2026, emp2026Months, [])}</div>
        </section>
      </div>
    `;

    panel.querySelectorAll("[data-year-bar]").forEach((el) => {
      el.addEventListener("click", () => {
        const yr = Number(el.dataset.yearBar);
        state.selectedYear = yr === state.selectedYear ? null : yr;
        renderTimelineView(panel);
      });
    });

    panel.querySelectorAll("[data-month-bar]").forEach((el) => {
      el.addEventListener("click", () => {
        openMonthInCurve(Number(el.dataset.monthYear), Number(el.dataset.monthBar));
      });
    });
  }

  function buildLuckTimelineSvg() {
    const W = 980;
    const H = 190;
    const padL = 86;
    const padR = 24;
    const start = 2017;
    const end = 2047;
    const xOf = (yr) => padL + ((yr - start) / (end - start)) * (W - padL - padR);

    // Derive external & personal tracks dynamically from BaziCalendar so zero personal dates are hardcoded in app.js.
    const extTrack = [];
    let curExt = null;
    for (let yr = start; yr <= end; yr++) {
      const label = window.BaziCalendar.getExternalLuck ? window.BaziCalendar.getExternalLuck(yr) : "";
      if (!curExt || curExt.gz !== label) {
        if (curExt) curExt.end = yr;
        curExt = { gz: label, el: getElement(label[label.length - 1] || "火"), start: yr, end: end };
        extTrack.push(curExt);
      }
    }

    const rawPers = (window.BaziCalendar.PERSONAL_LUCKS || []).map((lk) => {
      const s = Number(lk.start.slice(0, 4)) + (Number(lk.start.slice(5, 7)) - 1) / 12 + Number(lk.start.slice(8, 10)) / 365;
      const e = Number(lk.end.slice(0, 4)) + (Number(lk.end.slice(5, 7)) - 1) / 12 + Number(lk.end.slice(8, 10)) / 365;
      return { gz: lk.gz, start: Math.max(start, s), end: Math.min(end, e), switchYear: s };
    }).filter((lk) => lk.end > start && lk.start < end);

    function drawTrack(items, y, h, label, warmFn) {
      const segs = items.map((it) => {
        const x1 = xOf(it.start);
        const x2 = xOf(it.end);
        const w = Math.max(24, x2 - x1 - 2);
        const inner = it.el
          ? `<rect x="${x1.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" fill="${getColor(it.el)}" rx="2"></rect>`
          : (() => {
              const stH = Math.round(h * 0.3);
              const brH = h - stH;
              const warm = warmFn(it.gz);
              return `<rect x="${x1.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${stH}" fill="${scoreFill(it.gz[0], warm)}" rx="2"></rect>
                <rect x="${x1.toFixed(1)}" y="${y + stH}" width="${w.toFixed(1)}" height="${brH}" fill="${scoreFill(it.gz[1], warm)}" rx="2"></rect>`;
            })();
        return `<g>
          ${inner}
          <text x="${(x1 + w / 2).toFixed(1)}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="13.5" font-weight="700" fill="#FFFFFF" style="paint-order:stroke;stroke:rgba(29,32,38,0.55);stroke-width:3px;">${esc(it.gz)}</text>
        </g>`;
      }).join("");
      return `<text x="${padL - 12}" y="${y + h / 2 + 5}" text-anchor="end" font-size="12.5" font-weight="600" fill="#F4F7F2">${label}</text>${segs}`;
    }

    const ticks = [2017, 2022, 2027, 2032, 2037, 2042, 2047].map((yr) => {
      const x = xOf(yr);
      return `<line x1="${x.toFixed(1)}" y1="28" x2="${x.toFixed(1)}" y2="152" stroke="rgba(128,206,168,0.20)" stroke-width="1"></line>
        <text x="${x.toFixed(1)}" y="172" text-anchor="middle" font-size="12" fill="#9FC0AE">${yr}</text>`;
    }).join("");

    const nextSwitch = rawPers.find((lk) => lk.switchYear > 2027 && lk.switchYear < 2029);
    const markerX = nextSwitch ? xOf(nextSwitch.switchYear) : xOf(2027.95);
    const nowX = xOf(2027.0);

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="双轨大运时间轴">
      ${svgPatternDefs()}
      ${ticks}
      ${drawTrack(extTrack, 38, 44, "外部大运", () => false)}
      ${drawTrack(rawPers, 98, 44, "自身大运", (gz) => gz.includes("巳") || gz.includes("午"))}
      <line x1="${nowX.toFixed(1)}" y1="24" x2="${nowX.toFixed(1)}" y2="154" stroke="#589AD0" stroke-width="1.4" stroke-dasharray="3,3"></line>
      <text x="${(nowX - 6).toFixed(1)}" y="18" text-anchor="end" font-size="11.5" font-weight="600" fill="#589AD0">2027.01</text>
      <line x1="${markerX.toFixed(1)}" y1="24" x2="${markerX.toFixed(1)}" y2="154" stroke="#E85A42" stroke-width="1.8" stroke-dasharray="4,3"></line>
      <text x="${(markerX + 5).toFixed(1)}" y="18" text-anchor="start" font-size="11.5" font-weight="700" fill="#E85A42">${nextSwitch ? `交${esc(nextSwitch.gz)}` : "换运节点"}</text>
    </svg>`;
  }

  function extractEmpiricalYearLabel(d, empYears, yr) {
    if (d && d.pnlWan != null) {
      const n = Number(d.pnlWan);
      if (Number.isFinite(n)) return `${n > 0 ? "+" : ""}${n.toFixed(1)}万`;
    }
    const raw = empYears[yr] != null ? empYears[yr] : empYears[String(yr)];
    if (raw == null) return "";
    if (typeof raw === "number") return `${raw > 0 ? "+" : ""}${raw.toFixed(1)}万`;
    if (typeof raw === "string") return raw;
    if (raw.pnlWan != null) return `${Number(raw.pnlWan) > 0 ? "+" : ""}${Number(raw.pnlWan).toFixed(1)}万`;
    return "";
  }

  function buildYearSeriesSvg(series, empYears, selectedYear) {
    if (!series.length) return `<div class="empty-state">暂无年度数据</div>`;
    const W = 980;
    const H = 290;
    const padL = 46;
    const padR = 16;
    const padT = 34;
    const padB = 72;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const vals = series.map((d) => Number(d.score != null ? d.score : d.total || 0));
    const maxAbs = Math.max(5, ...vals.map((v) => Math.abs(v))) * 1.22;
    const zeroY = padT + innerH / 2;
    const slotW = innerW / series.length;
    const barW = Math.min(34, slotW * 0.64);

    const gridHtml = [maxAbs * 0.5, 0, -maxAbs * 0.5].map((gv) => {
      const y = zeroY - (gv / maxAbs) * (innerH / 2);
      const isZero = Math.abs(gv) < 0.001;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isZero ? "#9FC0AE" : "rgba(128,206,168,0.20)"}" stroke-width="${isZero ? 1.2 : 1}" stroke-dasharray="${isZero ? "" : "3,3"}"></line>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#9FC0AE">${isZero ? "0" : fmtSigned(gv, 1)}</text>`;
    }).join("");

    const barsHtml = series.map((d, idx) => {
      const yr = Number(d.year);
      const sc = Number(d.score != null ? d.score : d.total || 0);
      const gz = d.gz || d.yearGz || "";
      const cx = padL + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const barH = Math.max(4, (Math.abs(sc) / maxAbs) * (innerH / 2));
      const y = sc >= 0 ? zeroY - barH : zeroY;
      const labelY = sc >= 0 ? y - 6 : y + barH + 13;
      const empText = extractEmpiricalYearLabel(d, empYears, yr);
      const isSel = yr === selectedYear;
      const segsSvg = renderBarSegmentsSvg(x, y, barW, barH, sc >= 0, d.segments, gz, Boolean(d.warm));

      return `<g class="chart-bar-hit${isSel ? " is-selected" : ""}" data-year-bar="${yr}">
        <rect x="${(cx - slotW / 2 + 1).toFixed(1)}" y="${padT - 10}" width="${(slotW - 2).toFixed(1)}" height="${innerH + 74}" fill="${isSel ? "rgba(128,206,168,0.10)" : "transparent"}"></rect>
        ${segsSvg}
        <rect class="bar-outline" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="none" stroke="${isSel ? "#F4F7F2" : "transparent"}" stroke-width="1.8" rx="1"></rect>
        <text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${scoreColor(sc)}">${esc(formatScoreDisplay(d.display != null ? d.display : sc))}</text>
        <text x="${cx.toFixed(1)}" y="${H - 48}" text-anchor="middle" font-size="11.5" font-weight="${isSel ? "700" : "500"}" fill="#F4F7F2">${yr}</text>
        <text x="${cx.toFixed(1)}" y="${H - 32}" text-anchor="middle" font-size="11" fill="#9FC0AE">${esc(gz)}</text>
        ${empText ? `<text x="${cx.toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${empText.startsWith("-") ? "#E85A42" : "#38C486"}">${esc(empText)}</text>` : ""}
      </g>`;
    }).join("");

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="2021至2037年度穷通调候双向柱图">
      ${svgPatternDefs()}
      ${gridHtml}
      ${barsHtml}
    </svg>`;
  }

  function extractEmpiricalMonthInfo(d, emp2026, monthNum) {
    const raw = (d && d.actual) || (Array.isArray(emp2026) ? emp2026.find((x) => x && Number(x.month) === monthNum) : (emp2026[monthNum] || emp2026[String(monthNum)]));
    if (!raw) return null;
    if (typeof raw === "number") return { pnl: `${raw > 0 ? "+" : ""}${raw.toFixed(1)}%`, alpha: "" };
    const pnlVal = raw.retPct != null ? raw.retPct : (raw.pnl != null ? raw.pnl : raw.returnPct);
    const alphaVal = raw.alphaPct != null ? raw.alphaPct : raw.alpha;
    const pnl = pnlVal == null ? "" : (typeof pnlVal === "string" ? pnlVal : `${Number(pnlVal) > 0 ? "+" : ""}${Number(pnlVal).toFixed(1)}%`);
    const alpha = alphaVal == null ? "" : (typeof alphaVal === "string" ? alphaVal : `${Number(alphaVal) > 0 ? "+" : ""}${Number(alphaVal).toFixed(1)}%`);
    return { pnl, alpha };
  }

  function buildMonthSeriesSvg(year, series, emp2026, planMonths2027) {
    if (!series.length) return `<div class="empty-state">暂无月度数据</div>`;
    const is2026 = year === 2026;
    const is2027 = year === 2027 && Array.isArray(planMonths2027) && planMonths2027.length > 0;
    const extraPad = is2026 ? 86 : (is2027 ? 72 : 52);
    const W = 980;
    const H = 202 + extraPad;
    const padL = 46;
    const padR = 16;
    const padT = 34;
    const padB = extraPad;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const vals = series.map((d) => Number(d.score != null ? d.score : d.total || 0));
    const maxAbs = Math.max(4, ...vals.map((v) => Math.abs(v))) * 1.24;
    const zeroY = padT + innerH / 2;
    const slotW = innerW / series.length;
    const barW = Math.min(46, slotW * 0.58);

    const gridHtml = [maxAbs * 0.5, 0, -maxAbs * 0.5].map((gv) => {
      const y = zeroY - (gv / maxAbs) * (innerH / 2);
      const isZero = Math.abs(gv) < 0.001;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isZero ? "#9FC0AE" : "rgba(128,206,168,0.20)"}" stroke-width="${isZero ? 1.2 : 1}" stroke-dasharray="${isZero ? "" : "3,3"}"></line>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#9FC0AE">${isZero ? "0" : fmtSigned(gv, 1)}</text>`;
    }).join("");

    const barsHtml = series.map((d, idx) => {
      const mo = Number(d.month || idx + 1);
      const sc = Number(d.score != null ? d.score : d.total || 0);
      const gz = d.mgz || d.gz || d.monthGz || "";
      const cx = padL + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const barH = Math.max(4, (Math.abs(sc) / maxAbs) * (innerH / 2));
      const y = sc >= 0 ? zeroY - barH : zeroY;
      const labelY = sc >= 0 ? y - 6 : y + barH + 13;
      const emp = is2026 ? extractEmpiricalMonthInfo(d, emp2026, mo) : null;
      const pm = is2027 ? planMonths2027.find((item) => item.key === `2027-${pad2(mo)}`) : null;
      const segsSvg = renderBarSegmentsSvg(x, y, barW, barH, sc >= 0, d.segments, gz, Boolean(d.warm));

      return `<g class="chart-bar-hit" data-month-year="${year}" data-month-bar="${mo}">
        <rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 10}" width="${(slotW - 4).toFixed(1)}" height="${innerH + extraPad + 2}" fill="transparent"></rect>
        ${segsSvg}
        <text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${scoreColor(sc)}">${esc(formatScoreDisplay(d.display != null ? d.display : sc))}</text>
        <text x="${cx.toFixed(1)}" y="${is2026 ? H - 62 : (is2027 ? H - 48 : H - 28)}" text-anchor="middle" font-size="12" font-weight="600" fill="#F4F7F2">${mo}月</text>
        <text x="${cx.toFixed(1)}" y="${is2026 ? H - 46 : (is2027 ? H - 32 : H - 12)}" text-anchor="middle" font-size="11" fill="#9FC0AE">${esc(gz)}</text>
        ${emp && emp.pnl ? `<text x="${cx.toFixed(1)}" y="${H - 28}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${emp.pnl.startsWith("-") ? "#E85A42" : "#38C486"}">${esc(emp.pnl)}</text>` : ""}
        ${emp && emp.alpha ? `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="#589AD0">α${esc(emp.alpha)}</text>` : ""}
        ${pm && pm.targetWan != null ? `<text x="${cx.toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#C48E54">${esc(String(pm.targetWan))}万</text>` : ""}
      </g>`;
    }).join("");

    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="${year}年月度穷通调候双向柱图">
      ${svgPatternDefs()}
      ${gridHtml}
      ${barsHtml}
    </svg>`;
  }

  /* ===================== VIEW 4: 规划与待办 ===================== */
  function renderPlansView(panel) {
    const plans = getPlans();
    if (!plans) {
      panel.innerHTML = `<section class="section-block">
        <h1 class="section-title">规划数据未加载</h1>
        <p class="small muted" style="margin-top:8px;">请确认 data/plans_data.js 已就绪（加密模式请先输入口令解锁）。</p>
      </section>`;
      return;
    }

    const tabs = [
      { id: "daily", label: "每日待办" },
      { id: "longterm", label: "长期待办" },
      { id: "y2027", label: "2027 全年细则" },
      { id: "master", label: "2026至2037 总纲" },
      { id: "natal", label: "原局档案" },
    ];

    const tabBtns = tabs.map((t) => `<button type="button" class="sub-tab${state.planTab === t.id ? " is-active" : ""}" data-plan-tab="${t.id}">${t.label}</button>`).join("");

    let bodyHtml = "";
    if (state.planTab === "daily") bodyHtml = renderPlansDaily(plans);
    else if (state.planTab === "longterm") bodyHtml = renderPlansLongTerm(plans);
    else if (state.planTab === "y2027") bodyHtml = renderPlans2027(plans);
    else if (state.planTab === "master") bodyHtml = renderPlansMaster(plans);
    else bodyHtml = renderPlansNatal(plans);

    panel.innerHTML = `
      <div class="plans-toolbar">
        <div class="sub-tabs" role="tablist" aria-label="规划子视图">${tabBtns}</div>
        <div class="plans-io-group">
          <button type="button" class="ctrl-btn" id="btn-export-todos">导出待办进度 JSON</button>
          <label class="ctrl-btn file-btn">导入待办进度 JSON<input type="file" accept=".json,application/json" id="input-import-todos"></label>
        </div>
      </div>
      ${bodyHtml}
    `;

    panel.querySelectorAll("[data-plan-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.planTab = btn.dataset.planTab;
        safeWriteStorage(STORAGE_KEYS.planTab, state.planTab);
        renderPlansView(panel);
      });
    });

    panel.querySelectorAll("[data-jump-date]").forEach((btn) => {
      btn.addEventListener("click", () => openDateInToday(btn.dataset.jumpDate));
    });

    panel.querySelectorAll("[data-jump-month]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [yr, mo] = btn.dataset.jumpMonth.split("-");
        openMonthInCurve(Number(yr), Number(mo));
      });
    });

    document.getElementById("btn-export-todos").addEventListener("click", () => {
      const payload = Object.assign({ exportedAt: new Date().toISOString() }, state.todos);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bazi-todos-${state.date}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("已导出待办进度 JSON");
    });

    document.getElementById("input-import-todos").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        state.todos = normalizeTodos(parsed);
        await persistTodos();
        showToast("已导入并应用待办进度");
        renderPlansView(panel);
      } catch (err) {
        showToast(`导入失败：${err.message || "JSON 无效"}`, true);
      } finally {
        e.target.value = "";
      }
    });

    bindTodoCheckboxes(panel, () => renderPlansView(panel));
    bindPlanTabForms(panel);
  }

  function renderPlansDaily(plans) {
    const j = plans.jan2027 || {};
    const { planDay, customList } = getDailyPlanData(state.date);
    const hardGoals = (j.hardGoals || []).map((g) => `<div class="hard-goal-tile">
      <div class="hard-goal-area">${esc(g.area)}</div>
      <div class="hard-goal-target">${esc(g.target)}</div>
    </div>`).join("");

    const milestones = (j.milestones || []).map((ms) => `<div class="milestone-item">
      <button type="button" class="link-btn milestone-date" data-jump-date="${esc(ms.date)}">${esc(ms.md || ms.date)}</button>
      <span>${esc(ms.event)}</span>
    </div>`).join("");

    const todayItems = [
      ...(planDay && Array.isArray(planDay.items) ? planDay.items.map((it) => renderTodoItemHtml(it)) : []),
      ...customList.map((it) => renderTodoItemHtml(it, { custom: true, dateKey: state.date })),
    ].join("");

    const weeksHtml = (j.weeks || []).map((wk, idx) => {
      const daysHtml = (wk.days || []).map((d) => {
        const itemsHtml = (d.items || []).map((it) => renderTodoItemHtml(it)).join("");
        const extra = (state.todos.customDaily[d.date] || []).map((it) => renderTodoItemHtml(it, { custom: true, dateKey: d.date })).join("");
        return `<div class="week-day-block">
          <div class="week-day-head">
            <div>
              <button type="button" class="link-btn" data-jump-date="${esc(d.date)}"><strong>${esc(d.date)}</strong> ${esc(d.weekday || "")}</button>
              ${d.tag ? `<span class="small muted" style="margin-left:8px;">${esc(d.tag)}</span>` : ""}
            </div>
          </div>
          <div class="todo-list">${itemsHtml}${extra}</div>
        </div>`;
      }).join("");
      return `<details class="week-details"${idx === 0 ? " open" : ""}>
        <summary class="week-summary">
          <span>${esc(wk.title)}</span>
          <span class="small muted">${esc(wk.theme || "")}</span>
        </summary>
        <div class="week-body">${daysHtml}</div>
      </details>`;
    }).join("");

    return `
      <section class="section-block">
        <div class="section-head">
          <h1 class="section-title">今日待办（${esc(state.date)}）</h1>
          <button type="button" class="link-btn" data-jump-date="${esc(state.date)}">打开今日罗盘</button>
        </div>
        ${todayItems ? `<div class="todo-list">${todayItems}</div>` : `<div class="empty-state">当日暂无预设条目，可在下方新增。</div>`}
        <form class="todo-add-row" id="plan-daily-add-form">
          <input type="text" class="ctrl-input" id="plan-daily-add-input" placeholder="添加 ${esc(state.date)} 自定义待办...">
          <button type="submit" class="ctrl-btn is-primary">添加今日待办</button>
        </form>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">2027年1月 硬性目标与日作息模板</h2>
        </div>
        <div class="hard-goals-grid">${hardGoals}</div>
        ${j.dailyTemplates ? `<div class="dual-wheel-grid" style="margin-top:12px;">
          <div class="hex-card"><strong>工作日模板</strong><span>${esc(j.dailyTemplates.weekday || "")}</span></div>
          <div class="hex-card"><strong>周末模板</strong><span>${esc(j.dailyTemplates.weekend || "")}</span></div>
        </div>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">2027年1月 关键节点（${(j.milestones || []).length}个）</h2>
        </div>
        <div class="milestone-grid">${milestones}</div>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">2027年1月 五周31日执行清单</h2>
          <span class="section-meta">点击日期跳转今日罗盘，勾选自动保存</span>
        </div>
        ${weeksHtml}
      </section>
    `;
  }

  function statusClassForStep(status) {
    const s = String(status || "");
    if (s.includes("完成")) return "st-done";
    if (s.includes("等待") || s.includes("观望")) return "st-wait";
    if (s.includes("暂缓") || s.includes("红线")) return "st-risk";
    return "st-todo";
  }

  function renderPlansLongTerm(plans) {
    const lt = plans.longTermTodos || {};
    const goals = lt.goals || [];
    const customLT = state.todos.customLongTerm || [];
    const milestones = (plans.jan2027 && plans.jan2027.milestones) || [];

    const goalsHtml = goals.map((g) => {
      const stepsHtml = (g.steps || []).map((st) => {
        const curStatus = state.todos.stepStatusOverrides[st.id] || st.status || "待推进";
        const cls = statusClassForStep(curStatus);
        const statusOpts = ["已完成", "等待时机", "待推进", "进行中", "暂缓"].map((opt) => `<option value="${opt}"${curStatus === opt ? " selected" : ""}>${opt}</option>`).join("");
        return `<div class="ladder-step ${cls}">
          <div>
            <div class="ladder-tier">${esc(st.tier || "")}</div>
            <div class="ladder-id">${esc(st.id)}</div>
          </div>
          <div>
            <div class="ladder-title">${esc(st.title)}</div>
            <div class="ladder-meta">
              ${st.prerequisite ? `<div><strong>前置条件：</strong>${esc(st.prerequisite)}</div>` : ""}
              ${st.trigger ? `<div><strong>触发时机：</strong>${esc(st.trigger)}</div>` : ""}
              ${st.window ? `<div><strong>窗口：</strong>${esc(st.window)}${st.doneDate ? ` · 完成于 ${esc(st.doneDate)}` : ""}</div>` : ""}
              ${st.notes ? `<div><strong>备注：</strong>${esc(st.notes)}</div>` : ""}
            </div>
          </div>
          <div>
            <select class="ctrl-select" style="width:100%;" data-step-status="${esc(st.id)}" aria-label="${esc(st.id)} 状态">${statusOpts}</select>
          </div>
        </div>`;
      }).join("");

      const notesHtml = (g.stageNotes || []).map((n) => `<div class="api-note" style="margin-top:8px;"><strong>${esc(n.stage)}：</strong>${esc(n.text)}</div>`).join("");

      return `<section class="section-block">
        <div class="section-head">
          <h1 class="section-title">${esc(g.id)} ${esc(g.title)}</h1>
          <span class="section-meta">${lt.updatedAt ? `基线更新于 ${esc(lt.updatedAt)}` : ""}</span>
        </div>
        <div class="ladder-list">${stepsHtml}</div>
        ${notesHtml}
      </section>`;
    }).join("");

    const customHtml = customLT.length
      ? customLT.map((c) => `<div class="ladder-step ${statusClassForStep(c.status)}">
          <div>
            <div class="ladder-tier">${esc(c.horizon || "长期")}</div>
            <div class="ladder-id">自定义</div>
          </div>
          <div>
            <div class="ladder-title">${esc(c.title)}</div>
            ${c.note ? `<div class="ladder-meta">${esc(c.note)}</div>` : ""}
          </div>
          <div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;">
            <span class="small muted">${esc(c.status || "待推进")}</span>
            <button type="button" class="link-btn is-danger" data-del-lt="${esc(c.id)}">删除</button>
          </div>
        </div>`).join("")
      : `<div class="empty-state">暂未添加自定义长期目标，可在下方随时新增。</div>`;

    return `
      ${goalsHtml}
      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">自定义长期目标与待办</h2>
          <span class="section-meta">本地及本机服务自动保存</span>
        </div>
        <div class="ladder-list">${customHtml}</div>
        <form class="custom-lt-form" id="custom-lt-form">
          <input type="text" class="ctrl-input" id="lt-title" placeholder="目标或待办名称" required>
          <input type="text" class="ctrl-input" id="lt-horizon" placeholder="窗口（如 2027 Q2）">
          <input type="text" class="ctrl-input" id="lt-note" placeholder="前置条件或备注">
          <button type="submit" class="ctrl-btn is-primary">新增长期目标</button>
        </form>
        ${lt.extensionNote ? `<p class="api-note">${esc(lt.extensionNote)}</p>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">2027 关键里程碑汇总</h2>
        </div>
        <div class="milestone-grid">${milestones.map((ms) => `<div class="milestone-item"><button type="button" class="link-btn milestone-date" data-jump-date="${esc(ms.date)}">${esc(ms.md || ms.date)}</button><span>${esc(ms.event)}</span></div>`).join("")}</div>
      </section>
    `;
  }

  function renderPlans2027(plans) {
    const y27 = plans.year2027 || {};
    const profile = getProfile();
    const m27Scores = window.BaziModel.evaluateYearMonths(2027, profile) || [];
    const m26Scores = window.BaziModel.evaluateYearMonths(2026, profile) || [];

    const hexHtml = (y27.hexagrams || []).map((h) => `<div class="hex-card">
      <strong>${esc(h.source)} · ${esc(h.name)}</strong>
      <span class="muted">${esc(h.meaning)}</span>
    </div>`).join("");

    const fixedHtml = (y27.monthlyFixedActions || []).map((a) => `<li><strong>${esc(a.title)}</strong>：${esc(a.detail)}</li>`).join("");

    const monthsHtml = (y27.months || []).map((mo) => {
      const scoreObj = mo.year === 2027
        ? m27Scores.find((x) => Number(x.month) === Number(mo.month))
        : (mo.year === 2026 ? m26Scores.find((x) => Number(x.month) === Number(mo.month)) : null);
      const disp = scoreObj ? formatScoreDisplay(scoreObj.display != null ? scoreObj.display : scoreObj.score) : "";
      const scColor = scoreObj ? (scoreObj.score >= 0 ? "var(--wood)" : "var(--water)") : "var(--muted)";
      const checklistHtml = (mo.checklist || []).map((it) => renderTodoItemHtml(it)).join("");
      return `<article class="month-plan-card">
        <div class="month-plan-head">
          <div>
            <span class="month-plan-title">${esc(mo.label)} ${esc(mo.gz || "")}</span>
            ${mo.termRange ? `<span class="small muted" style="margin-left:8px;">${esc(mo.termRange)}</span>` : ""}
          </div>
          <div class="month-plan-metrics">
            ${disp ? `<span style="font-weight:700;color:${scColor};">穷通 ${esc(disp)}</span>` : ""}
            ${mo.targetWan != null ? `<span style="font-weight:600;color:var(--earth);">目标 ${esc(String(mo.targetWan))}万</span>` : ""}
            <button type="button" class="link-btn" data-jump-month="${esc(mo.key)}">查看月度曲线</button>
          </div>
        </div>
        ${mo.coreLine ? `<p class="small" style="margin-top:8px;">${esc(mo.coreLine)}</p>` : ""}
        ${mo.cashflow ? `<p class="small muted" style="margin-top:4px;"><strong>现金流节点：</strong>${esc(mo.cashflow)}</p>` : ""}
        ${renderMonthAnchorHtml(mo)}
        ${checklistHtml ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--divider);"><div class="todo-list">${checklistHtml}</div></div>` : ""}
      </article>`;
    }).join("");

    return `
      <section class="section-block">
        <div class="section-head">
          <h1 class="section-title">2027 全年执行细则</h1>
          <span class="section-meta">净资产路径 ${esc(String(y27.netWorthStartWan != null ? y27.netWorthStartWan : ""))}万 → ${esc(String(y27.netWorthTargetWan != null ? y27.netWorthTargetWan : ""))}万</span>
        </div>
        <div class="hex-grid is-2">${hexHtml}</div>
        ${fixedHtml ? `<div style="margin-top:14px;"><h2 class="section-title" style="margin-bottom:8px;">每月固定动作</h2><ul class="editorial-list">${fixedHtml}</ul></div>` : ""}
      </section>
      ${monthsHtml}
    `;
  }

  function renderPlansMaster(plans) {
    const lt = plans.longTerm || {};
    const de = lt.dualEngine || {};
    const vh = lt.vaultHexagrams || {};
    const rv = lt.review2026 || {};
    const stages = lt.threeStages || [];

    return `
      <section class="section-block">
        <div class="section-head">
          <h1 class="section-title">${esc((plans.meta && plans.meta.title) || "2026至2037 总纲")}</h1>
        </div>
        <p class="small">${esc((plans.meta && plans.meta.headline) || "")}</p>
        <div class="dual-wheel-grid" style="margin-top:14px;">
          <div class="hex-card">
            <strong>左轮</strong>
            <ul style="margin-top:4px;">${(de.leftWheel || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          </div>
          <div class="hex-card">
            <strong>右轮</strong>
            <ul style="margin-top:4px;">${(de.rightWheel || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          </div>
        </div>
        ${de.flywheel ? `<p class="api-note"><strong>飞轮机制：</strong>${esc(de.flywheel)}</p>` : ""}
        ${de.complianceLine ? `<p class="small muted" style="margin-top:8px;"><strong>底线边界：</strong>${esc(de.complianceLine)}</p>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head"><h2 class="section-title">易经行动锚点与四维框架</h2></div>
        ${vh.summary ? `<p class="small" style="margin-bottom:10px;">${esc(vh.summary)}</p>` : ""}
        <div class="hex-grid">${(vh.hexagrams || []).map((h) => `<div class="hex-card"><strong>${esc(h.name)}（${esc(h.role)}）</strong><span class="muted">${esc(h.quote)}</span><span>${esc(h.action)}</span></div>`).join("")}</div>
        <div class="anchor-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));">${(vh.fourDims || []).map((d) => `<div class="anchor-col"><h3>${esc(d.dim)}</h3><p class="small">${esc(d.text)}</p></div>`).join("")}</div>
        ${(vh.threeSteps || []).length ? `<ul class="editorial-list" style="margin-top:12px;">${vh.threeSteps.map((s) => `<li><strong>${esc(s.title)}</strong>：${esc(s.detail)}</li>`).join("")}</ul>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head"><h2 class="section-title">2026 年度复盘与已排雷</h2></div>
        ${rv.investmentSummary ? `<p class="small" style="margin-bottom:10px;">${esc(rv.investmentSummary)}</p>` : ""}
        <div class="hex-grid is-2">${(rv.minesCleared || []).map((m) => `<div class="hex-card" style="border-top-color:var(--wood);"><strong>${esc(m.title)}</strong><span class="muted">${esc(m.detail)}</span></div>`).join("")}</div>
        ${rv.pendingItem ? `<p class="api-note"><strong>待收口：</strong>${esc(rv.pendingItem)}</p>` : ""}
        ${(rv.nonInvestSummary || []).length ? `<ul class="editorial-list" style="margin-top:12px;">${rv.nonInvestSummary.map((n) => `<li><strong>${esc(n.area)}</strong>：${esc(n.detail)}</li>`).join("")}</ul>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head"><h2 class="section-title">三阶段演进路线图</h2></div>
        <div class="stage-grid">${stages.map((s, i) => `<div class="stage-card${i === 1 ? " is-s2" : (i === 2 ? " is-s3" : "")}">
          <div style="font-weight:700;font-size:var(--text-body);">${esc(s.stage)}</div>
          <div class="small muted" style="margin:2px 0 6px;">${esc(s.period)} · ${esc(s.hexagram)}</div>
          <div class="small" style="font-weight:600;margin-bottom:6px;">${esc(s.focus)}</div>
          <ul class="small" style="padding-left:16px;display:flex;flex-direction:column;gap:4px;">${(s.items || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </div>`).join("")}</div>
      </section>

      ${(lt.toolRules || []).length ? `<section class="section-block">
        <div class="section-head"><h2 class="section-title">工具与协作准则</h2></div>
        <ul class="editorial-list">${lt.toolRules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
      </section>` : ""}
    `;
  }

  function renderPlansNatal(plans) {
    const n = plans.natal || {};
    return `
      <section class="section-block">
        <div class="section-head">
          <h1 class="section-title">原局命盘档案</h1>
          <span class="section-meta">${esc(n.birth || "")}</span>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>宫位</th><th>干支</th><th>天干十神</th><th>命局角色</th></tr></thead>
            <tbody>${(n.pillars || []).map((p) => `<tr><td>${esc(p.palace)}</td><td><strong>${esc(p.gz)}</strong></td><td>${esc(p.stemGod)}</td><td>${esc(p.role)}</td></tr>`).join("")}</tbody>
          </table>
        </div>
        ${n.qiongTongSummary ? `<p class="api-note">${esc(n.qiongTongSummary)}</p>` : ""}
      </section>

      <section class="section-block">
        <div class="section-head"><h2 class="section-title">五步大运脉络</h2></div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>阶段</th><th>干支</th><th>年份区间</th><th>年龄</th><th>定位</th></tr></thead>
            <tbody>${(n.luckTimeline || []).map((lk) => `<tr><td>${esc(lk.step)}</td><td><strong>${esc(lk.gz)}</strong></td><td>${esc(lk.range)}</td><td>${esc(lk.age)}</td><td>${esc(lk.positioning)}</td></tr>`).join("")}</tbody>
          </table>
        </div>
      </section>

      <section class="section-block">
        <div class="section-head"><h2 class="section-title">五重共振基座</h2></div>
        <ul class="editorial-list">${(n.fiveFireResonance || []).map((f) => `<li><strong>${esc(f.title)}</strong>：${esc(f.detail)}</li>`).join("")}</ul>
        ${n.calibrationNote ? `<p class="api-note">${esc(n.calibrationNote)}</p>` : ""}
      </section>
    `;
  }

  function bindPlanTabForms(panel) {
    const dailyForm = document.getElementById("plan-daily-add-form");
    if (dailyForm) {
      dailyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const inp = document.getElementById("plan-daily-add-input");
        const text = (inp.value || "").trim();
        if (!text) return;
        if (!Array.isArray(state.todos.customDaily[state.date])) state.todos.customDaily[state.date] = [];
        state.todos.customDaily[state.date].push({ id: `cd_${state.date}_${Date.now()}`, category: "自定", text });
        await persistTodos();
        showToast("已添加今日待办");
        renderPlansView(panel);
      });
    }

    panel.querySelectorAll("[data-step-status]").forEach((sel) => {
      sel.addEventListener("change", async () => {
        state.todos.stepStatusOverrides[sel.dataset.stepStatus] = sel.value;
        await persistTodos();
        showToast(`已更新 ${sel.dataset.stepStatus} 状态为 ${sel.value}`);
        renderPlansView(panel);
      });
    });

    const ltForm = document.getElementById("custom-lt-form");
    if (ltForm) {
      ltForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const title = (document.getElementById("lt-title").value || "").trim();
        if (!title) return;
        const horizon = (document.getElementById("lt-horizon").value || "").trim();
        const note = (document.getElementById("lt-note").value || "").trim();
        state.todos.customLongTerm.push({
          id: `lt_${Date.now()}`,
          title,
          horizon: horizon || "长期",
          note,
          status: "待推进",
        });
        await persistTodos();
        showToast("已新增长期目标");
        renderPlansView(panel);
      });
    }

    panel.querySelectorAll("[data-del-lt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.delLt;
        state.todos.customLongTerm = state.todos.customLongTerm.filter((x) => x && x.id !== id);
        await persistTodos();
        showToast("已删除自定义目标");
        renderPlansView(panel);
      });
    });
  }

  function init() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => setView(btn.dataset.view));
    });

    const brand = document.getElementById("brand-home");
    if (brand) {
      brand.addEventListener("click", (e) => {
        e.preventDefault();
        setView("today");
      });
    }

    const lockBtn = document.getElementById("btn-vault-lock");
    if (lockBtn) {
      lockBtn.addEventListener("click", () => {
        safeRemoveStorage(STORAGE_KEYS.vaultKey);
        location.reload();
      });
    }

    window.addEventListener("scroll", () => {
      const hdr = document.getElementById("app-header");
      if (hdr) hdr.classList.toggle("is-scrolled", window.scrollY > 4);
    }, { passive: true });

    const hashView = (location.hash || "").replace("#", "");
    const initialView = ["today", "calendar", "timeline", "plans"].includes(hashView) ? hashView : "today";
    state.planTab = safeReadStorage(STORAGE_KEYS.planTab, "daily") || "daily";

    try {
      const sp = new URLSearchParams(location.search || "");
      state.embedMode = sp.get("embed") === "1";
    } catch {
      state.embedMode = false;
    }
    if (state.embedMode && document.body) {
      document.body.classList.add("is-embed");
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => notifyParentHeight());
        ro.observe(document.body);
      }
      window.addEventListener("load", notifyParentHeight);
    }

    const d = parseDateStr(state.date);
    state.calYear = Math.min(2037, Math.max(2021, d.getFullYear()));
    state.calMonth = d.getMonth() + 1;

    const metaVault = document.querySelector('meta[name="bazi-vault-mode"]');
    if (metaVault && metaVault.getAttribute("content") === "encrypted") {
      initEncryptedVaultMode();
      return;
    }

    setView(initialView);
    initBackendSync();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
