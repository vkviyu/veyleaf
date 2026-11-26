import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import https from 'node:https';

interface Bootstrap {
  url: string;
  ca: string;
  token: string;
}

/** Owns one local Go process. TLS trust is scoped to this one HTTPS agent. */
export class LocalService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private agent: https.Agent | null = null;
  private bootstrap: Bootstrap | null = null;
  private available = false;

  async start(binary: string, dataDir: string): Promise<void> {
    const child = spawn(binary, ['--data-dir', dataDir, '--parent-pipe'], { stdio: 'pipe' });
    this.child = child;
    // Service stderr contains diagnostics, never the bootstrap token/certificate.
    child.stderr.on('data', (data: Buffer) => process.stderr.write(data));
    child.once('exit', () => {
      this.available = false;
    });
    const bootstrap = await new Promise<Bootstrap>((resolve, reject) => {
      const lines = createInterface({ input: child.stdout });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('本地服务启动超时'));
      }, 15_000);
      const failed = () => {
        clearTimeout(timer);
        lines.close();
        reject(new Error('本地服务未能启动，请查看终端错误'));
      };
      child.once('error', failed);
      child.once('exit', failed);
      lines.once('line', (line) => {
        clearTimeout(timer);
        lines.close();
        child.off('error', failed);
        child.off('exit', failed);
        try {
          const value = JSON.parse(line) as Bootstrap;
          const url = new URL(value.url);
          if (
            url.protocol !== 'https:' ||
            url.hostname !== '127.0.0.1' ||
            !url.port ||
            !value.ca ||
            !value.token
          )
            throw new Error();
          resolve(value);
        } catch {
          child.kill();
          reject(new Error('本地服务启动信息无效'));
        }
      });
    });
    this.bootstrap = bootstrap;
    this.agent = new https.Agent({ ca: bootstrap.ca, keepAlive: true, maxSockets: 6 });
    this.available = true;
  }

  request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!this.bootstrap || !this.agent || !this.available)
      return Promise.reject(new Error('本地服务未运行，请重新打开 Veyleaf；已保存的数据仍在本机'));
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = https.request(
        new URL(path, this.bootstrap!.url),
        {
          method,
          agent: this.agent!,
          headers: {
            Authorization: `Bearer ${this.bootstrap!.token}`,
            ...(payload
              ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
              : {}),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          let bytes = 0;
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > 16 * 1024 * 1024) {
              req.destroy(new Error('本地响应超过安全上限'));
              return;
            }
            chunks.push(chunk);
          });
          response.on('error', reject);
          response.on('end', () => {
            try {
              const value = JSON.parse(Buffer.concat(chunks).toString()) as T & { error?: string };
              if ((response.statusCode ?? 500) >= 400)
                reject(new Error(value.error ?? '本地请求失败'));
              else resolve(value);
            } catch {
              reject(new Error('本地服务返回了无法读取的数据'));
            }
          });
        },
      );
      req.setTimeout(42_000, () => req.destroy(new Error('本地请求超时，请重试')));
      req.on('error', (error) => reject(error));
      req.end(payload);
    });
  }

  stop(): void {
    this.available = false;
    this.agent?.destroy();
    this.child?.stdin.end();
    this.child?.kill('SIGTERM');
  }
}
