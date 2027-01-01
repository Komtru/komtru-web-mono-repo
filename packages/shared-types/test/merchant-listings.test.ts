import { describe, expect, it } from 'vitest';
import { merchantListingCreateSchema, merchantListingUpdateSchema } from '../src/merchant-listings.js';

const fileId = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const validCreate = {
  title: 'Camera',
  description: 'Mirrorless camera',
  category: 'electronics',
  priceMinor: '25000000',
  stockQuantity: 2,
  images: [{ fileId: fileId(1) }, { fileId: fileId(2) }, { fileId: fileId(3) }],
  videoFileId: fileId(4),
};

describe('merchant listing media contract', () => {
  it('requires at least three photos and one video to create a listing', () => {
    expect(merchantListingCreateSchema.safeParse(validCreate).success).toBe(true);
    expect(
      merchantListingCreateSchema.safeParse({
        ...validCreate,
        images: validCreate.images.slice(0, 2),
      }).success,
    ).toBe(false);
    const withoutVideo = Object.fromEntries(
      Object.entries(validCreate).filter(([key]) => key !== 'videoFileId'),
    );
    expect(merchantListingCreateSchema.safeParse(withoutVideo).success).toBe(false);
  });

  it('does not allow an edit to clear the required photos', () => {
    expect(merchantListingUpdateSchema.safeParse({ images: [] }).success).toBe(false);
  });
});
