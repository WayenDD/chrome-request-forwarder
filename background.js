/* 请求转发助手 - 后台 Service Worker（同步工具栏图标角标） */
(function () {
  'use strict';

  var KEY_RULES = 'rules';
  var KEY_ENABLED = 'globalEnabled';

  function updateBadgeFromState(rules, globalEnabled) {
    if (typeof chrome === 'undefined' || !chrome.action || !chrome.action.setBadgeText) {
      return;
    }
    var list = Array.isArray(rules) ? rules : [];
    var enabled = globalEnabled !== false;
    var activeCount = 0;
    if (enabled) {
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].enabled && !list[i].error) {
          activeCount++;
        }
      }
    }
    var text = activeCount > 0 ? String(activeCount) : '';
    chrome.action.setBadgeText({ text: text });
    if (activeCount > 0) {
      chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
      if (chrome.action.setBadgeTextColor) {
        chrome.action.setBadgeTextColor({ color: '#ffffff' });
      }
    }
  }

  function refreshBadge() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      return;
    }
    chrome.storage.local.get([KEY_RULES, KEY_ENABLED], function (items) {
      if (chrome.runtime && chrome.runtime.lastError) {
        return;
      }
      var data = items || {};
      updateBadgeFromState(data[KEY_RULES], data[KEY_ENABLED]);
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime) {
    if (chrome.runtime.onInstalled) {
      chrome.runtime.onInstalled.addListener(refreshBadge);
    }
    if (chrome.runtime.onStartup) {
      chrome.runtime.onStartup.addListener(refreshBadge);
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== 'local') {
        return;
      }
      if (changes[KEY_RULES] || changes[KEY_ENABLED]) {
        refreshBadge();
      }
    });
  }

  refreshBadge();
})();
