# foldship-edge

[English](README.md) | 简体中文

[Foldship](https://github.com/Frank-Loong/Foldship) 是把 Notion 内容发布到 WordPress 的插件，这是它的一个 Cloudflare Worker 小帮手。不装它，Foldship 照样能用。它适合两种情况：

- **几个网站共用一个 Notion 集成**：每条变更通知只收一次，再转发给所有网站。
- **网站访问少，同步总是晚到**：WordPress 要有人访问才会执行定时任务。Worker 每 5 分钟请求一次各网站的 `wp-cron.php`。

它不存数据，也不需要 Notion 密钥。签名仍由各网站自己检查，内容也由各网站直接从 Notion 读取。Cloudflare 免费套餐可以带动 50 个以内的网站。

## 安装

1. 在每个 WordPress 网站打开 **Foldship → 同步**，开启**接收 Notion 的变更通知**，复制里面的地址。地址必须以 `https://` 开头。
2. 部署 Worker：

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   需要填两项：

   | 名称    | 内容                                                                              |
   | ------- | --------------------------------------------------------------------------------- |
   | `KEY`   | Worker 地址中保密的部分，至少 16 个字母或数字，可以用 `openssl rand -hex 24` 生成 |
   | `SITES` | 第 1 步复制的地址，用空格隔开                                                     |

3. 在 Notion 集成的设置中新建 Webhook 订阅，地址填 `https://foldship-edge.<你的子域>.workers.dev/<KEY>`。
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

## 说明

- 某个网站暂时打不开时，Worker 会向 Notion 返回错误，Notion 在大约一天内会重新发送。其他网站可能因此收到两次，只是多读一次页面，没有影响。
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
