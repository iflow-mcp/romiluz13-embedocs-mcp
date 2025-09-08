/**
 * Bright Data integration (lightweight, optional)
 *
 * Goals:
 * - Provide discovery (sitemap + BFS) for a given root URL
 * - Fetch pages via Bright Data Web Unlocker proxy when configured
 * - Gracefully fall back to direct axios fetch if Bright Data env not set
 * - Extract readable main content using cheerio selectors
 */

import axios, { AxiosRequestConfig } from 'axios';
import * as cheerio from 'cheerio';
import pLimit from 'p-limit';
import { URL } from 'url';

export interface DiscoverOptions {
  maxPages?: number;
  includePatterns?: RegExp[];
  excludePatterns?: RegExp[];
  sameHostOnly?: boolean;
}

export interface FetchOptions {
  render?: 'auto' | 'js' | 'static'; // placeholder for future Scraping Browser use
  timeoutMs?: number;
  zone?: string; // override Bright Data zone when using API
}

export interface PageContent {
  url: string;
  finalUrl: string;
  title: string;
  html: string;
  text: string;
}

export class BrightDataCrawler {
  private proxyHost?: string;
  private proxyPort?: number;
  private proxyUser?: string;
  private proxyPass?: string;
  private apiToken?: string;
  private apiZone?: string;
  private concurrent: number;

  constructor() {
    this.proxyHost = process.env.BRIGHTDATA_PROXY_HOST; // e.g., brd.superproxy.io
    this.proxyPort = process.env.BRIGHTDATA_PROXY_PORT ? Number(process.env.BRIGHTDATA_PROXY_PORT) : undefined; // typically 22225
    this.proxyUser = process.env.BRIGHTDATA_PROXY_USER; // customer-<id>-zone-<zone>
    this.proxyPass = process.env.BRIGHTDATA_PROXY_PASS;
    this.apiToken = process.env.BRIGHTDATA_API_TOKEN;
    this.apiZone = process.env.BRIGHTDATA_ZONE;
    this.concurrent = Number(process.env.BRIGHTDATA_CONCURRENCY || '4');
  }

  /**
   * Discover URLs to crawl. Prefers sitemap.xml; falls back to shallow BFS.
   */
  async discover(rootUrl: string, opts: DiscoverOptions = {}): Promise<string[]> {
    const { maxPages = 500, includePatterns = [], excludePatterns = [], sameHostOnly = true } = opts;
    const urls = new Set<string>();
    const root = this.normalizeRoot(rootUrl);
    const rootHost = new URL(root).host;

    // Try sitemap first
    try {
      const sitemapUrls = await this.fetchSitemapUrls(root);
      for (const u of sitemapUrls) {
        if (urls.size >= maxPages) break;
        if (sameHostOnly && new URL(u).host !== rootHost) continue;
        if (!this.filterUrl(u, includePatterns, excludePatterns)) continue;
        urls.add(u);
      }
      if (urls.size > 0) return Array.from(urls);
    } catch (_) {
      // Ignore sitemap errors; continue to BFS fallback
    }

    // Fallback: BFS crawl starting at root
    const queue: string[] = [root];
    const visited = new Set<string>();
    const limit = pLimit(this.concurrent);

    while (queue.length && urls.size < maxPages) {
      const batch = queue.splice(0, Math.min(queue.length, this.concurrent || 4));
      const results = await Promise.allSettled(
        batch.map(href => limit(() => this.fetchHtml(href)))
      );

      for (let i = 0; i < results.length; i++) {
        const href = batch[i];
        visited.add(href);
        const r = results[i];
        if (r.status !== 'fulfilled' || !r.value) continue;
        const { finalUrl, html } = r.value;
        const $ = cheerio.load(html || '');
        const anchors = $('a[href]');
        anchors.each((_idx: number, el: any) => {
          const raw = $(el).attr('href') || '';
          if (!raw) return;
          const abs = this.toAbsoluteUrl(finalUrl, raw);
          if (!abs) return;
          try {
            const u = new URL(abs);
            if (sameHostOnly && u.host !== rootHost) return;
            if (!this.filterUrl(abs, includePatterns, excludePatterns)) return;
            if (!visited.has(abs) && !urls.has(abs) && urls.size < maxPages) {
              urls.add(abs);
              queue.push(abs);
            }
          } catch {
            // ignore invalid URLs
          }
        });
      }
    }

    return Array.from(urls);
  }

  /**
   * Fetch a page (HTML). Uses Bright Data proxy when configured.
   */
  async fetchHtml(url: string, options: FetchOptions = {}): Promise<{ finalUrl: string; html: string }> {
    const timeout = options.timeoutMs || 20000;

    // Prefer Bright Data Web Unlocker API if token is configured
    if (this.apiToken) {
      const zone = options.zone || this.apiZone || 'residential';
      const endpoint = 'https://api.brightdata.com/request';
      const payload = {
        url,
        zone,
        format: 'raw'
      } as any;

      const res = await axios.post<string>(endpoint, payload, {
        headers: {
          'Authorization': `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json'
        },
        timeout
      });
      return { finalUrl: url, html: res.data || '' };
    }
    const config: AxiosRequestConfig = {
      url,
      method: 'GET',
      timeout,
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': this.randomUA(),
      },
      maxRedirects: 5,
      validateStatus: (s) => s >= 200 && s < 400,
    };

    if (this.proxyHost && this.proxyPort && this.proxyUser && this.proxyPass) {
      config.proxy = {
        host: this.proxyHost,
        port: this.proxyPort,
        auth: { username: this.proxyUser, password: this.proxyPass },
        protocol: 'http'
      } as any;
    }

    const res = await axios.request<string>(config);
    const finalUrl = res.request?.res?.responseUrl || res.headers['content-location'] || url;
    return { finalUrl, html: res.data || '' };
  }

  /**
   * Extract readable content; remove boilerplate.
   */
  extractContent(html: string, pageUrl: string): PageContent {
    const $ = cheerio.load(html || '');
    $('script, style, noscript, iframe').remove();
    const title = ($('title').first().text() || '').trim();

    // Heuristic main content selection
    const candidates = [
      'main',
      'article',
      '[role="main"]',
      '.markdown,.md-content,.theme-doc-markdown,.docMainContainer',
      '#content,.content,section[aria-label="Content"]'
    ];
    let node: any = null;
    for (const sel of candidates) {
      const c = $(sel).first();
      if (c && c.length) { node = c; break; }
    }
    const body = node || $('body');

    // Remove common chrome
    body.find('header,footer,nav,.navbar,.sidebar,.toc,.breadcrumb,.breadcrumbs').remove();
    const text = body.text().replace(/\s+/g, ' ').trim();
    return { url: pageUrl, finalUrl: pageUrl, title, html, text };
  }

  private async fetchSitemapUrls(rootUrl: string): Promise<string[]> {
    const root = this.normalizeRoot(rootUrl);
    const base = new URL(root);
    const candidates = [
      `${base.origin}/sitemap.xml`,
      `${base.origin}/sitemap_index.xml`,
    ];
    const urls: string[] = [];
    for (const sm of candidates) {
      try {
        const { html } = await this.fetchHtml(sm);
        const links = html.match(/<loc>(.*?)<\/loc>/g) || [];
        for (const tag of links) {
          const m = tag.match(/<loc>(.*?)<\/loc>/);
          if (m && m[1]) urls.push(m[1].trim());
        }
        if (urls.length) break;
      } catch {
        // continue
      }
    }
    return urls;
  }

  private filterUrl(u: string, includes: RegExp[], excludes: RegExp[]): boolean {
    const url = u.split('#')[0];
    if (excludes.some(rx => rx.test(url))) return false;
    if (includes.length === 0) return true;
    return includes.some(rx => rx.test(url));
  }

  private toAbsoluteUrl(baseUrl: string, href: string): string | null {
    try {
      const u = new URL(href, baseUrl);
      // Avoid binaries and obvious non-doc assets
      if (/[.](png|jpg|jpeg|gif|svg|pdf|zip|tgz|gz|exe|dmg|mp4|mp3)$/i.test(u.pathname)) return null;
      return u.href;
    } catch {
      return null;
    }
  }

  private normalizeRoot(root: string): string {
    try { return new URL(root).href; } catch { return `https://${root}`; }
  }

  private randomUA(): string {
    const uas = [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
    ];
    return uas[Math.floor(Math.random() * uas.length)];
  }
}
