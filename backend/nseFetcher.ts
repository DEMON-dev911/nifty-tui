import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COOKIE_JAR =
  process.env.VERCEL || process.env.NODE_ENV === 'production'
    ? '/tmp/nifty_nse_cookies.txt'
    : path.resolve(process.cwd(), 'backend', '.nse_cookies.txt');

export class NseFetcher {
  private static lastSuccessfulCookieTime = 0;

  /**
   * Warm up cookies via curl against nseindia.in/option-chain
   */
  public static warmUpSession(): boolean {
    try {
      const cmd = `curl -s --compressed -c "${COOKIE_JAR}" -b "${COOKIE_JAR}" -A "${USER_AGENT}" -H "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" -H "Accept-Language: en-US,en;q=0.9" "https://www.nseindia.in/option-chain" -o /dev/null --max-time 8`;
      execSync(cmd, { stdio: 'ignore' });
      this.lastSuccessfulCookieTime = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Fetch a raw URL with curl using browser headers and temporary cookie jar
   */
  private static fetchWithCurl(url: string): string | null {
    try {
      const cmd = `curl -s --compressed --max-time 12 -c "${COOKIE_JAR}" -b "${COOKIE_JAR}" -A "${USER_AGENT}" -H "Accept: application/json, text/plain, */*" -H "Accept-Language: en-US,en;q=0.9" -H "Referer: https://www.nseindia.in/option-chain" -H "sec-ch-ua: \\"Google Chrome\\";v=\\"131\\", \\"Chromium\\";v=\\"131\\", \\"Not_A Brand\\";v=\\"24\\"" -H "sec-ch-ua-mobile: ?0" -H "sec-ch-ua-platform: \\"macOS\\"" -H "sec-fetch-site: same-origin" -H "sec-fetch-mode: cors" -H "sec-fetch-dest: empty" "${url}"`;
      const output = execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
      const trimmed = output ? output.trim() : '';

      if (trimmed.length > 0 && !trimmed.startsWith('<') && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
        return trimmed;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Fetch live option chain payload from NSE API (Zero mock data)
   */
  public static async fetchOptionChain(targetExpiry?: string): Promise<any | null> {
    // 1. Ensure cookies exist or refresh if older than 5 minutes
    if (Date.now() - this.lastSuccessfulCookieTime > 300000 || !fs.existsSync(COOKIE_JAR)) {
      this.warmUpSession();
    }

    // Step A: Fetch contract-info to resolve expiries
    const contractUrl = 'https://www.nseindia.in/api/option-chain-contract-info?symbol=NIFTY';
    let contractRaw = this.fetchWithCurl(contractUrl);

    if (!contractRaw) {
      // Re-warm session and retry
      this.warmUpSession();
      contractRaw = this.fetchWithCurl(contractUrl);
    }

    let nearestExpiry = targetExpiry;
    let allExpiries: string[] = [];

    if (contractRaw) {
      try {
        const cjson = JSON.parse(contractRaw);
        if (Array.isArray(cjson.expiryDates) && cjson.expiryDates.length > 0) {
          allExpiries = cjson.expiryDates;
          if (!nearestExpiry) {
            nearestExpiry = cjson.expiryDates[0];
          }
        }
      } catch {
        // parse error ignored
      }
    }

    // Step B: Fetch option-chain-v3 with resolved expiry
    if (nearestExpiry) {
      const encodedExp = encodeURIComponent(nearestExpiry);
      const v3Url = `https://www.nseindia.in/api/option-chain-v3?type=Indices&symbol=NIFTY&expiry=${encodedExp}`;
      const v3Raw = this.fetchWithCurl(v3Url);
      if (v3Raw) {
        try {
          const v3Json = JSON.parse(v3Raw);
          if (v3Json && (v3Json.records || v3Json.filtered)) {
            if (allExpiries.length > 0 && !v3Json.records?.expiryDates) {
              if (!v3Json.records) v3Json.records = {};
              v3Json.records.expiryDates = allExpiries;
            }
            return v3Json;
          }
        } catch {
          // ignore and fallback
        }
      }
    }

    // Step C: Fallback to option-chain-indices
    const fallbackUrl = 'https://www.nseindia.in/api/option-chain-indices?symbol=NIFTY';
    const fallbackRaw = this.fetchWithCurl(fallbackUrl);
    if (fallbackRaw) {
      try {
        const fbJson = JSON.parse(fallbackRaw);
        if (fbJson && (fbJson.records || fbJson.filtered)) {
          return fbJson;
        }
      } catch {
        // ignore
      }
    }

    return null;
  }
}
