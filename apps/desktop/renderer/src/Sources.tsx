import { ArrowUpRight, Check, Rss } from 'lucide-react';
import type { Source } from '../../../../contracts/domain';

export function Sources({
  sources,
  onError,
}: {
  sources: Source[];
  onError(error: unknown): void;
}) {
  return (
    <section className="sources-page">
      <div className="eyebrow">A FEW GOOD SOURCES</div>
      <h1>信息的来处。</h1>
      <p className="sources-intro">
        {sources.length} 个国内中文来源，覆盖技术、科学、商业、文化与生活。
        直接订阅发布方提供的内容，保留出处，也如实说明摘要与正文的边界。
      </p>
      <div className="source-cards">
        {sources.map((source) => (
          <article className="source-card" key={source.id}>
            <div className="source-card-top">
              <span className={`source-avatar ${source.id}`}>{source.shortName}</span>
              <span className="source-type">
                <Rss size={12} /> {source.format.toUpperCase()}
              </span>
            </div>
            <h2>{source.name}</h2>
            <span className="source-category">{source.category}</span>
            <p>{source.description}</p>
            <p className="source-content-note">{source.contentNote}</p>
            <dl>
              <div>
                <dt>本机已缓存</dt>
                <dd>{source.articleCount} 篇</dd>
              </div>
              <div>
                <dt>最近成功获取</dt>
                <dd>
                  {source.lastSuccess
                    ? new Date(source.lastSuccess).toLocaleString('zh-CN', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '尚未获取'}
                </dd>
              </div>
            </dl>
            {source.error ? (
              <div className="source-error">{source.error}</div>
            ) : (
              <div className="source-ok">
                <Check size={14} />
                {source.lastSuccess ? '来源正常 · 缓存可离线阅读' : '等待首次获取'}
              </div>
            )}
            <button
              className="text-button"
              onClick={() => void window.veyleaf.openExternal(source.homepage).catch(onError)}
            >
              来源网站 <ArrowUpRight size={15} />
            </button>
          </article>
        ))}
      </div>
      <div className="source-policy">
        <h3>保持轻量，也尊重来源。</h3>
        <p>
          只使用发布方提供的订阅入口，不抓取文章页面，不绕过付费墙。刷新由你触发；首次空库启动会尝试获取一次。当前是个人本地原型，不代表已获得商业再分发或
          AI 处理授权。
        </p>
        <p>
          图片默认只读本机缓存；点击加载后，由本地服务连接原图来源、处理并缓存，后续可离线查看。
          图片来源仍会看到你的网络地址。自定义来源和订阅开关尚未开放。
        </p>
      </div>
    </section>
  );
}
