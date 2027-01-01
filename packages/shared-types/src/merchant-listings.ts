import { z } from 'zod';

export const MERCHANT_LISTING_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT', 'REMOVED'] as const;
export const merchantListingStatusSchema = z.enum(MERCHANT_LISTING_STATUSES);

export const merchantListingImageSchema = z.strictObject({ fileId: z.uuid() });
const merchantListingImagesSchema = z.array(merchantListingImageSchema).min(3).max(20);
const merchantListingPriceSchema = z.string().regex(/^[1-9]\d{0,18}$/, 'Enter a positive price in kobo');
const merchantListingStockQuantitySchema = z.number().int().min(0).max(2_147_483_647).nullable();

export const merchantListingCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(5_000),
  category: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
  priceMinor: merchantListingPriceSchema,
  stockQuantity: merchantListingStockQuantitySchema,
  images: merchantListingImagesSchema,
  videoFileId: z.uuid(),
});

export const merchantListingUpdateSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(5_000).optional(),
    category: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,40}$/)
      .optional(),
    priceMinor: merchantListingPriceSchema.optional(),
    stockQuantity: merchantListingStockQuantitySchema.optional(),
    images: merchantListingImagesSchema.optional(),
    videoFileId: z.uuid().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'At least one listing field is required');

export const merchantListingStockSchema = z.strictObject({
  stockQuantity: merchantListingStockQuantitySchema,
});

export const merchantListingSchema = z.object({
  id: z.uuid(),
  sellerUserId: z.uuid(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  priceMinor: z.string(),
  currency: z.string(),
  status: merchantListingStatusSchema,
  stockQuantity: z.number().int().nullable(),
  pausedReason: z.string().nullable(),
  images: z.array(z.object({ fileId: z.uuid(), sortOrder: z.number().int().min(0) })),
  videoFileId: z.uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type MerchantListing = z.infer<typeof merchantListingSchema>;
