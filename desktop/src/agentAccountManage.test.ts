import { describe, expect, it, vi } from 'vitest';
import { accountManageRequest, requestAccountManage } from './agentAccountManage';

describe('agentAccountManage', () => {
  it('accepts valid pool actions and rejects disallowed restart actions or malformed recordIds', () => {
    expect(accountManageRequest.safeParse({ action: 'list' }).success).toBe(true);
    expect(accountManageRequest.safeParse({ action: 'usage', recordId: 'a'.repeat(64) }).success).toBe(true);
    expect(accountManageRequest.safeParse({ action: 'usage', recordId: 'short' }).success).toBe(false);
    expect(accountManageRequest.safeParse({ action: 'switch', recordId: 'a'.repeat(64) }).success).toBe(false);
    expect(accountManageRequest.safeParse({ action: 'webLogin' }).success).toBe(false);
    expect(accountManageRequest.safeParse({
      action: 'consumeResetCredit',
      recordId: 'a'.repeat(64),
      creditId: 'card-1',
      redeemRequestId: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(true);
    expect(accountManageRequest.safeParse({
      action: 'consumeResetCredit',
      recordId: 'a'.repeat(64),
      redeemRequestId: 'not-a-uuid',
    }).success).toBe(false);
  });

  it('sends bearer-authenticated POST requests and surfaces failed replies', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', accounts: [] }), { status: 200 }),
    );
    const ok = await requestAccountManage(fetchMock as never, 'http://127.0.0.1:4319/shale/v1/', 'sec', { action: 'list' });
    expect(ok.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:4319/shale/v1/accounts',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer sec' }),
      }),
    );

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'failed', message: 'boom' }), { status: 200 }),
    );
    await expect(
      requestAccountManage(fetchMock as never, 'http://127.0.0.1:4319/shale/v1/', 'sec', { action: 'list' }),
    ).rejects.toThrow('boom');
  });
});
