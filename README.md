# 飞行情境风险决策在线实验（PPQ + BART）

一个**无需服务器**的在线实验方案：前端是纯静态网页，可直接放到 GitHub Pages；数据写入 Supabase 免费数据库。页面已适配手机和微信内置浏览器。

当前实现：

- 知情同意 → 年龄与累计飞行小时区间 → 积极心理资本问卷（PPQ）→ 2 轮练习 + 30 轮正式 BART → 提交
- 无真实金钱报酬；得分只作为行为记录
- 不采集性别、专业；采集年龄和飞行小时区间（含“不清楚”）
- BART：每轮最多 64 次充气；练习阈值固定为 5、2（不计分）；正式轮爆炸点由
  `S(k) = exp(-(k / 25) ^ 1.5)` 生成，截断到 1–64
- 不向被试显示爆炸点、不告知具体曲线数值
- PPQ：26 题、7 点计分，四个维度，反向题为 8、10、12、14、25
- 记录每轮阈值、充气次数、是否爆炸、是否收下、本轮得分、反应时、累计得分
- 自动生成匿名参与编号，也支持链接参数 `?id=科研编号`
- 数据重试机制：提交失败可重试或下载 JSON 备份；同一 `session_id` 不会重复入库
- 本地预览模式（不上传）用于先看完整流程

> 本项目已从 PCQ-24 切换为 **PPQ（积极心理资本问卷）**。PPQ 更面向中国大学生样本，题目和计分见 `js/ppq-items.js`，采用张阔、张赛、董颖红（2010）的 26 题版本，7 点计分。已有研究指出 PCQ-24 在中国大学生样本中的因子结构不理想（Chen 等，2025，[PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0323731)）。量表题目有版权，正式使用前请核对导师/学校要求的版本、授权与引用格式。

---

## 1. 目录结构

```
bart-flight-study/
├─ index.html                    实验入口
├─ favicon.svg
├─ css/style.css                 移动端样式
├─ js/config.js                  实验参数、部署配置
├─ js/ppq-items.js               PPQ 26 题与维度/反向题
├─ js/core.js                    抽样、计分、汇总等纯逻辑
├─ js/app.js                     页面流程与交互
├─ supabase/schema.sql           建表 + RLS 权限
├─ supabase/export_queries.sql   分析用 SQL
├─ tools/flatten_sessions.py     把 Supabase 导出表整理成分析 CSV
├─ tests/                        自动化测试与截图
└─ README.md
```

没有构建步骤，也不需要 Node。把整个文件夹作为一个网站即可。

---

## 2. 先在本机看效果

1. 直接双击 `index.html`，用 Chrome / Edge 打开。
2. 看到黄色“本地预览模式”提示后，完成流程。
3. 本地模式的结果保存在当前浏览器的 `localStorage`，**不会上传**，只能用于检查流程。
4. 预览时可用 `?restart=1` 清除本机完成标记；例如：
   `index.html?restart=1`
5. 当前 PPQ 题目已填入正式文本；本机预览也会显示真实题目。

测试数据只保存在当前浏览器：不同电脑、不同浏览器之间不互通。

---

## 3. 正式收集前必须改的内容

打开 `js/config.js`：

| 配置项 | 填写内容 |
|---|---|
| `backend` | 正式收集改为 `'supabase'`；只想本机预览时保持 `'local'` |
| `supabase.url` | Supabase 项目 URL，形如 `https://xxxxx.supabase.co` |
| `supabase.anonKey` | anon public / publishable key。**不要填 service_role 或 secret key** |
| `consent.contact` | 研究者姓名和联系方式，必填；不填正式模式会拒绝启动 |
| `consent.ethicsApproval` | 伦理审批号；没有可留空 |
| `consent.storageNotice` | 如实说明数据存放方式。若使用 Supabase，建议写明数据可能存储于境外 |
| `ppq.strictItems` | 默认 `true`。如果题目中出现“【请替换】”之类占位文本，正式模式会拒绝启动 |
| `subjectId.blockRepeatedCompletion` | 默认 `true`，本设备提交后阻止重复进入 |
| `ppq.perPage` | 每页题数，默认 6（26 题会分成 5 页） |
| `ppq.maxOption` | 默认 7 |
| `ppq.optionLabels` | 7 点计分标签 |
| `bart.rounds` | 默认 30 |
| `bart.practiceRounds` | 默认 2 |
| `bart.maxPumps` | 默认 64 |
| `bart.weibullShape` / `weibullScale` | 默认 1.5 / 25 |
| `flightHoursOptions` | 飞行小时区间选项 |

### 3.1 PPQ 题目与计分

`js/ppq-items.js` 已根据张阔等（2010）的 PPQ 填入 26 题：

- 7 点计分：1 = 完全不符合，2 = 不符合，3 = 有点不符合，4 = 说不清，5 = 有点符合，6 = 比较符合，7 = 完全符合。
- 维度：
  - 自我效能：1、3、5、7、9、11、13
  - 韧性：2、4、6、8、10、12、14
  - 希望：15、17、19、21、23、25
  - 乐观：16、18、20、22、24、26
- 反向计分：8、10、12、14、25。

注意：不同论文转引的 PPQ 题号或个别措辞偶有差异；如果导师给了指定版本，请以导师版本为准，调整 `js/ppq-items.js` 的 `text`、`dimension` 和 `reverse`。正式使用前建议核对原论文或量表手册。

### 3.2 研究者信息

- 必须把 `consent.contact` 中的占位文本替换成真实联系方式。
- 知情同意页会显示 `consent.program`、`consent.contact`、`consent.storageNotice`；如学校有模板要求，请按学校模板改 `js/app.js` 中 `renderConsent` 的文字。
- 使用境外数据库时，应在知情同意和学校伦理材料中如实说明数据存储地点；如果学校要求数据不出境，请改用境内后端（见第 9 节）。
- PPQ 题目有版权；公开网页展示题目时需按学校/原作者要求注明来源并遵守授权。

---

## 4. Supabase：免费数据库

GitHub Pages 只能托管静态文件，不能接收和保存数据。这里用 Supabase 的免费 Postgres + 自动 REST API，前端直接写入，不需要自己维护服务器。

### 4.1 创建项目

1. 注册 / 登录 [Supabase](https://supabase.com)。
2. 新建 Project，记下项目密码。
3. 区域选离中国大陆较近的 Singapore / Tokyo 等（具体以控制台为准）。
4. 等待项目初始化完成。

> Supabase Free 项目的服务器不在中国大陆。数据是否允许出境、是否需要在知情同意里说明，请先确认学校要求。

### 4.2 执行建表 SQL

1. 进入项目 → **SQL Editor** → New query。
2. 打开 `supabase/schema.sql`，复制全部内容，粘贴并 Run。
3. 成功后会出现 `public.bart_responses` 表，启用 RLS：
   - 匿名前端只有 `INSERT` 权限；
   - 不能 `SELECT / UPDATE / DELETE`；
   - 研究者从 Supabase 控制台查看和导出全部数据。

### 4.3 获取 URL 与公开 key

进入项目 **Settings → API**（或 **API Keys**）获取：

- **Project URL**：形如 `https://xxxxx.supabase.co`
- **anon public / publishable key**：可以公开到浏览器的那一把。

不要使用：

- `service_role` key
- `sb_secret_...` 开头的 secret key

这两类 key 会绕过 RLS，绝不能放进网页代码。

把值填入 `js/config.js`，并把 `backend` 改为 `'supabase'`。

> 新的 Supabase 面板可能显示 `sb_publishable_...`；它和 anon key 一样是公开 key，可用。若写入返回 401/403，可改用面板里的 Legacy anon key。

### 4.4 测试正式提交

配置完联系方式和数据库后：

1. 在浏览器打开网站，走完整流程。
2. 查看 Supabase 的 **Table Editor → bart_responses** 是否有新行。
3. 检查行中的 `subject_id`、`age`、`flight_hours`、`ppq_total`、`ppq_self_efficacy`、`ppq_hope`、`ppq_resilience`、`ppq_optimism`、`total_score` 等字段和 `raw_session`。
4. 换一台手机在微信里再测一遍。

如果还想先用 `local` 模式检查流程，保持 `backend: 'local'` 即可；正式模式在联系方式未填时不会开放。

### 4.5 常见报错

| 现象 | 处理 |
|---|---|
| 401 / 403 | key 填错、用了 secret/service_role，或 RLS / grant 没执行；重新运行 `schema.sql`，检查 anon key |
| 404 | 表名不一致，或 SQL 没运行成功；确认表名为 `bart_responses` |
| 提交失败、前端提示网络错误 | Supabase 或 GitHub Pages 在当前网络不可达；换网络测试，或改用境内托管/数据库 |
| 免费项目过久不用 | Free 项目约 7 天低活动会暂停，控制台可手动恢复；收集期间定期打开控制台或导出备份 |
| 同设备不能再次填写 | 这是防重复提交；改用新的参与编号 `?id=...`，或在本地预览中清记录 |

正式收集前请**先用 2–3 台手机在微信里实测**，确认页面能打开、提交成功、数据能导出。GitHub Pages、Supabase 在国内网络下都可能出现不稳定，这一步不能省。

---

## 5. 部署到 GitHub Pages

### 5.1 准备

- 免费 GitHub Pages 要求仓库为 **public**。
- 这个项目里没有被试数据，没有问卷答案；公开代码本身无妨。但不要放任何个人隐私信息。
- `js/config.js` 里的 Supabase anon key 是给浏览器用的公开 key；**绝不能出现 service_role / secret key**。
- PPQ 题目有版权，公开仓库可能让题目被搜索引擎收录；如介意，见 5.4 的私有仓库方案。

### 5.2 上传

任选一种：

- **GitHub Desktop**（不需要命令行）：File → Add local repository → 选择 `bart-flight-study` 文件夹 → 如提示创建仓库则创建 → Publish。
- 或 GitHub 网页：New repository → 公开仓库 → “uploading an existing file” → 把 `bart-flight-study` 里的内容（`index.html` 位于仓库根目录）上传 → Commit。

注意：`index.html` 必须在仓库根目录，不要多套一层文件夹。

### 5.3 开启 Pages

仓库 → Settings → Pages → Build and deployment：

- Source：`Deploy from a branch`
- Branch：`main`
- 文件夹：`/ (root)`
- Save

等待 1–2 分钟，地址一般是：

```
https://你的GitHub用户名.github.io/仓库名/
```

本项目全部使用相对路径，放在项目子路径下也能正常访问。

### 5.4 GitHub Pages 用不了的备选

- **Netlify / Cloudflare Pages**：可连接私有 GitHub 仓库，站点仍然公开；只要不公开仓库里的 PPQ 题目、又不想升级 GitHub Pro，这是折中办法。
- **境内静态托管**：如果 GitHub Pages 在微信里打不开，可把静态文件放到境内托管的静态网站功能中。前端代码不用改，但需要重新设置一个新网址。
- **境内数据库**：如果学校要求数据不出境，就不能继续用 Supabase，需要换成境内数据库或自建后端；本项目预留了 `backend: 'custom'`，可以后续适配。

---

## 6. 正式收集

### 6.1 链接与编号

- 通用链接（不写 id）：被试打开后系统自动生成匿名编号，适合大家各自用自己的手机填写。
- 带编号链接：`https://你的站点/?id=FLT-001`
  - 编号自定，建议用匿名编号，不要用学号、姓名。
  - 适合追踪重复、前后测或机房共用设备。
- 如果是在机房/共用电脑收集：**给每位被试单独的 `?id=...` 链接或二维码**；否则同一浏览器会自动生成同一编号，提交一次后会被阻止再次填写。
- 本地预览测试用 `?restart=1`；正式模式没有这个覆盖入口，请换新编号。

### 6.2 提交后

- 同一设备、同一编号重复进入会被阻止。
- 提交成功前关闭页面，数据不会保存；提交失败页面会提示重试并允许下载 JSON 备份。
- 请提醒被试在任务过程中保持页面打开，避免刷新或锁屏过久。

### 6.3 数据导出

**最简单的备份**：Supabase → Table Editor → `bart_responses` → Export → CSV。该表一行一个被试，`raw_session` 是完整 JSON。

**分析用层级数据**：打开 SQL Editor，粘贴 `supabase/export_queries.sql` 中的任意一段查询，Run，再在结果区下载 CSV。文件包含：

1. 被试级：`subject_id`、人口学、PPQ 总分四维度、BART 汇总
2. trial 级：每个气球一行（分析时筛 `phase = 'test'`）
3. PPQ 题项级：每个被试每题一行（`raw_response` / `scored_response`）

**命令行处理**（可选）：从 Table Editor 导出 CSV 后运行

```bash
python tools/flatten_sessions.py --input bart_responses.csv --out analysis_data
```

生成 `sessions.csv`、`trials.csv`、`ppq_items.csv`。需要 Python 和 pandas；如果不方便安装，直接用 SQL Editor 的三段查询即可。

### 6.4 建议的分析指标

- BART：正式气球平均充气次数、调整后平均充气次数（爆炸轮按 `pumps - 1` 计）、爆炸率、总得分
- PPQ：总分、四个维度分（代码里同时保存了原始分 `raw_session` 与维度分）
- 辅助：每轮反应时、任务总时长、异常作答检查（例如全部只充 1 次、极短反应时）

---

## 7. 数据格式

`raw_session` 的主要结构：

```json
{
  "schemaVersion": 1,
  "sessionId": "uuid",
  "subjectId": "FLT-20261223-ABCD",
  "consent": { "agreed": true, "version": "1.0", "at": "..." },
  "startedAt": "...",
  "finishedAt": "...",
  "durationMs": 600000,
  "demographics": {
    "age": 21,
    "flightHours": "51-100",
    "flightHoursLabel": "51–100 小时"
  },
  "ppq": {
    "instrument": "PPQ",
    "responses": { "ppq01": 4 },
    "itemScores": { "ppq01": 4 },
    "total": 104,
    "dimensions": { "selfEfficacy": 28, "hope": 24, "resilience": 28, "optimism": 24 },
    "itemMap": [{ "order": 1, "id": "ppq01", "dimension": "selfEfficacy", "reverse": false }]
  },
  "bart": {
    "config": {
      "distribution": "weibull",
      "rounds": 30,
      "practiceRounds": 2,
      "maxPumps": 64,
      "weibullShape": 1.5,
      "weibullScale": 25
    },
    "trials": [
      {
        "phase": "test",
        "round": 1,
        "threshold": 17,
        "pumps": 6,
        "exploded": false,
        "collected": true,
        "roundScore": 6,
        "countedInTotal": true,
        "pumpTimesMs": [820, 2105],
        "durationMs": 3100
      }
    ],
    "summary": {
      "totalScore": 81,
      "meanPumps": 2.9,
      "adjustedMeanPumps": 2.87,
      "explosionRate": 0.1
    }
  }
}
```

- `threshold` 是被试看不到的爆炸点，只用于分析。
- 练习轮 `phase = 'practice'`，`countedInTotal = false`。
- 正式轮 `phase = 'test'`。
- `PPQ total` 是 26 个计分后题目的总和；`mean` 是均分。总分范围 26–182。

---

## 8. 本地自动化测试

项目提供了两层测试：

```bash
# 逻辑测试：Weibull 抽样、PPQ 计分、汇总、Supabase 行映射
node tests/core.test.js

# 完整页面流程测试（仅开发用；需要本机 Edge）
# 先用任一静态服务器提供项目目录，例如：
#   python -m http.server 8765 --bind 127.0.0.1 --directory .
# 另开终端：
node tests/ui.e2e.js

# 正式模式 + 模拟 Supabase 提交（不需要真实 Supabase；需要本机 Edge）
node tests/formal-mock.e2e.js
```

页面测试已实际跑通完整流程（本地模式），并检查了：

- 知情同意 → 年龄/飞行小时 → PPQ 26 题（5 页）→ 2 练习 + 30 正式气球
- 每个正式轮都有结束状态和反应时
- 总分与逐轮得分一致
- PPQ 计分与反向题正确
- 页面无脚本错误

另有一个正式模式模拟测试，使用本地模拟服务器验证 `backend: 'supabase'` 时的配置校验、POST 请求头、写入数据形状，以及提交后同编号再次进入的拦截。

截图在 `tests/screenshots/`（01 知情同意、02 量表、03 练习、04 正式任务、05 完成页）。

真实的 Supabase 写入需要你用自己创建的 Supabase 项目测试。按第 4.4 节的清单检查即可。

---

## 9. 已知限制与注意

1. **GitHub Pages 不能保存数据**。数据在 Supabase，不在 GitHub 仓库。
2. **国内访问**：GitHub Pages、Supabase 在中国大陆的访问可能不稳定。必须在目标被试的手机和微信里实测。
3. **数据出境**：Supabase 服务器在境外。若学校要求数据境内存储，需改用境内后端；本项目的静态前端和本地计分逻辑可以保留。
4. **PPQ 版本**：本实现按张阔等（2010）的 26 题、7 点计分；不同转引文献的题号或个别措辞可能不同。正式使用前请核对原论文或导师提供的版本。量表题目版权归原作者/出版方所有，请规范引用并遵守授权要求。
5. **无真实报酬**：任务没有金钱激励，行为数据可能与有报酬情境不同，应在论文局限中说明。
6. **量表位置固定**：先量表后 BART，可能存在启动效应；在方法中说明顺序，必要时在论文局限中讨论。
7. **匿名与重复**：系统用匿名编号，不收集姓名、学号。若共用设备或用通用链接，需要配合独立编号管理；正式模式会阻止同一设备/编号重复提交。
8. **数据清洗**：公开的 anon 写入接口理论上可能被恶意提交，建议收集期间定期导出、检查异常记录。可在分析时剔除不完整、异常快速或重复的作答。
9. **免费数据库休眠**：Supabase Free 项目约 7 天低活动会暂停，需在控制台恢复；免费版没有自动备份，请定期导出 CSV。
10. **GitHub Pages 公开仓库**：免费计划要求 public 仓库。PPQ 题目、研究者联系方式会进入仓库；如不希望公开，使用私有仓库 + 其他静态托管（注意题目在网站上仍然可见，版权授权才是根本）。

---

## 10. 方法部分可参考的写法

> 本研究使用自编网页版气球模拟风险任务（Balloon Analogue Risk Task, BART；参考 Lejuez 等，2002）测量风险决策。正式任务共 30 轮，每轮最多 64 次充气；每轮开始时按 Weibull 生存函数 `S(k) = exp[-(k/25)^1.5]`（k 为已充气次数）生成隐藏爆炸点，不向被试告知具体参数。每次充气使本轮得分增加 1 分；被试可随时选择收下本轮得分；若收下前气球爆炸，则该轮得分为 0。正式任务前设 2 轮不计分练习。任务无真实金钱报酬。
>
> 被试先完成积极心理资本问卷（PPQ；张阔、张赛、董颖红，2010）。该问卷共 26 题，采用 7 点计分（1 = 完全不符合，7 = 完全符合），包括自我效能（7 题）、韧性（7 题）、希望（6 题）和乐观（6 题）四个维度，其中第 8、10、12、14、25 题反向计分。随后完成 BART。实验程序以 HTML/CSS/JavaScript 实现，部署于 GitHub Pages，作答通过 Supabase 数据库匿名保存；只收集年龄、累计飞行小时区间、量表作答与任务行为数据，不收集姓名、学号等直接身份信息。

需要根据你实际使用的题目来源、题目顺序和学校要求修改上述表述；`threshold` 的具体分布也应在方法中如实报告。

### 参考文献（按需补充）

- 张阔, 张赛, 董颖红. 积极心理资本：测量及其与心理健康的关系. *心理与行为研究, 2010, 8*(1), 58–64.
- Lejuez, C. W., Read, J. P., Kahler, C. W., Richards, J. B., Ramsey, S. E., Stuart, G. L., Strong, D. R., & Brown, R. A. (2002). Evaluation of a behavioral measure of risk taking: The Balloon Analogue Risk Task (BART). *Journal of Experimental Psychology: Applied, 8*(2), 75–84.
- Luthans, F., Youssef, C. M., & Avolio, B. J. (2007). *Psychological capital: Developing the human competitive edge*. Oxford University Press.
- Chen, Y., Feng, X., Syed Ali, S. K., & Zulnaidi, H. (2025). Assessment of positive psychological functioning among Chinese university students: Revision and psychometric properties of a psychological capital scale. *PLOS ONE, 20*(6), e0323731. https://doi.org/10.1371/journal.pone.0323731

---

## 11. 下一步建议

1. 和导师确认 PPQ 版本、题目措辞、计分规则和引用方式。
2. 填好 `consent.contact`、`consent.storageNotice`。
3. 建 Supabase 项目 → 运行 `schema.sql` → 填入 URL 和 anon key → `backend: 'supabase'`。
4. 用 GitHub Pages 部署 → 用 2–3 台手机在微信里实测提交。
5. 预试 10–20 人，检查数据质量和流程；再正式收集。
6. 收集期间定期导出 CSV 备份。
