<div align="center">

<img src="./icons/icon128.png" width="76" alt="Request Forwarder">

# Request Forwarder

**Redirect production or staging HTTP requests to localhost or any target in real time.**  
A lightweight, monochrome Chrome MV3 extension built for everyday local development.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v2.1.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v2.1.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md) | [日本語](./README.ja.md) | [한국어](./README.ko.md)

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="Request Forwarder Light and Dark Mode">
</p>

## Why Request Forwarder?

When debugging a single microservice or frontend bundle against a live staging environment, you shouldn't have to spin up a full proxy tool or modify code. Request Forwarder runs natively on Chrome's `declarativeNetRequest` API — zero blocking, zero external servers, zero telemetry.

## Features

- **Three Rule Modes**
  - **Prefix Replace**: Match a URL prefix and rewrite it while automatically preserving paths and query parameters.
  - **Regex Replace**: Full `regexFilter` + `regexSubstitution` support for complex routes (automatically normalizes `$1` → `\1`).
  - **Modify Headers**: Add, set, or remove request headers (`modifyHeaders`) for matching URL prefixes.
- **Groups, Search & Drag Priority**: Organize rules into custom groups with a ComboBox picker, filter via top tabs, toggle or clear a single group or all rules at once, search live by name/group/URL/header, and drag rows to adjust priority.
- **Required Naming & Cloning**: Give every rule a concise required label (up to 16 chars, truncated cleanly to prevent layout shift) and clone any rule in one click.
- **Live Toolbar Badge**: MV3 background service worker (`background.js`) displays the active valid rule count on the extension icon.
- **Active Tab Quick Fill**: One-click fill for the current tab's origin in the rule editor and full URL in the URL tester (`activeTab`).
- **Unified Centered Modals**:
  - **Rule Detail Inspector**: Click the eye icon to inspect full multi-header rules or long URLs in a structured view or formatted JSON.
  - **Live URL Tester**: Preview which named rule matches and the exact redirected destination.
  - **Import / Export JSON**: Back up and migrate rules via file or clipboard with `Merge` / `Replace` modes.
  - **Always-Accessible 3-Day Recycle Bin**: Recover deleted rules anytime for 3 days, even when empty.
- **Spacious 560px Feishu-Inspired UI & Theme Switcher**: Pure white headers/footers/modals, Feishu blue accents, airy 3-line cards with a vertical flow rail and color-coded mode bars, direct row actions, unified `*` required form markers, and a manual Light / Dark / System theme switcher.
- **Automatic Error Isolation & Local Privacy**: Invalid rules (e.g., unsupported RE2 syntax) are isolated inline with Chrome's raw error message. All rules stay strictly in `chrome.storage.local`.

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="Rule Editor and Detail Inspector">
</p>

## Installation

### Option 1: Download Pre-packaged Release (Recommended)

1. Download `request-forwarder-v2.1.0.zip` from [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest) and unzip it.
2. Open `chrome://extensions/` in Chrome (or Edge / Brave / any Chromium browser).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder containing `manifest.json`.

### Option 2: Load from Source

```bash
git clone https://github.com/WayenDD/chrome-request-forwarder.git
```

Then follow steps 2–4 above and select the cloned directory.

> When updating an existing installation, replace the folder contents and click **Reload** on `chrome://extensions/`. Your saved rules are preserved automatically.

## Usage & Examples

Click the toolbar icon to open your rule list. Use **+ 新建 / Add** to open the unified editor, or click the edit icon (or double-click any rule row) to edit in place.

- **Keyboard shortcuts**: Press `Enter` to submit, `Esc` to cancel/go back.
- **Mode lock on edit**: Existing rules lock their mode (`prefix` / `regex` / `headers`) to prevent leftover fields.

### Prefix Replacement

| Source URL | Redirect To |
| --- | --- |
| `https://test.example.com/api` | `http://localhost:8080/api` |
| `https://admin.example.com` | `http://localhost:8090` |
| `https://cdn.example.com/assets` | `http://localhost:5173/assets` |

Example: `https://test.example.com/api/user/1?x=2` → `http://localhost:8080/api/user/1?x=2`

### Path Prefix Rewrite (No Regex Needed)

| Source URL | Redirect To |
| --- | --- |
| `https://staging.example.com/api-v1` | `http://localhost:8081/api` |

Example: `https://staging.example.com/api-v1/order/list` → `http://localhost:8081/api/order/list`

### Regex Replacement

Use `\1`, `\2` for capture groups in `regexSubstitution` (`$1` is auto-converted to `\1`):

- **`regexFilter`**: `^https://test\.example\.com/api/v(\d+)/(.*)$`
- **`regexSubstitution`**: `http://localhost:8080/api/v\1/\2`

## FAQ

**Q: Why is my redirect from `https://` to `http://localhost` blocked?**  
Browser Mixed Content policy blocks HTTP subresources on HTTPS pages. Run your local dev server with HTTPS (accept the self-signed certificate once in Chrome), or test from an HTTP origin.

**Q: Why do I see CORS errors?**  
The extension only rewrites the request URL. Response headers are still returned by your local service, so enable CORS on your local dev server.

**Q: Why did Chrome reject my regex rule?**  
`declarativeNetRequest` uses RE2, which does not support lookaheads (`(?=...)`), lookbehinds (`(?<=...)`), or backreferences inside `regexFilter`. Invalid rules are highlighted inline with Chrome's raw error message.

**Q: Does this send any data externally?**  
No. All configuration is stored locally in `chrome.storage.local` and uses Chrome's built-in `declarativeNetRequest` API.

## Permissions

| Permission | Purpose |
| --- | --- |
| `declarativeNetRequest` | Apply URL redirect rules natively inside Chrome |
| `storage` | Persist rules, global switch state, theme preference, and 3-day recycle bin locally |
| `activeTab` | Fill the current tab's origin or full URL on demand when clicked |
| `<all_urls>` | Allow redirecting requests or modifying headers matching user-defined URLs across all origins |

## License

[MIT](./LICENSE) © 2026 WayenDD
