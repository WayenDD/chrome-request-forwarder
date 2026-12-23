/* 请求转发助手 - 弹窗逻辑（Manifest V3 + declarativeNetRequest） */
(function () {
  'use strict';

  var KEY_RULES = 'rules';
  var KEY_ENABLED = 'globalEnabled';
  var KEY_HISTORY = 'history';
  var KEY_THEME = 'theme';
  var LOCAL_THEME_KEY = 'rf_theme';

  var HISTORY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
  var MAX_NAME_LEN = 40;

  // 只使用 Chrome 88 起已稳定的资源类型：
  // webtransport(111+) / webbundle(116+) 在低版本 Chrome 上会让整批规则校验失败，故不纳入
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
    // 为空表示新建，非空表示正在编辑的规则 id
    editingId: '',
    // '' | 'test' | 'history'
    drawer: '',
    // 'system' | 'light' | 'dark'
    theme: 'system'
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
    return chrome.runtime.lastError ? new Error(chrome.runtime.lastError.message) : null;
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

  /* ---------- 工具函数 ---------- */

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // regexSubstitution 里 \ 是转义符，目标地址中的 \ 必须转义；捕获组写作 \1（不是 $1）
  function escapeSubstitution(text) {
    return text.replace(/\\/g, '\\\\');
  }

  // 用户习惯写 $1，Chrome 只认 \1，这里自动归一化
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

  function createSvgIcon(kind) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    var path = document.createElementNS(ns, 'path');
    if (kind === 'edit') {
      path.setAttribute('d', 'M11.3 2.5a1.5 1.5 0 0 1 2.12 2.12L5.6 12.44l-3 .75.75-3L11.3 2.5z');
    } else if (kind === 'delete') {
      path.setAttribute('d', 'M2.75 4.5h10.5M6 4.5V3.25c0-.41.34-.75.75-.75h2.5c.41 0 .75.34.75.75V4.5M4.25 4.5l.6 8.1c.04.5.46.9.96.9h4.38c.5 0 .92-.4.96-.9l.6-8.1');
    } else {
      path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    }
    svg.appendChild(path);
    return svg;
  }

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
      // ignore storage quota / privacy errors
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
      var labelMap = {
        system: '跟随系统',
        light: '浅色',
        dark: '深色'
      };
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
    var snapshot = {};
    Object.keys(rule).forEach(function (key) {
      if (key !== 'error') {
        snapshot[key] = rule[key];
      }
    });
    state.history.unshift({
      id: genId(),
      rule: snapshot,
      deletedAt: Date.now()
    });
    pruneHistory();
  }

  function restoreHistoryEntry(index) {
    var entry = state.history[index];
    if (!entry || !entry.rule) {
      return;
    }
    var rule = {};
    Object.keys(entry.rule).forEach(function (key) {
      rule[key] = entry.rule[key];
    });
    rule.id = genId();
    rule.enabled = true;
    rule.error = '';
    state.rules.unshift(rule);
    state.history.splice(index, 1);
    if (!state.history.length && state.drawer === 'history') {
      state.drawer = '';
    }
    persist().then(applyRules).then(render);
  }

  /* ---------- declarativeNetRequest 规则同步 ---------- */

  function buildDnrRules() {
    if (!state.globalEnabled) {
      return [];
    }
    var built = [];
    state.rules.forEach(function (rule, index) {
      if (!rule.enabled) {
        return;
      }
      var condition;
      var redirect;
      if (rule.type === 'prefix') {
        condition = {
          regexFilter: '^' + escapeRegExp(rule.from) + '(.*)',
          resourceTypes: RESOURCE_TYPES
        };
        redirect = {
          regexSubstitution: escapeSubstitution(rule.to) + '\\1'
        };
      } else {
        condition = {
          regexFilter: rule.filter,
          resourceTypes: RESOURCE_TYPES
        };
        redirect = {
          regexSubstitution: rule.substitution
        };
      }
      built.push({
        ruleIndex: index,
        dnr: {
          id: index + 1,
          priority: 1,
          condition: condition,
          action: { type: 'redirect', redirect: redirect }
        }
      });
    });
    return built;
  }

  function clearRuleErrors() {
    state.rules.forEach(function (rule) {
      rule.error = '';
    });
  }

  // 整批写入失败时逐条试写，定位到具体哪条被 Chrome 拒绝，其余规则照常生效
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
      return persist();
    });
  }

  // 全量重建：先清空旧动态规则，再写入当前生效规则
  function applyRules() {
    if (previewMode) {
      return Promise.resolve();
    }
    return getDynamicRules()
      .then(function (oldRules) {
        var removeRuleIds = oldRules.map(function (r) {
          return r.id;
        });
        return removeRuleIds.length
          ? updateDynamicRules({ removeRuleIds: removeRuleIds })
          : Promise.resolve();
      })
      .then(function () {
        var built = buildDnrRules();
        if (!built.length) {
          clearRuleErrors();
          state.applyError = '';
          return;
        }
        var dnrRules = built.map(function (item) {
          return item.dnr;
        });
        return updateDynamicRules({ addRules: dnrRules })
          .then(function () {
            clearRuleErrors();
            state.applyError = '';
          })
          .catch(function (err) {
            return isolateInvalidRules(built, err);
          });
      })
      .catch(function (err) {
        state.applyError = '规则同步失败：' + err.message;
      });
  }

  /* ---------- 视图与表单工具 ---------- */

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
    var target = mode === 'regex' ? 'regex' : 'prefix';
    var inputs = document.getElementsByName('mode');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].checked = inputs[i].value === target;
    }
  }

  function renderEditorMode(mode) {
    var isPrefix = mode !== 'regex';
    $('prefixFields').hidden = !isPrefix;
    $('regexFields').hidden = isPrefix;
    $('formHint').textContent = isPrefix
      ? '保留原 URL 的路径与查询参数，只替换地址前缀。'
      : 'Chrome 的 regexSubstitution 用 \\1 引用捕获组，输入 $1 会自动转换。';
  }

  function clearEditorForm() {
    $('ruleName').value = '';
    $('fromPrefix').value = '';
    $('toPrefix').value = '';
    $('regexFilter').value = '';
    $('regexSub').value = '';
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

  function openAddView() {
    state.view = 'editor';
    state.editingId = '';
    clearEditorForm();
    hideFormError();
    setMode('prefix');
    $('editorTitle').textContent = '新建规则';
    $('editorSubmitBtn').textContent = '添加规则';
    $('modeSegmented').hidden = false;
    $('editorModeTag').hidden = true;
    renderEditorMode('prefix');
    renderView();
    $('ruleName').focus();
  }

  function openEditView(index) {
    var rule = state.rules[index];
    if (!rule) {
      return;
    }
    var isRegex = rule.type === 'regex';
    state.view = 'editor';
    state.editingId = rule.id;
    clearEditorForm();
    hideFormError();
    $('ruleName').value = (rule.name || '').trim();
    if (isRegex) {
      $('regexFilter').value = rule.filter || '';
      $('regexSub').value = rule.substitution || '';
    } else {
      $('fromPrefix').value = rule.from || '';
      $('toPrefix').value = rule.to || '';
    }
    $('editorTitle').textContent = '编辑规则';
    $('editorSubmitBtn').textContent = '保存修改';
    // 编辑时锁定模式，避免残留另一模式的脏字段
    $('modeSegmented').hidden = true;
    $('editorModeTag').textContent = isRegex ? '正则替换' : '前缀替换';
    $('editorModeTag').hidden = false;
    renderEditorMode(rule.type);
    renderView();
    $('ruleName').focus();
  }

  function closeEditorView() {
    state.view = 'list';
    state.editingId = '';
    clearEditorForm();
    hideFormError();
    renderView();
  }

  function readRuleForm(mode, nameEl, fromEl, toEl, filterEl, subEl) {
    var name = (nameEl.value || '').trim().slice(0, MAX_NAME_LEN);
    if (mode === 'prefix') {
      var from = fromEl.value.trim();
      var to = toEl.value.trim();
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
          // 去掉结尾斜杠，避免拼出双斜杠路径
          from: from.replace(/\/+$/, ''),
          to: to.replace(/\/+$/, '')
        }
      };
    }

    var filter = filterEl.value.trim();
    var substitution = subEl.value.trim();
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
      var editResult = readRuleForm(
        target.type,
        $('ruleName'),
        $('fromPrefix'),
        $('toPrefix'),
        $('regexFilter'),
        $('regexSub')
      );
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

    var addResult = readRuleForm(
      currentMode(),
      $('ruleName'),
      $('fromPrefix'),
      $('toPrefix'),
      $('regexFilter'),
      $('regexSub')
    );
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

  function toggleDrawer(name) {
    state.drawer = state.drawer === name ? '' : name;
    renderView();
    if (state.drawer === 'test') {
      $('testUrl').focus();
    }
  }

  /* ---------- 渲染 ---------- */

  function renderView() {
    var inEditor = state.view === 'editor';
    if (!state.history.length && state.drawer === 'history') {
      state.drawer = '';
    }

    $('listView').hidden = inEditor;
    $('editorView').hidden = !inEditor;
    $('openAddBtn').hidden = inEditor;
    $('footerBar').hidden = inEditor;

    var showTest = !inEditor && state.drawer === 'test';
    var showHistory = !inEditor && state.drawer === 'history';
    $('testDrawer').hidden = !showTest;
    $('historyDrawer').hidden = !showHistory;

    $('toggleTestBtn').classList.toggle('is-active', showTest);
    $('toggleTestBtn').setAttribute('aria-expanded', String(showTest));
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
    var activeCount = state.rules.filter(function (rule) {
      return rule.enabled;
    }).length;
    if (!state.globalEnabled) {
      label.textContent = '已暂停';
      badge.className = 'status-badge';
      return;
    }
    if (!totalCount) {
      label.textContent = '无规则';
      badge.className = 'status-badge';
      return;
    }
    label.textContent = activeCount + '/' + totalCount + ' 生效';
    badge.className = activeCount ? 'status-badge is-on' : 'status-badge';
  }

  function buildRuleBody(name, isPrefix, fromText, toText, metaText, errorText) {
    var main = document.createElement('div');
    main.className = 'rule-main';

    var cleanName = (name || '').trim();
    if (cleanName || !isPrefix) {
      var header = document.createElement('div');
      header.className = 'rule-header';
      if (cleanName) {
        var title = document.createElement('span');
        title.className = 'rule-name';
        title.title = cleanName;
        title.textContent = cleanName;
        header.appendChild(title);
      }
      if (!isPrefix) {
        var badge = document.createElement('span');
        badge.className = 'rule-badge';
        badge.textContent = '正则';
        header.appendChild(badge);
      }
      main.appendChild(header);
    }

    var from = document.createElement('div');
    from.className = 'rule-line rule-from';
    from.title = fromText;
    from.textContent = fromText;
    main.appendChild(from);

    var to = document.createElement('div');
    to.className = 'rule-line rule-to';
    to.title = toText;
    var arrow = document.createElement('span');
    arrow.className = 'rule-arrow';
    arrow.textContent = '\u2192';
    to.appendChild(arrow);
    to.appendChild(document.createTextNode(toText));
    main.appendChild(to);

    if (metaText) {
      var meta = document.createElement('div');
      meta.className = 'rule-meta';
      meta.textContent = metaText;
      main.appendChild(meta);
    }

    if (errorText) {
      var error = document.createElement('div');
      error.className = 'rule-error';
      error.textContent = 'Chrome 拒绝：' + errorText;
      main.appendChild(error);
    }

    return main;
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
    var list = $('ruleList');
    list.innerHTML = '';
    list.classList.toggle('is-paused', !state.globalEnabled);

    var count = state.rules.length;
    $('ruleCount').textContent = String(count);
    $('listToolbar').hidden = count === 0;
    $('emptyTip').hidden = count > 0;

    var applyError = $('applyError');
    if (state.applyError) {
      applyError.textContent = state.applyError;
      applyError.hidden = false;
    } else {
      applyError.hidden = true;
    }

    state.rules.forEach(function (rule, index) {
      var isPrefix = rule.type === 'prefix';
      var fromText = isPrefix ? rule.from : rule.filter;
      var toText = isPrefix ? rule.to : rule.substitution;

      var row = document.createElement('div');
      row.className = 'rule';
      if (!rule.enabled) {
        row.className += ' is-off';
      }
      if (rule.error) {
        row.className += ' has-error';
      }
      row.setAttribute('data-index', String(index));

      row.appendChild(buildRuleBody(
        rule.name,
        isPrefix,
        fromText || '',
        toText || '',
        '',
        rule.error
      ));

      var actions = document.createElement('div');
      actions.className = 'rule-actions';

      var edit = document.createElement('button');
      edit.className = 'icon-btn';
      edit.type = 'button';
      edit.title = '编辑（或双击此行）';
      edit.setAttribute('aria-label', '编辑规则');
      edit.setAttribute('data-action', 'edit');
      edit.appendChild(createSvgIcon('edit'));
      actions.appendChild(edit);

      var del = document.createElement('button');
      del.className = 'icon-btn is-danger';
      del.type = 'button';
      del.title = '删除（移入回收站，保留 3 天）';
      del.setAttribute('aria-label', '删除规则');
      del.setAttribute('data-action', 'delete');
      del.appendChild(createSvgIcon('delete'));
      actions.appendChild(del);

      actions.appendChild(buildSwitch(rule.enabled));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function renderHistory() {
    var list = $('historyList');
    list.innerHTML = '';
    var count = state.history.length;
    $('historyCount').textContent = String(count);
    $('toggleHistoryBtn').hidden = count === 0;

    state.history.forEach(function (entry, index) {
      var rule = entry.rule || {};
      var isPrefix = rule.type !== 'regex';
      var fromText = isPrefix ? rule.from : rule.filter;
      var toText = isPrefix ? rule.to : rule.substitution;

      var row = document.createElement('div');
      row.className = 'rule';
      row.setAttribute('data-index', String(index));

      row.appendChild(buildRuleBody(
        rule.name,
        isPrefix,
        fromText || '',
        toText || '',
        '删除于 ' + formatTime(entry.deletedAt),
        ''
      ));

      var actions = document.createElement('div');
      actions.className = 'rule-actions';

      var restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'btn-restore';
      restore.title = '恢复到规则列表';
      restore.setAttribute('data-action', 'restore');
      restore.textContent = '恢复';

      var forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'icon-btn icon-btn-sm is-danger';
      forget.title = '从回收站移除';
      forget.setAttribute('aria-label', '从回收站移除');
      forget.setAttribute('data-action', 'forget');
      forget.appendChild(createSvgIcon('close'));

      actions.appendChild(restore);
      actions.appendChild(forget);
      row.appendChild(actions);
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
      var filter;
      var target;
      var re;
      if (rule.type === 'prefix') {
        filter = '^' + escapeRegExp(rule.from) + '(.*)';
        try {
          re = new RegExp(filter);
        } catch (e) {
          return;
        }
        if (!re.test(url)) {
          return;
        }
        // 正则只有一个捕获组 (.*)，第二个参数即为剩余路径
        target = url.replace(re, function (match, rest) {
          return rule.to + (rest || '');
        });
      } else {
        try {
          re = new RegExp(rule.filter);
        } catch (e) {
          return;
        }
        if (!re.test(url)) {
          return;
        }
        target = url.replace(re, toJsSubstitution(rule.substitution));
      }
      hits.push({
        name: (rule.name || '').trim(),
        target: target
      });
    });
    return hits;
  }

  function renderTest() {
    var input = $('testUrl');
    var box = $('testResult');
    var url = input.value.trim();
    if (!url) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.innerHTML = '';

    var status = document.createElement('div');
    if (!state.globalEnabled) {
      status.className = 'test-status none';
      status.textContent = '总开关已暂停，请求原样发出。';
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
      if (hit.name) {
        var nameEl = document.createElement('div');
        nameEl.className = 'test-hit-name';
        nameEl.textContent = hit.name;
        item.appendChild(nameEl);
      }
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

  function onListClick(event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!btn) {
      return;
    }
    var action = btn.getAttribute('data-action');
    if (action !== 'delete' && action !== 'edit') {
      return;
    }
    var index = indexFromEvent(event, 'rules');
    if (index < 0) {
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
    if (!state.history.length && state.drawer === 'history') {
      state.drawer = '';
    }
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

    $('toggleTestBtn').addEventListener('click', function () {
      toggleDrawer('test');
    });
    $('closeTestBtn').addEventListener('click', function () {
      state.drawer = '';
      renderView();
    });
    $('toggleHistoryBtn').addEventListener('click', function () {
      toggleDrawer('history');
    });
    $('closeHistoryBtn').addEventListener('click', function () {
      state.drawer = '';
      renderView();
    });

    $('clearAll').addEventListener('click', function () {
      for (var i = state.rules.length - 1; i >= 0; i--) {
        pushHistory(state.rules[i]);
      }
      state.rules = [];
      state.applyError = '';
      persist().then(applyRules).then(render);
    });

    $('clearHistory').addEventListener('click', function () {
      state.history = [];
      state.drawer = '';
      persist().then(render);
    });

    $('globalToggle').addEventListener('change', function () {
      state.globalEnabled = $('globalToggle').checked;
      persist().then(applyRules).then(render);
    });

    $('ruleList').addEventListener('click', onListClick);
    $('ruleList').addEventListener('change', onListChange);
    $('ruleList').addEventListener('dblclick', function (event) {
      var el = event.target;
      if (!el || !el.closest || el.closest('.rule-actions')) {
        return;
      }
      var index = indexFromEvent(event, 'rules');
      if (index >= 0) {
        openEditView(index);
      }
    });
    $('historyList').addEventListener('click', onHistoryClick);

    $('testUrl').addEventListener('input', renderTest);

    [$('ruleName'), $('fromPrefix'), $('toPrefix'), $('regexFilter'), $('regexSub')].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          submitEditor();
        }
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.view === 'editor') {
        closeEditorView();
      }
    });
  }

  // 预览模式：包含带命名、旧数据无命名、正则规则与已删除历史，方便直接打开 popup.html 检验
  function enterPreviewMode() {
    previewMode = true;
    state.globalEnabled = true;
    state.rules = [
      { id: 'demo-1', name: '订单服务本地联调', type: 'prefix', from: 'https://test.example.com/api', to: 'http://localhost:8080/api', enabled: true, error: '' },
      { id: 'demo-2', name: '', type: 'prefix', from: 'https://staging.example.com/api-v1', to: 'http://localhost:8081/api', enabled: true, error: '' },
      { id: 'demo-3', name: '接口版本正则映射', type: 'regex', filter: '^https://test\\.example\\.com/api/v(\\d+)/(.*)$', substitution: 'http://localhost:8080/api/v\\1/\\2', enabled: false, error: '' }
    ];
    state.history = [
      {
        id: 'demo-h1',
        rule: { id: 'demo-h1', name: '前端静态资源', type: 'prefix', from: 'https://cdn.example.com/assets', to: 'http://localhost:5173/assets', enabled: true },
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
