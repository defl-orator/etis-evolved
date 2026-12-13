import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { app } from '../src/app.ts';
import { kvPut, sha256Hex } from '../src/kv.ts';
import {
  buildDigestResultKeyboard,
  clearTgSpamStateForTests,
  decryptTgToken,
  encryptTgToken,
  runTelegramScheduledDigest,
  runTelegramScheduledReminders,
} from '../src/telegram.ts';

describe('Telegram bot webhook (/api/tg/webhook)', () => {
  it('encrypts and decrypts bound MCP token exclusively with the bot secret', async () => {
    const rawToken = 'etis_mcp_sample_token_1234567890';
    const blob = await encryptTgToken('secret-1', rawToken);
    assert.ok(blob.startsWith('v1.'));
    assert.equal(await decryptTgToken('secret-1', blob), rawToken);
    assert.equal(await decryptTgToken('wrong-secret', blob), null);
  });

  it('rejects webhook requests with invalid secret token', async () => {
    const res = await app.request(
      'http://localhost/api/tg/webhook',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Bot-Api-Secret-Token': 'bad-secret',
        },
        body: JSON.stringify({ update_id: 1 }),
      },
      {
        TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
        TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
      },
    );
    assert.equal(res.status, 401);
  });

  it('connects MCP token, deletes user message with token, checks status and logs out', async () => {
    const mcpToken = 'etis_mcp_tg_bind_test_abcdef123456';
    const hash = await sha256Hex(mcpToken);
    await kvPut(
      undefined,
      `mcp:token:${hash}`,
      JSON.stringify({
        cookieHeader: 'session_id=dummy',
        studentName: 'Иванов Иван',
        maskedToken: 'etis_mcp_tg_…3456',
        createdAt: Date.now(),
      }),
    );

    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tgCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
    };

    try {
      const connectRes = await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 10,
            message: {
              message_id: 42,
              chat: { id: 777001, type: 'private' },
              text: `/connect ${mcpToken}`,
            },
          }),
        },
        env,
      );
      assert.equal(connectRes.status, 200);
      assert.equal(tgCalls[0]?.method, 'deleteMessage');
      assert.equal(tgCalls[0]?.body.message_id, 42);
      assert.equal(tgCalls[1]?.method, 'sendMessage');
      assert.match(String(tgCalls[1]?.body.text), /Иванов Иван/);

      const statusRes = await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 11,
            message: {
              message_id: 43,
              chat: { id: 777001, type: 'private' },
              text: '/status',
            },
          }),
        },
        env,
      );
      assert.equal(statusRes.status, 200);
      assert.equal(tgCalls[2]?.method, 'sendMessage');
      assert.match(String(tgCalls[2]?.body.text), /etis_mcp_tg_…3456/);

      const logoutRes = await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 12,
            message: {
              message_id: 44,
              chat: { id: 777001, type: 'private' },
              text: '/logout',
            },
          }),
        },
        env,
      );
      assert.equal(logoutRes.status, 200);
      assert.equal(tgCalls[3]?.method, 'sendMessage');
      assert.match(String(tgCalls[3]?.body.text), /отвязан/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('rate-limits spam bursts per chat and suppresses repeated warnings', async () => {
    clearTgSpamStateForTests();
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tgCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
    };

    try {
      for (let i = 0; i < 12; i++) {
        const res = await app.request(
          'http://localhost/api/tg/webhook',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
            },
            body: JSON.stringify({
              update_id: 100 + i,
              message: {
                message_id: 100 + i,
                chat: { id: 888002, type: 'private' },
                text: '/help',
              },
            }),
          },
          env,
        );
        assert.equal(res.status, 200);
      }

      // 8 разрешённых ответов + 1 предупреждение, остальные 3 спам-запроса тихо отброшены
      assert.equal(tgCalls.length, 9);
      assert.match(String(tgCalls[8]?.body.text), /Слишком много запросов/);
      assert.doesNotMatch(String(tgCalls[0]?.body.text), /Пропуски/);
    } finally {
      globalThis.fetch = origFetch;
      clearTgSpamStateForTests();
    }
  });

  it('toggles scheduled digest mode via /digest and callback button', async () => {
    clearTgSpamStateForTests();
    const mcpToken = 'etis_mcp_tg_digest_test_12345678';
    const hash = await sha256Hex(mcpToken);
    await kvPut(
      undefined,
      `mcp:token:${hash}`,
      JSON.stringify({
        cookieHeader: 'session_id=dummy',
        studentName: 'Петров Пётр',
        maskedToken: 'etis_mcp_tg_…5678',
        createdAt: Date.now(),
      }),
    );

    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tgCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
    };

    try {
      await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 201,
            message: { message_id: 1, chat: { id: 999003, type: 'private' }, text: `/connect ${mcpToken}` },
          }),
        },
        env,
      );

      await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 202,
            callback_query: {
              id: 'cq-1',
              from: { id: 999003 },
              message: { message_id: 2, chat: { id: 999003, type: 'private' } },
              data: 'tg:digest:set:morning',
            },
          }),
        },
        env,
      );

      const editCall = tgCalls.find((c) => c.method === 'editMessageText');
      assert.ok(editCall);
      assert.match(String(editCall.body.text), /Утром \(08:00 по Перми\)/);
    } finally {
      globalThis.fetch = origFetch;
      clearTgSpamStateForTests();
    }
  });

  it('syncs pair reminders via PUT /api/tg/reminders and delivers them on cron tick', async () => {
    clearTgSpamStateForTests();
    const mcpToken = 'etis_mcp_tg_rem_test_9876543210';
    const hash = await sha256Hex(mcpToken);
    await kvPut(
      undefined,
      `mcp:token:${hash}`,
      JSON.stringify({
        cookieHeader: 'session_id=dummy',
        studentName: 'Сидоров Сидор',
        maskedToken: 'etis_mcp_tg_…3210',
        createdAt: Date.now(),
      }),
    );

    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tgCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
    };

    try {
      await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 301,
            message: { message_id: 1, chat: { id: 555004, type: 'private' }, text: `/connect ${mcpToken}` },
          }),
        },
        env,
      );

      const fireAt = Date.now() + 2 * 60_000;
      const syncRes = await app.request(
        'http://localhost/api/tg/reminders',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `etis_session=session_id%3Ddummy; etis_mcp_ref=${hash}`,
          },
          body: JSON.stringify({
            reminders: [
              {
                id: 'rem-pair-1',
                fireAt,
                dueLabel: '09.12 09:45',
                subject: 'Алгебра',
                text: 'Взять тетрадь',
                isPairReminder: true,
              },
            ],
          }),
        },
        env,
      );
      assert.equal(syncRes.status, 200);
      const syncJson = (await syncRes.json()) as { ok: boolean; data: { connected: boolean; synced: number } };
      assert.equal(syncJson.data.connected, true);
      assert.equal(syncJson.data.synced, 1);

      const delivery = await runTelegramScheduledReminders(env, fireAt + 5_000);
      assert.equal(delivery.sent, 1);
      const sentMsg = tgCalls.find((c) => c.method === 'sendMessage' && String(c.body.text).includes('Алгебра'));
      assert.ok(sentMsg);
      assert.match(String(sentMsg.body.text), /Напоминание о паре/);
      assert.match(String(sentMsg.body.text), /Взять тетрадь/);
    } finally {
      globalThis.fetch = origFetch;
      clearTgSpamStateForTests();
    }
  });

  it('binds admin chat via /admin <key> and sends crash alerts with cooldown', async () => {
    clearTgSpamStateForTests();
    const adminKey = 'ABCDE-12345-FGHIJ-67890-KLMNO';
    const adminHash = await sha256Hex('ABCDE12345FGHIJ67890KLMNO');

    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      tgCalls.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
      ADMIN_KEY_HASH: adminHash,
    };

    try {
      const bindRes = await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 401,
            message: { message_id: 77, chat: { id: 111222, type: 'private' }, text: `/admin ${adminKey}` },
          }),
        },
        env,
      );
      assert.equal(bindRes.status, 200);
      assert.equal(tgCalls[0]?.method, 'deleteMessage');
      assert.match(String(tgCalls[1]?.body.text), /Уведомления о крашах/);

      const crashPayload = JSON.stringify({
        kind: 'runtime',
        message: 'TypeError: Cannot read properties of undefined',
        stack: 'TypeError: boom\n    at TimetableView.tsx:42',
        route: '/app/schedule',
        platform: 'iOS · Safari · 390×844',
      });

      const r1 = await app.request(
        'http://localhost/api/telemetry/crash',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: crashPayload },
        env,
      );
      assert.equal(r1.status, 200);

      // Повторный тот же краш в пределах 10 мин не должен дублировать алерт
      const r2 = await app.request(
        'http://localhost/api/telemetry/crash',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: crashPayload },
        env,
      );
      assert.equal(r2.status, 200);

      const crashAlerts = tgCalls.filter(
        (c) => c.method === 'sendMessage' && String(c.body.text).includes('Краш ЕТИС EVOLVED'),
      );
      assert.equal(crashAlerts.length, 1);
      assert.match(String(crashAlerts[0]?.body.text), /TimetableView\.tsx:42/);
    } finally {
      globalThis.fetch = origFetch;
      clearTgSpamStateForTests();
    }
  });

  it('builds dynamic digest keyboard based on detected changes with Menu always present', () => {
    // Без изменений — только Меню
    assert.deepEqual(buildDigestResultKeyboard({ hasAnyChanges: false }), [
      [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
    ]);
    assert.deepEqual(buildDigestResultKeyboard({ hasAnyChanges: true, isFirstBaseline: true }), [
      [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
    ]);

    // 1 изменение (оценки) — Оценки + Меню в одном ряду
    assert.deepEqual(
      buildDigestResultKeyboard({
        hasAnyChanges: true,
        marksChanges: [{ subject: 'Алгебра' }],
      }),
      [
        [
          { text: '📊 Оценки', callback_data: 'tg:marks:current:0' },
          { text: '🏠 Меню', callback_data: 'tg:menu' },
        ],
      ],
    );

    // 2 изменения (расписание + объявления) — 2 кнопки в ряду, Меню снизу
    assert.deepEqual(
      buildDigestResultKeyboard({
        hasAnyChanges: true,
        scheduleChanges: [{ subject: 'Физика' }],
        newAnnounces: [{ subject: 'Новость' }],
      }),
      [
        [
          { text: '🗓 Расписание', callback_data: 'tg:week:0' },
          { text: '📢 Объявления', callback_data: 'tg:announces:1:0' },
        ],
        [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
      ],
    );

    // Все 4 изменения — 2×2 + Меню снизу
    assert.deepEqual(
      buildDigestResultKeyboard({
        hasAnyChanges: true,
        marksChanges: [{}],
        scheduleChanges: [{}],
        newAnnounces: [{}],
        newMessages: [{}],
      }),
      [
        [
          { text: '📊 Оценки', callback_data: 'tg:marks:current:0' },
          { text: '🗓 Расписание', callback_data: 'tg:week:0' },
        ],
        [
          { text: '📢 Объявления', callback_data: 'tg:announces:1:0' },
          { text: '💬 Сообщения', callback_data: 'tg:messages:1:1:0' },
        ],
        [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
      ],
    );
  });

  it('handles notifications menu (instant toggle, digest weekend skip) and skips digest on weekends', async () => {
    clearTgSpamStateForTests();
    const origFetch = globalThis.fetch;
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.telegram.org/bot')) {
        const method = url.split('/').pop() ?? '';
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        tgCalls.push({ method, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const mcpToken = 'etis_mcp_notif_test_token_1234567890';
    const hash = await sha256Hex(mcpToken);
    await kvPut(undefined, `mcp:token:${hash}`, JSON.stringify({
      cookieHeader: 'session_id=dummy',
      studentName: 'Тестов Студент',
      maskedToken: 'etis_mcp_not…7890',
      createdAt: Date.now(),
    }));

    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_WEBHOOK_SECRET: 'expected-secret',
    };

    const sendCb = async (updateId: number, data: string) =>
      app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: updateId,
            callback_query: {
              id: `cb-${updateId}`,
              from: { id: 555099 },
              message: { message_id: 10, chat: { id: 555099, type: 'private' } },
              data,
            },
          }),
        },
        env,
      );

    try {
      await app.request(
        'http://localhost/api/tg/webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': 'expected-secret',
          },
          body: JSON.stringify({
            update_id: 900,
            message: { message_id: 1, chat: { id: 555099, type: 'private' }, text: `/connect ${mcpToken}` },
          }),
        },
        env,
      );

      // 1. Открываем меню Уведомлений и включаем «Мгновенно»
      await sendCb(901, 'tg:notif');
      await sendCb(902, 'tg:notif:instant:toggle');
      const instantEdit = tgCalls.filter((c) => c.method === 'editMessageText').pop();
      assert.match(String(instantEdit?.body.text), /Мгновенно.*Включено/);

      // 2. Включаем утреннюю сводку и «Без выходных (Сб–Вс)»
      await sendCb(903, 'tg:digest:set:morning');
      await sendCb(904, 'tg:digest:weekends:toggle');
      const digestEdit = tgCalls.filter((c) => c.method === 'editMessageText').pop();
      assert.match(String(digestEdit?.body.text), /Не присылать/);

      // 3. Проверяем, что в субботу 08:00 по Перми (2026-12-12 03:00 UTC) сводка для чата 555099 пропускается
      const satMorningPerm = Date.parse('2026-12-12T03:00:00.000Z');
      await runTelegramScheduledDigest(env, satMorningPerm);
      const sentToSkippedChat = tgCalls.filter(
        (c) =>
          c.method === 'sendMessage' &&
          c.body.chat_id === 555099 &&
          String(c.body.text).includes('Утренняя сводка'),
      );
      assert.equal(sentToSkippedChat.length, 0);
    } finally {
      globalThis.fetch = origFetch;
      clearTgSpamStateForTests();
    }
  });
});
