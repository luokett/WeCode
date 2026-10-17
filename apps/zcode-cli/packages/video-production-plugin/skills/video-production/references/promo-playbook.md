# 产品宣传片执行清单

## 阶段 0：定边界

- 片子给谁看？发布还是内部测试？
- 时长目标（30s / 45s / 60s）。
- 哪些信息不能出现（邮箱、余额、密钥、收款码、客户名）。
- 发布版必须遮罩；测试版可以保留真实数据，但要明确告知用户。

## 阶段 1：采集事实

### 1.1 文档

- 交付文档、README、REQUIREMENTS、更新日志。
- 找“已实现并验证”的功能，不要宣传未上线的东西。

### 1.2 真实数据（WeCode）

```js
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync("C:/Users/11/.wecode/cli/db/db.sqlite", { readOnly: true });

// 缓存 / token
db.prepare(`
  select count(*) n, sum(input_tokens) inp, sum(output_tokens) out,
         sum(cache_read_input_tokens) cache_read,
         sum(cache_creation_input_tokens) cache_write,
         sum(tool_call_count) tools,
         avg(time_to_first_token_ms) ttft, avg(duration_ms) dur
  from model_usage where input_tokens > 0
`).get();

// 工具调用
db.prepare(`
  select tool_name, count(*) n,
         sum(case when status='completed' then 1 else 0 end) ok,
         avg(duration_ms) dur
  from tool_usage group by tool_name order by n desc
`).all();
```

- 先确认 `input_tokens` 是否包含缓存命中；不确定就查 `raw_usage_json`。
- 数字取整要保守：1 亿、98.3%、279 次，不要写成 100,000,000 这种伪精确。

### 1.3 真实界面

- 启动**当前版本**打包版，2x 像素截图。
- 至少覆盖：欢迎/登录、主界面、核心功能页、账户/计费、数据页。
- 需要“代码运行实况”时，找一条有 Bash/终端调用的真实会话，展开终端块再截。
- 数据目录先备份/隔离，抓完恢复。

## 阶段 2：卖点表

先写表，再写分镜：

| 卖点 | 证据（数字/画面） | 镜头 | 时长 |
|---|---|---|---|
| 登录即接入 | 欢迎页 + 模型卡片 | 全屏 + 推近 | 6s |
| 代码直接跑 | 终端命令 + exit 0；279 次 Bash | 终端实况 | 7s |
| 越用越省 | 98.3% 缓存命中；1 亿 token | 数据大字 | 7s |

没有证据的卖点直接删。

## 阶段 3：分镜

- 用 `shot-language.md` 里的 8 种语言，至少选 4 种。
- 写时间轴表：时间、画面、字幕、转场、音频点。
- 先做 1–2 个关键镜头验证观感，再铺满全片。
- 字幕用显式换行；每个镜头只讲一件事。

## 阶段 4：验收

| 检查 | 方法 | 通过标准 |
|---|---|---|
| 确定性 | `openfilm look` | “same t, same picture” |
| 文字裁切 | `openfilm look` | 无 “text cut off” |
| 字体/音频 | `openfilm look` | 无 missing font/audio |
| 音电平 | `openfilm look` | 约 -16 LUFS，true peak ≤ -1 dBTP |
| 成片参数 | `ffprobe` | 1920×1080、30fps、时长正确、AAC 立体声 |
| 隐私 | 逐帧抽检 | 邮箱/余额/密钥/收款码已遮罩 |
| 观感 | **用户人工** | 用户确认 |

## 阶段 5：交付

- MP4 命名：`<产品>-<用途>-<日期>.mp4`
- 保留工程目录（镜头页 + 素材 + `film.html`），方便下一轮改。
- 记录本轮决策：哪些卖点用了、哪些镜头被否、下次接续点。
