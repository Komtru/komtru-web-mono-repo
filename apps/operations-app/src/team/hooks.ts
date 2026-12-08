'use client';

// The queries and writes behind Team & access (T-150).
//
// Browsing is audited: the directory search and a person's page each leave a row in the admin action log.
//
// Every staff read here wants a reason for the admin action log (the platform answers 400 without one).
// Browsing sends a fixed, truthful sentence; the personal-data reveal and every write send the staff
// member's own words. Each hook takes `enabled`, so a viewer who may not make a call never makes the
// one the platform would refuse.
//
// Personal data is fetched by a *mutation*, never a query: a query is cached, refetched on focus and
// persisted by the console's offline cache, and none of those is acceptable for somebody's email.
import {
  approveTwoStep,
  cancelStaffInvitation,
  createStaffInvitation,
  getAdminUser,
  getImpersonation,
  grantStaffRole,
  listApprovals,
  listStaffInvitations,
  rejectApproval,
  revealUserPii,
  revokeStaffRole,
  searchStaffUsers,
  startImpersonation,
  stopImpersonation,
  type AdminUser,
  type AdminUserSummary,
  type Approval,
  type ApprovalState,
  type StaffInvitation,
  type StaffInvitationStatus,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PagedResult } from '../identity/hooks';

const PAGE = 50;
const COUNT_ONLY = 1;
/**
 * Every admin read writes an `admin_action_log` row, and that log is the compliance record. So nothing in
 * Team & access polls: a read is made when a person opens or searches, and is reused for five minutes
 * rather than repeated on every focus. (The rest of the console polls once a minute; this section does not.)
 */
const QUIET_MS = 5 * 60_000;

export const teamKeys = {
  all: ['team'] as const,
  directory: (q: string) => ['team', 'directory', q] as const,
  user: (id: string) => ['team', 'user', id] as const,
  invitations: (status: string) => ['team', 'invitations', status] as const,
  invitationCount: (status: string) => ['team', 'invitation-count', status] as const,
  approvals: (state: string) => ['team', 'approvals', state] as const,
  approvalCount: ['team', 'approval-count'] as const,
  impersonation: ['team', 'impersonation'] as const,
};

/** What the platform's log records for a read made only to find or list. */
export const REASONS = {
  directory: 'Looked someone up in the Team directory',
  person: 'Opened a person’s page in Team & access',
  invitations: 'Read the staff invitations in Team & access',
  approvals: 'Read the approvals in Team & access',
} as const;

interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

const nextPage = <T>(last: Page<T>): number | undefined =>
  last.page * last.limit < last.total ? last.page + 1 : undefined;

function shape<T>(query: {
  data: { pages: Page<T>[] } | undefined;
  hasNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  isFetchingNextPage: boolean;
  isPending: boolean;
  isError: boolean;
  refetch: () => Promise<unknown>;
}): PagedResult<T> {
  return {
    rows: query.data?.pages.flatMap((page) => page.items) ?? [],
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
    loading: query.isPending,
    failed: query.isError && query.data === undefined,
    retry: () => void query.refetch(),
  };
}

export function useDirectory(q: string, enabled: boolean): PagedResult<AdminUserSummary> {
  const client = useApiClient();
  const term = q.trim();
  const query = useInfiniteQuery({
    queryKey: teamKeys.directory(term),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        searchStaffUsers,
        {
          query: {
            ...(term === '' ? {} : { q: term }),
            reason: REASONS.directory,
            page: pageParam,
            limit: PAGE,
          },
        },
        { signal },
      ),
    getNextPageParam: nextPage,
    staleTime: QUIET_MS,
  });
  return shape(query);
}

export function useAdminUser(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery<AdminUser>({
    queryKey: teamKeys.user(id),
    enabled,
    queryFn: ({ signal }) =>
      client.call(getAdminUser, { params: { id }, query: { reason: REASONS.person } }, { signal }),
    staleTime: QUIET_MS,
    retry: false,
  });
}

export function useInvitations(
  status: StaffInvitationStatus | '',
  enabled: boolean,
): PagedResult<StaffInvitation> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: teamKeys.invitations(status),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listStaffInvitations,
        {
          query: {
            ...(status === '' ? {} : { status }),
            reason: REASONS.invitations,
            page: pageParam,
            limit: PAGE,
          },
        },
        { signal },
      ),
    getNextPageParam: nextPage,
    staleTime: QUIET_MS,
  });
  return shape(query);
}

/** One count for a card: a one-row page carries the platform's own total. */
export function useInvitationCount(status: StaffInvitationStatus | '', enabled: boolean): number | undefined {
  const client = useApiClient();
  const query = useQuery({
    queryKey: teamKeys.invitationCount(status),
    enabled,
    queryFn: ({ signal }) =>
      client.call(
        listStaffInvitations,
        {
          query: {
            ...(status === '' ? {} : { status }),
            reason: REASONS.invitations,
            page: 1,
            limit: COUNT_ONLY,
          },
        },
        { signal },
      ),
    staleTime: QUIET_MS,
  });
  return query.data?.total;
}

export function useApprovals(state: ApprovalState, enabled: boolean): PagedResult<Approval> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: teamKeys.approvals(state),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listApprovals,
        { query: { status: state, reason: REASONS.approvals, page: pageParam, limit: PAGE } },
        { signal },
      ),
    getNextPageParam: nextPage,
    staleTime: QUIET_MS,
  });
  return shape(query);
}

export function usePendingApprovalCount(enabled: boolean): number | undefined {
  const client = useApiClient();
  const query = useQuery({
    queryKey: teamKeys.approvalCount,
    enabled,
    queryFn: ({ signal }) =>
      client.call(
        listApprovals,
        { query: { status: 'PENDING', reason: REASONS.approvals, page: 1, limit: COUNT_ONLY } },
        { signal },
      ),
    staleTime: QUIET_MS,
  });
  return query.data?.total;
}

export function useImpersonation(enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.impersonation,
    enabled,
    queryFn: ({ signal }) => client.call(getImpersonation, {}, { signal }),
    staleTime: QUIET_MS,
    retry: false,
  });
}

type Client = ReturnType<typeof useApiClient>;

/** The writes. Each answers with what the platform said, so a screen can tell "granted" from "waiting". */
export const teamCalls = {
  grantRole: (
    client: Client,
    vars: { userId: string; roleCode: string; reason: string; expiresAt?: string },
  ) =>
    client.call(grantStaffRole, {
      params: { id: vars.userId },
      body: {
        roleCode: vars.roleCode,
        reason: vars.reason,
        ...(vars.expiresAt === undefined ? {} : { expiresAt: vars.expiresAt }),
      },
    }),
  revokeRole: (client: Client, vars: { userId: string; roleCode: string; reason: string }) =>
    client.call(revokeStaffRole, {
      params: { id: vars.userId, roleCode: vars.roleCode },
      body: { reason: vars.reason },
    }),
  invite: (
    client: Client,
    vars: { email: string; roleCode: string; reason: string; grantExpiresAt?: string },
  ) =>
    client.call(createStaffInvitation, {
      body: {
        email: vars.email,
        roleCode: vars.roleCode,
        reason: vars.reason,
        ...(vars.grantExpiresAt === undefined ? {} : { grantExpiresAt: vars.grantExpiresAt }),
      },
    }),
  cancelInvitation: (client: Client, vars: { invitationId: string; reason: string }) =>
    client.call(cancelStaffInvitation, {
      params: { invitationId: vars.invitationId },
      body: { reason: vars.reason },
    }),
  approve: (client: Client, vars: { approvalId: string; reason: string; identityChallengeRef?: string }) =>
    client.call(approveTwoStep, {
      params: { approvalId: vars.approvalId },
      body: {
        reason: vars.reason,
        ...(vars.identityChallengeRef === undefined
          ? {}
          : { identityChallengeRef: vars.identityChallengeRef }),
      },
    }),
  reject: (client: Client, vars: { approvalId: string; reason: string }) =>
    client.call(rejectApproval, { params: { approvalId: vars.approvalId }, body: { reason: vars.reason } }),
  startImpersonation: (client: Client, vars: { subjectUserId: string; reason: string }) =>
    client.call(startImpersonation, { body: vars }),
  stopImpersonation: (client: Client, _vars: Record<string, never>) => client.call(stopImpersonation, {}),
  revealPii: (client: Client, vars: { userId: string; reason: string }) =>
    client.call(revealUserPii, { params: { id: vars.userId }, query: { reason: vars.reason } }),
};

export function useTeamAction<Vars, Output>(run: (client: Client, vars: Vars) => Promise<Output>) {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => run(client, vars),
    onSettled: () => queries.invalidateQueries({ queryKey: teamKeys.all }),
  });
}

/** The reveal does not touch the team caches: it reads, and nothing it returns is kept. */
export function useReveal() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (vars: { userId: string; reason: string }) => teamCalls.revealPii(client, vars),
  });
}
