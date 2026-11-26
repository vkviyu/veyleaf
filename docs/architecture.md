# 第一轮本地原型：架构与执行流

更新：2026-09-11。描述已写入的实现，不替代[完整产品设计](design.md)。

## 1. 这轮有意采用的收敛

Go 在这一轮是 **Electron 管理的本地子进程**，同时承载订阅获取和本机 SQLite 数据服务。它不是已经部署到云端的内容后端，不接受公网连接。阅读状态与笔记从未上传。

这与设计草案中的“远端 Go 内容后端 + 桌面 SQLite 工作进程”有所收敛：当前只有单机自用，暂不维护两套缓存、同步游标和重复数据库绑定。Go 在独立进程操作 SQLite，也不会同步阻塞 Electron 主线程。后续需要远端聚合时再拆分内容获取的部署位置；本机个人数据不得随之直接搬到云端。

本地资料调用链：Renderer 的具体业务操作 → preload 窄接口 → main 参数/发送者验证 → 限定信任根的 HTTPS → 本地 Go API → SQLite。订阅获取只由 Go 发往内置目录中的 9 个公网来源；阅读版中用户允许的图片请求由 Go 发往已缓存文章引用的 HTTPS 图片地址，二者都不经过 Renderer 直连。

2026-09-10 增加应用内原文浏览：主界面通过窄接口请求 main 创建独立 `WebContentsView`，原网页由 Chromium 直接联网，不经过 Go。该视图无 preload、无本地资料接口，与主界面使用不同 Session。不要把它的资源加载和订阅/阅读版图片获取混为一条链。

## 2. 从哪里开始读

| 入口                                                | 责任                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `scripts/dev.mjs`                                   | 构建主进程/preload，启动仅绑定 loopback 的 Vite，运行 Electron，回收开发进程 |
| `scripts/build-electron.mjs`                        | 将 main/preload 打包为 CJS；sandbox preload 不在运行时加载任意依赖           |
| `apps/desktop/main/main.ts`                         | 单实例、窗口/退出生命周期、IPC 发送者校验、原文视图与外部浏览器入口          |
| `apps/desktop/main/original-page.ts`               | 单个原网页 WebContentsView 的创建/释放、导航、加载状态、超时和权限约束       |
| `apps/desktop/main/original-page-policy.ts`        | 原文 URL、会话 ID、操作、窗口区域校验；网络地址与协议限制                    |
| `apps/desktop/main/local-service.ts`                | 启动 Go、接收私有 bootstrap、固定 CA 的 HTTPS、超时/大小限制、回收子进程     |
| `apps/desktop/main/validation.ts`                   | 独立可测试的 ID、保存参数、搜索词与 URL 校验                                 |
| `apps/desktop/preload/preload.ts`                   | 只暴露具体业务接口与受控关闭握手                                             |
| `apps/desktop/renderer/src/App.tsx`                 | 当前列表、搜索、选中文章、待应用更新与跨文章导航                             |
| `apps/desktop/renderer/src/LayoutSwitch.tsx`        | 顶部阅读/三栏浏览选择控件，独立于文章导航与专注模式                           |
| `apps/desktop/renderer/src/use-reading-layout.ts`   | SQLite 布局偏好的恢复、保存、并发写入保护、失败回退与关闭等待                |
| `apps/desktop/renderer/src/reading-layout.css`      | 同一组件树的两种呈现、顶部来源面板与有界选文区，不重建阅读器                 |
| `apps/desktop/renderer/src/collection.ts`          | 未读来源轮换、显式阅读批次、独立列表页码计算和内容变更检查                   |
| `apps/desktop/renderer/src/CollectionNavigation.tsx` | 中间列表分页与右侧文章切换两个独立控件，不直接读写正文/数据库              |
| `apps/desktop/renderer/src/Reader.tsx`              | 阅读器组合、单篇笔记与提交队列                                               |
| `apps/desktop/renderer/src/OriginalPage.tsx`        | 可信原文工具栏、地址/错误提示、原生视图占位区域和尺寸同步                    |
| `apps/desktop/renderer/src/content.ts`              | HTML 净化、外链规范化、图片槽位与正文块标记                                  |
| `apps/desktop/renderer/src/ArticleBody.tsx`         | 净化正文、图片 portal、可见区按需请求及失败重试                              |
| `apps/desktop/renderer/src/reading-position.ts`     | 纯定位逻辑：块标识、文字偏移、捕获与恢复                                     |
| `apps/desktop/renderer/src/use-reading-position.ts` | 位置生命周期、布局变化补偿和旧位置迁移                                       |
| `services/local/cmd/veyleaf/main.go`                | SQLite 生命周期、临时根/叶证书、本机 TLS listener、进程退出                  |
| `services/local/internal/api`                       | 认证、业务路由、刷新去重/限频、每源独立成功失败                              |
| `services/local/internal/feed`                      | 固定来源获取、限量 XML 解析、规范化                                          |
| `services/local/internal/model/sources.go`          | 内置来源目录、稳定 ID、展示资料及个别源的日期解析规则                        |
| `services/local/cmd/checkfeeds`                     | 复用真实获取器核查来源，输出数量/内容范围/日期，不写个人库                   |
| `services/local/internal/publichttp`                | 共用的 HTTPS URL / DNS / 连接 / 重定向边界                                   |
| `services/local/internal/media`                     | 正文图片白名单、受限下载、解码、缩放与重新编码                               |
| `services/local/internal/store`                     | v2 个人库迁移、事务、阅读状态、搜索，以及独立的图片 LRU 库                   |
| `services/local/internal/api/preferences.go`        | 受认证保护的布局读取/写入，严格对象与枚举校验，不开放任意偏好键               |
| `services/local/internal/store/preferences.go`      | 复用 preferences 表保存 reading_layout，不触碰最近文章、笔记和收藏          |
| `contracts/domain.ts`                               | 桌面业务契约；Go 对应结构在 `internal/model`，当前手工对应                   |

## 3. 打开应用

1. 主进程以项目 `.local` 作为个人资料目录启动 `dist/veyleaf-service`。
2. Go 创建/打开 SQLite，启用 WAL、外键、单连接与 busy timeout，执行 `user_version` 迁移检查，然后通过 `syncSources` 在同一事务中补齐缺失的内置来源行。已有行的获取历史/ETag 不覆盖，个人资料不重置；新增来源不需要伪造 schema 升级。
3. Go 每次启动生成独立根证书和 loopback 叶证书、随机 bearer token，监听 `127.0.0.1:0`。URL、根证书、token 仅通过父子进程管道交给 main。
4. main 创建只信任该根的 HTTPS agent。系统信任库不变，Renderer 不拿 token，外部网页无法直接读个人库。
5. 加载本地界面；Renderer 并行请求快照和阅读布局偏好，两者完成后恢复最近打开的文章，再读正文。偏好读取失败时显示错误并使用顶部阅读，不阻止阅读缓存。只有第一次空库且从未尝试获取过来源，才自动刷新一次。
6. 应用正常退出等待当前阅读器写入确认和进行中的布局保存；Go 在父进程管道关闭或收到退出信号后关闭 listener/数据库。

首次快照同时生成本次会话的「此刻悦读」文章 ID 批次，之后通过 ID 读取最新的已读/收藏状态，不在每次状态写入时重新选文章。主动「换一组」才从未读候选中生成下一批。每页 20 篇的 `listPage` 与右侧的 `selectedId` 独立；翻列表页不会 remount 阅读器、提交或替换笔记。右侧文章导航按当前集合的完整顺序切换，先完成 flush，再定位目标文章所在的列表页。批次只存在 Renderer 内存，重启时按当前缓存和已读状态重新生成，不新增数据库迁移。详细规则和上限见 [阅读导航约定](reading-navigation.md)。

证书有效期 30 天、只用于该本地进程实例。原型连续运行超过有效期需重启重新生成；没有系统证书续期/安装机制。

## 4. 刷新真实来源

- 只获取 `model.Sources` 注册目录，当前 9 个，不接受 Renderer 给定的抓取 URL。候选和实测见[来源目录](source-catalog.md)。
- 目录内来源并行、每请求最多 35 s；刷新同时只允许一个，一分钟内拒绝重复刷新。当前并发规模受固定目录约束；未来开放任意订阅前需另做调度队列和数量限制。
- 禁用环境代理的自动继承。校验解析出的所有 IP，拒绝私网、loopback、链路本地与保留网段，再直接连接已校验 IP；TLS 仍校验原始主机名。重定向只能同一 HTTPS host，最多三次。
- 解压后 XML 最多 5 MiB，嵌套最多 64 层，不允许 DTD；每源每次最多接受 100 个有效条目。已观察到发布方正文带 XML 禁止的 C0 控制字节，仅将这类字节替换为空格（保留 tab/换行/回车），避免数字拼接；不关闭严格 XML、实体或 UTF-8 校验。
- 使用已保存的 ETag/Last-Modified；304 保留既有缓存。失败仅更新来源状态，不清空文章，不影响另一个来源提交。
- ID 由来源 ID + 原始 ID/GUID/链接哈希构成；正文 revision 使用 SHA-256。发布时间未知时留空，不替换成刷新时间。
- 日期支持显式时区的标准格式及 36 氪的数字时间格式。科学网无时区时间由目录中的 `Asia/Shanghai` 接入规则解释；未配置规则的无时区时间不猜。时区数据随 Go 程序携带，不依赖主机时区。
- 条目和成功刷新状态同一事务提交。更新正文不会重置收藏、笔记、已读或旧版本位置。
- Renderer 保留当前列表/正文会话；有变化时提示，由用户点击后重新读快照。应用更新前重新读取个人状态，避免旧的刷新结果覆盖刚写下的笔记。

历史正文版本暂不归档；只保留当前正文与版本化阅读位置。没有实现跨源事件聚类、网页全文提取或变更游标。

## 5. 保存与恢复

SQLite 中 `articles` 和 `reading` 分表；`preferences` 保存最近打开文章和独立的 `reading_layout`（`top` / `columns`）。列表不批量返回完整笔记，选择文章时才取正文和笔记。

布局通过 `getLayout/setLayout` 窄接口与 `GET/PUT /api/preferences/layout` 读写，main 与 Go 都校验枚举，沿用发送者/令牌/Origin 限制。缺失或未知存储值采用顶部阅读，不升级 schema。切换即时改变 CSS 类，保存期间禁用布局控件；写失败回到原布局并提示，正常关闭等待该请求完成。

布局不参与 Reader 的 key，也不替换组件树。顶部选文区只折叠显示，保留列表页码、批次与查询；原网页的同一个 WebContentsView 随占位区域 ResizeObserver 调整尺寸，不重新导航。原文的滚动恢复由网站/Chromium 处理，不承诺网站自适应重排后逐像素不变。具体呈现约定见 [阅读布局](reading-layout.md)。

阅读器维护可见草稿、串行写队列和短延迟计时器。笔记停笔 650 ms 后保存；滚动 450 ms 防抖保存位置。切换文章和正常关闭时先 flush；如果提交期间又输入了文字，继续保存到最新可见草稿，然后才确认完成。失败保留当前文章、内存草稿与明确错误，不提前导航或退出。

保存接口是字段 patch，不以整条旧状态覆盖新状态，因此滚动保存不会清掉收藏/笔记。数据库返回成功意味着事务已提交。阅读位置带正文 revision；背景刷新后旧阅读器依然可以保存自己的笔记与旧版本位置，下一次打开新正文不错误套用旧位置。

当前位置为 `ReadingAnchor { blockId, textOffset, offset, quote }` 加正文 revision。块 ID 来自规范化文本或图片 ID；文字偏移使用 DOM UTF-16 单位，通过 Range 找到阅读线附近的字符，`offset` 保留相对阅读线的纵向差。首尾有独立标记；图片/表格按块定位，不锚定会变化的加载状态文字。

ResizeObserver 观察阅读区和文章布局，字号、专注模式、阅读布局及顶部面板展开变化也主动补偿。恢复时优先块 ID，再尝试唯一的文本前缀；无法确认就回到开头并提示。不是全文编辑后的通用模糊定位算法；重复内容、复杂表格、被修改的段落仍有限制，不能承诺所有布局逐像素不变。

v1 到 v2 仅增加 `reading.anchor`，不删库。旧比例仅在同一 revision 下用作首次恢复，之后保存锚点；比例仍保留用于进度表示。打开过和已读完成不同；读完必须主动标记。

## 6. 受控图片与离线缓存

1. Go 从已存正文解析图片引用，解析相对地址、按 URL SHA-256 去重，最多 100 个。仅接受无用户信息的 HTTPS / 443 URL。正文详情返回图片 ID、原图地址、说明与可用尺寸；缓存读取失败不阻断正文。
2. HTML 清理时剥离原始 `src` 等联网属性，将已知图片映射到内部槽位。React 为槽位挂载图片组件；`dangerouslySetInnerHTML` 对象必须稳定，避免状态更新时替换 DOM、使 portal 脱离文档。
3. 默认仅查询本地缓存；用户允许本文或单图联网后，靠近可见区才请求。main 只接受文章 ID / 图片 ID / cacheOnly；Go 根据存储中的真实引用再次校验，不开放任意 URL 下载接口。
4. 图片请求重用公网地址防护，允许最多三次跨公网 HTTPS 重定向；禁止私网/loopback、环境代理自动继承，不发送来源 Cookie、Referer 或本地认证令牌。它不隐藏用户的公网 IP。
5. 下载最多两个并发，解码一次一个；下载客户端 22 秒超时，请求上下文总预算 30 秒。同步解码不会被 deadline 中途抢占，依靠尺寸/格式边界限制工作量；尚未测量极限内存峰值。
6. 单图输入及重新编码结果均最多 8 MiB；解码前检查不超过 4000 万像素、任一边不超过 16384。最长边缩到 1800，输出仅 JPEG/PNG；GIF 取首帧，静态 WebP 可读，SVG/HTML/不支持的动画变体拒绝。Renderer 的 CSP 图片来源仍只有 `data:`。
7. 图片单独存入 `media-cache.sqlite3`，按最后使用时间淘汰至编码载荷 ≤256 MiB 且 ≤1024 条。淘汰与写入同一事务，不涉及个人库；SQLite 空闲页/WAL 等不计入这个逻辑预算。图片缓存无法打开时，正文与个人资料仍可用，图片请求明确失败，不自动删除损坏文件。

本文开关只影响后续请求；已开始的请求不取消。仅成功缓存的图片能离线显示，加载/处理失败提供重试和原文入口。没有预下载全文所有配图、跨文章永久授权或原图档案。

## 7. 主要安全边界

- 本地业务界面开启 sandbox/context isolation，关闭 Node integration，拒绝新窗口、webview、页面跳转与权限请求。原网页使用独立无 preload 的沙箱视图，允许受限 HTTP(S) 网页导航，但没有业务权限；弹窗先阻止，再由用户决定是否在当前视图打开合规网页。
- IPC 只允许当前窗口 main frame 的准确加载 URL；参数再次校验，没有任意 SQL/文件/命令接口。
- 阅读版文章 HTML 是不可信数据：允许列表净化，剥离脚本、事件、样式、iframe、SVG 和直接联网属性。图片只显示本地处理后的数据；链接只允许 HTTP(S)，点击后进入独立原网页视图，不把原网页脚本加载到业务 Renderer 中。原网页不是净化后的阅读版，网站自己的脚本、图片等会按 Chromium 网页规则运行。
- Go API 要求随机 bearer token，拒绝带 Origin 的请求，不开放 CORS；有请求体、读取和响应超时上限。
- 不禁用 TLS 校验、不安装系统 CA，不在日志输出 bootstrap token 或笔记正文。
- SQLite 不是加密数据库，依赖本机文件权限与系统磁盘保护；尚未加单独的应用密码。

原网页的内存会话、网络限制、下载/权限拦截与实际验证见 [应用内原文浏览](original-page.md)。这是新引入的远程内容执行边界，需持续更新 Electron 并维护安全测试，不能认为有沙箱就没有风险。

## 8. 维护约定

代码按当前职责分模块，不预建网关适配层、通用传输抽象或微服务。Go 用 `gofmt`，TS/CSS 使用项目 Prettier 配置；依赖由 `package-lock.json`、`go.sum` 固定。

后续 schema 变更必须新增有测试的迁移，不能通过删库实现升级。现有 schema 高于程序已知版本时拒绝打开。来源新增通过幂等目录登记处理，稳定 ID 不可随意修改；退休源的数据库行与文章不自动删除。变更已有 Feed URL 时仍需明确处理旧 ETag/Last-Modified，而用户自定义来源、禁用和删除流程尚未实现。
