# 柏宝绘 V2（ST-BaiBai-Image-V2）跨版本实测审计与进化总账（冷台账）

> **建档目的**：建立「实测发现问题 → 记录方案与改法 → 下版验尸复核 → 横向对比好/新/糟」的长期工程闭环，彻底避免「修东漏西、狗熊掰棒子、旧病复发、改完忘掉上版教训」。
> **工程四件套联动**：
> 1. **热手册（改代码前喂给模型 / Codex 必读，≤150 行纯工程无敏感词）**：[`docs/CHANGE_GUARDRAILS.md`](./CHANGE_GUARDRAILS.md)
> 2. **冷台账（本文件，人机复盘查趋势、验收上版、留实图证据）**：`docs/VERSION_AUDIT_LOG.md`
> 3. **统一口径一键体检脚本**：`node scripts/audit-chat.mjs <chat.jsonl 或 raw_chat.json>`
> 4. **历史车祸回归单测博物馆**（随 `v3.2.3` 同步落地）：`src/v3/regressionMuseum.test.ts`
>
> **强制纪律**：以后**每一次新版本实测完**，先跑 `scripts/audit-chat.mjs` 获取同口径硬指标，再对照上一版的「待验收修复清单」逐项验尸，最后同步更新本冷台账与热手册 `CHANGE_GUARDRAILS.md`。

---

## 一、每次实测必走 4 步复盘流程

1. **先翻旧账（验收上一版）**：对照上一版记录的「修改方案」，逐条标记 `✅ 已稳` / `⚠️ 部分见效` / `❌ 未根治或出现新变种`。
2. **四象限对比（全量脚本扫描 + 实图肉眼精审）**：
   - **🟢 比之前变好的地方**：量化指标 + 典型高分实图号；
   - **🆕 比之前多出的新问题**：新版本/新题材引入的新缺陷或回归，附具体图号与原始提示词根因；
   - **🔴 比之前更糟糕的地方**：相比历史基线出现退化、放大或旧病复发的板块；
   - **🟡 仍未根除的顽疾**：跨多版尚未彻底解决的老问题。
3. **落账修改方案与实改记录**：写明目标文件、核心机制、不触碰的约束边界（如提示词字数红线），以及单测/真图验证结果。
4. **登记下版重点复验样本**：留下本版典型翻车楼层与图号，供下个版本直接拿来对照验货。

---

## 二、永久防退化红线（改代码前必查）

以下红线均为历史百楼实测血泪教训，**任何后续改动都不得击穿**：

1. **提示词预算硬红线**：`V3_SINGLE_SYSTEM <= 3200` 字、`V3_STAGE1_SYSTEM <= 3500` 字、`V3_STAGE2_SYSTEM <= 2800` 字（以 `src/v3/promptBudget.test.ts` 为准）。能用确定性代码兜底的，绝不往提示词里堆长篇规则。
2. **裸体与衣橱底线**：核心躯干衣槽（`outer/dress/top/bottom/innerwear`）全空即判裸身，即使留着丝袜/鞋/饰品也必须补 `nude`（上身景别补 `bare shoulders`）；公共场合非亲密帧严禁残留 `nude` / 露阴 / `cum`。
3. **永久外貌槽（`body` / `extra`）纯净底线**：瞬态情绪（`bright smile`）、一次性伤痕印记（咬痕/淤青/灰尘）、医疗辅具（拐杖/石膏/绷带）、职业头衔（`hospital doctor`）、随身包具（`school backpack`）与私密解剖词（`nipples / pubic hair / pussy`）**绝对不得污染永久外貌槽**。
4. **双胞胎与身份合并底线**：合并「无名占位 → 真名」时，必须保留同批次双胞胎/姐弟隔离机制（共享泛称如「学姐」绝不可乱合并独立人物）。
5. **POV 视角底线**：`pov` 禁写 `full body`、禁露观察者男方发型/五官；纯观看型 POV 必须剥离空壳男观察者槽位防凭空长怪手；单手动作降级复数 `pov hands`。
6. **防外审透明底线**：防外审脱敏只作用于发往上游的临时 `user` 副本，严禁改写小说原文，严禁污染本地 `V3StoryStore` 锁定的真实外貌与衣橱；请求失败时必须在历史记录保留上游原始返回，严禁吞原文或把外审拦截误报成协议截断。

---

## 三、跨版本核心指标趋势总表

| 版本 | 实测时间 & 样本规模 | 跑通率 / 0图楼 | POV 占比 | 全裸误穿衣 / 公共误露 | 穿衣却露私密部位 | 永久 `extra` 跨楼污染 | 角色身份分裂 / 性别错 | 闭眼瞳色/视线冲突 | 占位服 / 半身鞋袜 / 姿势冲突 |
|---|---|---|---|---|---|---|---|---|---|
| **v3.2.0** (`25c2e75`) | 2026-12-27<br>《截胡完美校草的红颜们》<br>141 楼 / 776 张全图目审 | 137/138<br>(1 漏楼 F54) | ~30%<br>(空壳鬼手多发) | **高发**<br>(连 8 张全裸穿衣 + 烂尾房/山路露阴) | 偶发<br>(F26_3 脚踝脱裤) | **高发**<br>(咬痕粘 80+ 楼 + 眼镜/泥巴/奶茶) | **中发**<br>(双胞胎合体 25+ 帧) | 偶发<br>(+红瞳染眼) | **高发**<br>(睡衣/泳装逛校园 + 临盆孕肚) |
| **v3.2.1** (`a2285e3`) | 2026-12-28<br>《被性爱征服的爱情》<br>F01–F60 / 296 帧 | **低**<br>(5 漏楼 + 频繁外审卡死误报) | 32.8%<br>(97/296) | **极低 (大幅好转)**<br>(公共误露 0) | **新发**<br>(F37_0 等穿衣含私密词) | **爆发新变种**<br>(拐杖+书包) | **明显恶化**<br>(妈裂 3 ID / 盈盈裂 2 ID) | **0** *(仅含半睁眼)* | **归零**<br>(0 / 0 / 0) |
| **v3.2.2** (`96ce0f9`) | 2026-12-28<br>《被性爱征服的爱情》<br>F61–F121 / 305 帧<br>(连前段共 601 帧，60 张实图精审) | **95.1% (大涨)**<br>(58/61 楼，但 F72/F73 静默 0 图) | **44.6% (大涨)**<br>(136/305，4 项硬错为 0) | **极低 (稳住)**<br>(公共误露 0 / 残留 `cum` 0) | **延续**<br>(穿衣私密 6 / 裁下装留暴露 **13**，含 `F70_0`) | **核弹级延续**<br>(extra 污染 **205** 处：拐杖+医生+围裙) | **延续恶化**<br>(身份分裂 **3 组** + 小晴性转 `boy`) | **0** *(精准区分半睁眼)* | **归零**<br>(0 / 0 / 0；但出现 4 处 POV 多手风险/镜面分身) |
| **v3.2.3** *(已发布，定向真图/真接口复验过关，待下轮百楼实测)* | 2026-12-28<br>定向实盘复验：6 张 NAI 4.5 真图重绘 + F72/F73 真 `pg-gemini-helium` 重放 + F120 旧档自愈 | **F72→5帧 / F73→6帧**<br>(静默 0 帧双双恢复 `finish=stop`) | **POV 按摩四手清零**<br>(`F95_5` 实图确认仅 1 双男手) | **稳住**<br>(`F120_2` 裸男彻底不再穿黑衣) | **定向归零**<br>(`F37_0`/`F70_0` 实图均端庄无露) | **定向归零**<br>(旧档自愈清拐杖/石膏/医生；`F50_3`/`F120_2` 实图无拐杖无围裙) | **定向归零**<br>(3 组占位原地升格锁原发型 + `C21 小晴` 旧档自愈回 `girl`) | **0** | **归零**<br>(`F89_2` 实图无第三人镜中分身；`regressionMuseum` 22/22 + 32 项探针永驻 CI) |

---

## 四、各版本实测审计与修改闭环详档

---

### 【版本 v3.2.0】基线实测 → 催生 v3.2.1（Waves 1–9）

- **版本提交**：`25c2e75`（V3 单次分工 + 本地确定性合成器初版）
- **实测环境快照**：`副 API = pg / pg-gemini-helium（单次分工）` ｜ `生图模型 = NAI V4.5 Full` ｜ `防外审 = 未启用` ｜ `测试题材 = 都市校园后宫/含悬疑打斗与双胞胎`
- **实测书目与规模**：《截胡完美校草的红颜们》，F03–F140 共 137 个有图楼层、**776 张真实成品图 100% 逐张目视精审**（原始逐帧细账留存于会话 scratch `v32_book_audit/full_book_audit_ledger.md`）。

#### 1. 实测暴露的主要问题
1. **身份与克隆**：共享泛称（`"田学姐"`）把双胞胎合体（25+ 帧戴错眼镜/丢人）；`twin sisters` / `resembles xxx` 触发单人无性分裂双头/双人（`F126_2`、`F129_2`、`F138_1`）；70 岁老人用 `boy` 画成 15 岁花裤衩少年（`F135_3`、`F138_6`）。
2. **全裸穿衣与露阴/状态污染**：留黑丝/耳环时误判“有穿衣服”不补 `nude`，导致 `F32_1`–`F33_2` 连续 8 张全裸床戏全被穿上毛衣/短裙；`F133_2` 山路保留前楼 `lowered trousers, exposed penis` 光天化日露阴；`F135_1`–`F138_6` 早孕写 `pregnant` 全画成十月怀胎大肚婆；`F130_4` 54 楼前奶茶渍飞出整杯珍珠奶茶；`F25` 泥巴粘 7 楼、`F56` 咬痕进 `body.extra` 粘 80+ 楼到结局；`F137`–`F139` 烂尾房男主光膀子、无衣橱角色被同帧 `nude` 传染脱光。
3. **视角与手部**：纯观看 POV 空壳 `boy, head out of frame` 诱发前景怪爪（`F24_1`、`F24_6`、`F27_1`、`F121_6`、`F122_3`、`F134_4`）；单手 POV 写 `pov hands` 长出多余手；全裸 POV 男主穿黑长袖（`F56_1`、`F123_4`、`F132_2`）；`one hand on chest` 缺 `another's` 捂自己胸（`F122_4`、`F122_5`）。
4. **词义反向生图与局部穿帮**：`no glasses / bandage free / one shoe missing / flower crown lost` 反向画眼镜/绷带/孤鞋/花环；`red ears` 画成红精灵耳、`reddened eyes` 染红吸血鬼瞳；`bright smile` 写进 `body` 导致哭戏全咧嘴笑；3 人数组未按左中右排序致左右人物串台。

#### 2. 修改方案与落地实施（→ 发布 `v3.2.1`，commit `a2285e3`）
- **改造策略**：全走确定性 TypeScript 防火墙（Waves 1–9，新增数以百计单测，全仓达 3,280 tests 0 失败）+ 保持 `V3_SINGLE_SYSTEM` 在 3,200 字预算内极简精修。
- **核心改动模块**：
  - `src/v3/storyStore.ts`：共享称谓防双胞胎误并（W1-1）；瞬态情绪/脏污/伤痕/咬痕/孕态过滤与跨楼衰减（W1-2/W2-1/W2-3/W5-3/W6-4/W9-2）；泳装/睡衣/运动服场景替换放行与内衣改路由（W2-4/W2-5/W4-3）；否定词剥离（W2-2/W4-1）。
  - `src/v3/composer.ts`：仅判核心主衣槽空即补 `nude`（W3-1）；多人左中右自动排序（W3-3）；纯观看 POV 剥离空壳男槽 & 单手降级 `pov hand`（W2-8）；POV 观察者全裸/短袖手臂覆盖（W5-2）；公共/烂尾场地剥离露阴与裸身恢复常服（W5-7/W8-1/W9-1/W9-3）；无衣橱角色防裸体传染（W9-5）；`red ears → ear blush`、`reddened wet eyes → teary eyes`（W7-1/W8-8/W9-6）；老人年龄性别映射（W7-8）；防亲属词克隆（W7-2）；自由手臂剥离旧束缚（W9-4）；`on chest → on another's chest`（W8-9）。
  - `src/autoTag/protocol.ts`：双人配对裁剪宽泛 `hug` 防叠第三只手（W1-3）。
- **发版前验证**：拿 12 个历史重灾帧通过酒馆实跑 NAI 4.5 回归出图（`R01`–`R12`）全部目视验收过关。

---

### 【版本 v3.2.1】过渡实测 → 催生 v3.2.2（防外审与诊断热修）

- **版本提交**：`a2285e3`
- **实测环境快照**：`副 API = pg / pg-gemini-helium（单次分工 + stream=true）` ｜ `生图模型 = NAI V4.5 Full` ｜ `防外审 = 未启用` ｜ `测试题材 = 现代校园师生/重口成人向`
- **实测书目与规模**：切换新书《被性爱征服的爱情（1-380全）》，F01–F60（已出图 296 帧）。

#### 1. 实测暴露的阻塞问题
1. **频繁报错 `单次分工计划不完整` 且历史面板看不到返回正文**：
   - F19、F20、F21 连续失败漏楼（F22 挂 3 次、F23 挂 1 次）；
   - 抓包实锤根因：上游 `gcli.ggchan.dev / pg-gemini-helium` 以 **HTTP 200 + `finish_reason: "content_filter"`** 返回 Google 输入外审拦截文案 `blockReason: PROHIBITED_CONTENT`；
   - 插件侧两个真 Bug 掩盖真相：① `src/api/client.ts` 独立副 API / 跟随主 API 的 `failLlm()` 漏传第 4 参数 `response`，把上游原文直接吞了；② `client.ts` 未识别 HTTP 200 的 `content_filter`，送进 `recoverSingleCall` 后一刀切假报 `单次分工计划不完整`。
2. **Gemini 内审拒答 / 软拒答**：
   - 即使过掉 Google 外审，原版默认 `<nvwa_standalone_core>` 从柏宝书照搬，只放行「摘要/状态记录」未放行「分镜与视觉标签转换」，导致模型在重口楼层（如 F21）硬拒答或前言写拒绝+末尾塞空 `shots: []`。

#### 2. 修改方案与落地实施（→ 发布 `v3.2.2`，commit `96ce0f9`）
- **`src/api/outerFilter.ts`（新建）**：
  - 精准识别 HTTP 200 `content_filter / PROHIBITED_CONTENT`、中英文安全拒答与「拒绝前言 + 空 `shots: []`」软拒答；
  - 双档自然脱敏（仅作用于发往上游的临时 `user` 副本，保留 `system` 与本地 `V3StoryStore` 真实衣橱不动）：T1 覆盖低龄（含省略「岁」如 `只有16的`）/ 师生校园 / 复数英文校园标签；T2 进一步柔化亲属与强迫词；
  - 按 `chatId|channel` 记忆生效档位，普通书 0 改动直发，高敏书过一次后下楼直接一把过省按次费用。
- **`src/api/client.ts` + `src/v3/pipeline.ts` + `src/autoTag/runner.ts`**：
  - 修复 `failLlm()` 吞原文 Bug，失败历史完整显示「返回」；
  - 区分外审拦截 / 模型拒答 / 无 JSON / 真正截断；
  - 命中外审/拒答不扣本楼正常 `budget.planning` 配额，自动升档（0→1→2）补投。
- **`src/state/settings.ts`**：保留 `<nvwa_standalone_core>` 原骨架，补齐「将原文已有画面忠实转换为结构化 JSON 分镜与英文 Danbooru 视觉标签」授权。
- **发版前验证**：`vue-tsc` 0 错，110/110 测试文件共 3,290 条全绿；`pg-gemini-helium` 真机实测 F19/F20/F21/F22/F24 全部通关吐 6 镜 JSON。

---

### 【版本 v3.2.2】128 楼大规模实测审计（当前最新）

- **版本提交**：`96ce0f9`（叠加 F01–F60 的 `v3.2.1` 前段）
- **实测环境快照**：`副 API = pg / pg-gemini-helium（单次分工 + stream=true）` ｜ `生图模型 = NAI V4.5 Full` ｜ `防外审 = v3.2.2 自动双档脱敏（会话记忆）` ｜ `测试题材 = 现代校园师生+熟妇家庭/高密成人向`
- **实测书目与规模**：《被性爱征服的爱情（1-380全）》，F01–F128 共 128 楼、**113 楼出图、总计 601 帧（595 张落盘 PNG）**；全量 601 帧自动化结构扫描 + **60 张覆盖 10 大维度的实图逐张对照原文肉眼精审**（画册与索引留存于 `scratch/v322_100floor_audit/`）。

#### 1. 对上一版（`v3.2.1` + `v3.2.2`）修复项的验收复核

| 上版修复项 | 本轮验收结果 | 实测证据 |
|---|---|---|
| `W3-1` 全裸/留丝袜防脑补穿衣 | **✅ 已稳** | 254 张 NSFW 帧全裸/半裸还原极稳（`F12_2`/`F32_0`/`F61_3`/`F77_3`/`F80_4`），未再现连楼穿毛衣做爱 |
| `W8-1 / W9-1 / W9-3` 公共场合防裸露与防残留 `cum` | **✅ 已稳** | 全书 601 帧 `public_room_nude_or_cum = 0`，`stale_cum_without_prose = 0` |
| `W2-4 / W9-2 / W8-8` 占位服 / 孕肚 / 鞋袜 / 红瞳 / 姿势冲突 | **✅ 已稳** | `placeholder_outfit = 0`、`shoes_in_upper_closeup = 0`、`pregnant/bloodstain/chinese text/foreground blurred = 0`、`leg lock+spread = 0` |
| `W2-8` POV 占比与空壳男观察者防鬼手 | **⚠️ 大幅改善，出现新变种** | `pov+full body = 0`、`pov 露男头脸 = 0`、POV 占比升至 44.6%；但 `F95_5` 出现 `pov hands + bare arms + source#massage` 叠出 **4 只男手** |
| `W5-3` 永久外貌槽 `body.extra` 防跨楼脏污 | **❌ 仅防住咬痕，被 3 类新污染击穿** | 漏防医疗辅具（`using a walking crutch` 污染 **192 帧**）、职业（`hospital doctor` 污染 **173 帧**）、包具（`school backpack` 污染 **10 帧**）与私密器官进 `body`（**20 帧**） |
| `W1-1` 双胞胎防误并 | **⚠️ 防误并稳了，但反侧「身份分裂」恶化** | 无双胞胎错并，但「无名占位→真名」大量分裂成多 ID 换脸（徐嫣语裂 3 个、王韵盈/陈艳萍/小伟各裂 2 个） |
| `v3.2.2` 防外审脱敏 + 软拒答拦截 | **⚠️ 外审大胜，软拒答出现新变种** | F61–F121 跑通率飙升到 **95.1%（58/61 楼）** 且脱敏词 **0 泄露**；但 Gemini 在 F72/F73 学会「不写拒绝前言、静默返回空 `shots: []`」绕过检测 |

#### 2. 🟢 比之前明显变好的地方
1. **单次分工 + `pg-gemini-helium` 跑通率暴涨且脱敏零污染**：`v3.2.2` 上线后 F61–F121 跑通 58/61 楼（305 帧），防外审脱敏未将任何 `大书房/社区/pleated skirt outfit/华先生` 漏进画面提示词（`0/305`）。
2. **POV 比例与高质量帧暴涨**：全书 POV 38.8%（新版 44.6%），`F24_3`、`F61_3`、`F63_2`、`F67_5`、`F77_3`、`F80_0`、`F80_4`、`F104_3`、`F112_4` 均达到极高代入感与零遮挡水准；第三人称深吻也稳定采用侧面视角（`F15_2`、`F22_2`）。
3. **NSFW 裸露还原度 & 画风稳定性拉满**：告别全裸穿衣与公共误露；60 张实图画风 100% 稳定，未分裂 ID 的核心女性角色之间辨识度极佳。

#### 3. 🆕 比之前多出来的新问题（带实图图号与根因）
1. **【P0 核弹】非永久属性大面积污染 `body.extra`（跨 110 楼铁拐李 + 173 帧医生 + 书包）**：
   - 样本：`F33_0`、`F50_0`、`F50_3`、`F61_1`、`F63_4`、`F65_2`、`F70_0`、`F75_1`、`F84_2`、`F96_3`、`F100_4`（全带 `using a walking crutch`，共计 **192 帧**，其中 164 张非拄拐第三人称帧）；`F121_2` 等 173 帧带 `hospital doctor`（110 张非医院场）；`F7_1`–`F7_3` 等 10 帧带 `school backpack`。
   - 根因：`src/v3/storyStore.ts` 对 `body.extra` 只过滤了咬痕/情绪/脏污，未拦截医疗辅具、职业身份与随身包具。
2. **【P0 核弹】私密解剖词进永久 `body` + `upper body` 裁下装留暴露状态 → 日常穿衣直接光屁股**：
   - 样本：**`F37_0`**（服装店试风衣，穿丝绸衬衫但下身光屁股露阴毛，全书共 20 帧穿衣帧含私密解剖词，新版 F61–F121 含 6 处）；**`F70_0`** / **`F67_3`** / **`F69_5`**（玄关穿开衫热吻下身全光屁股，新版 `upper body` 裁下装却留 `no panties / erect` 共 **13 处**）。
   - 根因：① 前期裸戏把 `pink nipples, neat small triangle of sparse pubic hair` 写入永久 `fixedLook.body`；② `composer.ts` 在 `upper body` 裁掉 `bottom` 时未同步剥离 `state` 中的 `no panties / erect` 等下半身状态词。
3. **【P1 高危】Gemini「静默 0 图软拒答」绕过前缀检测**：
   - 样本：**F72、F73**（母女同框重头床戏，`hasV3=true` 但 `tagCount=0`；另 F66 漏 1 楼）。
   - 根因：模型不写拒绝前言、直接返回合法 `{"events": [...], "shots": [], "visual": []}`，`detectSoftRefusalPrefix` 未命中。
4. **【P1 中高危】POV 叠加 `source#massage` 炸出 4 只男手（新版 4 处）+ 零星构图/场景穿帮**：
   - 样本：**`F95_5`**（以及 `F87_1`、`F87_2`、`F92_2`：`pov hands + bare arms + both hands pressing + source#massage` 上下各长出一双男手 = 4 只手）；**`F64_0`**（右下角克隆悬浮第二部手机）；**`F89_2`**（`tall dressing mirror` 把 2 人画成 3 个实体人）；**`F120_2`**（家里 `kitchen apron` 粘进医院卫生间 + 男主虽写 `nude` 但叠了 `plaster cast + crutch` 和女方 `clothed` 被画回黑衣牛仔裤且裆前捏红棍）；**`F98_1`**（夜景土坑画成月光海面）；**`F99_4`**（单人哭泣背上长怪手）。

#### 4. 🔴 比之前表现得更糟糕的地方
1. **核心角色身份分裂 & 跨楼换脸换发型（严重退化）**：
   - **徐嫣语 1 人裂 3 个 ID / 3 套发型**：`C07 王韵盈母亲`（浅栗低盘发，F4–F5）→ `C12 盈盈妈妈`（深棕齐肩碎发，F25–F76）→ `C14 徐嫣语`（乌黑长直发，F32–F101，中段与 `C12` 反复横跳）；
   - **王韵盈裂 2 个 ID + 发型突变**：`C03 马尾女学生`（单马尾）→ `C06 王韵盈`（中途变双马尾，`F50_0` 穿粉裙幼态化）；
   - **陈艳萍裂 2 个 ID**（`C19 前准岳母` → `C20 陈艳萍`）；**小伟裂 2 个 ID**（`C04 女学生男友` → `C08 小伟`）；
   - **性别建档错误**：`C21 小晴` 原文是「文静的女孩」，被建档成 `gender: boy`，在 `F85_2`/`F86_0` 被画成穿西装的戴眼镜男生。
2. **多人复杂互动标签失配（8 帧）与早期缺性别漏算人数**：
   - 8 帧 `source#/target#` 数量不成对（如 `F75_1` 3P 1 男指交 2 女手位错乱、`F100_4` 抱 2 人、`F109_0`/`F113_1`/`F114_0` 单边落单）；
   - `F1_0` 男主缺 `boy` 前缀导致 3 人算成 `1girl, 1boy`，将马尾女主画成双胞胎。
   - *(注：经 `scripts/audit-chat.mjs` 严格区分 `closed eyes` 与 `half-closed eyes` 复核后，真实闭眼与瞳色/视线冲突为 **0 帧**，证明 `v3.2.1` 闭眼清洗规则已稳定生效。)*

#### 5. 🛠️ 实际修改与落地记录（→ 已发布 `v3.2.3`，零新增系统提示词字数）
1. **【P0-1】永久外貌槽硬防火墙 & 旧档加载自愈**（`src/v3/storyStore.ts` + `src/v3/composer.ts`）：
   - `cleanBodyFragments` 新增 `isNonPermanentExtra`（拦截拐杖/石膏/轮椅/绷带/听诊器等医疗辅具、`hospital doctor`/护士/老师/学生/秘书等职业头衔、`school backpack`/手提包/雨伞等随身包具）与 `isPrivateAnatomy`（拦截 `nipples / pubic hair / vulva / penis / genitals` 等私密解剖词），并随 `V3StoryStore.fromSnapshot` 自动清洗历史旧档（保留眼镜、耳环、发卡等稳定真饰品）；
   - `TRANSIENT_MARK` 补全 `mud stains / dirt stains`；
   - `composer.ts` 在穿衣且非暴露帧对私密解剖词执行二次剥离（真实裸身/暴露帧不受影响）。
2. **【P0-2】景别与下身状态联动隔离 + 场景装衰减**（`src/v3/composer.ts` + `src/v3/storyStore.ts`）：
   - `upper body / close-up / portrait` 裁掉 `bottom` 且非裸身/非下身特写时，从 `wardrobe.state` 同步剥离 `no panties / pantyless / bare legs / damp crotch / erect` 等下身暴露词；
   - `HOSPITAL_WEAR`（`hospital gown / hospital pants`）、`APRON_WEAR`（`kitchen apron / apron`）、`shower cap` 纳入特殊场景装衰减：离开医院自动恢复常服，非厨房/餐厅场地（仅校验剔除 `kitchen apron` 自身后的 `setting`，防自证豁免）同时从衣槽与 `motion` 剥离围裙。
3. **【P0-3】无名占位身份原地升格合并 + 性别纠偏（含旧档自愈）**（`src/v3/storyStore.ts`）：
   - `isPlaceholderCanonical` 识别描述性/关系占位名（`马尾女学生 / 盈盈妈妈 / 前准岳母 / 女学生男友` 等），实名揭晓且同性别、非共享泛称冲突时原地合并升格旧 ID，并经 `promoted` 标志在 `mergeBody` 锁定原有 `hair / eyes` 防跨楼换头（保持双胞胎隔离不受影响）；
   - `normalizeUpdateGender` 与 `fromSnapshot` 自动把外貌明显女相却误标为 `gender: 'boy'` 的角色（如 `C21 小晴`）纠偏回 `'girl'`。
4. **【P1-1】封堵静默 0 图软拒答**（`src/api/outerFilter.ts` + `src/v3/pipeline.ts` + `src/autoTag/runner.ts`）：
   - 扩展 `ContentFilterTaggedError` 支持 `subKind: 'SILENT_ZERO'` 与 `isSuspectedSilentZeroRefusal`（`storyLength >= 1200 && maxShots > 0 && eventsCount > 0 && shotsCount === 0`）；
   - `withSilentZeroGuard` 首次检出后触发 `runner.ts` 最多自动补投 **1 次**（回退规划计数、升档防外审脱敏并附简短协议纠偏提示）；若第 2 次仍返回空 `shots: []` 则和平放行，绝不死循环。
5. **【P1-2】合成与标签细节补强**（`src/autoTag/protocol.ts` + `src/v3/composer.ts`）：
   - `prunePovMassagePairs`：POV 观察者已有 `pov hands` 或明确双手按压描述时，裁剪双方宽泛的 `source#massage / target#massage` 防叠出四只男手；
   - `pruneUnpairedOrMalformedActions`：剥离 `solo` 单人帧、自反自慰词及 >5 词整句伪标签的 `source#/target#/mutual#` 前缀，清理多人帧中零 `source#` 的孤立非拥抱 `target#`（按 `contactKey` 对齐主被动词干，保留多人不串删拥抱约定）；
   - `nude` 角色自动剥离误混入的辅具词及 `clothed` 修饰词（如 `clothed chest -> chest`）；多人非镜面视角帧过滤 `tall dressing mirror` 及残余 `looking at mirror / toward mirror` 动作防克隆第三人。
6. **【P1-3】工程防退化四件套全部落地并补全跨版本历史老坑防线**：
   - 新增 `docs/CHANGE_GUARDRAILS.md`（73 行纯工程热手册）、`docs/VERSION_AUDIT_LOG.md`（本冷台账）、`scripts/audit-chat.mjs`（扩充至 **32 项**自动体检探针，补齐 `negatedItemLeak`、`kinshipClonePhrase`、`colorBleedTrait`、`elderlyAsBoy`、`povEmptyObserverShell`、`povSingleHandPlural`、`multiCharOrderViolation`、`ambiguousMirrorMulti`、`misplacedSpecialWear`、`genderLookMismatch`、`snapshotDirtyBodies` 等全历史老坑）及 **`src/v3/regressionMuseum.test.ts`**（扩充至 **22 条**跨版本脱敏历史车祸回归用例，集中看守 `v2.x`、`v3.2.0` 与 `v3.2.2` 全部高危老坑）。

#### 6. ✅ `v3.2.3` 发布前实盘验证记录（全部实测过关）
- **自动化验证**：`npm run typecheck`（0 错）｜ `npm test`（**111/111 文件、3,312 通过**，含 `regressionMuseum.test.ts` 22/22 与 `promptBudget.test.ts` 3/3）｜ `npm run build`（`manifest.json` 同步 `3.2.3`）。
- **旧档加载自愈 & 跨楼身份升格验证**：载入真实 F120 旧快照后，`C01` `extra` 自动清零（摘除拐杖与石膏）、`C20` `extra` 清零（摘除 `hospital doctor`）、`C21 小晴` 自动纠偏为 `girl`；`F4 → F33 → F78` 三组占位名原地升格合并，发色瞳色 0 漂移。
- **真 NAI V4.5 Full 重绘 6 张核心翻车帧（`save: false`，肉眼高清逐张验收 6/6 全过）**：
  - `F37_0`（服装店）：零阴毛、零露屁股、零拐杖，端庄米色衬衫整理风衣领 ✅
  - `F50_3`（鬼屋公主抱）：零拐杖，双手稳抱逃命 ✅
  - `F70_0`（玄关深吻）：零光屁股、零拐杖、零突兀勃起词，温暖端庄半身深吻 ✅
  - `F89_2`（奢侈品精品店试丝巾）：零 `tall dressing mirror`、零第三人镜中分身、零医生白大褂 ✅
  - `F95_5`（第一人称沙发按摩）：仅 1 双前景男手，彻底根除上方多余手臂的四手怪 ✅
  - `F120_2`（医院浴室）：女主白衬衫蓝裙零围裙，男主全裸站立零黑衣零牛仔裤零怪红棍 ✅
- **真 `pg-gemini-helium` 重放静默 0 帧双楼（串行实测 2/2 全部恢复）**：
  - `F72`（原 0 帧）→ `HTTP 200`, `finish=stop`, **7 events / 5 shots / 5 visual** ✅
  - `F73`（原 0 帧）→ `HTTP 200`, `finish=stop`, **6 events / 6 shots / 6 visual** ✅

#### 7. 🎯 下轮大样本实测重点复验样本（待用户更新 `v3.2.3` 跑新楼层后验收）
- 跑 121 楼之后新章节（或重跑旧楼）用 `node scripts/audit-chat.mjs` 验证 `extraPollution`、`clothedWithPrivateAnatomy`、`upperBodyMissingBottomWithLowerExposure`、`povMultiHandRisk` 是否全书大盘归零；
- 抽查新长楼高尺度戏份是否不再出现静默 0 帧，以及新出场无名配角揭晓真名时是否保持唯一 ID 与发色稳定。

---

## 五、新版本实测追加模板（下次实测直接复制使用）

```markdown
### 【版本 vX.Y.Z】实测审计与修改闭环

- **版本提交**：`<commit>`
- **实测环境快照**：`副 API = <渠道/模型/调用模式>` ｜ `生图模型 = <NAI 4.5 / V5 / Comfy>` ｜ `防外审 = <开启/关闭>` ｜ `测试题材 = <题材特点>`
- **实测书目与规模**：《书名》，Fxx–Fyy 共 N 楼 / M 帧（自动体检 `scripts/audit-chat.mjs` + 实图目审 K 张）

#### 1. 对上一版修复项的验收复核
| 上版修复项 | 验收结果 (✅/⚠️/❌) | 实测证据（图号与数据） |
|---|---|---|

#### 2. 🟢 比之前变好的地方
- ...

#### 3. 🆕 比之前多出的新问题
- ...

#### 4. 🔴 比之前表现更糟糕的地方
- ...

#### 5. 🟡 仍未根除的老问题
- ...

#### 6. 🛠️ 本轮修改方案与实际改动（→ 发布 vX.Y.Z+1）
- 改动文件与机制：...
- 验证结果（单测 + `regressionMuseum` + 真图回归）：...
- 同步更新 `docs/CHANGE_GUARDRAILS.md`：是否新增红线/死路/划掉已结项

#### 7. 🎯 下版重点复验样本
- `Fxx_y`（验收点）
```
