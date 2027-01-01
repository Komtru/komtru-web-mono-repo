import { pagedSchema } from '@komtru/shared-types';
import {
  merchantListingCreateSchema,
  merchantListingSchema,
  merchantListingStatusSchema,
  merchantListingStockSchema,
  merchantListingUpdateSchema,
} from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

const listingParams = z.object({ id: z.uuid() });
const emptyBody = z.strictObject({});
const listingPage = z.object({
  page: z.int().min(1).optional(),
  limit: z.int().min(1).max(100).optional(),
  status: merchantListingStatusSchema.optional(),
});

export const listMyListings = defineEndpoint({
  method: 'get',
  path: '/merchant/listings/me',
  scope: 'CONSUMER',
  paginated: 'page',
  schema: { query: listingPage, response: pagedSchema(merchantListingSchema) },
});

export const getMyListing = defineEndpoint({
  method: 'get',
  path: '/merchant/listings/:id',
  scope: 'CONSUMER',
  schema: { params: listingParams, response: merchantListingSchema },
});

export const createListing = defineEndpoint({
  method: 'post',
  path: '/merchant/listings',
  scope: 'CONSUMER',
  schema: { body: merchantListingCreateSchema, response: merchantListingSchema },
});

export const updateListing = defineEndpoint({
  method: 'put',
  path: '/merchant/listings/:id',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: listingParams, body: merchantListingUpdateSchema, response: merchantListingSchema },
});

export const updateListingStock = defineEndpoint({
  method: 'put',
  path: '/merchant/listings/:id/stock',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: listingParams, body: merchantListingStockSchema, response: merchantListingSchema },
});

const listingAction = (action: 'publish' | 'pause' | 'remove') =>
  defineEndpoint({
    method: 'post',
    path: `/merchant/listings/:id/${action}`,
    scope: 'CONSUMER',
    retryable: true,
    schema: { params: listingParams, body: emptyBody, response: merchantListingSchema },
  });

export const publishListing = listingAction('publish');
export const pauseListing = listingAction('pause');
export const removeListing = listingAction('remove');
