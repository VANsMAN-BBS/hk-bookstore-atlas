import type { ContributionStatus, ContributionType } from '@hkb/shared';
import { getSupabaseClient } from '@/lib/supabase';
import type { ContributionView } from '@/types/views';

export interface SubmitContributionInput {
  submittedBy: string;
  type: ContributionType;
  targetBookstoreId: string | null;
  targetLocationId: string | null;
  payload: Record<string, unknown>;
}

export type SubmitContributionResult =
  | { ok: true; id: string; status: ContributionStatus }
  | { ok: false; reason: 'not_configured' | 'error'; message: string };

export async function submitContribution(
  input: SubmitContributionInput,
): Promise<SubmitContributionResult> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      reason: 'not_configured',
      message: 'Supabase 尚未設定，暫時未能提交。',
    };
  }
  const { data, error } = await client
    .from('contributions')
    .insert({
      contribution_type: input.type,
      submitted_by: input.submittedBy,
      target_bookstore_id: input.targetBookstoreId,
      target_location_id: input.targetLocationId,
      payload: input.payload,
    })
    .select('id, status')
    .single();
  if (error) {
    return { ok: false, reason: 'error', message: error.message };
  }
  return {
    ok: true,
    id: (data as { id: string; status: ContributionStatus }).id,
    status: (data as { id: string; status: ContributionStatus }).status,
  };
}

export type MyContributionsResult =
  | { ok: true; data: ContributionView[] }
  | { ok: false; reason: 'not_configured' | 'error'; message: string };

interface RawContribution {
  id: string;
  contribution_type: ContributionType;
  status: ContributionStatus;
  target_bookstore_id: string | null;
  target_location_id: string | null;
  payload: Record<string, unknown>;
  review_note: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export async function fetchMyContributions(userId: string): Promise<MyContributionsResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, reason: 'not_configured', message: 'Supabase 尚未設定。' };
  }
  const { data, error } = await client
    .from('contributions')
    .select(
      'id, contribution_type, status, target_bookstore_id, target_location_id, payload, review_note, created_at, updated_at, reviewed_at',
    )
    .eq('submitted_by', userId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) {
    return { ok: false, reason: 'error', message: error.message };
  }
  const rows = (data ?? []) as unknown as RawContribution[];
  return {
    ok: true,
    data: rows.map((row) => ({
      id: row.id,
      type: row.contribution_type,
      status: row.status,
      targetBookstoreId: row.target_bookstore_id,
      targetLocationId: row.target_location_id,
      payload: row.payload,
      reviewNote: row.review_note,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      reviewedAt: row.reviewed_at,
    })),
  };
}
