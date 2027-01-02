# foldship-edge

[English](README.md) | 简体中文

[Foldship](https://github.com/Frank-Loong/Foldship) 是把 Notion 内容发布到 WordPress 的插件，这是它的一个 Cloudflare Worker 小帮手。不装它，Foldship 照样能用。它适合四种情况：

- **几个网站共用一个 Notion 连接**：每条变更通知只收一次，再转发给所有网站。
- **网站访问少，同步总是晚到**：WordPress 要有人访问才会执行定时任务。Worker 每 5 分钟请求一次各网站的 `wp-cron.php`。
- **一个页面会连着改很多次**：Worker 可以等页面安静一分钟，再通知网站一次。
- **图片太占服务器空间**：Worker 可以把图片存进 Cloudflare R2，并从那里提供访问。

后两项默认关闭，需要自己打开。Worker 不需要 Notion 密钥。签名仍由各网站自己检查，内容也由各网站直接从 Notion 读取。Cloudflare 免费套餐可以带动 50 个以内的网站。

## 安装

1. 在每个 WordPress 网站打开 **Foldship → 同步**，开启**接收 Notion 的变更通知**，复制里面的地址。地址必须以 `https://` 开头。
2. 部署 Worker：

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   需要填两项：

   | 名称    | 内容                                                                              |
   | ------- | --------------------------------------------------------------------------------- |
   | `KEY`   | Worker 地址中保密的部分，至少 16 个字母或数字，可以用 `openssl rand -hex 24` 生成 |
   | `SITES` | 第 1 步复制的地址，用空格隔开                                                     |

3. 在 Notion 的「开发者连接 → 你的连接 → Webhooks」中新建订阅，地址填 `https://foldship-edge.<你的子域>.workers.dev/<KEY>`。
4. Notion 会发来验证令牌，各网站的 Foldship 里都能看到。把它粘贴回 Notion。

以后要加网站，先把地址加进 `SITES`，在已有令牌的网站上点**重新接收**，然后在 Notion 中新建一个订阅，并删除旧的。

<details>
<summary>用命令行部署</summary>

```bash
git clone https://github.com/Frank-Loong/foldship-edge && cd foldship-edge && npm install
```

```bash
npx wrangler secret put KEY
```

```bash
npx wrangler secret put SITES
```

```bash
npm run deploy
```

</details>

## 等编辑结束再通知

把 `WAIT_SECONDS` 在 `wrangler.jsonc` 里设为秒数，例如 `60`，然后重新部署。每次改动都会重新计时，但最多等五倍的时间，所以整天都在改的页面也会更新。网站打不开时，Worker 会留着通知，在大约一天内反复重试。

## 把图片和文件存进 R2

先在 Cloudflare 账号里启用 R2，然后创建一个桶：

```bash
npx wrangler r2 bucket create foldship-files
```

去掉 `wrangler.jsonc` 中 `r2_buckets` 前面的斜杠，重新部署，再把下面的地址填进 Foldship（2.12 及以上版本）的**内容 → 新文件存到 Cloudflare R2**：

```text
https://foldship-edge.<你的子域>.workers.dev/<KEY>/files
```

之后的新文件都会进桶。媒体库里仍能看到它们，在那里删除，R2 里的文件也会一起删掉。WordPress 不会为这些图片生成小尺寸，建议同时打开**压缩新图片**。已有的文件不会搬动。

文件的地址是 `https://foldship-edge.<你的子域>.workers.dev/files/…`。如果给 Worker 绑了域名，并在 Foldship 里填这个域名，文件就会用它。如果桶有自己的域名，就在 `vars` 里加上 `"FILES_URL": "https://img.example.com"`。最好一开始就定下来，因为已发布的文章会一直用保存时的地址。

## 说明

- 没有设置 `WAIT_SECONDS` 时，如果某个网站暂时打不开，Worker 会向 Notion 返回错误，Notion 在大约一天内会重新发送。其他网站可能因此收到两次，只是多读一次页面，没有影响。
- 网站拒绝通知时，原因会显示在 Foldship 的**同步**页面。Worker 的日志里也有：`npx wrangler tail`。
- Foldship 里的**只允许这些 IP** 请留空，因为通知现在来自 Cloudflare。
- 网站前面如果有防火墙，要放行 `/wp-json/foldship/` 和 `/wp-cron.php`。
- 想换触发间隔，改 `wrangler.jsonc` 里的 `crons`。

## 开发

```bash
npm run check
```

会检查格式和类型、运行测试并构建。运行 `npm run dev` 前，先把 `.dev.vars.example` 复制为 `.dev.vars` 并填好。

## 许可证

[GPL-3.0-or-later](LICENSE)
