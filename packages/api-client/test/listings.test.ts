import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  createListing,
  listMyListings,
  pauseListing,
  publishListing,
  removeListing,
  updateListing,
  updateListingStock,
} from '../src/listings.js';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const listing = {
  id: id(10),
  sellerUserId: id(11),
  title: 'Camera',
  description: 'Mirrorless camera',
  category: 'electronics',
  priceMinor: '25000000',
  currency: 'NGN',
  status: 'DRAFT',
  stockQuantity: 2,
  pausedReason: null,
  images: [],
  videoFileId: id(12),
  createdAt: '2026-11-14T08:00:00.000Z',
  updatedAt: '2026-11-14T08:00:00.000Z',
};

const clientFor = (body: unknown) => {
  const urls: string[] = [];
  const bodies: unknown[] = [];
  const fetch = vi.fn((input: URL | RequestInfo, init?: RequestInit) => {
    urls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    bodies.push(init?.body);
    return Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
    );
  });
  return { client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }), urls, bodies };
};

describe('merchant listing endpoints', () => {
  it('uses consumer-scoped listing routes and paginates the seller list', async () => {
    expect(listMyListings).toMatchObject({
      method: 'get',
      path: '/merchant/listings/me',
      scope: 'CONSUMER',
      paginated: 'page',
    });
    for (const [endpoint, suffix] of [
      [publishListing, 'publish'],
      [pauseListing, 'pause'],
      [removeListing, 'remove'],
    ] as const) {
      expect(endpoint).toMatchObject({
        method: 'post',
        path: `/merchant/listings/:id/${suffix}`,
        scope: 'CONSUMER',
        retryable: true,
      });
    }
    expect(createListing).toMatchObject({ method: 'post', path: '/merchant/listings', scope: 'CONSUMER' });
    expect(updateListing).toMatchObject({ method: 'put', path: '/merchant/listings/:id', retryable: true });
    expect(updateListingStock.path).toBe('/merchant/listings/:id/stock');

    const { client, urls } = clientFor({ items: [listing], page: 2, limit: 10, total: 11 });
    const page = await client.call(listMyListings, { query: { page: 2, limit: 10, status: 'DRAFT' } });
    expect(urls[0]).toContain('/merchant/listings/me?');
    expect(urls[0]).toContain('status=DRAFT');
    expect(page.items[0]?.createdAt).toBeInstanceOf(Date);
  });

  it('sends draft creation through the shared request contract and parses the response', async () => {
    const { client, bodies, urls } = clientFor(listing);
    const created = await client.call(createListing, {
      body: {
        title: listing.title,
        description: listing.description,
        category: listing.category,
        priceMinor: listing.priceMinor,
        stockQuantity: listing.stockQuantity,
        images: [{ fileId: id(1) }, { fileId: id(2) }, { fileId: id(3) }],
        videoFileId: listing.videoFileId,
      },
    });
    expect(urls[0]).toContain('/merchant/listings');
    expect(JSON.parse(String(bodies[0]))).toMatchObject({ category: 'electronics', priceMinor: '25000000' });
    expect(created.status).toBe('DRAFT');
  });
});
