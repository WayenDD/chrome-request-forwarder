<div align="center">

<img src="./icons/icon128.png" width="76" alt="请求转发助手">

# 请求转发助手 · Request Forwarder

**将线上 / 测试环境的请求实时转发到本地或任意目标地址。**  
专为日常本地联调打造的轻量级 Chrome MV3 扩展，极简黑白工具风。

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v1.6.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v1.6.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

[English](./README.md) | **简体中文** | [日本語](./README.ja.md) | [한국어](./README.ko.md)

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="请求转发助手 浅色与深色模式">
</p>

## 简介

联调单个微服务或前端资源时，无需启动笨重的代理工具，也无需改代码。插件基于 Chrome 原生 `declarativeNetRequest` API 异步重写请求——即时生效、不阻塞页面、零上报、纯本地运行。

## 功能特性

- **两种转发模式**
  - **前缀替换**：只需填「原请求地址」和「转发目标」，自动保留原路径和查询参数。
  - **正则替换**：自定义 `regexFilter` 与 `regexSubstitution`，覆盖任意复杂改写（输入 `$1` 自动转换为 `\1`）。
- **规则命名**：每条规则支持选填名称（最多 40 字），显示在列表首行、回收站和 URL 试算结果中，完全兼容旧版无名称规则。
- **即开即用 & 3 天回收站**：打开弹窗直达规则列表，单条启停或总开关一键暂停；删除的规则自动进入回收站保留 3 天，随时一键恢复。
- **URL 试算抽屉**：在底部工具栏展开试算，粘贴任意 URL 即可查看命中的规则名称与预期转发地址。
- **错误逐条定位**：若某条规则被 Chrome 拒绝（如不支持的 RE2 正则语法），仅标记该条并展示原始错误，其余规则照常生效。
- **克制原生界面**：浅色优先的中性黑白工具风，通过 `prefers-color-scheme: dark` 自动适配系统深色模式。
- **纯本地无上报**：规则仅保存在浏览器 `chrome.storage.local` 中，不联网、不收集任何数据。

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="规则编辑命名与 URL 试算">
</p>

## 安装方法

### 方式一：下载预打包版本（推荐）

1. 前往 [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest) 下载 `request-forwarder-v1.6.0.zip` 并解压。
2. 浏览器地址栏打开 `chrome://extensions/`（Edge / Brave 等 Chromium 内核浏览器同样适用）。
3. 打开右上角 **开发者模式（Developer mode）**。
4. 点击 **加载已解压的扩展程序（Load unpacked）**，选择包含 `manifest.json` 的文件夹。

### 方式二：从源码加载

```bash
git clone https://github.com/WayenDD/chrome-request-forwarder.git
```

然后按上述第 2–4 步选择克隆后的目录即可。

> 更新版本时覆盖目录内容并在 `chrome://extensions/` 点击「重新加载」，已保存的转发规则不会丢失。

## 使用与示例

点击工具栏图标直接看到规则列表：点右上角 **新建** 添加规则；点编辑图标或**双击任意规则行**即可进入编辑视图。

- **快捷键**：`Enter` 提交保存，`Esc` 返回取消。
- **模式锁定**：编辑已有规则时锁定原模式（前缀 / 正则），避免残留脏字段。

### 前缀替换

| 原请求地址 | 转发目标 |
| --- | --- |
| `https://test.example.com/api` | `http://localhost:8080/api` |
| `https://admin.example.com` | `http://localhost:8090` |
| `https://cdn.example.com/assets` | `http://localhost:5173/assets` |

示例：`https://test.example.com/api/user/1?x=2` → `http://localhost:8080/api/user/1?x=2`

### 路径前缀改写（无需正则）

| 原请求地址 | 转发目标 |
| --- | --- |
| `https://staging.example.com/api-v1` | `http://localhost:8081/api` |

示例：`https://staging.example.com/api-v1/order/list` → `http://localhost:8081/api/order/list`

### 正则替换

`regexSubstitution` 中使用 `\1`、`\2` 引用捕获组（写 `$1` 会自动转换为 `\1`）：

- **`regexFilter`**：`^https://test\.example\.com/api/v(\d+)/(.*)$`
- **`regexSubstitution`**：`http://localhost:8080/api/v\1/\2`

## 常见问题

**Q：https 页面转发到 `http://localhost` 被拦截？**  
浏览器混合内容（Mixed Content）策略限制，https 页面无法请求 http 资源。建议本地服务开启 https（自签名证书首次在 Chrome 点击继续访问），或在 http 站点下联调。

**Q：接口报 CORS 跨域错误？**  
插件只改写请求地址，响应头仍由本地服务返回，请在本地开发服务中开启 CORS。

**Q：正则规则被 Chrome 拒绝？**  
`declarativeNetRequest` 使用 RE2 引擎，不支持前瞻 `(?=...)`、后顾 `(?<=...)` 和反向引用匹配。被拒规则会在列表中单独标记并展示 Chrome 返回的错误原因。

**Q：规则存在哪里，会上传到外部吗？**  
不会。所有数据仅保存在本机 `chrome.storage.local` 中。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `declarativeNetRequest` | 调用浏览器原生能力执行请求重定向 |
| `storage` | 在本地保存规则列表、总开关状态与 3 天回收站 |
| `<all_urls>` | 支持匹配用户自定义的所有域名与请求路径 |

## 许可证

[MIT](./LICENSE) © 2026 WayenDD
