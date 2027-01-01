// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListingEditor } from '../src/listings/ListingEditor';
import { ListingsScreen } from '../src/listings/ListingsScreen';
import { electronics, id } from './support/trade';

const hooks = vi.hoisted(() => ({
  useApiClient: vi.fn(),
  useCreateListing: vi.fn(),
  useMyListing: vi.fn(),
  useMyListings: vi.fn(),
  usePauseListing: vi.fn(),
  usePublishListing: vi.fn(),
  useRemoveListing: vi.fn(),
  useTradeStandards: vi.fn(),
  useUpdateListing: vi.fn(),
  useUpdateListingStock: vi.fn(),
}));
vi.mock('@komtru/api-client/react', () => hooks);

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const listing = {
  id: id(80),
  sellerUserId: id(81),
  title: 'Atlas bicycle',
  description: 'Blue commuter bicycle',
  category: 'electronics',
  priceMinor: '45200000',
  currency: 'NGN',
  status: 'ACTIVE',
  stockQuantity: 3,
  pausedReason: null,
  images: [],
  videoFileId: null,
  createdAt: '2026-11-09T09:00:00.000Z',
  updatedAt: '2026-11-09T09:00:00.000Z',
};

beforeEach(() => {
  for (const hook of Object.values(hooks)) hook.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
});
afterEach(cleanup);

describe('merchant listings', () => {
  it('keeps uncertified sellers out of listing management without making an API request', () => {
    render(<ListingsScreen certifiedMerchant={false} />);

    expect(screen.getByRole('heading', { name: 'Merchant certification required' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Get merchant status' }).getAttribute('href')).toBeTruthy();
    expect(hooks.useMyListings).not.toHaveBeenCalled();
  });

  it('shows tracked stock and sends a zero-stock update when marked sold out', () => {
    const updateStock = {
      mutate: vi.fn<(variables: { id: string; body: { stockQuantity: number } }) => void>(),
      isPending: false,
    };
    hooks.useMyListings.mockReturnValue({
      isPending: false,
      isError: false,
      data: { items: [listing] },
      refetch: vi.fn(),
    });
    hooks.usePauseListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    hooks.useRemoveListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    hooks.useUpdateListingStock.mockReturnValue(updateStock);
    render(<ListingsScreen certifiedMerchant />);

    expect(screen.getByText('Atlas bicycle')).toBeTruthy();
    expect(screen.getByText('3 in stock · active')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark sold out' }));

    expect(updateStock.mutate.mock.calls[0]?.[0]).toEqual({
      id: listing.id,
      body: { stockQuantity: 0 },
    });
  });

  it('requires listing media before creating a draft', () => {
    const create = { mutate: vi.fn(), isPending: false };
    hooks.useApiClient.mockReturnValue({});
    hooks.useTradeStandards.mockReturnValue({
      isPending: false,
      isError: false,
      data: [electronics],
      refetch: vi.fn(),
    });
    hooks.useCreateListing.mockReturnValue(create);
    hooks.useUpdateListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    hooks.usePublishListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    hooks.usePauseListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    hooks.useRemoveListing.mockReturnValue({ mutate: vi.fn(), isPending: false });
    render(<ListingEditor certifiedMerchant />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Atlas bicycle' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Blue commuter bicycle' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'electronics' } });
    fireEvent.change(screen.getByLabelText('Price (NGN)'), { target: { value: '452000.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(screen.getByRole('alert').textContent).toContain('Add at least 3 photos');
    expect(create.mutate).not.toHaveBeenCalled();
  });
});
