# ProxyLens

**ProxyLens** 是一款基于 **Chromium Manifest V3 + TypeScript + React + WXT + Tailwind CSS** 的浏览器代理管理与真实路由可视化诊断扩展，专为同时存在**公司代理**（系统代理 / PAC / VPN-TUN / 认证代理 / 企业策略）和**局域网代理**（HTTP / HTTPS / SOCKS4 / SOCKS5）的开发环境设计。

## 核心能力

- **四层路由可观测性（「知道浏览器怎么走的」）**
  1. **L1 控制权与配置态**：实时显示当前由 ProxyLens 控制、跟随系统（观察模式）、被其他扩展抢占或受企业策略锁定。
  2. **L2 规则预期决策**：支持 `domain_suffix`、`wildcard`、`exact_host`、`cidr`、`regex`、`url_prefix` 六种规则，与编译下发的 ES5 PAC 脚本完全同源；支持内联委托公司 PAC。
  3. **L3 实际连接跳点归因**：采集 `chrome.webRequest` 的真实连接 `ip`、缓存状态与错误码，结合已知网关指纹库自动归因，并比对 **预期 vs 实测是否一致**。
  4. **L4 按需出口连通性探测**：手动点击探测当前真实公网出口 IP、延迟与内网健康检查 URL。
- **四个中文交互界面**
  - **Popup 弹窗**：当前页预期与实测对比、本页请求分布、一键针对当前域名临时（本次会话）或永久改道、代理模式切换。
  - **Side Panel 侧边栏**：实时请求路由追踪、筛选搜索、详情诊断、一键标记已知网关 IP。
  - **DevTools 面板**：F12 → **ProxyLens**，支持实时请求流、编译后 PAC 预览、Proxy 控制态原始 JSON 与本页诊断报告 JSON 导出。
  - **Options 配置工作台**：3 套开箱引导模板、代理配置与 HTTP 407 凭据管理、分流规则冲突检测与 SwitchyOmega/AutoProxy 批量导入、URL 路由模拟器、已知网关指纹库与配置备份。

## 开发与构建

```bash
npm install
npm test        # 运行 Vitest 单元测试与 PAC 沙箱一致性校验
npm run typecheck
npm run build   # 构建产物输出至 .output/chrome-mv3/
```

## 在 Chrome / Edge 中加载

1. 打开 `chrome://extensions/`（或 `edge://extensions/`），开启右上角 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择构建产物目录 `.output/chrome-mv3`（macOS 选择框按 `⌘ + ⇧ + .` 可显示 `.output` 目录；若使用压缩包版本，直接解压 `proxy-lens-chrome-mv3-0.1.0.zip` 后选择解压目录即可）。
