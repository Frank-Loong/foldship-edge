<div align="center">

<img src="https://raw.githubusercontent.com/Frank-Loong/Foldship/main/assets/icon.svg" width="84" height="84" alt="Foldship">

# foldship-edge

**[Foldship](https://github.com/Frank-Loong/Foldship) 的可选 Cloudflare Worker 工具。**

基于 Cloudflare 免费套餐即可稳定服务多达 50 个 WordPress 站点：多站 Webhook 扇出、编辑防抖聚合、每 5 分钟准点触发 Cron 与 Cloudflare R2 图床托管。

[![Checks](https://img.shields.io/github/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Frank-Loong/foldship-edge/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/Frank-Loong/foldship-edge)](LICENSE)

[部署步骤](#部署步骤) · [编辑防抖](#编辑防抖聚合) · [Cloudflare R2 图床](#将图片与附件托管到-cloudflare-r2) · [Foldship 生态](#foldship-生态) · [English](README.md)

</div>

> [!NOTE]
> [Foldship](https://github.com/Frank-Loong/Foldship) WordPress 插件本身完全独立运行，不依赖任何外部服务。仅当你遇到下面四种场景时，才需要部署 `foldship-edge`。

## 适用场景

- **多站点共用同一个 Notion 连接**：边缘端统一接收一次 Notion Webhook，自动分发给所有 WordPress 站点。
- **低流量站点定时同步延迟**：WordPress 内置的 `WP-Cron` 依赖访客触发，Worker 每 5 分钟自动请求各站点的 `wp-cron.php`，保证同步准点运行。
- **高频连续编辑防抖**（可选）：在 Notion 连续修改同一篇文章时，等待页面安静一分钟（如 `WAIT_SECONDS = 60`）再合并通知一次，避免反复触发同步。
- **Cloudflare R2 图床卸载**（可选）：将新同步的图片与附件直接存入你自己的 **Cloudflare R2** 存储桶并从边缘分发，不占 WordPress 源站磁盘。

后两项默认关闭，按需开启。Worker 本身**不需要你的 Notion API 令牌**——每条 Webhook 的 HMAC-SHA256 签名仍由各 WordPress 站点自行校验，页面内容也继续由各站点直接向 Notion 拉取。

## 部署步骤

1. 在每个 WordPress 站点打开「**Foldship → 同步**」，开启**接收 Notion 的变更通知**并复制 Webhook URL（必须为 `https://`）。
2. 一键部署到你自己的 Cloudflare 账号：

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   按提示填写两项密钥（Secrets）：

   | 名称    | 说明                                                                              |
   | ------- | --------------------------------------------------------------------------------- |
   | `KEY`   | Worker 回调路径的随机密钥（至少 16 位字母数字，可用 `openssl rand -hex 24` 生成） |
   | `SITES` | 第 1 步复制的全部 Foldship Webhook URL，用空格分隔                                |

3. 打开 Notion「**开发者连接 → 你的连接 → Webhooks**」，新建订阅并填写 `https://foldship-edge.<你的子域>.workers.dev/<KEY>`。
4. Notion 会立即发送验证令牌，每个站点的 Foldship 设置页都会自动捕获并显示该令牌；将其复制粘贴回 Notion 完成验证即可。

后续新增站点时：将新站点的 Webhook URL 追加到 `SITES`，先在已有站点的 Foldship 页面点击**重新接收**，再到 Notion 新建一条 Webhook 订阅并删除旧订阅。

<details>
<summary>使用 Wrangler 命令行部署</summary>

```bash
git clone https://github.com/Frank-Loong/foldship-edge && cd foldship-edge && npm install
npx wrangler secret put KEY
npx wrangler secret put SITES
npm run deploy
```

</details>

## 编辑防抖聚合

在 `wrangler.jsonc` 中将 `WAIT_SECONDS` 设为等待秒数（例如 `60`）后重新部署。每次新改动都会重新开始倒计时，但最长不超过 `5 × WAIT_SECONDS`，确保全天持续编辑的页面依然会按时更新。如果某个 WordPress 站点暂时不可达，Worker 会暂存通知并在约 24 小时内自动重试。

## 将图片与附件托管到 Cloudflare R2

在 Cloudflare 控制台启用 R2 后，创建一个存储桶：

```bash
npx wrangler r2 bucket create foldship-files
```

取消注释 `wrangler.jsonc` 中的 `r2_buckets` 配置并重新部署，然后将下面的接口地址填入 Foldship（**2.12 及以上版本**）的「**内容 → 新文件存到 Cloudflare R2**」：

```text
https://foldship-edge.<你的子域>.workers.dev/<KEY>/files
```

此后新同步的媒体文件会直接存入 R2。它们依然会出现在 WordPress 媒体库中，在媒体库里删除也会同步清理 R2 中的文件。由于 WordPress 不会为外置图片生成多规格缩略图，建议同时开启 Foldship 的**压缩新图片**。已有文件保持在原位置不变。

默认情况下，文件访问地址为 `https://foldship-edge.<你的子域>.workers.dev/files/…`。如果为 Worker 绑定了自定义域名并在 Foldship 中填写该域名，文件链接会自动切换为自定义域名；如果 R2 存储桶配置了独立自定义域名，可在 `wrangler.jsonc` 的 `vars` 中添加 `"FILES_URL": "https://img.example.com"`。建议在正式同步前定好域名，因为已发布文章会沿用入库时保存的链接。

## 使用须知

- 未开启 `WAIT_SECONDS` 时，若某个目标站点暂时宕机，Worker 会向 Notion 返回错误，由 Notion 在约 24 小时内重试投递；其余正常站点即使再次收到通知也只是重新检查一次，不会产生副作用。
- 站点拒绝通知时，具体原因会直接显示在「**Foldship → 同步**」页面，也可以通过 `npx wrangler tail` 查看 Worker 实时日志。
- 由于 Webhook 请求改为经由 Cloudflare 边缘节点发出，请将 Foldship 中的**只允许这些 IP** 留空。
- 如果源站前方挂有防火墙或安全插件，请放行 `/wp-json/foldship/` 和 `/wp-cron.php`。
- 如需调整定时触发频率，修改 `wrangler.jsonc` 中的 `crons` 即可。

## Foldship 生态

| 项目                                                                  | 适用场景                                                    | 解决什么问题                                                                                                           |
| --------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [**Foldship**](https://github.com/Frank-Loong/Foldship)               | WordPress 站点                                              | 完整的 WordPress 插件：上传 ZIP 即可使用，内置 Gutenberg/HTML、WooCommerce、5 款 SEO 插件、Polylang/WPML 和 MCP 支持。 |
| [**foldship-engine**](https://github.com/Frank-Loong/foldship-engine) | Hugo、Astro、VitePress、Ghost，或连不上 Notion 的 WP 服务器 | 零依赖单一 Go 二进制，复用同款 10 视图渲染内核，支持 GitHub Actions、Cron 或本地运行。                                 |
| **foldship-edge**（本仓库）                                           | 多站 WordPress 共用连接、低流量站点或 R2 图床               | 可选的 Cloudflare Worker 工具：多站 Webhook 分发、编辑防抖、每 5 分钟 Cron 与 Cloudflare R2 图床托管。                 |

## 本地开发

```bash
npm run check
```

依次执行 Prettier 格式检查、TypeScript 类型检查、单元测试与 Worker 构建。本地调试 `npm run dev` 前，先将 `.dev.vars.example` 复制为 `.dev.vars` 并填好变量。

## 许可证

[GPL-3.0-or-later](LICENSE) © Frank-Loong.
