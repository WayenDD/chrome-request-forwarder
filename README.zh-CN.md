<div align="center">

<img src="./icons/icon128.png" width="76" alt="请求转发助手">

# 请求转发助手 · Request Forwarder

**将线上 / 测试环境的请求实时转发到本地或任意目标地址。**  
专为日常本地联调打造的轻量级 Chrome MV3 扩展，极简黑白工具风。

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v2.1.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v2.1.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

[English](./README.md) | **简体中文** | [日本語](./README.ja.md) | [한국어](./README.ko.md)

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="请求转发助手 浅色与深色模式">
</p>

## 简介

联调单个微服务或前端资源时，无需启动笨重的代理工具，也无需改代码。插件基于 Chrome 原生 `declarativeNetRequest` API 异步重写请求——即时生效、不阻塞页面、零上报、纯本地运行。

## 功能特性

- **三种规则模式**
  - **前缀替换**：只需填「原请求地址」和「转发目标」，自动保留原路径和查询参数。
  - **正则替换**：自定义 `regexFilter` 与 `regexSubstitution`，覆盖任意复杂改写（输入 `$1` 自动转换为 `\1`）。
  - **请求头修改**：基于 `modifyHeaders` 为指定 URL 前缀新增、设置或移除请求头。
- **分组、搜索与拖拽排序**：支持自定义分组下拉选择器、顶部页签筛选、单组/全部一键停用与清空、按名称/分组/地址/请求头实时搜索，以及拖拽调整优先级。
- **必填命名与一键克隆**：规则名称必填（最多 16 字并自动截断防挤压），支持一键克隆已有规则快速派生。
- **工具栏角标计数**：通过 MV3 后台 `background.js` 实时在扩展图标上显示当前生效的规则数量。
- **当前页快速填充**：编辑器支持一键填入当前页域名，URL 试算支持一键填入当前页完整 URL（`activeTab`）。
- **统一居中弹框体系**：
  - **规则详情查看器**：点击眼睛图标查看完整多条请求头或长地址，支持结构化概览与格式化 JSON 切换。
  - **URL 试算**：输入或填入 URL，实时预览命中的规则名称与预期转发地址。
  - **导入/导出 JSON**：支持文件与文本双通道备份迁移，提供「合并追加 / 覆盖现有」模式。
  - **常驻 3 天回收站**：无数据时依然保留入口，删除的规则自动保留 3 天，随时一键恢复。
- **飞书风 560px 舒展 UI 与主题切换**：纯白头尾与弹框、飞书蓝主色与高亮、左侧模式色条、纵向流向轨道、四键直出操作、统一「`*` 必填 / 无 `*` 选填」表单规范，以及浅色 / 深色 / 跟随系统手动三态切换。
- **错误逐条定位 & 纯本地存储**：无效规则（如不支持的 RE2 语法）仅标记该条并展示 Chrome 原始错误；所有数据仅保存在 `chrome.storage.local`，零上报。

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="新建规则编辑器与详情查看弹框">
</p>

## 安装方法

### 方式一：下载预打包版本（推荐）

1. 前往 [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest) 下载 `request-forwarder-v2.1.0.zip` 并解压。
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
- **模式锁定**：编辑已有规则时锁定原模式（前缀 / 正则 / 请求头），避免残留脏字段。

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
| `storage` | 在本地保存规则列表、总开关状态、主题偏好与 3 天回收站 |
| `activeTab` | 仅在用户点击时读取当前标签页域名或 URL 用于快速填充 |
| `<all_urls>` | 支持匹配用户自定义的所有域名与请求路径并执行重定向或改头 |

## 许可证

[MIT](./LICENSE) © 2026 WayenDD
