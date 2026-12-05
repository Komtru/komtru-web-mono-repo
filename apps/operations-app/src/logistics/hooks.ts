'use client';

// The queries and the two writes behind the console's Logistics section (T-149).
//
// Only four reads exist on the staff side, and every one of them needs `logistics.manage`; each hook
// takes `enabled` so a viewer who may not open the section never makes the call the platform would
// refuse. Lists are numbered-page infinite queries, refetched once a minute like every other console
// list: a package moves while a reader is looking at it, and the courier portal is what moves it.
import {
  getAdminLogisticsPackage,
  listAdminLogisticsPackages,
  listLogisticsCompanies,
  listLogisticsCompanyMembers,
  onboardLogisticsCompany,
  updateLogisticsCompany,
  type LogisticsCompany,
  type LogisticsMember,
  type LogisticsPackage,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { type PackageStatus } from '@komtru/shared-types';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { REFRESH_MS } from '../cases/hooks';
import type { PagedResult } from '../identity/hooks';

const PAGE = 50;
/** One row is enough to read a total out of, and the counts above the list are only totals. */
const COUNT_ONLY = 1;

export type CompanyStatus = LogisticsCompany['status'];

export interface PackageFilters {
  status: PackageStatus | '';
  companyId: string;
  requestedFrom: string;
  requestedTo: string;
}

export const logisticsKeys = {
  all: ['logistics'] as const,
  companies: (status: string) => ['logistics', 'companies', status] as const,
  companyCount: (status: string) => ['logistics', 'company-count', status] as const,
  company: (id: string) => ['logistics', 'company', id] as const,
  members: (id: string) => ['logistics', 'members', id] as const,
  packages: (filters: PackageFilters) =>
    [
      'logistics',
      'packages',
      filters.status,
      filters.companyId,
      filters.requestedFrom,
      filters.requestedTo,
    ] as const,
  package: (id: string) => ['logistics', 'package', id] as const,
};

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

export function useLogisticsCompanies(
  status: CompanyStatus | '',
  enabled: boolean,
): PagedResult<LogisticsCompany> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: logisticsKeys.companies(status),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listLogisticsCompanies,
        { query: { ...(status === '' ? {} : { status }), page: pageParam, limit: PAGE } },
        { signal },
      ),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return shape(query);
}

/**
 * One count for the row above the list. The platform returns a total with every page, so a one-row
 * page is the cheapest exact answer; counting the rows on screen would say "2 of 50 loaded".
 */
export function useCompanyCount(status: CompanyStatus | '', enabled: boolean): number | undefined {
  const client = useApiClient();
  const query = useQuery({
    queryKey: logisticsKeys.companyCount(status),
    enabled,
    queryFn: ({ signal }) =>
      client.call(
        listLogisticsCompanies,
        { query: { ...(status === '' ? {} : { status }), page: 1, limit: COUNT_ONLY } },
        { signal },
      ),
    refetchInterval: REFRESH_MS,
  });
  return query.data?.total;
}

/**
 * One company — by walking the list, because **the platform has no `GET /admin/logistics/companies/:id`**.
 * A partner page reached by a pasted link has to work, so this pages until it finds the row or the
 * list ends, and answers `null` rather than inventing a 404 the platform never sent.
 */
export function useLogisticsCompany(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: logisticsKeys.company(id),
    enabled,
    queryFn: async ({ signal }): Promise<LogisticsCompany | null> => {
      for (let page = 1; ; page += 1) {
        const answer = await client.call(
          listLogisticsCompanies,
          { query: { page, limit: PAGE } },
          { signal },
        );
        const found = answer.items.find((company) => company.id === id);
        if (found !== undefined) return found;
        if (page * answer.limit >= answer.total) return null;
      }
    },
    retry: false,
  });
}

export function useCompanyMembers(id: string, enabled: boolean): PagedResult<LogisticsMember> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: logisticsKeys.members(id),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listLogisticsCompanyMembers,
        { params: { id }, query: { page: pageParam, limit: PAGE } },
        { signal },
      ),
    getNextPageParam: nextPage,
  });
  return shape(query);
}

export function useAdminPackages(filters: PackageFilters, enabled: boolean): PagedResult<LogisticsPackage> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: logisticsKeys.packages(filters),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listAdminLogisticsPackages,
        {
          query: {
            ...(filters.status === '' ? {} : { status: filters.status }),
            ...(filters.companyId === '' ? {} : { companyId: filters.companyId }),
            ...(filters.requestedFrom === '' ? {} : { requestedFrom: filters.requestedFrom }),
            ...(filters.requestedTo === '' ? {} : { requestedTo: filters.requestedTo }),
            page: pageParam,
            limit: PAGE,
          },
        },
        { signal },
      ),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return shape(query);
}

export function useAdminPackage(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: logisticsKeys.package(id),
    enabled,
    queryFn: ({ signal }) => client.call(getAdminLogisticsPackage, { params: { id } }, { signal }),
    retry: false,
    refetchInterval: REFRESH_MS,
  });
}

type Client = ReturnType<typeof useApiClient>;

/** The two staff writes. Both touch the company only; the pipeline is the courier's, not ours. */
export const logisticsCalls = {
  onboard: (client: Client, vars: { name: string; initialPoc: { email: string } | { phone: string } }) =>
    client.call(onboardLogisticsCompany, { body: vars }),
  update: (client: Client, vars: { id: string; name?: string; status?: CompanyStatus }) =>
    client.call(updateLogisticsCompany, {
      params: { id: vars.id },
      body: {
        ...(vars.name === undefined ? {} : { name: vars.name }),
        ...(vars.status === undefined ? {} : { status: vars.status }),
      },
    }),
};

export function useLogisticsAction<Vars, Output>(run: (client: Client, vars: Vars) => Promise<Output>) {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => run(client, vars),
    onSettled: () => queries.invalidateQueries({ queryKey: logisticsKeys.all }),
  });
}
