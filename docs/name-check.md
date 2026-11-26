# Veyleaf 名称初步核查

> 核查日期：2026-09-07，Asia/Shanghai。
> 最终拼写：用户已明确选择 **Veyleaf**，不是 Vayleaf。
> 结论性质：有限范围的名称初筛，不是完整商标检索、法律意见或可注册保证。

## 1. 结论

可以继续使用 **Veyleaf** 作为开发中的产品名称。此次查询没有发现明确的同名阅读器、笔记软件或信息聚合服务，但名称并非从未被使用：公开网络上已有同名游戏用户标识。

`veyleaf.com`、`veyleaf.app`、`veyleaf.dev` 的注册局 RDAP 查询均返回 HTTP 404。准确表述是“本次查询未找到注册记录”，不是“已经可以买到”或“已为我们保留”。注册商仍可能存在保留、溢价、政策限制和实时状态变化。

本次没有购买域名、创建账号、申请商标、创建 GitHub 仓库或发布任何内容。

## 2. 已执行的公开使用查询

搜索范围包括 `"Veyleaf"`、名称与 software / app / reader / AI / trademark 的组合，以及 App Store、Google Play、GitHub 的站点限定查询。

| 检查面 | 本次观察 | 不能据此推出的结论 |
| --- | --- | --- |
| 通用网页搜索 | 主要命中游戏用户标识；未见明确同名阅读或信息服务产品 | 不能保证所有语言、国家和未被索引的网站都没有使用 |
| App Store 中国区公开搜索接口 | HTTP 200，`resultCount=0` | 不能保证其他区域、其他实体类型、预留名称和未上架应用没有使用 |
| App Store 美国区公开搜索接口 | HTTP 200，返回 10 个其他名称的应用；返回列表没有 Veyleaf 精确名称 | 搜索有模糊匹配，不应把这 10 个结果描述为 10 个同名产品 |
| Google Play 站点限定网页搜索 | 未见明确精确同名应用结果 | 没有完成 Google Play 各区域应用目录查询 |
| GitHub 公开仓库名称 API | HTTP 200，`total_count=0` | 只涉及此次公开仓库查询，不涵盖私有仓库、组织名、用户名和软件包名 |

可复核入口：

- [同名公开用户标识示例：Bungie](https://www.bungie.net/7/it/User/Profile/254/4389656)。这仅用于证明字符串已有使用，不识别或关联其使用者身份。
- [Apple 搜索接口：中国区](https://itunes.apple.com/search?term=veyleaf&entity=software&country=cn&limit=25)。
- [Apple 搜索接口：美国区](https://itunes.apple.com/search?term=veyleaf&entity=software&country=us&limit=25)。
- [GitHub 公开仓库名称查询](https://api.github.com/search/repositories?q=veyleaf+in%3Aname&per_page=10)。

上述接口是实时入口，之后返回的结果可能与本次记录不同。本次只保存核查摘要，没有保存完整响应快照。

## 3. 域名注册局查询

先读取 [IANA RDAP DNS bootstrap](https://data.iana.org/rdap/dns.json)，再按后缀选择注册局公开 HTTPS 查询端点。没有使用 DNS 无解析或网站打不开来推断域名未注册。

| 域名 | 本次时间（北京时间） | 注册局查询结果 | 补充说明 |
| --- | --- | --- | --- |
| `veyleaf.com` | 2026-09-07 17:28 | HTTP 404，响应体为空 | 直接查询 Verisign，并通过 RDAP 引导入口复核到同一 Verisign 端点；这不是两个独立注册局的证据 |
| `veyleaf.app` | 2026-09-07 17:27 | HTTP 404，`errorCode=404`，`Not Found` | 返回描述为 `veyleaf.app not found` |
| `veyleaf.dev` | 2026-09-07 17:27 | HTTP 404，`errorCode=404`，`Not Found` | 返回描述为 `veyleaf.dev not found` |

原始查询入口：

- [Verisign：veyleaf.com](https://rdap.verisign.com/com/v1/domain/veyleaf.com)。
- [Google Registry：veyleaf.app](https://pubapi.registry.google/rdap/domain/veyleaf.app)。
- [Google Registry：veyleaf.dev](https://pubapi.registry.google/rdap/domain/veyleaf.dev)。
- [ICANN 对 RDAP 的介绍](https://www.icann.org/rdap)。

`.com` 首次程序调用因空响应体导致 JSON 解析错误；随后改为先读取 HTTP 状态与原始响应体，确认是 404。该解析错误不作为域名状态证据。

如果进入域名选择，我建议优先核实 `.com` 的注册商报价与续费条件，`.app` 作为应用品牌入口候选；`.dev` 没有当前必须购买的理由。这里没有调查或承诺价格，也没有授权采购。

## 4. 商标核查的实际边界

已查看 [WIPO Global Brand Database 官方说明](https://www.wipo.int/en/web/global-brand-database) 和 [USPTO 商标检索入口](https://www.uspto.gov/trademarks/search)，并尝试访问 [中国商标查询入口](https://sbj.cnipa.gov.cn/sbj/sbcx/)。

WIPO 实际查询应用在本次浏览环境中无法打开；CNIPA 没有取得可复核的名称查询结果；USPTO 未完成数据库内的正式查询。因此，**本次没有得到任何“官方数据库零命中”的结论**。普通搜索引擎没有找到商标结果，不能替代这一步。

公开发布、投入较大品牌成本或申请注册前，仍需：

1. 根据实际提供的软件、订阅信息服务和其他业务确定检索范围，而不是只搜一个字符串。
2. 在目标市场官方数据库核查 `Veyleaf`，以及 `Vayleaf`、近似拼写和近似读音；必要时请专业人员评估。
3. 复核域名注册商库存、价格、续费和相关条件。
4. 复核计划使用的应用商店、社交账号与软件包名称。

WIPO 官方说明也建议结合国家或地区注册簿查询，全球数据库并不替代所有地域性检索。[WIPO 数据库覆盖与补充检索说明](https://www.wipo.int/en/web/global-brand-database)

## 5. 品牌书写约定

- 产品展示名：**Veyleaf**。
- 代码、目录和项目标识：`veyleaf`。
- 建议品牌读法：**VAY-leef**；这是约定读法，不是现成英文单词的标准读音。
- `Vey-` 用于独特读感，不编造词源；`leaf` 的书页和树叶意象与阅读、轻盈、积累相呼应。
- 本次用户明确纠正了 Vayleaf / Veyleaf 的拼写差异，因此不能宣称名称完全没有听写成本。
- 中文名称、标志、域名、宣传语和视觉识别系统尚未定稿。
