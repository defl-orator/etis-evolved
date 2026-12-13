import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { app } from '../src/app.ts';
import { sha256Hex } from '../src/kv.ts';
import { sanitizeUnknownTabHtml } from '../src/unknown-tabs.ts';

describe('Unknown ETIS tabs full capture', () => {
  it('sanitizes PII, scripts, and header/sidebar while preserving tab DOM structure and metadata', () => {
    const rawHtml = `
      <!doctype html>
      <html>
        <head><title>ЕТИС — Журнал старосты</title></head>
        <body>
          <div class="span12">
            Иванов Пётр Сергеевич (05.04.2004 г.р.)
            ИКНТ
            <a href="stu.logout">Выход</a>
          </div>
          <div class="span3">
            <a href="stu.timetable">Расписание</a>
            <a href="stu.starosta?p_mode=1">Журнал старосты</a>
          </div>
          <div class="span9">
            <h2>Журнал старосты группы ИТ-1</h2>
            <ul class="nav nav-tabs">
              <li><a href="stu.starosta?p_tab=marks">Успеваемость</a></li>
              <li><a href="stu.starosta?p_tab=abs&amp;token=secret123">Посещаемость</a></li>
            </ul>
            <p onclick="alert(1)">Староста: Иванов Пётр Сергеевич, почта ivanov@psu.ru, тел. +7 (912) 345-67-89</p>
            <table class="common">
              <tr><th>Студент</th><th>Пропуски</th></tr>
              <tr><td>Иванов Пётр</td><td>2</td></tr>
            </table>
            <form action="stu.starosta_save" method="post">
              <input type="hidden" name="p_csrf_token" value="abc999" />
              <input type="password" name="p_pin" value="1234" />
              <input type="text" name="p_comment" value="Обычный текст" />
            </form>
            <script>alert('xss')</script>
          </div>
        </body>
      </html>
    `;

    const snap = sanitizeUnknownTabHtml(rawHtml);

    assert.equal(snap.pageTitle, 'Журнал старосты группы ИТ-1');
    assert.equal(snap.tablesCount, 1);
    assert.equal(snap.formsCount, 1);
    assert.deepEqual(snap.headings, ['Журнал старосты группы ИТ-1']);
    assert.equal(snap.subTabs.length, 2);
    assert.equal(snap.subTabs[0].title, 'Успеваемость');
    assert.equal(snap.subTabs[0].href, 'stu.starosta?p_tab=marks');
    assert.equal(snap.subTabs[1].href, 'stu.starosta?p_tab=abs&token=[redacted]');

    // DOM сохранился
    assert.ok(snap.html.includes('<table class="common">'));
    assert.ok(snap.html.includes('<form action="stu.starosta_save"'));
    assert.ok(snap.html.includes('Обычный текст'));

    // PII и опасный код вычищены
    assert.ok(!snap.html.includes('Иванов'));
    assert.ok(!snap.html.includes('Пётр'));
    assert.ok(!snap.html.includes('Сергеевич'));
    assert.ok(!snap.html.includes('05.04.2004'));
    assert.ok(!snap.html.includes('ivanov@psu.ru'));
    assert.ok(!snap.html.includes('345-67-89'));
    assert.ok(!snap.html.includes('secret123'));
    assert.ok(!snap.html.includes('abc999'));
    assert.ok(!snap.html.includes('1234'));
    assert.ok(!snap.html.includes('<script'));
    assert.ok(!snap.html.includes('onclick'));
    assert.ok(snap.html.includes('[ФИО]'));
    assert.ok(snap.html.includes('[email]'));
    assert.ok(snap.html.includes('[phone]'));
  });

  it('rejects unauthenticated and non-ETIS URLs (SSRF protection) and protects admin unknown-tabs endpoints', async () => {
    const unauthTab = await app.request('https://etisevolved.ru/api/telemetry/unknown-tab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test', href: 'stu.starosta' }),
    });
    assert.equal(unauthTab.status, 401);

    const ssrfRes = await app.request('https://etisevolved.ru/api/telemetry/unknown-tab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'etis_session=session_id%3Ddummy' },
      body: JSON.stringify({
        title: 'Evil',
        href: 'https://evil.com/steal',
        rawHref: 'https://evil.com/steal',
      }),
    });
    assert.equal(ssrfRes.status, 400);

    const adminKey = 'TESTADMINKEY1234';
    const adminHash = await sha256Hex(adminKey);
    const env = { ADMIN_KEY_HASH: adminHash };

    const unauthList = await app.request('https://etisevolved.ru/api/admin/unknown-tabs', undefined, env);
    assert.equal(unauthList.status, 403);

    // Мокаем ЕТИС, чтобы вернуть unauthorized и проверить сохранение метаданных с авторизованной cookie
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('', { status: 302, headers: { location: 'stu.login' } })) as typeof fetch;

    try {
      const saveRes = await app.request(
        'https://etisevolved.ru/api/telemetry/unknown-tab',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: 'etis_session=session_id%3Ddummy' },
          body: JSON.stringify({
            title: 'Журнал старосты',
            href: 'stu.starosta',
            rawHref: 'stu.starosta?p_mode=1&token=secret',
            platform: 'macOS · Chrome',
          }),
        },
        env,
      );
      assert.equal(saveRes.status, 200);
      const saveJson = (await saveRes.json()) as { ok: boolean; data: { id: string; hasHtml: boolean } };
      assert.equal(saveJson.ok, true);
      assert.equal(saveJson.data.hasHtml, false);

      const listRes = await app.request(
        'https://etisevolved.ru/api/admin/unknown-tabs',
        { headers: { 'X-Admin-Key': adminKey } },
        env,
      );
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        ok: boolean;
        data: Array<{ id: string; href: string; title: string; sampleRawHrefs: string[] }>;
      };
      const found = listJson.data.find((x) => x.id === saveJson.data.id);
      assert.ok(found);
      assert.equal(found.href, 'stu.starosta');
      assert.equal(found.title, 'Журнал старосты');
      assert.equal(found.sampleRawHrefs[0], 'stu.starosta?p_mode=1&token=[redacted]');

      const delRes = await app.request(
        `https://etisevolved.ru/api/admin/unknown-tabs/${saveJson.data.id}`,
        { method: 'DELETE', headers: { 'X-Admin-Key': adminKey } },
        env,
      );
      assert.equal(delRes.status, 200);
      const delJson = (await delRes.json()) as { ok: boolean; data: Array<{ id: string }> };
      assert.equal(delJson.data.some((x) => x.id === saveJson.data.id), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
