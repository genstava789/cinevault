import { describe, expect, it } from 'vitest';
import app from '../worker/index';
import type { Env } from '../worker/types';

function createSettingsMockDb(): D1Database {
  const settingsStore = new Map<string, { value: string; updated_at: string }>();
  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async first<T>() {
          if (sql.includes('FROM settings')) {
            const row = settingsStore.get(String(bound[0] ?? ''));
            return (row ? { value: row.value } : null) as T | null;
          }
          return null;
        },
        async run() {
          if (sql.includes('INSERT INTO settings')) {
            settingsStore.set(String(bound[0] ?? ''), {
              value: String(bound[1] ?? ''),
              updated_at: String(bound[2] ?? ''),
            });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
    },
    async batch(stmts: { run: () => Promise<unknown> }[]) {
      return Promise.all(stmts.map((s) => s.run()));
    },
  } as unknown as D1Database;
}

describe('Donation Settings in D1 (/api/settings & /api/config)', () => {
  const env: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'test-jwt-secret',
    DB: createSettingsMockDb(),
  };

  it('persists, validates, and serves donation_url and donation_note from D1', async () => {
    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin', password: 'demo-admin-password' }),
      },
      env
    );
    const { token } = (await loginRes.json()) as { token: string };

    // Reject unsafe javascript: URL
    const badUrlRes = await app.request(
      '/api/settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          donation_url: 'javascript:alert(1)',
        }),
      },
      env
    );
    expect(badUrlRes.status).toBe(400);

    // Save valid donation URL and note
    const saveRes = await app.request(
      '/api/settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          donation_url: 'https://saweria.co/levistream',
          donation_note: 'Dukung biaya server LeviStream.',
        }),
      },
      env
    );
    expect(saveRes.status).toBe(200);
    const saveJson = (await saveRes.json()) as {
      ok: boolean;
      donation_url: string;
      donation_note: string;
    };
    expect(saveJson.ok).toBe(true);
    expect(saveJson.donation_url).toBe('https://saweria.co/levistream');
    expect(saveJson.donation_note).toBe('Dukung biaya server LeviStream.');

    // Public /api/config returns donation fields
    const configRes = await app.request('/api/config', {}, env);
    expect(configRes.status).toBe(200);
    const configJson = (await configRes.json()) as {
      donation_url?: string;
      donation_note?: string;
    };
    expect(configJson.donation_url).toBe('https://saweria.co/levistream');
    expect(configJson.donation_note).toBe('Dukung biaya server LeviStream.');

    // Clearing donation_url removes it cleanly
    const clearRes = await app.request(
      '/api/settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          donation_url: '',
        }),
      },
      env
    );
    expect(clearRes.status).toBe(200);
    const configAfterClear = (await (await app.request('/api/config', {}, env)).json()) as {
      donation_url?: string;
      donation_note?: string;
    };
    expect(configAfterClear.donation_url).toBeUndefined();
    expect(configAfterClear.donation_note).toBe('Dukung biaya server LeviStream.');
  });
});
