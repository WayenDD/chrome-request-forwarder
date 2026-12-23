# 请求转发助手 Request Forwarder

一个 Chrome 浏览器插件（Manifest V3），把**线上 / 测试环境请求实时转发到本地或任意目标地址**，专为本地联调设计。规则即时生效，无需改代码、无需代理工具。

## 功能特性

- **两种转发模式**
  - **前缀替换**：输入「原请求地址前缀」+「转发到」，自动保留原 URL 的路径和查询参数。例：`https://test.example.com/api` → `http://localhost:8080/api`，则 `https://test.example.com/api/user/1?x=2` 会命中 `http://localhost:8080/api/user/1?x=2`
  - **正则替换**：自定义 `regexFilter` + `regexSubstitution`，覆盖任意复杂匹配（含**路径前缀改写**，见下方示例）
- **覆盖全部资源类型**：XHR/Fetch、JS、CSS、图片、字体、主文档、WebSocket 等
- **规则管理**：支持**规则命名**（选填，最多 40 字，兼容旧版无名称规则）、增删、编辑、单条启停、总开关一键暂停；规则存 `chrome.storage.local`，重启浏览器不丢
- **回收站**：删掉的规则自动留快照，**保留 3 天**（超期在每次打开弹窗时清理），期间可一键「恢复」；规则名称会一并保留
- **URL 试算**：在底部工具栏展开试算抽屉，粘贴 URL 即可查看命中的规则名称与预期转发地址
- **错误自诊断**：某条规则被 Chrome 拒绝时，逐条定位并把原始错误显示在对应规则上，其余规则照常生效
- **底层**：Chrome 原生 `declarativeNetRequest` API，异步重写请求，不阻塞页面

## 安装方法

1. 浏览器地址栏输入 `chrome://extensions/` 并回车
2. 打开右上角的 **开发者模式（Developer mode）**
3. 点击 **加载已解压的扩展程序（Load unpacked）**
4. 选择本目录（`chrome-request-forwarder`，即包含 `manifest.json` 的这一层）
5. 工具栏出现 ⇄ 图标即安装成功

> Edge / Brave / 360 极速等 Chromium 内核浏览器同样可用（分别进入各自的扩展管理页，加载已解压扩展）。
> 已加载过旧版本的话，改完代码在扩展页点一下「重新加载」即可，规则数据不会丢。

## 使用步骤

1. 打开要调试的线上 / 测试页面
2. 点击工具栏的插件图标（默认直接进入规则列表，方便一键启停）
3. 点击右上角 **新建**，可选填规则名称、选模式、填地址后点 **添加规则**
4. **刷新页面**（F5）即可开始联调

### 新建 / 编辑规则

点击右上角 **新建** 进入统一编辑视图；点击规则行右侧的编辑图标（或**双击这一行**）也会切换到同一视图并回填当前规则。

- **规则名称（选填）**：最多 40 字，显示在列表首行、回收站和 URL 试算结果中；留空时兼容旧版无名称布局
- **模式锁定**：编辑已有规则时顶部显示只读的「前缀替换 / 正则替换」标签，避免残留另一模式的脏字段；要换模式请删掉重建
- **快捷键**：**回车**提交，**Esc** 或左上角返回按钮取消
- **错误自清**：被 Chrome 拒绝过的规则改完保存后，错误标记会自动清除并重新校验

### 常用示例

**前缀替换**（域名 + 前缀整体替换，路径与参数保留）：

| 原请求地址 | 转发到 |
|---|---|
| `https://test.example.com/api` | `http://localhost:8080/api` |
| `https://admin.example.com` | `http://localhost:8090` |
| `https://cdn.example.com/assets` | `http://localhost:5173/assets` |

**路径前缀改写**（线上路径和本地路径不一致时，用前缀模式即可，无需写正则）：

| 原请求地址 | 转发到 |
|---|---|
| `https://staging.example.com/api-v1` | `http://localhost:8081/api` |

即 `https://staging.example.com/api-v1/order/list` → `http://localhost:8081/api/order/list`

**正则替换**（`regexSubstitution` 里**捕获组用 `\1` `\2`**，不是 `$1`）：

- `regexFilter`：`^https://test\.example\.com/api/v(\d+)/(.*)$`
- `regexSubstitution`：`http://localhost:8080/api/v\1/\2`

> 顺手做了兼容：填 `$1` 会被自动转换成 `\1`，避免踩这个坑。

## 常见问题

**Q1：添加规则后 Chrome 报错 / 规则没生效？**
新版已内置逐条定位：被拒绝的规则会在列表里标红并显示 Chrome 返回的原始错误，其余规则不受影响。常见原因：
- 正则模式用了 Chrome 不支持的语法（DNR 用 RE2，**不支持** `(?=...)` 前瞻、`(?<=...)` 后顾、反向引用 `\1` 做匹配）
- `regexFilter` 写成了不完整/非法正则
- 浏览器版本过旧

**Q2：https 页面转发到 `http://localhost` 后请求失败 / 被拦截？**
浏览器混合内容（Mixed Content）策略：https 页面不允许加载 http 资源，插件无法绕过。解决办法任选其一：
- 本地服务改用 https（自签名证书首次访问时在 Chrome 里点「继续访问」即可）
- 调试的线上站点本身是 http 则无此问题

**Q3：接口报 CORS 跨域错误？**
转发只改请求地址，响应头仍由本地服务决定。本地开发服务一般默认放开跨域（Vue/React dev server 均如此）；若报错请在本地服务端开启 CORS，或临时用 `--disable-web-security` 启动一个独立的 Chrome 调试实例（不要用于日常浏览器）。

**Q4：怎么确认规则是否命中？**
用弹窗底部的「规则试算」粘贴 URL 试算；或看 DevTools Network 面板的 Request URL 是否已是目标地址。

**Q5：只对 Chrome 生效，会影响别人吗？**
不会。规则只存在本机浏览器的扩展里，仅影响当前浏览器实例发起的请求。

**Q6：规则存哪了？怎么迁移？**
存在扩展的 `chrome.storage.local`，跟随浏览器配置。换机器需重新添加（列表很短，手动加即可）。

## 界面设计规范

采用克制的**中性黑白开发者工具风**（浅色优先，自动通过 `prefers-color-scheme: dark` 跟随系统深色主题）：

| 项 | 规则 |
|---|---|
| 布局 | 打开即见规则列表（`420px` 宽），新建/编辑切换为统一视图；URL 试算与回收站收起在底部工具栏抽屉 |
| 配色 | 中性灰阶 + `#18181b` / `#f2f2f3` 主按钮；无紫蓝渐变、无光晕、无装饰性彩条 |
| 状态色 | 仅语义使用：绿 = 启用/生效，红 = 错误/危险操作 |
| 图标 | 统一 1.5–1.6px 描边内联 SVG，不使用 Unicode 符号充当按钮图标 |
| 动效 | 仅动 `transform` / `opacity` / 色彩过渡，并遵守 `prefers-reduced-motion` |

## 规则列表的排版约定

有名称时按「名称（正则附小标签） / 原地址 / 转发目标」呈现；旧规则无名称且为前缀模式时自动省去标题行：

```
订单服务本地联调                         ← 规则名称（选填）
https://test.example.com/api            ← 原请求地址
→ http://localhost:8080/api             ← 转发目标
```

- 正则规则在名称右侧（或独立一行）显示 `正则` 描边小标签
- 单行超出宽度时省略号截断，鼠标悬停显示完整内容
- 回收站行复用同一排版，额外显示「删除于 MM-DD HH:mm」与「恢复」按钮

## 实现要点（踩坑记录）

| 坑 | 说明 | 处理 |
|---|---|---|
| `regexSubstitution` 捕获组语法 | Chrome 只认 `\1`，写成 `$1` 会导致整批规则被拒 | 生成规则统一用 `\1`；用户输入 `$1` 自动归一 |
| `regexSubstitution` 转义 | 其中 `\` 是转义符，目标地址里的 `\` 必须转义为 `\\` | `escapeSubstitution()` 处理 |
| `resourceTypes` 版本差异 | `webtransport`(Chrome 111+)、`webbundle`(116+) 在低版本会让整批规则校验失败 | 只使用 Chrome 88 起稳定的类型 |
| `chrome.storage` / `declarativeNetRequest` 的 Promise 形式 | 旧版 Chrome 不返回 Promise，直接 `.then` 会报 `undefined` | 全部改用回调式包装成 Promise |
| 动态规则 id 冲突 | 一次调用里同时 remove + add 相同 id 有风险 | 拆成「先清空、再写入」两步 |
| 编辑弹窗里删掉该条规则 | 弹窗关了但输入还留着旧内容，再次打开会误把刚删的规则加回来 | 删除分支里调 `closeEditModal()`，关闭并清空输入 |

## 文件结构

```
chrome-request-forwarder/
├── manifest.json   # MV3 清单（声明 declarativeNetRequest + storage 权限）
├── popup.html      # 弹窗界面
├── popup.css       # 样式（深色为主，跟随系统浅色自动切换）
├── popup.js        # 规则增删启停、DNR 动态规则同步、错误定位、URL 试算
├── icons/          # 插件图标
└── README.md
```

## 预打包下载

也可直接从 [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases) 下载对应版本的 `.zip`，解压后在 `chrome://extensions/` 加载。

## 许可证

[MIT License](./LICENSE)

## 卸载 / 清理

`chrome://extensions/` → 找到本扩展 → 移除。规则数据随扩展一并删除，不留残留。
