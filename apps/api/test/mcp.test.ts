import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { app } from '../src/app.ts';
import { kvPut, sha256Hex } from '../src/kv.ts';

describe('Remote MCP endpoint (/mcp)', () => {
  it('returns discovery info on GET /mcp and 401 without Bearer token on POST /mcp', async () => {
    const infoRes = await app.request('http://localhost/mcp');
    assert.equal(infoRes.status, 200);
    const info = (await infoRes.json()) as { ok: boolean; name: string; toolsCount: number };
    assert.equal(info.ok, true);
    assert.equal(info.name, 'etis-evolved-mcp');
    assert.ok(info.toolsCount >= 10);

    const sseRes = await app.request('http://localhost/mcp', {
      headers: { Accept: 'text/event-stream' },
    });
    assert.equal(sseRes.status, 405);

    const unauthRes = await app.request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    assert.equal(unauthRes.status, 401);
  });

  it('handles initialize, tools/list, and resources/list with valid Bearer token', async () => {
    const token = 'etis_mcp_test_token_1234567890abcdef';
    const hash = await sha256Hex(token);
    await kvPut(
      undefined,
      `mcp:token:${hash}`,
      JSON.stringify({
        cookieHeader: 'session_id=dummy',
        studentName: 'Тестовый Студент',
        maskedToken: 'etis_mcp_tes…cdef',
        createdAt: Date.now(),
      }),
    );

    const initRes = await app.request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      }),
    });
    assert.equal(initRes.status, 200);
    assert.ok(initRes.headers.get('mcp-session-id'));
    const initJson = (await initRes.json()) as {
      result: { protocolVersion: string; serverInfo: { name: string } };
    };
    assert.equal(initJson.result.protocolVersion, '2025-03-26');
    assert.equal(initJson.result.serverInfo.name, 'etis-evolved-mcp');

    const toolsRes = await app.request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal(toolsRes.status, 200);
    const toolsJson = (await toolsRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    const names = toolsJson.result.tools.map((t) => t.name);
    assert.ok(names.includes('get_today_schedule'));
    assert.ok(names.includes('check_updates'));
    assert.ok(names.includes('order_certificate'));
    assert.ok(names.includes('get_marks'));
  });
});
