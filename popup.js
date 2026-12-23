/* 请求转发助手 - 弹窗逻辑 v2.0.0（Manifest V3 + declarativeNetRequest） */
(function () {
  'use strict';

  var KEY_RULES = 'rules';
  var KEY_ENABLED = 'globalEnabled';
  var KEY_HISTORY = 'history';
  var KEY_THEME = 'theme';
  var LOCAL_THEME_KEY = 'rf_theme';

  var GROUP_ALL = '__all__';
  var GROUP_UNGROUPED = '__ungrouped__';

  var HISTORY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
  var MAX_NAME_LEN = 16;
  var MAX_GROUP_LEN = 24;
  var HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

  // 只使用 Chrome 88 起已稳定的资源类型
  var RESOURCE_TYPES = [
    'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
    'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other'
  ];

  var state = {
    rules: [],
    globalEnabled: true,
    applyError: '',
    history: [],
    // 'list' | 'editor'
    view: 'list',
    // 为空表示新建/复制，非空表示正在编辑的规则 id
    editingId: '',
    // '' | 'test' | 'transfer' | 'history' | 'detail'
    modal: '',
    detailId: '',
    detailTab: 'visual',
    // 'system' | 'light' | 'dark'
    theme: 'system',
    // 'export' | 'import'
    transferTab: 'export',
    activeGroup: GROUP_ALL,
    searchQuery: '',
    dragIndex: -1
  };

  var previewMode = false;

  function hasExtensionApi() {
    return typeof chrome !== 'undefined'
      && !!chrome.declarativeNetRequest
      && !!(chrome.storage && chrome.storage.local);
  }

  function $(id) {
    return document.getElementById(id);
  }

  /* ---------- Chrome API：统一包装为回调式 Promise ---------- */

  function takeLastError() {
    return chrome.runtime && chrome.runtime.lastError
      ? new Error(chrome.runtime.lastError.message)
      : null;
  }

  function storageGet(keys) {
    return new Promise(function (resolve, reject) {
      chrome.storage.local.get(keys, function (items) {
        var err = takeLastError();
        if (err) {
          reject(err);
          return;
        }
        resolve(items || {});
      });
    });
  }

  function storageSet(items) {
    return new Promise(function (resolve, reject) {
      chrome.storage.local.set(items, function () {
        var err = takeLastError();
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  }

  function getDynamicRules() {
    return new Promise(function (resolve, reject) {
      chrome.declarativeNetRequest.getDynamicRules(function (rules) {
        var err = takeLastError();
        if (err) {
          reject(err);
          return;
        }
        resolve(rules || []);
      });
    });
  }

  function updateDynamicRules(details) {
    return new Promise(function (resolve, reject) {
      chrome.declarativeNetRequest.updateDynamicRules(details, function () {
        var err = takeLastError();
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  }

  function queryActiveTab() {
    return new Promise(function (resolve, reject) {
      if (!chrome.tabs || !chrome.tabs.query) {
        reject(new Error('当前环境不支持读取标签页信息'));
        return;
      }
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var err = takeLastError();
        if (err) {
          reject(err);
          return;
        }
        resolve(tabs && tabs.length ? tabs[0] : null);
      });
    });
  }

  function syncBadge() {
    if (previewMode || typeof chrome === 'undefined' || !chrome.action || !chrome.action.setBadgeText) {
      return;
    }
    var activeCount = 0;
    if (state.globalEnabled) {
      state.rules.forEach(function (rule) {
        if (rule && rule.enabled && !rule.error) {
          activeCount++;
        }
      });
    }
    chrome.action.setBadgeText({ text: activeCount > 0 ? String(activeCount) : '' });
    if (activeCount > 0) {
      chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
      if (chrome.action.setBadgeTextColor) {
        chrome.action.setBadgeTextColor({ color: '#ffffff' });
      }
    }
  }

  /* ---------- 工具函数 ---------- */

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function escapeSubstitution(text) {
    return text.replace(/\\/g, '\\\\');
  }

  function normalizeSubstitution(text) {
    return text.replace(/\$(\d)/g, '\\$1');
  }

  function genId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function formatTime(timestamp) {
    var d = new Date(timestamp);
    function pad(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function formatDateCompact() {
    var d = new Date();
    function pad(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate());
  }

  function cleanStr(val, maxLen) {
    var text = typeof val === 'string' ? val.trim() : '';
    return maxLen ? text.slice(0, maxLen) : text;
  }

  function cloneRuleData(rule) {
    var copy = {};
    Object.keys(rule).forEach(function (key) {
      if (key === 'error') {
        return;
      }
      if (key === 'headers' && Array.isArray(rule.headers)) {
        copy.headers = rule.headers.map(function (h) {
          var item = { header: h.header, operation: h.operation };
          if (h.operation !== 'remove') {
            item.value = h.value || '';
          }
          return item;
        });
      } else {
        copy[key] = rule[key];
      }
    });
    return copy;
  }

  function summarizeHeaders(headers) {
    if (!Array.isArray(headers) || !headers.length) {
      return '';
    }
    return headers.map(function (h) {
      return h.operation === 'remove'
        ? '移除 ' + h.header
        : '设置 ' + h.header + '=' + (h.value || '');
    }).join(', ');
  }

  function ruleTypeLabel(type) {
    if (type === 'regex') {
      return '正则';
    }
    if (type === 'headers') {
      return '请求头';
    }
    return '前缀';
  }

  function createSvgIcon(kind) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', kind === 'grip' ? '12' : '14');
    svg.setAttribute('height', kind === 'grip' ? '12' : '14');
    svg.setAttribute('fill', kind === 'grip' ? 'currentColor' : 'none');
    if (kind !== 'grip') {
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.45');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
    }
    svg.setAttribute('aria-hidden', 'true');

    if (kind === 'grip') {
      [[5.5, 4], [10.5, 4], [5.5, 8], [10.5, 8], [5.5, 12], [10.5, 12]].forEach(function (pt) {
        var dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(pt[0]));
        dot.setAttribute('cy', String(pt[1]));
        dot.setAttribute('r', '1.1');
        svg.appendChild(dot);
      });
      return svg;
    }

    if (kind === 'inspect') {
      var eye = document.createElementNS(ns, 'path');
      eye.setAttribute('d', 'M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z');
      svg.appendChild(eye);
      var pupil = document.createElementNS(ns, 'circle');
      pupil.setAttribute('cx', '8');
      pupil.setAttribute('cy', '8');
      pupil.setAttribute('r', '1.9');
      svg.appendChild(pupil);
      return svg;
    }

    if (kind === 'clone') {
      var rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', '5.5');
      rect.setAttribute('y', '5.5');
      rect.setAttribute('width', '8');
      rect.setAttribute('height', '8');
      rect.setAttribute('rx', '1.8');
      svg.appendChild(rect);
      var back = document.createElementNS(ns, 'path');
      back.setAttribute('d', 'M3.6 10.6H3.3a1.6 1.6 0 0 1-1.6-1.6V4a1.6 1.6 0 0 1 1.6-1.6h5A1.6 1.6 0 0 1 9.9 4v.3');
      svg.appendChild(back);
      return svg;
    }

    if (kind === 'edit') {
      var box = document.createElementNS(ns, 'path');
      box.setAttribute('d', 'M7.5 3H4a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 4 13.5h7.5A1.5 1.5 0 0 0 13 12V8.5');
      svg.appendChild(box);
      var pen = document.createElementNS(ns, 'path');
      pen.setAttribute('d', 'M11.6 2.6a1.35 1.35 0 0 1 1.9 1.9L8.2 9.8 6 10.3l.5-2.2 5.1-5.5z');
      svg.appendChild(pen);
      return svg;
    }

    if (kind === 'delete') {
      var lid = document.createElementNS(ns, 'path');
      lid.setAttribute('d', 'M2.6 4.4h10.8M6 4.4V3.2a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.2');
      svg.appendChild(lid);
      var body = document.createElementNS(ns, 'path');
      body.setAttribute('d', 'M4 4.4l.55 7.9a1.3 1.3 0 0 0 1.3 1.2h4.3a1.3 1.3 0 0 0 1.3-1.2L12 4.4');
      svg.appendChild(body);
      var slats = document.createElementNS(ns, 'path');
      slats.setAttribute('d', 'M6.8 7.2v3.6M9.2 7.2v3.6');
      svg.appendChild(slats);
      return svg;
    }

    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    svg.appendChild(path);
    return svg;
  }

  /* ---------- 主题切换（三态智能循环） ---------- */

  function normalizeTheme(val) {
    return val === 'light' || val === 'dark' ? val : 'system';
  }

  function readCachedTheme() {
    try {
      return normalizeTheme(window.localStorage.getItem(LOCAL_THEME_KEY));
    } catch (e) {
      return 'system';
    }
  }

  function writeCachedTheme(val) {
    try {
      window.localStorage.setItem(LOCAL_THEME_KEY, normalizeTheme(val));
    } catch (e) {
      // ignore
    }
  }

  function systemPrefersDark() {
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function nextTheme(current) {
    var dark = systemPrefersDark();
    if (current === 'system') {
      return dark ? 'light' : 'dark';
    }
    if (current === 'dark') {
      return dark ? 'system' : 'light';
    }
    return dark ? 'dark' : 'system';
  }

  function createThemeIcon(mode) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (mode === 'light') {
      var sun = document.createElementNS(ns, 'circle');
      sun.setAttribute('cx', '8');
      sun.setAttribute('cy', '8');
      sun.setAttribute('r', '2.8');
      svg.appendChild(sun);
      var rays = document.createElementNS(ns, 'path');
      rays.setAttribute('d', 'M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1');
      svg.appendChild(rays);
    } else if (mode === 'dark') {
      var moon = document.createElementNS(ns, 'path');
      moon.setAttribute('d', 'M13.2 9.9A5.4 5.4 0 0 1 6.1 2.8a5.4 5.4 0 1 0 7.1 7.1z');
      svg.appendChild(moon);
    } else {
      var outer = document.createElementNS(ns, 'circle');
      outer.setAttribute('cx', '8');
      outer.setAttribute('cy', '8');
      outer.setAttribute('r', '5.3');
      svg.appendChild(outer);
      var half = document.createElementNS(ns, 'path');
      half.setAttribute('d', 'M8 2.7a5.3 5.3 0 0 1 0 10.6z');
      half.setAttribute('fill', 'currentColor');
      half.setAttribute('stroke', 'none');
      svg.appendChild(half);
    }
    return svg;
  }

  function applyTheme() {
    var mode = normalizeTheme(state.theme);
    state.theme = mode;
    if (mode === 'light' || mode === 'dark') {
      document.documentElement.setAttribute('data-theme', mode);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    var btn = $('themeToggleBtn');
    if (btn) {
      btn.innerHTML = '';
      btn.appendChild(createThemeIcon(mode));
      var labelMap = { system: '跟随系统', light: '浅色', dark: '深色' };
      btn.title = '主题：' + labelMap[mode] + '（点击切换）';
      btn.setAttribute('aria-label', btn.title);
    }
  }

  function onToggleTheme() {
    state.theme = nextTheme(state.theme);
    writeCachedTheme(state.theme);
    applyTheme();
    persist();
  }

  /* ---------- 状态持久化 ---------- */

  function payload() {
    var data = {};
    data[KEY_RULES] = state.rules;
    data[KEY_ENABLED] = state.globalEnabled;
    data[KEY_HISTORY] = state.history;
    data[KEY_THEME] = state.theme;
    return data;
  }

  function loadState() {
    return storageGet([KEY_RULES, KEY_ENABLED, KEY_HISTORY, KEY_THEME]).then(function (data) {
      state.rules = Array.isArray(data[KEY_RULES]) ? data[KEY_RULES] : [];
      state.globalEnabled = data[KEY_ENABLED] !== false;
      state.history = Array.isArray(data[KEY_HISTORY]) ? data[KEY_HISTORY] : [];
      state.theme = normalizeTheme(data[KEY_THEME] || readCachedTheme());
      writeCachedTheme(state.theme);
      applyTheme();
      $('globalToggle').checked = state.globalEnabled;
      pruneHistory();
    });
  }

  function persist() {
    if (previewMode) {
      return Promise.resolve();
    }
    return storageSet(payload());
  }

  /* ---------- 回收站（保留 3 天） ---------- */

  function pruneHistory() {
    var now = Date.now();
    state.history = state.history.filter(function (entry) {
      return entry && typeof entry.deletedAt === 'number' && now - entry.deletedAt < HISTORY_TTL_MS;
    });
  }

  function pushHistory(rule) {
    state.history.unshift({
      id: genId(),
      rule: cloneRuleData(rule),
      deletedAt: Date.now()
    });
    pruneHistory();
  }

  function restoreHistoryEntry(index) {
    var entry = state.history[index];
    if (!entry || !entry.rule) {
      return;
    }
    var rule = cloneRuleData(entry.rule);
    rule.id = genId();
    rule.enabled = true;
    rule.error = '';
    state.rules.unshift(rule);
    state.history.splice(index, 1);
    persist().then(applyRules).then(render);
  }

  /* ---------- 分组与筛选 ---------- */

  function collectGroups() {
    var map = {};
    var order = [];
    var hasUngrouped = false;
    state.rules.forEach(function (rule) {
      var g = cleanStr(rule.group, MAX_GROUP_LEN);
      if (!g) {
        hasUngrouped = true;
        return;
      }
      if (!map[g]) {
        map[g] = { name: g, total: 0, active: 0 };
        order.push(g);
      }
      map[g].total++;
      if (rule.enabled) {
        map[g].active++;
      }
    });
    return {
      groups: order.map(function (name) { return map[name]; }),
      hasUngrouped: hasUngrouped
    };
  }

  function ruleMatchesGroup(rule, groupKey) {
    if (groupKey === GROUP_ALL) {
      return true;
    }
    var g = cleanStr(rule.group, MAX_GROUP_LEN);
    if (groupKey === GROUP_UNGROUPED) {
      return !g;
    }
    return g === groupKey;
  }

  function ruleMatchesQuery(rule, q) {
    if (!q) {
      return true;
    }
    var needle = q.toLowerCase();
    var parts = [
      rule.name || '',
      rule.group || '',
      rule.from || '',
      rule.to || '',
      rule.filter || '',
      rule.substitution || ''
    ];
    if (Array.isArray(rule.headers)) {
      rule.headers.forEach(function (h) {
        parts.push(h.header || '');
        parts.push(h.value || '');
      });
    }
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].toLowerCase().indexOf(needle) !== -1) {
        return true;
      }
    }
    return false;
  }

  function getFilteredEntries() {
    var entries = [];
    var q = state.searchQuery.trim();
    state.rules.forEach(function (rule, realIndex) {
      if (ruleMatchesGroup(rule, state.activeGroup) && ruleMatchesQuery(rule, q)) {
        entries.push({ rule: rule, index: realIndex });
      }
    });
    return entries;
  }

  function isDragEnabled() {
    return state.activeGroup === GROUP_ALL && !state.searchQuery.trim();
  }

  function onToggleCurrentGroup() {
    var targets = state.activeGroup === GROUP_ALL
      ? state.rules
      : state.rules.filter(function (rule) { return ruleMatchesGroup(rule, state.activeGroup); });
    if (!targets.length) {
      return;
    }
    var anyEnabled = targets.some(function (r) { return !!r.enabled; });
    var nextEnabled = !anyEnabled;
    targets.forEach(function (r) {
      r.enabled = nextEnabled;
    });
    persist().then(applyRules).then(render);
  }

  function onClearCurrentGroup() {
    if (!state.rules.length) {
      return;
    }
    if (state.activeGroup === GROUP_ALL) {
      for (var i = state.rules.length - 1; i >= 0; i--) {
        pushHistory(state.rules[i]);
      }
      state.rules = [];
      state.applyError = '';
      state.activeGroup = GROUP_ALL;
    } else {
      var remaining = [];
      for (var j = state.rules.length - 1; j >= 0; j--) {
        if (ruleMatchesGroup(state.rules[j], state.activeGroup)) {
          pushHistory(state.rules[j]);
        }
      }
      state.rules.forEach(function (r) {
        if (!ruleMatchesGroup(r, state.activeGroup)) {
          remaining.push(r);
        }
      });
      state.rules = remaining;
      state.activeGroup = GROUP_ALL;
    }
    persist().then(applyRules).then(render);
  }

  /* ---------- declarativeNetRequest 规则同步 ---------- */

  function buildDnrRule(rule, index, totalCount) {
    var priority = Math.max(1, totalCount - index);
    var condition;
    var action;

    if (rule.type === 'headers') {
      condition = {
        regexFilter: '^' + escapeRegExp(rule.from) + '(.*)',
        resourceTypes: RESOURCE_TYPES
      };
      var reqHeaders = (rule.headers || []).map(function (h) {
        if (h.operation === 'remove') {
          return { header: h.header, operation: 'remove' };
        }
        return { header: h.header, operation: 'set', value: h.value || '' };
      });
      action = { type: 'modifyHeaders', requestHeaders: reqHeaders };
    } else if (rule.type === 'regex') {
      condition = {
        regexFilter: rule.filter,
        resourceTypes: RESOURCE_TYPES
      };
      action = {
        type: 'redirect',
        redirect: { regexSubstitution: rule.substitution }
      };
    } else {
      condition = {
        regexFilter: '^' + escapeRegExp(rule.from) + '(.*)',
        resourceTypes: RESOURCE_TYPES
      };
      action = {
        type: 'redirect',
        redirect: { regexSubstitution: escapeSubstitution(rule.to) + '\\1' }
      };
    }

    return {
      ruleIndex: index,
      dnr: {
        id: index + 1,
        priority: priority,
        condition: condition,
        action: action
      }
    };
  }

  function buildDnrRules() {
    if (!state.globalEnabled) {
      return [];
    }
    var built = [];
    var total = state.rules.length;
    state.rules.forEach(function (rule, index) {
      if (!rule.enabled) {
        return;
      }
      built.push(buildDnrRule(rule, index, total));
    });
    return built;
  }

  function clearRuleErrors() {
    state.rules.forEach(function (rule) {
      rule.error = '';
    });
  }

  function isolateInvalidRules(built, batchError) {
    clearRuleErrors();
    var invalid = [];
    var chain = Promise.resolve();
    built.forEach(function (item) {
      chain = chain.then(function () {
        return updateDynamicRules({ addRules: [item.dnr] }).catch(function (err) {
          invalid.push({ ruleIndex: item.ruleIndex, message: err.message });
        });
      });
    });
    return chain.then(function () {
      invalid.forEach(function (bad) {
        if (state.rules[bad.ruleIndex]) {
          state.rules[bad.ruleIndex].error = bad.message;
        }
      });
      state.applyError = invalid.length
        ? invalid.length + ' 条规则被 Chrome 拒绝（已标记，未生效）：' + invalid[0].message
        : '规则写入失败：' + batchError.message;
      syncBadge();
      return persist();
    });
  }

  function applyRules() {
    if (previewMode) {
      return Promise.resolve();
    }
    return getDynamicRules()
      .then(function (oldRules) {
        var removeRuleIds = oldRules.map(function (r) { return r.id; });
        return removeRuleIds.length
          ? updateDynamicRules({ removeRuleIds: removeRuleIds })
          : Promise.resolve();
      })
      .then(function () {
        var built = buildDnrRules();
        if (!built.length) {
          clearRuleErrors();
          state.applyError = '';
          syncBadge();
          return;
        }
        var dnrRules = built.map(function (item) { return item.dnr; });
        return updateDynamicRules({ addRules: dnrRules })
          .then(function () {
            clearRuleErrors();
            state.applyError = '';
            syncBadge();
          })
          .catch(function (err) {
            return isolateInvalidRules(built, err);
          });
      })
      .catch(function (err) {
        state.applyError = '规则同步失败：' + err.message;
        syncBadge();
      });
  }

  /* ---------- 编辑器 & 请求头行 ---------- */

  function currentMode() {
    var inputs = document.getElementsByName('mode');
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].checked) {
        return inputs[i].value;
      }
    }
    return 'prefix';
  }

  function setMode(mode) {
    var target = mode === 'regex' || mode === 'headers' ? mode : 'prefix';
    var inputs = document.getElementsByName('mode');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].checked = inputs[i].value === target;
    }
  }

  function createHeaderRowEl(item) {
    var data = item || { operation: 'set', header: '', value: '' };
    var row = document.createElement('div');
    row.className = 'header-row';

    var sel = document.createElement('select');
    sel.className = 'hdr-op';
    var optSet = document.createElement('option');
    optSet.value = 'set';
    optSet.textContent = '设置';
    var optRm = document.createElement('option');
    optRm.value = 'remove';
    optRm.textContent = '移除';
    sel.appendChild(optSet);
    sel.appendChild(optRm);
    sel.value = data.operation === 'remove' ? 'remove' : 'set';

    var nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'hdr-name';
    nameInput.placeholder = 'X-Tenant-Id';
    nameInput.spellcheck = false;
    nameInput.value = data.header || '';

    var valInput = document.createElement('input');
    valInput.type = 'text';
    valInput.className = 'hdr-val';
    valInput.placeholder = 'Header 值';
    valInput.spellcheck = false;
    valInput.value = data.operation === 'remove' ? '' : (data.value || '');
    valInput.disabled = data.operation === 'remove';

    sel.addEventListener('change', function () {
      var isRemove = sel.value === 'remove';
      valInput.disabled = isRemove;
      if (isRemove) {
        valInput.value = '';
      }
    });

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn icon-btn-sm is-danger';
    delBtn.title = '删除此请求头';
    delBtn.setAttribute('aria-label', '删除此请求头');
    delBtn.setAttribute('data-action', 'remove-header');
    delBtn.appendChild(createSvgIcon('close'));

    row.appendChild(sel);
    row.appendChild(nameInput);
    row.appendChild(valInput);
    row.appendChild(delBtn);
    return row;
  }

  function resetHeaderRows(items) {
    var container = $('headerRows');
    container.innerHTML = '';
    var list = Array.isArray(items) && items.length ? items : [{ operation: 'set', header: '', value: '' }];
    list.forEach(function (item) {
      container.appendChild(createHeaderRowEl(item));
    });
  }

  function readHeaderRowsFromDom() {
    var rows = $('headerRows').children;
    var parsed = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var opEl = row.querySelector ? row.querySelector('.hdr-op') : row.children[0];
      var nameEl = row.querySelector ? row.querySelector('.hdr-name') : row.children[1];
      var valEl = row.querySelector ? row.querySelector('.hdr-val') : row.children[2];
      var op = opEl && opEl.value === 'remove' ? 'remove' : 'set';
      var header = nameEl ? nameEl.value.trim() : '';
      var value = valEl ? valEl.value.trim() : '';
      if (!header && !value) {
        continue;
      }
      if (!header || !HEADER_NAME_RE.test(header)) {
        return { error: '请求头名称不合法：' + (header || '不能为空') };
      }
      if (op === 'set' && !value) {
        return { error: '设置请求头「' + header + '」时请填写值' };
      }
      var entry = { header: header, operation: op };
      if (op !== 'remove') {
        entry.value = value;
      }
      parsed.push(entry);
    }
    if (!parsed.length) {
      return { error: '请至少配置一条请求头操作' };
    }
    return { error: '', headers: parsed };
  }

  function renderEditorMode(mode) {
    $('prefixFields').hidden = mode !== 'prefix';
    $('regexFields').hidden = mode !== 'regex';
    $('headerFields').hidden = mode !== 'headers';
    if (mode === 'prefix') {
      $('formHint').textContent = '保留原 URL 的路径与查询参数，只替换地址前缀。';
    } else if (mode === 'regex') {
      $('formHint').textContent = 'Chrome 的 regexSubstitution 用 \\1 引用捕获组，输入 $1 会自动转换。';
    } else {
      $('formHint').textContent = '在匹配前缀的请求上设置或移除指定 HTTP 请求头（如 Authorization、Tenant-Id）。';
    }
  }

  function clearEditorForm() {
    $('ruleName').value = '';
    $('ruleGroup').value = '';
    $('fromPrefix').value = '';
    $('toPrefix').value = '';
    $('regexFilter').value = '';
    $('regexSub').value = '';
    $('headerFromPrefix').value = '';
    resetHeaderRows([]);
  }

  function showFormError(message) {
    var el = $('formError');
    el.textContent = message;
    el.hidden = false;
  }

  function hideFormError() {
    $('formError').hidden = true;
  }

  function findRuleIndexById(id) {
    if (!id) {
      return -1;
    }
    for (var i = 0; i < state.rules.length; i++) {
      if (state.rules[i].id === id) {
        return i;
      }
    }
    return -1;
  }

  function closeGroupMenu() {
    var menu = $('groupMenu');
    var btn = $('groupDropdownBtn');
    if (menu) {
      menu.hidden = true;
    }
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
    }
  }

  function renderGroupMenu(useFilter) {
    var menu = $('groupMenu');
    var btn = $('groupDropdownBtn');
    var currentVal = cleanStr($('ruleGroup').value, MAX_GROUP_LEN);
    var info = collectGroups();
    var allNames = info.groups.map(function (g) { return g.name; });

    // 如果点箭头打开、输入框为空、或刚好等于某个已有分组名，则展示全部已有分组
    var shouldFilter = useFilter
      && currentVal.length > 0
      && allNames.indexOf(currentVal) === -1;

    var shown = shouldFilter
      ? info.groups.filter(function (g) { return g.name.toLowerCase().indexOf(currentVal.toLowerCase()) !== -1; })
      : info.groups;

    menu.innerHTML = '';

    shown.forEach(function (g) {
      var item = document.createElement('button');
      item.type = 'button';
      var isSelected = g.name === currentVal;
      item.className = 'combo-item' + (isSelected ? ' is-selected' : '');
      item.setAttribute('data-combo-value', g.name);
      var nameSpan = document.createElement('span');
      nameSpan.textContent = g.name;
      item.appendChild(nameSpan);
      var meta = document.createElement('span');
      meta.className = 'combo-item-meta';
      meta.textContent = (isSelected ? '\u2713 ' : '') + g.total;
      item.appendChild(meta);
      menu.appendChild(item);
    });

    if (currentVal && allNames.indexOf(currentVal) === -1) {
      var createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'combo-item is-create';
      createBtn.setAttribute('data-combo-value', currentVal);
      createBtn.textContent = '+ 新建分组「' + currentVal + '」';
      menu.appendChild(createBtn);
    } else if (!shown.length) {
      var empty = document.createElement('div');
      empty.className = 'combo-empty';
      empty.textContent = '暂无已有分组，直接输入即可创建';
      menu.appendChild(empty);
    }

    if (currentVal) {
      var div = document.createElement('div');
      div.className = 'combo-divider';
      menu.appendChild(div);
      var clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'combo-item is-clear';
      clearBtn.setAttribute('data-combo-clear', '1');
      clearBtn.textContent = '不分组（清除）';
      menu.appendChild(clearBtn);
    }

    menu.hidden = false;
    if (btn) {
      btn.setAttribute('aria-expanded', 'true');
    }
  }

  function populateGroupSuggestions() {
    closeGroupMenu();
  }

  function fillEditorFieldsFromRule(rule) {
    $('ruleName').value = cleanStr(rule.name, MAX_NAME_LEN);
    $('ruleGroup').value = cleanStr(rule.group, MAX_GROUP_LEN);
    if (rule.type === 'regex') {
      $('regexFilter').value = rule.filter || '';
      $('regexSub').value = rule.substitution || '';
    } else if (rule.type === 'headers') {
      $('headerFromPrefix').value = rule.from || '';
      resetHeaderRows(rule.headers || []);
    } else {
      $('fromPrefix').value = rule.from || '';
      $('toPrefix').value = rule.to || '';
    }
  }

  function openAddView() {
    state.view = 'editor';
    state.editingId = '';
    clearEditorForm();
    hideFormError();
    populateGroupSuggestions();
    setMode('prefix');
    if (state.activeGroup !== GROUP_ALL && state.activeGroup !== GROUP_UNGROUPED) {
      $('ruleGroup').value = state.activeGroup;
    }
    $('editorTitle').textContent = '新建规则';
    $('editorSubmitBtn').textContent = '添加规则';
    $('modeSegmented').hidden = false;
    $('editorModeTag').hidden = true;
    renderEditorMode('prefix');
    renderView();
    $('ruleName').focus();
  }

  function openCloneView(index) {
    var rule = state.rules[index];
    if (!rule) {
      return;
    }
    var mode = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';
    state.view = 'editor';
    state.editingId = '';
    clearEditorForm();
    hideFormError();
    populateGroupSuggestions();
    setMode(mode);
    fillEditorFieldsFromRule(rule);
    var baseName = cleanStr(rule.name, MAX_NAME_LEN);
    $('ruleName').value = baseName ? (baseName + ' 副本').slice(0, MAX_NAME_LEN) : '';
    $('editorTitle').textContent = '复制规则';
    $('editorSubmitBtn').textContent = '添加规则';
    $('modeSegmented').hidden = false;
    $('editorModeTag').hidden = true;
    renderEditorMode(mode);
    renderView();
    $('ruleName').focus();
  }

  function openEditView(index) {
    var rule = state.rules[index];
    if (!rule) {
      return;
    }
    var mode = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';
    state.view = 'editor';
    state.editingId = rule.id;
    clearEditorForm();
    hideFormError();
    populateGroupSuggestions();
    fillEditorFieldsFromRule(rule);
    $('editorTitle').textContent = '编辑规则';
    $('editorSubmitBtn').textContent = '保存修改';
    $('modeSegmented').hidden = true;
    $('editorModeTag').className = 'rule-badge is-mode-pill is-' + mode;
    $('editorModeTag').textContent = mode === 'regex' ? '正则替换' : (mode === 'headers' ? '请求头' : '前缀替换');
    $('editorModeTag').hidden = false;
    renderEditorMode(mode);
    renderView();
    $('ruleName').focus();
  }

  function closeEditorView() {
    state.view = 'list';
    state.editingId = '';
    closeGroupMenu();
    clearEditorForm();
    hideFormError();
    renderView();
  }

  function readRuleForm(mode) {
    var name = cleanStr($('ruleName').value, MAX_NAME_LEN);
    var group = cleanStr($('ruleGroup').value, MAX_GROUP_LEN);
    if (!name) {
      return { error: '请填写「规则名称」' };
    }

    if (mode === 'prefix') {
      var from = $('fromPrefix').value.trim();
      var to = $('toPrefix').value.trim();
      if (!from || !to) {
        return { error: '请填写「原请求地址」和「转发目标」' };
      }
      if (!/^https?:\/\//i.test(from)) {
        return { error: '原请求地址需要以 http:// 或 https:// 开头' };
      }
      if (!/^https?:\/\//i.test(to)) {
        return { error: '转发目标需要以 http:// 或 https:// 开头' };
      }
      return {
        error: '',
        values: {
          type: 'prefix',
          name: name,
          group: group,
          from: from.replace(/\/+$/, ''),
          to: to.replace(/\/+$/, '')
        }
      };
    }

    if (mode === 'headers') {
      var hFrom = $('headerFromPrefix').value.trim();
      if (!hFrom) {
        return { error: '请填写「匹配地址前缀」' };
      }
      if (!/^https?:\/\//i.test(hFrom)) {
        return { error: '匹配地址前缀需要以 http:// 或 https:// 开头' };
      }
      var hRes = readHeaderRowsFromDom();
      if (hRes.error) {
        return { error: hRes.error };
      }
      return {
        error: '',
        values: {
          type: 'headers',
          name: name,
          group: group,
          from: hFrom.replace(/\/+$/, ''),
          headers: hRes.headers
        }
      };
    }

    var filter = $('regexFilter').value.trim();
    var substitution = $('regexSub').value.trim();
    if (!filter || !substitution) {
      return { error: '请填写「匹配正则」和「替换目标」' };
    }
    try {
      new RegExp(filter);
    } catch (e) {
      return { error: '匹配正则不合法：' + e.message };
    }
    return {
      error: '',
      values: {
        type: 'regex',
        name: name,
        group: group,
        filter: filter,
        substitution: normalizeSubstitution(substitution)
      }
    };
  }

  function submitEditor() {
    if (state.editingId) {
      var index = findRuleIndexById(state.editingId);
      if (index < 0) {
        closeEditorView();
        return;
      }
      var target = state.rules[index];
      var editMode = target.type === 'regex' || target.type === 'headers' ? target.type : 'prefix';
      var editResult = readRuleForm(editMode);
      if (editResult.error) {
        showFormError(editResult.error);
        return;
      }
      Object.keys(editResult.values).forEach(function (key) {
        target[key] = editResult.values[key];
      });
      target.error = '';
      closeEditorView();
      persist().then(applyRules).then(render);
      return;
    }

    var addResult = readRuleForm(currentMode());
    if (addResult.error) {
      showFormError(addResult.error);
      return;
    }
    var rule = addResult.values;
    rule.id = genId();
    rule.enabled = true;
    rule.error = '';
    state.rules.unshift(rule);
    closeEditorView();
    persist().then(applyRules).then(render);
  }

  function fillActiveTabOrigin(targetInput) {
    hideFormError();
    if (previewMode) {
      targetInput.value = 'https://current-tab.example.com';
      targetInput.focus();
      return;
    }
    queryActiveTab()
      .then(function (tab) {
        if (!tab || !tab.url) {
          showFormError('未能读取当前标签页地址');
          return;
        }
        var parsed;
        try {
          parsed = new URL(tab.url);
        } catch (e) {
          showFormError('当前标签页不是 http/https 页面，无法提取域名');
          return;
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          showFormError('当前标签页不是 http/https 页面，无法提取域名');
          return;
        }
        targetInput.value = parsed.origin;
        targetInput.focus();
      })
      .catch(function (err) {
        showFormError('读取标签页失败：' + err.message);
      });
  }

  /* ---------- 导入 / 导出 JSON ---------- */

  function buildExportPayload() {
    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      rules: state.rules.map(function (r) {
        return cloneRuleData(r);
      })
    };
  }

  function showTransferMsg(text, isError) {
    var el = $('transferMsg');
    el.textContent = text;
    el.className = 'transfer-msg' + (isError ? ' is-error' : '');
    el.hidden = false;
  }

  function getImportMode() {
    var inputs = document.getElementsByName('importMode');
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].checked) {
        return inputs[i].value;
      }
    }
    return 'merge';
  }

  function fallbackNameFromRule(raw) {
    if (raw.type === 'regex') {
      return '正则规则';
    }
    var fromUrl = cleanStr(raw.from, 0);
    if (fromUrl) {
      try {
        var parsed = new URL(fromUrl);
        return cleanStr(parsed.hostname + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''), MAX_NAME_LEN);
      } catch (e) {
        return cleanStr(fromUrl, MAX_NAME_LEN);
      }
    }
    return raw.type === 'headers' ? '请求头规则' : '导入规则';
  }

  function normalizeImportedRule(raw) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var name = cleanStr(raw.name, MAX_NAME_LEN) || fallbackNameFromRule(raw);
    var group = cleanStr(raw.group, MAX_GROUP_LEN);
    var enabled = raw.enabled !== false;

    if (raw.type === 'headers') {
      var hFrom = cleanStr(raw.from, 0);
      if (!/^https?:\/\//i.test(hFrom) || !Array.isArray(raw.headers)) {
        return null;
      }
      var validHeaders = [];
      for (var i = 0; i < raw.headers.length; i++) {
        var h = raw.headers[i];
        if (!h || typeof h !== 'object') {
          continue;
        }
        var hName = cleanStr(h.header, 0);
        var op = h.operation === 'remove' ? 'remove' : 'set';
        var hVal = cleanStr(h.value, 0);
        if (!hName || !HEADER_NAME_RE.test(hName)) {
          continue;
        }
        if (op === 'set' && !hVal) {
          continue;
        }
        var item = { header: hName, operation: op };
        if (op !== 'remove') {
          item.value = hVal;
        }
        validHeaders.push(item);
      }
      if (!validHeaders.length) {
        return null;
      }
      return {
        id: genId(),
        type: 'headers',
        name: name,
        group: group,
        from: hFrom.replace(/\/+$/, ''),
        headers: validHeaders,
        enabled: enabled,
        error: ''
      };
    }

    if (raw.type === 'regex') {
      var filter = cleanStr(raw.filter, 0);
      var sub = cleanStr(raw.substitution, 0);
      if (!filter || !sub) {
        return null;
      }
      try {
        new RegExp(filter);
      } catch (e) {
        return null;
      }
      return {
        id: genId(),
        type: 'regex',
        name: name,
        group: group,
        filter: filter,
        substitution: normalizeSubstitution(sub),
        enabled: enabled,
        error: ''
      };
    }

    if (raw.type === 'prefix') {
      var from = cleanStr(raw.from, 0);
      var to = cleanStr(raw.to, 0);
      if (!/^https?:\/\//i.test(from) || !/^https?:\/\//i.test(to)) {
        return null;
      }
      return {
        id: genId(),
        type: 'prefix',
        name: name,
        group: group,
        from: from.replace(/\/+$/, ''),
        to: to.replace(/\/+$/, ''),
        enabled: enabled,
        error: ''
      };
    }

    return null;
  }

  function parseImportedRules(rawText) {
    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      return { error: 'JSON 格式错误：' + e.message, rules: [], skipped: 0 };
    }
    var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rules) ? parsed.rules : null);
    if (!arr) {
      return { error: '未找到 rules 数组，请使用本插件导出的 JSON', rules: [], skipped: 0 };
    }
    var valid = [];
    var skipped = 0;
    arr.forEach(function (item) {
      var norm = normalizeImportedRule(item);
      if (norm) {
        valid.push(norm);
      } else {
        skipped++;
      }
    });
    return { error: '', rules: valid, skipped: skipped };
  }

  function applyImportedJson(rawText) {
    var text = (rawText || '').trim();
    if (!text) {
      showTransferMsg('请先选择 JSON 文件或粘贴内容', true);
      return;
    }
    var result = parseImportedRules(text);
    if (result.error) {
      showTransferMsg(result.error, true);
      return;
    }
    if (!result.rules.length) {
      showTransferMsg('没有可导入的有效规则（跳过 ' + result.skipped + ' 条）', true);
      return;
    }
    var mode = getImportMode();
    if (mode === 'replace') {
      for (var i = state.rules.length - 1; i >= 0; i--) {
        pushHistory(state.rules[i]);
      }
      state.rules = result.rules;
      state.activeGroup = GROUP_ALL;
    } else {
      state.rules = result.rules.concat(state.rules);
    }
    $('importTextarea').value = '';
    var summary = '已导入 ' + result.rules.length + ' 条' + (result.skipped ? '（跳过 ' + result.skipped + ' 条无效）' : '');
    showTransferMsg(summary, false);
    persist().then(applyRules).then(render);
  }

  function onExportFile() {
    var json = JSON.stringify(buildExportPayload(), null, 2);
    var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'request-forwarder-rules-' + formatDateCompact() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showTransferMsg('已导出 ' + state.rules.length + ' 条规则', false);
  }

  function onCopyJson() {
    var json = JSON.stringify(buildExportPayload(), null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json)
        .then(function () {
          showTransferMsg('已复制 JSON 到剪贴板', false);
        })
        .catch(function () {
          $('importTextarea').value = json;
          showTransferMsg('已填入下方输入框，请手动复制', false);
        });
      return;
    }
    $('importTextarea').value = json;
    showTransferMsg('已填入下方输入框，请手动复制', false);
  }

  function renderTransferPane() {
    var isExport = state.transferTab !== 'import';
    $('transferTabExport').classList.toggle('is-active', isExport);
    $('transferTabImport').classList.toggle('is-active', !isExport);
    $('transferExportPane').hidden = !isExport;
    $('transferImportPane').hidden = isExport;
    $('exportSummaryText').textContent = '当前共 ' + state.rules.length + ' 条规则（含命名、分组与请求头）';
    var mode = getImportMode();
    $('importModeHint').textContent = mode === 'replace'
      ? '旧规则自动移入 3 天回收站'
      : '保留现有规则，追加导入项';
  }

  function openModal(name) {
    if (state.modal === name) {
      closeModal();
      return;
    }
    state.modal = name;
    if (name === 'transfer') {
      $('transferMsg').hidden = true;
      renderTransferPane();
    }
    renderView();
    if (name === 'test') {
      $('testUrl').focus();
    }
  }

  function openDetailModal(index) {
    var rule = state.rules[index];
    if (!rule) {
      return;
    }
    state.detailId = rule.id;
    state.detailTab = 'visual';
    state.modal = 'detail';
    $('detailMsg').hidden = true;
    renderView();
    renderDetailModal();
  }

  function renderDetailModal() {
    var index = findRuleIndexById(state.detailId);
    if (index < 0) {
      if (state.modal === 'detail') {
        closeModal();
      }
      return;
    }
    var rule = state.rules[index];
    var type = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';

    var badge = $('detailModeBadge');
    badge.className = 'rule-badge is-' + type;
    badge.textContent = ruleTypeLabel(type);

    var isVisual = state.detailTab !== 'json';
    $('detailTabVisual').classList.toggle('is-active', isVisual);
    $('detailTabJson').classList.toggle('is-active', !isVisual);
    $('detailVisualPane').hidden = !isVisual;
    $('detailJsonPane').hidden = isVisual;

    // 格式化 JSON 视图
    $('detailJsonPane').textContent = JSON.stringify(cloneRuleData(rule), null, 2);

    // 结构化概览视图
    var pane = $('detailVisualPane');
    pane.innerHTML = '';

    var metaGrid = document.createElement('div');
    metaGrid.className = 'detail-meta-grid';
    [
      { label: '规则名称', value: cleanStr(rule.name, MAX_NAME_LEN) || '未命名', cls: '' },
      { label: '分组', value: cleanStr(rule.group, MAX_GROUP_LEN) || '未分组', cls: '' },
      { label: '状态', value: rule.enabled ? '已启用' : '已停用', cls: rule.enabled ? 'is-on' : 'is-off' }
    ].forEach(function (m) {
      var cell = document.createElement('div');
      cell.className = 'detail-meta-cell';
      var lbl = document.createElement('div');
      lbl.className = 'detail-label';
      lbl.textContent = m.label;
      var val = document.createElement('div');
      val.className = 'detail-meta-val' + (m.cls ? ' ' + m.cls : '');
      val.title = m.value;
      val.textContent = m.value;
      cell.appendChild(lbl);
      cell.appendChild(val);
      metaGrid.appendChild(cell);
    });
    pane.appendChild(metaGrid);

    function appendCodeBlock(label, text) {
      var block = document.createElement('div');
      block.className = 'detail-block';
      var lbl = document.createElement('div');
      lbl.className = 'detail-label';
      lbl.textContent = label;
      var code = document.createElement('div');
      code.className = 'detail-code';
      code.textContent = text;
      block.appendChild(lbl);
      block.appendChild(code);
      pane.appendChild(block);
    }

    if (type === 'regex') {
      appendCodeBlock('匹配正则（regexFilter）', rule.filter || '');
      appendCodeBlock('替换目标（regexSubstitution）', rule.substitution || '');
    } else if (type === 'headers') {
      appendCodeBlock('匹配地址前缀', rule.from || '');
      var headers = Array.isArray(rule.headers) ? rule.headers : [];
      var hBlock = document.createElement('div');
      hBlock.className = 'detail-block';
      var hLbl = document.createElement('div');
      hLbl.className = 'detail-label';
      hLbl.textContent = '请求头配置（共 ' + headers.length + ' 项）';
      var hList = document.createElement('div');
      hList.className = 'detail-headers-list';
      headers.forEach(function (h) {
        var item = document.createElement('div');
        item.className = 'detail-header-item';
        var op = document.createElement('span');
        var isRemove = h.operation === 'remove';
        op.className = 'detail-op-tag ' + (isRemove ? 'is-remove' : 'is-set');
        op.textContent = isRemove ? '移除' : '设置';
        item.appendChild(op);
        item.appendChild(document.createTextNode(isRemove ? (h.header || '') : ((h.header || '') + ' = ' + (h.value || ''))));
        hList.appendChild(item);
      });
      hBlock.appendChild(hLbl);
      hBlock.appendChild(hList);
      pane.appendChild(hBlock);
    } else {
      appendCodeBlock('原请求地址', rule.from || '');
      appendCodeBlock('转发目标', rule.to || '');
    }

    if (rule.error) {
      var err = document.createElement('div');
      err.className = 'alert';
      err.textContent = 'Chrome 拒绝：' + rule.error;
      pane.appendChild(err);
    }
  }

  function closeModal() {
    state.modal = '';
    renderView();
  }

  /* ---------- 渲染 ---------- */

  function renderView() {
    var inEditor = state.view === 'editor';
    if (inEditor && state.modal) {
      state.modal = '';
    }

    $('listView').hidden = inEditor;
    $('editorView').hidden = !inEditor;
    $('openAddBtn').hidden = inEditor;
    $('footerBar').hidden = inEditor;

    var showTest = !inEditor && state.modal === 'test';
    var showTransfer = !inEditor && state.modal === 'transfer';
    var showHistory = !inEditor && state.modal === 'history';
    var showDetail = !inEditor && state.modal === 'detail';
    $('testModal').hidden = !showTest;
    $('transferModal').hidden = !showTransfer;
    $('historyModal').hidden = !showHistory;
    $('detailModal').hidden = !showDetail;
    if (document.body && document.body.classList) {
      document.body.classList.toggle('has-modal', showTest || showTransfer || showHistory || showDetail);
    }

    $('toggleTestBtn').classList.toggle('is-active', showTest);
    $('toggleTestBtn').setAttribute('aria-expanded', String(showTest));
    $('toggleTransferBtn').classList.toggle('is-active', showTransfer);
    $('toggleTransferBtn').setAttribute('aria-expanded', String(showTransfer));
    $('toggleHistoryBtn').classList.toggle('is-active', showHistory);
    $('toggleHistoryBtn').setAttribute('aria-expanded', String(showHistory));
  }

  function renderStatus() {
    var badge = $('statusBadge');
    var label = $('statusLabel');
    if (previewMode) {
      label.textContent = '预览模式';
      badge.className = 'status-badge';
      return;
    }
    var totalCount = state.rules.length;
    var activeCount = state.rules.filter(function (rule) { return rule.enabled; }).length;
    if (!state.globalEnabled) {
      label.textContent = '已暂停';
      badge.className = 'status-badge';
    } else if (!totalCount) {
      label.textContent = '无规则';
      badge.className = 'status-badge';
    } else {
      label.textContent = activeCount + '/' + totalCount + ' 生效';
      badge.className = activeCount ? 'status-badge is-on' : 'status-badge';
    }
    syncBadge();
  }

  function renderGroupBar() {
    var bar = $('groupBar');
    var info = collectGroups();
    if (!info.groups.length) {
      state.activeGroup = GROUP_ALL;
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }

    var validKeys = [GROUP_ALL];
    info.groups.forEach(function (g) { validKeys.push(g.name); });
    if (info.hasUngrouped) {
      validKeys.push(GROUP_UNGROUPED);
    }
    if (validKeys.indexOf(state.activeGroup) === -1) {
      state.activeGroup = GROUP_ALL;
    }

    bar.hidden = false;
    bar.innerHTML = '';

    function appendPill(key, text, countText, extraClass) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'group-pill' + (extraClass ? ' ' + extraClass : '') + (state.activeGroup === key ? ' is-active' : '');
      btn.setAttribute('data-group', key);
      btn.appendChild(document.createTextNode(text));
      if (countText) {
        var c = document.createElement('span');
        c.className = 'group-pill-count';
        c.textContent = countText;
        btn.appendChild(c);
      }
      bar.appendChild(btn);
    }

    appendPill(GROUP_ALL, '全部', String(state.rules.length), '');
    info.groups.forEach(function (g) {
      appendPill(g.name, g.name, g.active + '/' + g.total, '');
    });
    if (info.hasUngrouped) {
      var ugTotal = state.rules.filter(function (r) { return !cleanStr(r.group, MAX_GROUP_LEN); }).length;
      appendPill(GROUP_UNGROUPED, '未分组', String(ugTotal), 'is-ungrouped');
    }
  }

  function buildRuleRoute(rule) {
    var type = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';
    var fromText = type === 'regex' ? (rule.filter || '') : (rule.from || '');
    var toText = type === 'regex'
      ? (rule.substitution || '')
      : (type === 'headers' ? summarizeHeaders(rule.headers) : (rule.to || ''));

    var route = document.createElement('div');
    route.className = 'rule-route';

    // 左侧垂直流向轨道：空心源点 → 细竖线 → 彩色目标箭头
    var rail = document.createElement('div');
    rail.className = 'route-rail';
    rail.setAttribute('aria-hidden', 'true');

    var dot = document.createElement('span');
    dot.className = 'rail-dot';
    rail.appendChild(dot);

    var stem = document.createElement('span');
    stem.className = 'rail-stem';
    rail.appendChild(stem);

    var arrow = document.createElement('span');
    arrow.className = 'rail-arrow is-' + type;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 8 8');
    svg.setAttribute('width', '8');
    svg.setAttribute('height', '8');
    svg.setAttribute('fill', 'currentColor');
    var tri = document.createElementNS(ns, 'path');
    tri.setAttribute('d', type === 'headers' ? 'M4 1l3 3-3 3-3-3z' : 'M1.5 1L7 4 1.5 7z');
    svg.appendChild(tri);
    arrow.appendChild(svg);
    rail.appendChild(arrow);

    route.appendChild(rail);

    var fromVal = document.createElement('div');
    fromVal.className = 'route-text is-from';
    fromVal.title = fromText;
    fromVal.textContent = fromText;
    route.appendChild(fromVal);

    var toVal = document.createElement('div');
    toVal.className = 'route-text is-to';
    toVal.title = toText;
    toVal.textContent = toText;
    route.appendChild(toVal);

    return route;
  }

  function buildRuleTitleCluster(rule, showGroupChip, gripEl) {
    var left = document.createElement('div');
    left.className = 'rule-top-left';
    if (gripEl) {
      left.appendChild(gripEl);
    }

    var type = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';
    var cleanName = cleanStr(rule.name, MAX_NAME_LEN);
    var title = document.createElement('span');
    title.className = 'rule-name' + (cleanName ? '' : ' is-unnamed');
    title.title = cleanName || '未命名（建议编辑补全）';
    title.textContent = cleanName || '未命名';
    left.appendChild(title);

    // 每一条规则都显示彩色类型标签（前缀=蓝 / 正则=橙 / 请求头=绿）
    var badge = document.createElement('span');
    badge.className = 'rule-badge is-' + type;
    badge.textContent = ruleTypeLabel(type);
    left.appendChild(badge);

    var cleanGroup = showGroupChip ? cleanStr(rule.group, MAX_GROUP_LEN) : '';
    if (cleanGroup) {
      var chip = document.createElement('span');
      chip.className = 'rule-group';
      chip.textContent = cleanGroup;
      left.appendChild(chip);
    }
    return left;
  }

  function buildSwitch(checked) {
    var label = document.createElement('label');
    label.className = 'switch switch-sm';
    label.title = '启用 / 停用';
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    input.setAttribute('data-action', 'toggle');
    var track = document.createElement('span');
    track.className = 'track';
    var thumb = document.createElement('span');
    thumb.className = 'thumb';
    track.appendChild(thumb);
    label.appendChild(input);
    label.appendChild(track);
    return label;
  }

  function renderList() {
    renderGroupBar();

    var list = $('ruleList');
    list.innerHTML = '';
    list.classList.toggle('is-paused', !state.globalEnabled);

    var totalCount = state.rules.length;
    $('listFilterRow').hidden = totalCount === 0;
    $('searchClearBtn').hidden = !state.searchQuery;
    $('listToolbar').hidden = totalCount === 0;
    $('emptyTip').hidden = totalCount > 0;

    var entries = getFilteredEntries();
    $('filterEmptyTip').hidden = totalCount === 0 || entries.length > 0;

    // 每个页签固定展示两个明确操作按钮：停用/启用 + 清空
    var tabRules = state.activeGroup === GROUP_ALL
      ? state.rules
      : state.rules.filter(function (r) { return ruleMatchesGroup(r, state.activeGroup); });
    var tabActiveCount = tabRules.filter(function (r) { return !!r.enabled; }).length;
    var tabLabel = state.activeGroup === GROUP_ALL
      ? '全部'
      : (state.activeGroup === GROUP_UNGROUPED ? '未分组' : state.activeGroup);
    var metaText = tabLabel + ' · ' + tabActiveCount + '/' + tabRules.length + ' 生效';
    if (state.searchQuery.trim()) {
      metaText += '（筛选 ' + entries.length + '）';
    }
    $('listMeta').textContent = metaText;

    var anyOn = tabActiveCount > 0;
    var groupToggleBtn = $('groupToggleBtn');
    var groupClearBtn = $('groupClearBtn');
    if (state.activeGroup === GROUP_ALL) {
      groupToggleBtn.textContent = anyOn ? '全部停用' : '全部启用';
      groupClearBtn.textContent = '清空全部';
    } else {
      groupToggleBtn.textContent = anyOn ? '停用本组' : '启用本组';
      groupClearBtn.textContent = '清空本组';
    }
    groupToggleBtn.className = 'act-btn ' + (anyOn ? 'is-disable' : 'is-enable');

    var applyError = $('applyError');
    if (state.applyError) {
      applyError.textContent = state.applyError;
      applyError.hidden = false;
    } else {
      applyError.hidden = true;
    }

    var draggable = isDragEnabled();
    var showGroupChip = state.activeGroup === GROUP_ALL;

    entries.forEach(function (item) {
      var rule = item.rule;
      var realIndex = item.index;
      var type = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';

      var row = document.createElement('div');
      row.className = 'rule is-' + type;
      if (!rule.enabled) {
        row.className += ' is-off';
      }
      if (rule.error) {
        row.className += ' has-error';
      }
      row.setAttribute('data-index', String(realIndex));
      row.draggable = draggable;

      var grip = document.createElement('span');
      grip.className = 'drag-grip' + (draggable ? '' : ' is-drag-disabled');
      grip.title = draggable ? '拖拽调整优先级（靠上优先）' : '清空搜索与分组筛选后可拖拽排序';
      grip.setAttribute('aria-hidden', 'true');
      grip.appendChild(createSvgIcon('grip'));

      var top = document.createElement('div');
      top.className = 'rule-top';
      top.appendChild(buildRuleTitleCluster(rule, showGroupChip, grip));

      // 复制前新增眼睛图标（查看格式化详情），共 4 个精致按钮 + 启用/停用开关
      var actions = document.createElement('div');
      actions.className = 'rule-actions';

      var inspectBtn = document.createElement('button');
      inspectBtn.className = 'icon-btn row-act is-inspect';
      inspectBtn.type = 'button';
      inspectBtn.title = '查看格式化详情';
      inspectBtn.setAttribute('aria-label', '查看规则详情');
      inspectBtn.setAttribute('data-action', 'inspect');
      inspectBtn.appendChild(createSvgIcon('inspect'));
      actions.appendChild(inspectBtn);

      var cloneBtn = document.createElement('button');
      cloneBtn.className = 'icon-btn row-act is-clone';
      cloneBtn.type = 'button';
      cloneBtn.title = '复制为新规则';
      cloneBtn.setAttribute('aria-label', '复制规则');
      cloneBtn.setAttribute('data-action', 'clone');
      cloneBtn.appendChild(createSvgIcon('clone'));
      actions.appendChild(cloneBtn);

      var editBtn = document.createElement('button');
      editBtn.className = 'icon-btn row-act is-edit';
      editBtn.type = 'button';
      editBtn.title = '编辑（或双击此行）';
      editBtn.setAttribute('aria-label', '编辑规则');
      editBtn.setAttribute('data-action', 'edit');
      editBtn.appendChild(createSvgIcon('edit'));
      actions.appendChild(editBtn);

      var delBtn = document.createElement('button');
      delBtn.className = 'icon-btn row-act is-danger';
      delBtn.type = 'button';
      delBtn.title = '删除（移入回收站，保留 3 天）';
      delBtn.setAttribute('aria-label', '删除规则');
      delBtn.setAttribute('data-action', 'delete');
      delBtn.appendChild(createSvgIcon('delete'));
      actions.appendChild(delBtn);

      actions.appendChild(buildSwitch(rule.enabled));
      top.appendChild(actions);

      row.appendChild(top);
      row.appendChild(buildRuleRoute(rule));

      if (rule.error) {
        var error = document.createElement('div');
        error.className = 'rule-error';
        error.textContent = 'Chrome 拒绝：' + rule.error;
        row.appendChild(error);
      }

      list.appendChild(row);
    });
  }

  function renderHistory() {
    var list = $('historyList');
    list.innerHTML = '';
    var count = state.history.length;
    $('historyCount').textContent = String(count);
    $('historyEmptyTip').hidden = count > 0;
    $('clearHistory').hidden = count === 0;

    state.history.forEach(function (entry, index) {
      var rule = entry.rule || {};
      var hType = rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix';
      var row = document.createElement('div');
      row.className = 'rule is-' + hType;
      row.setAttribute('data-index', String(index));

      var top = document.createElement('div');
      top.className = 'rule-top';
      top.appendChild(buildRuleTitleCluster(rule, true, null));

      var actions = document.createElement('div');
      actions.className = 'rule-actions';

      var restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'act-btn is-enable';
      restore.title = '恢复到规则列表';
      restore.setAttribute('data-action', 'restore');
      restore.textContent = '恢复';

      var forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'act-btn is-danger';
      forget.title = '从回收站彻底移除';
      forget.setAttribute('aria-label', '从回收站移除');
      forget.setAttribute('data-action', 'forget');
      forget.textContent = '移除';

      actions.appendChild(restore);
      actions.appendChild(forget);
      top.appendChild(actions);

      row.appendChild(top);
      row.appendChild(buildRuleRoute(rule));

      var meta = document.createElement('div');
      meta.className = 'rule-meta';
      meta.textContent = '删除于 ' + formatTime(entry.deletedAt);
      row.appendChild(meta);

      list.appendChild(row);
    });
  }

  /* ---------- 规则试算 ---------- */

  function toJsSubstitution(substitution) {
    return substitution.replace(/\\(\d)/g, '$$$1');
  }

  function testUrl(url) {
    var hits = [];
    state.rules.forEach(function (rule) {
      if (!rule.enabled) {
        return;
      }
      var re;
      var target;
      if (rule.type === 'headers') {
        try {
          re = new RegExp('^' + escapeRegExp(rule.from) + '(.*)');
        } catch (e) {
          return;
        }
        if (!re.test(url)) {
          return;
        }
        target = '修改请求头：' + summarizeHeaders(rule.headers);
      } else if (rule.type === 'regex') {
        try {
          re = new RegExp(rule.filter);
        } catch (e) {
          return;
        }
        if (!re.test(url)) {
          return;
        }
        target = url.replace(re, toJsSubstitution(rule.substitution));
      } else {
        try {
          re = new RegExp('^' + escapeRegExp(rule.from) + '(.*)');
        } catch (e) {
          return;
        }
        if (!re.test(url)) {
          return;
        }
        target = url.replace(re, function (match, rest) {
          return rule.to + (rest || '');
        });
      }
      hits.push({
        type: rule.type === 'regex' || rule.type === 'headers' ? rule.type : 'prefix',
        name: cleanStr(rule.name, MAX_NAME_LEN),
        target: target
      });
    });
    return hits;
  }

  function renderTest() {
    var input = $('testUrl');
    var box = $('testResult');
    var hint = $('testEmptyHint');
    var clearBtn = $('testClearBtn');
    var url = input.value.trim();
    clearBtn.hidden = !url;
    if (!url) {
      box.hidden = true;
      hint.hidden = false;
      return;
    }
    hint.hidden = true;
    box.hidden = false;
    box.innerHTML = '';

    var status = document.createElement('div');
    if (!state.globalEnabled) {
      status.className = 'test-status none';
      status.textContent = '总开关已暂停，规则不生效。';
      box.appendChild(status);
      return;
    }

    var hits = testUrl(url);
    if (!hits.length) {
      status.className = 'test-status none';
      status.textContent = '无规则命中，请求原样发出。';
      box.appendChild(status);
      return;
    }

    status.className = 'test-status ok';
    status.textContent = '命中 ' + hits.length + ' 条规则：';
    box.appendChild(status);

    hits.forEach(function (hit) {
      var item = document.createElement('div');
      item.className = 'test-hit';
      var head = document.createElement('div');
      head.className = 'test-hit-head';
      var nameEl = document.createElement('span');
      nameEl.className = 'test-hit-name';
      nameEl.textContent = hit.name || '未命名';
      head.appendChild(nameEl);
      var badge = document.createElement('span');
      badge.className = 'rule-badge is-' + hit.type;
      badge.textContent = ruleTypeLabel(hit.type);
      head.appendChild(badge);
      item.appendChild(head);
      var urlEl = document.createElement('div');
      urlEl.className = 'test-hit-url';
      urlEl.textContent = hit.target;
      item.appendChild(urlEl);
      box.appendChild(item);
    });
  }

  function render() {
    renderView();
    renderStatus();
    renderList();
    renderHistory();
    renderTest();
    if (state.modal === 'transfer') {
      renderTransferPane();
    } else if (state.modal === 'detail') {
      renderDetailModal();
    }
  }

  /* ---------- 事件 ---------- */

  function indexFromEvent(event, listName) {
    var el = event.target;
    if (!el || !el.closest) {
      return -1;
    }
    var row = el.closest('.rule');
    if (!row) {
      return -1;
    }
    var index = Number(row.getAttribute('data-index'));
    var size = listName === 'history' ? state.history.length : state.rules.length;
    if (isNaN(index) || index < 0 || index >= size) {
      return -1;
    }
    return index;
  }

  function clearDropIndicators() {
    var list = $('ruleList');
    if (!list || !list.children) {
      return;
    }
    for (var i = 0; i < list.children.length; i++) {
      var child = list.children[i];
      if (child.classList) {
        child.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
      }
    }
  }

  function reorderRules(fromIndex, toIndex) {
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex
      || fromIndex >= state.rules.length || toIndex >= state.rules.length) {
      return;
    }
    var moved = state.rules.splice(fromIndex, 1)[0];
    state.rules.splice(toIndex, 0, moved);
    persist().then(applyRules).then(render);
  }

  function onListClick(event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!btn) {
      return;
    }
    var action = btn.getAttribute('data-action');
    if (action !== 'delete' && action !== 'edit' && action !== 'clone' && action !== 'inspect') {
      return;
    }
    var index = indexFromEvent(event, 'rules');
    if (index < 0) {
      return;
    }
    if (action === 'inspect') {
      openDetailModal(index);
      return;
    }
    if (action === 'clone') {
      openCloneView(index);
      return;
    }
    if (action === 'edit') {
      openEditView(index);
      return;
    }
    pushHistory(state.rules[index]);
    state.rules.splice(index, 1);
    persist().then(applyRules).then(render);
  }

  function onListChange(event) {
    var el = event.target;
    if (!el || !el.getAttribute || el.getAttribute('data-action') !== 'toggle') {
      return;
    }
    var index = indexFromEvent(event, 'rules');
    if (index < 0) {
      return;
    }
    state.rules[index].enabled = el.checked;
    persist().then(applyRules).then(render);
  }

  function onHistoryClick(event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!btn) {
      return;
    }
    var action = btn.getAttribute('data-action');
    if (action !== 'restore' && action !== 'forget') {
      return;
    }
    var index = indexFromEvent(event, 'history');
    if (index < 0) {
      return;
    }
    if (action === 'restore') {
      restoreHistoryEntry(index);
      return;
    }
    state.history.splice(index, 1);
    persist().then(render);
  }

  function bindEvents() {
    var modeInputs = document.getElementsByName('mode');
    for (var i = 0; i < modeInputs.length; i++) {
      modeInputs[i].addEventListener('change', function () {
        renderEditorMode(currentMode());
        hideFormError();
      });
    }

    $('themeToggleBtn').addEventListener('click', onToggleTheme);
    $('openAddBtn').addEventListener('click', openAddView);
    $('emptyAddBtn').addEventListener('click', openAddView);
    $('editorBackBtn').addEventListener('click', closeEditorView);
    $('editorCancelBtn').addEventListener('click', closeEditorView);
    $('editorSubmitBtn').addEventListener('click', submitEditor);

    $('fillPrefixOriginBtn').addEventListener('click', function () {
      fillActiveTabOrigin($('fromPrefix'));
    });
    $('fillHeaderOriginBtn').addEventListener('click', function () {
      fillActiveTabOrigin($('headerFromPrefix'));
    });
    $('addHeaderRowBtn').addEventListener('click', function () {
      $('headerRows').appendChild(createHeaderRowEl());
    });
    $('headerRows').addEventListener('click', function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('[data-action="remove-header"]') : null;
      if (!btn) {
        return;
      }
      var container = $('headerRows');
      if (container.children.length <= 1) {
        resetHeaderRows([]);
        return;
      }
      var row = btn.closest('.header-row');
      if (row && row.parentNode) {
        row.parentNode.removeChild(row);
      }
    });

    $('groupBar').addEventListener('click', function (event) {
      var pill = event.target && event.target.closest ? event.target.closest('[data-group]') : null;
      if (!pill) {
        return;
      }
      state.activeGroup = pill.getAttribute('data-group');
      renderList();
    });
    $('groupToggleBtn').addEventListener('click', onToggleCurrentGroup);
    $('groupClearBtn').addEventListener('click', onClearCurrentGroup);

    // 自定义分组下拉 ComboBox
    $('groupDropdownBtn').addEventListener('click', function (event) {
      event.stopPropagation();
      var menu = $('groupMenu');
      if (menu.hidden) {
        renderGroupMenu(false);
        $('ruleGroup').focus();
      } else {
        closeGroupMenu();
      }
    });
    $('ruleGroup').addEventListener('focus', function () {
      renderGroupMenu(false);
    });
    $('ruleGroup').addEventListener('input', function () {
      renderGroupMenu(true);
    });
    $('groupMenu').addEventListener('click', function (event) {
      var clearEl = event.target && event.target.closest ? event.target.closest('[data-combo-clear]') : null;
      if (clearEl) {
        $('ruleGroup').value = '';
        closeGroupMenu();
        return;
      }
      var itemEl = event.target && event.target.closest ? event.target.closest('[data-combo-value]') : null;
      if (itemEl) {
        $('ruleGroup').value = itemEl.getAttribute('data-combo-value');
        closeGroupMenu();
      }
    });
    document.addEventListener('click', function (event) {
      var combo = $('groupCombo');
      if (combo && !combo.contains(event.target)) {
        closeGroupMenu();
      }
    });

    // 导入/导出页签切换与模式提示
    $('transferTabExport').addEventListener('click', function () {
      state.transferTab = 'export';
      $('transferMsg').hidden = true;
      renderTransferPane();
    });
    $('transferTabImport').addEventListener('click', function () {
      state.transferTab = 'import';
      $('transferMsg').hidden = true;
      renderTransferPane();
    });
    var importModeInputs = document.getElementsByName('importMode');
    for (var j = 0; j < importModeInputs.length; j++) {
      importModeInputs[j].addEventListener('change', renderTransferPane);
    }

    $('searchInput').addEventListener('input', function () {
      state.searchQuery = $('searchInput').value;
      renderList();
    });
    $('searchClearBtn').addEventListener('click', function () {
      state.searchQuery = '';
      $('searchInput').value = '';
      renderList();
      $('searchInput').focus();
    });

    $('toggleTestBtn').addEventListener('click', function () { openModal('test'); });
    $('closeTestBtn').addEventListener('click', closeModal);
    $('toggleTransferBtn').addEventListener('click', function () { openModal('transfer'); });
    $('closeTransferBtn').addEventListener('click', closeModal);
    $('toggleHistoryBtn').addEventListener('click', function () { openModal('history'); });
    $('closeHistoryBtn').addEventListener('click', closeModal);
    $('closeDetailBtn').addEventListener('click', closeModal);

    ['testModal', 'transferModal', 'historyModal', 'detailModal'].forEach(function (id) {
      $(id).addEventListener('click', function (event) {
        if (event.target && event.target.getAttribute && event.target.getAttribute('data-action') === 'close-modal') {
          closeModal();
        }
      });
    });

    $('detailTabVisual').addEventListener('click', function () {
      state.detailTab = 'visual';
      $('detailMsg').hidden = true;
      renderDetailModal();
    });
    $('detailTabJson').addEventListener('click', function () {
      state.detailTab = 'json';
      $('detailMsg').hidden = true;
      renderDetailModal();
    });
    $('detailCopyBtn').addEventListener('click', function () {
      var idx = findRuleIndexById(state.detailId);
      if (idx < 0) {
        return;
      }
      var text = JSON.stringify(cloneRuleData(state.rules[idx]), null, 2);
      var msgEl = $('detailMsg');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          msgEl.textContent = '已复制格式化 JSON';
          msgEl.className = 'transfer-msg';
          msgEl.hidden = false;
        }).catch(function () {
          state.detailTab = 'json';
          renderDetailModal();
          msgEl.textContent = '请手动选中复制上方 JSON';
          msgEl.className = 'transfer-msg';
          msgEl.hidden = false;
        });
      } else {
        state.detailTab = 'json';
        renderDetailModal();
        msgEl.textContent = '请手动选中复制上方 JSON';
        msgEl.className = 'transfer-msg';
        msgEl.hidden = false;
      }
    });
    $('detailEditBtn').addEventListener('click', function () {
      var idx = findRuleIndexById(state.detailId);
      closeModal();
      if (idx >= 0) {
        openEditView(idx);
      }
    });

    $('fillTestUrlBtn').addEventListener('click', function () {
      if (previewMode) {
        $('testUrl').value = 'https://test.example.com/wms-order-service/api/order/list?page=1';
        renderTest();
        $('testUrl').focus();
        return;
      }
      queryActiveTab().then(function (tab) {
        if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
          $('testUrl').value = tab.url;
          renderTest();
          $('testUrl').focus();
        }
      }).catch(function () {});
    });
    $('testClearBtn').addEventListener('click', function () {
      $('testUrl').value = '';
      renderTest();
      $('testUrl').focus();
    });

    $('exportFileBtn').addEventListener('click', onExportFile);
    $('copyJsonBtn').addEventListener('click', onCopyJson);
    $('importFileBtn').addEventListener('click', function () {
      $('importFileInput').value = '';
      $('importFileInput').click();
    });
    $('importFileInput').addEventListener('change', function () {
      var input = $('importFileInput');
      if (!input.files || !input.files.length) {
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        applyImportedJson(String(reader.result || ''));
      };
      reader.onerror = function () {
        showTransferMsg('读取文件失败', true);
      };
      reader.readAsText(input.files[0], 'utf-8');
    });
    $('importApplyBtn').addEventListener('click', function () {
      applyImportedJson($('importTextarea').value);
    });

    $('clearHistory').addEventListener('click', function () {
      state.history = [];
      persist().then(render);
    });

    $('globalToggle').addEventListener('change', function () {
      state.globalEnabled = $('globalToggle').checked;
      persist().then(applyRules).then(render);
    });

    var ruleList = $('ruleList');
    ruleList.addEventListener('click', onListClick);
    ruleList.addEventListener('change', onListChange);
    ruleList.addEventListener('dblclick', function (event) {
      var el = event.target;
      if (!el || !el.closest || el.closest('.rule-actions')) {
        return;
      }
      var index = indexFromEvent(event, 'rules');
      if (index >= 0) {
        openEditView(index);
      }
    });

    // 拖拽排序（仅在未搜索且「全部」分组下启用）
    ruleList.addEventListener('dragstart', function (event) {
      if (!isDragEnabled()) {
        event.preventDefault();
        return;
      }
      var el = event.target;
      if (el && el.closest && el.closest('.rule-actions')) {
        event.preventDefault();
        return;
      }
      var row = el && el.closest ? el.closest('.rule') : null;
      if (!row) {
        return;
      }
      state.dragIndex = Number(row.getAttribute('data-index'));
      row.classList.add('is-dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(state.dragIndex));
      }
    });

    ruleList.addEventListener('dragover', function (event) {
      if (!isDragEnabled() || state.dragIndex < 0) {
        return;
      }
      var row = event.target && event.target.closest ? event.target.closest('.rule') : null;
      if (!row) {
        return;
      }
      event.preventDefault();
      var rect = row.getBoundingClientRect();
      var before = (event.clientY - rect.top) < rect.height / 2;
      clearDropIndicators();
      row.classList.add(before ? 'is-drop-before' : 'is-drop-after');
      var dragging = ruleList.querySelector('.rule[data-index="' + state.dragIndex + '"]');
      if (dragging) {
        dragging.classList.add('is-dragging');
      }
    });

    ruleList.addEventListener('drop', function (event) {
      if (!isDragEnabled() || state.dragIndex < 0) {
        return;
      }
      event.preventDefault();
      var row = event.target && event.target.closest ? event.target.closest('.rule') : null;
      var from = state.dragIndex;
      state.dragIndex = -1;
      clearDropIndicators();
      if (!row) {
        return;
      }
      var targetIdx = Number(row.getAttribute('data-index'));
      var rect = row.getBoundingClientRect();
      var before = (event.clientY - rect.top) < rect.height / 2;
      var insertAt = before ? targetIdx : targetIdx + 1;
      if (from < insertAt) {
        insertAt -= 1;
      }
      reorderRules(from, insertAt);
    });

    ruleList.addEventListener('dragend', function () {
      state.dragIndex = -1;
      clearDropIndicators();
    });

    $('historyList').addEventListener('click', onHistoryClick);
    $('testUrl').addEventListener('input', renderTest);

    [$('ruleName'), $('ruleGroup'), $('fromPrefix'), $('toPrefix'), $('regexFilter'), $('regexSub'), $('headerFromPrefix')].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          submitEditor();
        }
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') {
        return;
      }
      if (state.modal) {
        closeModal();
        return;
      }
      if (state.view === 'editor') {
        var menu = $('groupMenu');
        if (menu && !menu.hidden) {
          closeGroupMenu();
          return;
        }
        closeEditorView();
      }
    });
  }

  function enterPreviewMode() {
    previewMode = true;
    state.globalEnabled = true;
    state.rules = [
      { id: 'demo-1', name: '超长名称截断防挤测试一二三四五六', group: '本地联调', type: 'prefix', from: 'https://test.example.com/wms-order-service/api', to: 'http://localhost:8080/api', enabled: true, error: '' },
      { id: 'demo-2', name: '多请求头配置测试', group: '测试环境', type: 'headers', from: 'https://test.example.com/api', headers: [{ header: 'X-Tenant-Id', operation: 'set', value: '1001' }, { header: 'X-Env', operation: 'set', value: 'staging' }, { header: 'X-Gray', operation: 'set', value: 'true' }, { header: 'X-Trace', operation: 'set', value: 'dev-001' }, { header: 'X-Debug', operation: 'remove' }], enabled: true, error: '' },
      { id: 'demo-3', name: '外部服务网关', group: '测试环境', type: 'prefix', from: 'https://test.example.com/wms-external-interface-intl', to: 'http://localhost:9151', enabled: true, error: '' },
      { id: 'demo-4', name: '接口版本正则映射', group: '测试环境', type: 'regex', filter: '^https://test\\.example\\.com/api/v(\\d+)/(.*)$', substitution: 'http://localhost:8080/api/v\\1/\\2', enabled: false, error: '' }
    ];
    state.history = [
      {
        id: 'demo-h1',
        rule: { id: 'demo-h1', name: '前端静态资源', group: '本地联调', type: 'prefix', from: 'https://cdn.example.com/assets', to: 'http://localhost:5173/assets', enabled: true },
        deletedAt: Date.now() - 26 * 60 * 60 * 1000
      }
    ];
    $('globalToggle').checked = true;
    render();
    bindEvents();
  }

  function init() {
    state.theme = readCachedTheme();
    applyTheme();
    if (!hasExtensionApi()) {
      enterPreviewMode();
      return;
    }
    loadState()
      .then(function () {
        render();
        bindEvents();
        return applyRules();
      })
      .then(render)
      .catch(function (e) {
        openAddView();
        showFormError('初始化失败：' + (e && e.message ? e.message : String(e)));
      });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
