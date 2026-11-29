import { ApiError } from '../../../platform/errors.js';

export const notFound = (what: string): ApiError => new ApiError(404, 'NOT_FOUND', `No such ${what}`);

export const conflict = (title: string, detail?: string): ApiError =>
  new ApiError(409, 'CONFLICT', title, detail);

export const invalidTransition = (title: string, detail?: string): ApiError =>
  new ApiError(409, 'INVALID_TRANSITION', title, detail);

export const forbidden = (title: string, detail?: string): ApiError =>
  new ApiError(403, 'FORBIDDEN', title, detail);

export const invalid = (path: string, message: string): ApiError =>
  new ApiError(422, 'VALIDATION_FAILED', 'Check the details and try again', undefined, [{ path, message }]);
