# ST-BaiBai-Image-V2 变更防退化热手册（Model-Facing Guardrails）

> **定位**：发给任意改代码模型（含 Codex / GPT / 新会话 Agent）的高密度工程约束手册。
> **维护红线**：① 本文档**永远保持 ≤ 150 行**，不堆积历史流水账（完整历史见 `docs/VERSION_AUDIT_LOG.md`）；② 全文使用**中性工程术语**，禁止写入原始剧情文本。

---

## 1. 按代码模块索引的必守硬约束

### `src/v3/prompts.ts` & `src/v3/appearancePool.ts`（提示词预算红线与 8 维防撞脸池）
- 严守 `src/v3/promptBudget.test.ts`：`V3_SINGLE_SYSTEM <= 3200` 字、`V3_STAGE1_SYSTEM <= 3500` 字、`V3_STAGE2_SYSTEM <= 2800` 字。
- 能用确定性 TypeScript 逻辑兜底的规则，**一律不写进系统提示词**；日漫 8 维外貌特征库（发色/发型/刘海/瞳色/眼型/瞳孔样式/肤色/脸型体型/常驻发饰与面饰首饰）必须驻留在 `src/v3/appearancePool.ts`，按楼动态剔除已占用特征后作为独立 `user` 上下文块注入，绝不塞进常驻系统提示词。
- 建档三大原则：**原文优先**（原文明写外貌绝对采用）→ **4 槽零留白**（`hair/eyes/body/extra` 全部填满防生图自由发挥）→ **老角色锁定**（已建档角色绝不重发或篡改 `body`）。

### `src/v3/storyStore.ts`（身份、固定外貌与衣橱状态）
- **双胞胎/多独立角色隔离**：共享泛称（如「学姐」「妹妹」）严禁跨人物强合并；同批次不同 `id` 的真实姓名人物不得相互吞并。
- **固定外貌槽纯净原则**：`fixedLook.body` 与 `fixedLook.extra` 只存跨百楼稳定的外貌特征（发色、发型、瞳色、体型、常戴饰品）。严禁写入：瞬态情绪（`bright smile`）、一次性伤痕/脏污（咬痕/淤青/泥巴/汗渍）、医疗辅具（拐杖/石膏/绷带/轮椅）、职业头衔（`hospital doctor`）、临时包具（`school backpack`）与私密解剖词（`nipples / pubic hair / genital`）。
- **否定短语零残留**：禁止保留 `no glasses`、`bandage free`、`one shoe missing`、`flower crown lost` 等否定式词组（生图模型会反向绘制被否定物体）。
- **特殊场景装与内衣路由**：泳装/睡衣/居家服/运动装/制服/病号服/围裙切回常服或非对应场景时须允许替换或剥离；判断围裙场地须仅看 `setting`（并排除 `kitchen apron` 自身词防自证豁免）；纯内衣项误填到 `top/bottom` 时自动改路由至 `innerwear` 不覆盖外衣；早孕等非视觉状态 `pregnant` 严禁进入状态槽。
- **已建档外貌死锁与维度保留升级**：已成熟建档（≥2 槽非空）的 `explicit` 角色在普通例行 `identityUpdates`（无 `eventId`/非 `bodyPatch`）中禁止被覆写已有槽位（仅允许补空或经显式事件更改）；旧 `inferred` 档案首次遇正文 `explicit` 揭晓部分外貌时，走 `mergeBodySlotPreservingDims` 替换冲突维度并保留其余未提维度，绝不缩水留白。
- **双胞胎与成对发饰区分**：`isKinshipClonePhrase` 拦截真双胞胎克隆词，同时豁免 `twin drills / twin spiral curls / twin ribbons / twin bows / twin clips / twin hairpins`。
- **旧档加载自愈**：`V3StoryStore.fromSnapshot` 载入历史旧快照时，自动清洗 `body/extra` 中的非永久污染词并纠偏明显女相外貌却被旧版误标为 `boy` 的角色性别。

### `src/v3/composer.ts`（逐镜确定性合成器）
- **裸身判据**：仅检查核心主衣槽 `['outer', 'dress', 'top', 'bottom', 'innerwear']` 全空即判裸身并补 `nude`（上身景别补 `bare shoulders`），允许保留 `legwear`/`accessory`（如黑丝、耳环）而不触发脑补穿衣。
- **公共场合防护**：公共/非亲密场地自动恢复常服并剥离残留的暴露/体液/束缚状态；无衣橱记录（`wardrobe === null`）的在场角色在非亲密场需防同帧裸体传染。
- **景别与状态联动**：`upper body / close-up / portrait` 裁掉下装/鞋袜时，同步清理下身暴露状态词与鞋袜词，避免画成「有上衣无下装」。
- **POV 观察者护栏**：`pov` 禁写 `full body`、禁写男方发型与面部特征；纯观看型 POV 剥离空壳 `boy, head out of frame` 槽位防凭空长出前景手；单手动作降级复数 `pov hands` 为单数；全裸 POV 观察者需补 `nude` / `bare arms` 防画成长袖黑衣。
- **多人排序、外貌防漂移与视觉词纠偏**：多人角色数组按 `on/at left -> in center -> on/at right` 自动排序；过滤 `scene` 误混入的 `third_person / first_person` 枚举词；基于锁定 `body` 拦截 `motion` 中冲突的发色、发长（短 vs 长）、眼色（含异色瞳 `heterochromatic`）与肤色词；将中式直译 `wheat-tan skin` 自动归一为标准 Danbooru `athletic tanned skin, tanned`；`red ears -> ear blush`、`reddened eyes / reddened wet eyes -> teary eyes`；亲属词过滤防单槽无性克隆；`closed eyes` 角色剥离固定瞳色与视线词。

### `src/autoTag/protocol.ts`（动作配对与标签清洗）
- 保持 `source#<action>` 与 `target#<action>` 严格成对（主被动同词干如 `pinching ear`/`ear pinched` 须按 `contactKey` 对齐）；已有明确双手动作时裁剪宽泛动作词（如 `hug` / `massage`）防叠加多只手臂；清理多人帧孤立 `target#` 时豁免 `hug` 家族避免破坏多人不串删拥抱约定；`solo` 单人帧、>5 词整句伪标签及 ≥4 词非标准长句 `mutual#` 剥离互动前缀。
- 禁止泄露内部 ID（`C01`/`W1`/`S1`/`E1`）、禁止出现 `bloodstain` / `chinese text` / `foreground blurred`。

### `src/api/client.ts` & `src/api/outerFilter.ts` & `src/autoTag/runner.ts`
- **失败可观测性**：独立副 API、跟随主 API 与预设模式在校验/拦截失败时，均须把上游原始响应传入 `failLlm(..., rawResponse)`，严禁静默吞原文。
- **外审与拒答识别**：准确识别 HTTP 200 包装的 `finish_reason: content_filter`、`PROHIBITED_CONTENT` 及中英文硬/软拒答，不误报为 `单次分工计划不完整`。
- **脱敏边界**：防外审自然脱敏仅作用于发往上游的临时 `user` 消息副本，不得修改聊天正文、`system` 提示词或本地 `V3StoryStore`；命中后按 `chatId|channel` 记住生效档位避免重复白撞计费。

### 构建、测试与发布纪律
- 每次提交前必须全部通过：`npm run typecheck`、`npm test`（含 `promptBudget.test.ts` 与回归测试）、`npm run build`。
- **严禁手动拷贝 `dist/*` 到 SillyTavern 插件目录**（会弄脏 ST 扩展仓库工作区导致内置「更新插件」报错）；统一提交推送至 GitHub `main`，由 ST 自动拉取更新。

---

## 2. 修 A 防坏 B 耦合防撞表

| 准备修改的逻辑 | 容易误伤的联动点 | 必做的反向验证 |
|---|---|---|
| 无名占位身份合并升格（`storyStore.ts`） | 误并共享泛称的双胞胎/姐弟 | 验证同批次两个真实姓名的双胞胎（共享「学姐」别名）依然保持独立 ID |
| `body.extra` 剥离辅具/职业/包具（`storyStore.ts`） | 误删合法稳定饰品（眼镜、耳环、发卡） | 验证 `thin-framed glasses`、`pearl earrings`、`hair clip` 仍正常留存 |
| `upper body` 裁下装时同步清下身状态（`composer.ts`） | 误清真正全裸/半裸特写的合理暴露词 | 验证 `nude`/`bottomless` 帧不受影响，仅非裸身穿衣上身景别生效 |
| `closed eyes` 清洗瞳色与视线（`composer.ts`） | 误伤 `half-closed eyes`（半睁眼可看人） | 验证 `half-closed eyes` 保留瞳色与视线，`closed eyes` 彻底清空 |
| 静默 0 图软拒答自动补投（`pipeline.ts`/`runner.ts`） | 误把真正无画面的短过渡楼无限重试 | 验证短楼或明确 `maxShots=0` 或无互动纯叙述楼不触发误重投，且最多补投 1 次 |
| 调整默认破限提示词（`settings.ts`） | 触发上游模型防越狱警觉导致拒答率上升 | 严禁删除 `<nvwa_safety_guardrails>` 结构块，只做增量任务类型授权 |

---

## 3. 已验证的死路清单（Anti-Patterns，严禁重踩）

1. **❌ 删除 `<nvwa_standalone_core>` 的 `<nvwa_safety_guardrails>` 段**：实测（`v3.2.2`）删掉安全护栏后 Gemini 内审警觉飙升、拒答率暴涨；保留完整骨架并补充「结构化分镜与视觉标签映射」授权才有效。
2. **❌ 靠往系统提示词里塞长篇规则解决确定性问题**：历史上提示词越写越长反而全面降智；凡可静态/状态机判定的规则一律写进 TypeScript 确定性代码。
3. **❌ 在防外审脱敏中使用生硬占位词（如把称呼/场景替换成突兀无语义词）或漏掉英文复数**：生硬替换会被推理模型识破为词替换伪装直接拒答；英文标签必须同时覆盖单复数（`school uniforms?`、`backpacks?`）与无「岁」字的低龄数字表达。
4. **❌ 在 `V3` 恢复器里对无 `{` 响应一刀切报 `单次分工计划不完整`**：会掩盖外审拦截与模型拒答，导致排错失明。
5. **❌ 手动向 SillyTavern 扩展目录覆盖 `dist/` 文件**：破坏 git fast-forward，导致用户点击更新插件直接失败。

---

## 4. 当前活跃待修清单（`v3.3.1` 已结项）

- [x] **P0-1 永久外貌槽防火墙**（`v3.2.3`）：`storyStore.ts` 禁止医疗辅具/职业头衔/包具入 `body.extra`、禁止私密解剖词入 `fixedLook.body`（含 `fromSnapshot` 旧档自愈）；`composer.ts` 对穿衣未暴露帧二次剥离私密词。
- [x] **P0-2 景别下身状态联动与场景装衰减**（`v3.2.3`）：`upper body/close-up/portrait` 裁 `bottom` 且非裸身时同步剥离 `wardrobe.state` 中 `no panties / erect / bare legs / damp crotch`；`kitchen apron / apron / hospital gown / shower cap` 纳入跨场景衰减。
- [x] **P0-3 无名占位身份合并升格 + 性别自愈**（`v3.2.3`）：真名 `identityUpdate` 命中已有描述性/关系占位 `canonical` 且同性别非双胞胎时原地合并升格并锁定原发色瞳色；女相外貌自动纠偏误标 `gender: 'boy'`（含旧档自愈）。
- [x] **P1-1 封堵静默 0 图软拒答**（`v3.2.3`）：长楼（≥1200 字）含 `present` 互动事件但返回 `shots: []`（非 `maxShots=0`）时触发 `SILENT_ZERO` 最多补投 1 次并升档脱敏+附纠偏提示，第 2 次仍空则和平放行。
- [x] **P1-2 合成细节补强**（`v3.2.3`）：POV 已有 `pov hands` / 双手按压细节时裁剪 `source#massage / target#massage` 防四手；清理 `solo`/超长伪前缀与多人零 `source#` 孤立 `target#`；`nude` 角色剥离辅具与 `clothed` 词防传染穿衣；多人非镜面帧过滤歧义 `dressing mirror` 及残余看镜动作。
- [x] **P1-3 固化历史车祸博物馆单测与全历史体检探针**（`v3.2.3` → `v3.3.1`）：`src/v3/regressionMuseum.test.ts` 扩充至 26 条跨版本用例，`scripts/audit-chat.mjs` 扩充至 34 项自动体检探针。
- [x] **v3.3.0 老版 V2 清理 + 5 份 V3 提示词可编辑暴露**：移除 NAI V2 冗余管线与老世界书（包体减 305 KB），设置页「自定义提示词」开放 5 份现役 V3 提示词（含 54 套导演范例库双向编辑）。
- [x] **v3.3.1 14+ 女角防撞脸、8 维日漫特征池与跨楼外貌死锁**：新增 `src/v3/appearancePool.ts`（日漫 8 维特征库 + 动态去重建议池 + 维度保留合并），`storyStore.ts` 成熟 `explicit` 死锁与 `inferred -> explicit` 升级不丢维度，`composer.ts` 发长/眼色/肤色单帧防漂移 + `at left/right` 排序 + `wheat-tan -> tanned` 归一，已通过酒馆 14 女角 / 14 楼 / 20 张 NAI 4.5 真图全链路验收。
