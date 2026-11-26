package model

// Publisher-provided feeds, checked on 2026-09-09 for private local reading.
// Keep IDs stable: articles and personal state depend on them. Adding a catalog
// entry is reconciled into existing databases by Store.syncSources, not a reset.
// Public redistribution, page scraping and AI processing remain out of scope.
var Sources = []Source{
	{
		ID: "ruanyf", Name: "阮一峰的网络日志", ShortName: "阮", Format: "atom", Category: "技术与思考",
		Description: "科技、编程与值得思考的事", ContentNote: "通常提供订阅正文，适合完整阅读周刊。",
		Homepage: "https://www.ruanyifeng.com/blog/", FeedURL: "https://www.ruanyifeng.com/blog/atom.xml",
	},
	{
		ID: "tw93", Name: "潮流周刊", ShortName: "潮", Format: "rss", Category: "工具与生活",
		Description: "Tw93 的技术发现与不枯燥生活", ContentNote: "来源描述通常较长；仍保留可能并非全文的标记。",
		Homepage: "https://weekly.tw93.fun/", FeedURL: "https://weekly.tw93.fun/rss.xml",
	},
	{
		ID: "sspai", Name: "少数派", ShortName: "少", Format: "rss", Category: "效率与生活",
		Description: "效率工具、数字生活与个人经验", ContentNote: "当前订阅以短摘要为主，完整内容请阅读原文；不绕过会员限制。",
		Homepage: "https://sspai.com/", FeedURL: "https://sspai.com/feed",
	},
	{
		ID: "solidot", Name: "Solidot 奇客", ShortName: "奇", Format: "rss", Category: "科学与开源",
		Description: "科学发现、开源软件与互联网议题", ContentNote: "以短篇资讯和来源链接为主，适合快速了解线索。",
		Homepage: "https://www.solidot.org/", FeedURL: "https://www.solidot.org/index.rss",
	},
	{
		ID: "ifanr", Name: "爱范儿", ShortName: "爱", Format: "rss", Category: "产品与科技",
		Description: "产品体验、消费科技与产业观察", ContentNote: "通常提供较完整的图文正文，也可能包含商业推广内容。",
		Homepage: "https://www.ifanr.com/", FeedURL: "https://www.ifanr.com/feed",
	},
	{
		ID: "36kr", Name: "36 氪", ShortName: "氪", Format: "rss", Category: "商业与创投",
		Description: "新商业、公司、创业与科技产业", ContentNote: "使用文章资讯源而非快讯混合源；来源描述通常较长，不承诺全文。",
		Homepage: "https://36kr.com/", FeedURL: "https://36kr.com/feed-article",
	},
	{
		ID: "gcores", Name: "机核", ShortName: "机", Format: "rss", Category: "游戏与文化",
		Description: "游戏、文化、创作者与玩家生活", ContentNote: "含长短文章和节目介绍；音视频在原站观看，本地不提供播放器。",
		Homepage: "https://www.gcores.com/", FeedURL: "https://www.gcores.com/rss",
	},
	{
		ID: "toodaylab", Name: "理想生活实验室", ShortName: "理", Format: "rss", Category: "设计与生活",
		Description: "设计、城市、展览与生活方式", ContentNote: "来源描述通常包含较长图文，也有品牌和消费资讯。",
		Homepage: "https://www.toodaylab.com/", FeedURL: "https://www.toodaylab.com/feed",
	},
	{
		ID: "sciencenet", Name: "科学网", ShortName: "科", Format: "rss", Category: "科学与研究",
		Description: "科研进展、科学新闻与学术动态", ContentNote: "当前订阅以短摘要为主，深入阅读请进入原文。",
		Homepage: "https://www.sciencenet.cn/", FeedURL: "https://www.sciencenet.cn/xml/news-0.aspx?news=0",
		NaiveTimeZone: "Asia/Shanghai",
	},
}
