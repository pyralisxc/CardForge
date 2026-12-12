import { beforeEach, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ verify: vi.fn(), billing: vi.fn(), profiles: vi.fn(), update: vi.fn(), activity: vi.fn(), sub: { update: vi.fn(), cancel: vi.fn() } }));
vi.mock('@clerk/backend/webhooks', () => ({ verifyWebhook: f.verify }));
vi.mock('stripe', () => ({ default: class { subscriptions = f.sub; } }));
vi.mock('@/features/billing/server', () => ({ discoverAccountBilling: f.billing }));
vi.mock('@/features/contributor-access/server', () => ({ fetchContributorProfileRows: f.profiles, updateContributorProfileControl: f.update }));
vi.mock('@/features/owner/server/ownerActivityStore', () => ({ recordOwnerActivity: f.activity }));
const alerts = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/infrastructure/observability/operationalAlerts', () => ({ scheduleOperationalErrorReport: alerts.schedule }));
import { processClerkWebhook } from '@/features/owner/server/clerkUserDeletedWebhook';

const req = () => new Request('https://x.invalid/api/clerk/webhook', { method: 'POST', body: '{}' });
const sub = (id: string, status: string) => ({ id, status, customerId: 'cus_1', endsAtPeriodEnd: false, livemode: false, purpose: 'x', offering: null });
beforeEach(() => {
  vi.resetAllMocks();
  process.env.CLERK_WEBHOOK_SIGNING_SECRET = 'whsec_test'; process.env.STRIPE_SECRET_KEY = 'sk_test';
  f.verify.mockResolvedValue({ type: 'user.deleted', data: { id: 'user_1', deleted: true } });
  f.billing.mockResolvedValue({ state: 'clear', endingSubscriptions: [] });
  f.profiles.mockResolvedValue([{ clerk_user_id: 'user_1', monthly_submission_limit_override: null, monthly_published_requirement_override: null, owner_note: '' }]);
  f.update.mockResolvedValue(undefined); f.activity.mockResolvedValue(true);
});

it('rejects a bad signature without touching Stripe or Supabase', async () => {
  f.verify.mockRejectedValue(new Error('bad sig'));
  expect((await processClerkWebhook(req())).status).toBe(400);
  expect(f.billing).not.toHaveBeenCalled(); expect(f.update).not.toHaveBeenCalled();
  expect(alerts.schedule).toHaveBeenCalledWith(expect.objectContaining({ source: 'webhook', code: 'clerk_webhook_signature_invalid', status: 400 }));
});
it('is unavailable when the signing secret is missing', async () => {
  delete process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  expect((await processClerkWebhook(req())).status).toBe(503);
  expect(f.verify).not.toHaveBeenCalled();
  expect(alerts.schedule).toHaveBeenCalledWith(expect.objectContaining({ code: 'clerk_webhook_unconfigured', status: 503 }));
});
it('acknowledges and ignores other event types', async () => {
  f.verify.mockResolvedValue({ type: 'user.created', data: { id: 'user_1' } });
  expect((await processClerkWebhook(req())).status).toBe(200);
  expect(f.billing).not.toHaveBeenCalled();
});
it('deactivates the retained profile and leaves Stripe alone when nothing is billable', async () => {
  const res = await processClerkWebhook(req());
  expect(res.status).toBe(200);
  expect(f.update).toHaveBeenCalledWith(expect.objectContaining({ contributorId: 'user_1', status: 'inactive' }));
  expect(f.sub.update).not.toHaveBeenCalled(); expect(f.sub.cancel).not.toHaveBeenCalled(); expect(f.activity).not.toHaveBeenCalled();
});
it('ends open subscriptions at period end, cancels unpaid ones, and flags the owner; never refunds', async () => {
  f.billing.mockResolvedValue({ state: 'live', endingSubscriptions: [], blocking: [sub('sub_a', 'active'), sub('sub_b', 'unpaid')] });
  const res = await processClerkWebhook(req());
  expect(res.status).toBe(200);
  expect(f.sub.update).toHaveBeenCalledExactlyOnceWith('sub_a', { cancel_at_period_end: true });
  expect(f.sub.cancel).toHaveBeenCalledExactlyOnceWith('sub_b');
  expect(f.activity).toHaveBeenCalledWith(expect.objectContaining({ action: 'people.account.deleted_in_clerk', targetId: 'user_1', outcome: 'partial' }));
});
it('answers 5xx so Clerk retries when billing cannot be verified, and does no cleanup', async () => {
  f.billing.mockResolvedValue({ state: 'unknown', reason: 'provider_unavailable' });
  expect((await processClerkWebhook(req())).status).toBe(500);
  expect(f.update).not.toHaveBeenCalled(); expect(f.sub.update).not.toHaveBeenCalled();
});
it('is idempotent: a replay after Stripe already ends the subscription changes nothing in Stripe', async () => {
  f.billing.mockResolvedValue({ state: 'clear', endingSubscriptions: [sub('sub_a', 'active')] });
  const res = await processClerkWebhook(req());
  expect(res.status).toBe(200);
  expect(f.sub.update).not.toHaveBeenCalled(); expect(f.activity).not.toHaveBeenCalled();
});
it('answers 5xx when the Stripe update fails', async () => {
  f.billing.mockResolvedValue({ state: 'live', endingSubscriptions: [], blocking: [sub('sub_a', 'active')] });
  f.sub.update.mockRejectedValue(new Error('stripe down'));
  expect((await processClerkWebhook(req())).status).toBe(500);
});
