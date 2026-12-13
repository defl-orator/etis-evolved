import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cutCertificateViewHtml } from '@etis-pwa/core';
import { app } from '../src/app.ts';
import { resolveEtisUrl } from '../src/etis-client.ts';

describe('Security hardening', () => {
  it('blocks Reflected XSS in /api/certificates/view id parameter', async () => {
    const res = await app.request(
      'https://etisevolved.ru/api/certificates/view?id=%3C/title%3E%3Cscript%3Ealert(1)%3C/script%3E',
      { headers: { Cookie: 'etis_session=fake' } },
    );
    assert.equal(res.status, 400);
  });

  it('sanitizes dangerous HTML tags and event handlers in cutCertificateViewHtml', () => {
    const dirty =
      '<div class="bgprj"><p onclick="alert(1)">OK</p><script>evil()</script><a href="javascript:alert(2)">link</a><img src="x" onerror="alert(3)"></div>';
    const clean = cutCertificateViewHtml(dirty);
    assert.ok(clean.includes('OK'));
    assert.ok(!clean.includes('<script'));
    assert.ok(!clean.includes('onclick'));
    assert.ok(!clean.includes('onerror'));
    assert.ok(!clean.includes('javascript:'));
  });

  it('prevents SSRF and path traversal in resolveEtisUrl', () => {
    assert.equal(
      resolveEtisUrl('stu.timetable').toString(),
      'https://student.psu.ru/pls/stu_cus_et/stu.timetable',
    );
    assert.throws(() => resolveEtisUrl('https://evil.com/steal'));
    assert.throws(() => resolveEtisUrl('https://student.psu.ru/admin'));
    assert.throws(() => resolveEtisUrl('../../etc/passwd'));
    assert.throws(() => resolveEtisUrl('https://user@student.psu.ru/pls/stu_cus_et/stu.timetable'));
  });

  it('blocks unauthenticated external proxy abuse and private IPs in /api/ics/fetch', async () => {
    const unauth = await app.request('https://etisevolved.ru/api/ics/fetch?url=https://example.com/a.ics');
    assert.equal(unauth.status, 401);

    const spoofed = await app.request('https://etisevolved.ru/api/ics/fetch?url=https://example.com/cal.ics', {
      headers: { Origin: 'https://etisevolved.ru', 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(spoofed.status, 401);

    for (const badUrl of [
      'http://127.0.0.1/a.ics',
      'http://127.1/a.ics',
      'http://[::ffff:127.0.0.1]/a.ics',
      'http://0x7f000001/a.ics',
      'http://169.254.169.254/latest/meta-data/',
      'https://example.com:8443/a.ics',
    ]) {
      const res = await app.request(
        `https://etisevolved.ru/api/ics/fetch?url=${encodeURIComponent(badUrl)}`,
        { headers: { Cookie: 'etis_session=session_id%3Ddummy' } },
      );
      assert.equal(res.status, 400, `Expected 400 for ${badUrl}, got ${res.status}`);
    }
  });

  it('rejects MCP tokens passed via query string', async () => {
    const res = await app.request('https://etisevolved.ru/mcp?token=etis_mcp_fake_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    assert.equal(res.status, 401);
  });

  it('does not allow localhost CORS origin on production domain and omits unsafe-inline from script-src', async () => {
    const res = await app.request('https://etisevolved.ru/api/health', {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"));
  });

  it('adds X-Robots-Tag noindex on workers.dev and private /app/* routes while keeping /app/ indexable with fallback', async () => {
    const devRes = await app.request('https://etis-evolved.defl-orator.workers.dev/api/health');
    assert.equal(devRes.headers.get('x-robots-tag'), 'noindex, nofollow');

    const mockShellHtml =
      '<!doctype html><html><head><meta name="robots" content="index, follow" /><title>T</title></head><body><div id="root"></div></body></html>';
    const mockAssets = {
      fetch: async () => new Response(mockShellHtml, { status: 200, headers: { 'Content-Type': 'text/html' } }),
    };

    const appRootRes = await app.request('https://etisevolved.ru/app/', undefined, { ASSETS: mockAssets });
    assert.equal(appRootRes.status, 200);
    assert.equal(appRootRes.headers.get('x-robots-tag'), null);
    const appRootHtml = await appRootRes.text();
    assert.ok(appRootHtml.includes('<h1>ЕТИС EVOLVED — личный кабинет ЕТИС ПГНИУ</h1>'));

    const privateRes = await app.request('https://etisevolved.ru/app/marks', undefined, { ASSETS: mockAssets });
    assert.equal(privateRes.status, 200);
    assert.equal(privateRes.headers.get('x-robots-tag'), 'noindex, follow');
    const privateHtml = await privateRes.text();
    assert.ok(privateHtml.includes('<meta name="robots" content="noindex, follow" />'));
  });

  it('translates texts via /api/translate with Workers AI binding and caches results', async () => {
    const unauth = await app.request('https://etisevolved.ru/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLang: 'en', texts: ['Математический анализ'] }),
    });
    assert.equal(unauth.status, 401);

    const spoofed = await app.request('https://etisevolved.ru/api/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://etisevolved.ru',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({ targetLang: 'en', texts: ['Математический анализ'] }),
    });
    assert.equal(spoofed.status, 401);

    let aiCalls = 0;
    const mockAi = {
      run: async (_model: string, input: Record<string, unknown>) => {
        aiCalls += 1;
        return { translated_text: `Translated(${String(input.target_lang)}): ${String(input.text)}` };
      },
    };

    const reqInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'etis_session=session_id%3Ddummy',
      },
      body: JSON.stringify({ targetLang: 'en', texts: ['Математический анализ', 'Алгебра'] }),
    };

    const res1 = await app.request('https://etisevolved.ru/api/translate', reqInit, { AI: mockAi });
    assert.equal(res1.status, 200);
    const j1 = (await res1.json()) as { ok: boolean; data: { translations: Record<string, string> } };
    assert.equal(j1.ok, true);
    assert.equal(j1.data.translations['Математический анализ'], 'Translated(english): Математический анализ');
    assert.equal(aiCalls, 2);

    // Повторный запрос должен попасть в кэш без нового вызова AI
    const res2 = await app.request('https://etisevolved.ru/api/translate', reqInit, { AI: mockAi });
    assert.equal(res2.status, 200);
    assert.equal(aiCalls, 2);
  });

  it('fails closed on /api/admin/verify without ADMIN_KEY_HASH and on /api/tg/webhook without TELEGRAM_WEBHOOK_SECRET', async () => {
    const noAdminSecret = await app.request('https://etisevolved.ru/api/admin/verify', {
      headers: { 'X-Admin-Key': 'ANYKEY12345' },
    });
    assert.equal(noAdminSecret.status, 403);

    const noTgSecret = await app.request(
      'https://etisevolved.ru/api/tg/webhook',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ update_id: 1 }),
      },
      { TELEGRAM_BOT_TOKEN: '123456:TEST' },
    );
    assert.equal(noTgSecret.status, 503);
  });

  it('blocks state-changing ETIS paths in GET /api/page proxy and cross-site POST CSRF', async () => {
    const logoutProxy = await app.request('https://etisevolved.ru/api/page/custom?href=stu.logout', {
      headers: { Cookie: 'etis_session=session_id%3Ddummy' },
    });
    assert.equal(logoutProxy.status, 400);

    const switchPrProxy = await app.request(
      'https://etisevolved.ru/api/page/custom?href=stu.change_pr%3Fp_pr_id%3D1',
      { headers: { Cookie: 'etis_session=session_id%3Ddummy' } },
    );
    assert.equal(switchPrProxy.status, 400);

    const crossSitePost = await app.request('https://etisevolved.ru/api/messages/reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
        Cookie: 'etis_session=session_id%3Ddummy',
      },
      body: JSON.stringify({ answerID: '1', content: 'hi' }),
    });
    assert.equal(crossSitePost.status, 403);
  });
});
