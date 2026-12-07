import { z } from 'zod';
import { MAX_TREATY_ARTICLES_PER_SIDE, MAX_TREATY_DAYS, MAX_TREATY_NAME, MAX_TREATY_TRANSFER, TREATY_KINDS, TREATY_RESOURCES, TREATY_STATUSES } from './treaty-rules';

const id = z.number().int().positive();
const epoch = z.number().finite().nonnegative();
export const treatyIdSchema = z.string().regex(/^treaty-(?:legacy-)?[0-9]+$/).max(64);
export const treatyKindSchema = z.enum(TREATY_KINDS);
const provinceId = z.number().int().nonnegative();
const treatyArticle = z.union([
  z.object({ kind: treatyKindSchema }),
  z.object({ kind: z.literal('transfer'), resource: z.enum(TREATY_RESOURCES), amount: id.max(MAX_TREATY_TRANSFER) }),
  z.object({ kind: z.literal('provinceTransfer'), provinceId }),
  z.object({ kind: z.literal('countryTransfer'), countryId: id, provinceIds: z.array(provinceId).max(65_535).optional() }),
]);
const side = z.array(treatyArticle).max(MAX_TREATY_ARTICLES_PER_SIDE);
const treatyArticlesSchema = z.object({ from: side, to: side });
export const treatyTermsSchema = z.object({ name: z.string().trim().max(MAX_TREATY_NAME).optional(),
  articles: treatyArticlesSchema, durationDays: id.max(MAX_TREATY_DAYS) });
export const treatySchema = treatyTermsSchema.extend({
  kind: z.enum([...TREATY_KINDS, 'tradeAccord']).optional(), articles: treatyArticlesSchema.optional(),
  id: treatyIdSchema, fromCountryId: id, toCountryId: id, status: z.enum(TREATY_STATUSES),
  createdAtEpochMs: epoch, createdAtTick: z.number().int().nonnegative(), acceptedAtEpochMs: epoch.optional(),
  endedAtEpochMs: epoch.optional(), amendedFromId: treatyIdSchema.optional(), endedByCountryId: id.optional(),
}).refine(value => value.kind !== undefined || value.articles !== undefined);
export const treatyAssessmentSchema = z.object({ base: z.number().finite(), penaltyPerDay: z.number().nonnegative(), unavailable: z.string().optional() });
export const treatyQuotesSchema = z.object({ articles: z.record(treatyKindSchema, treatyAssessmentSchema), transferScale: z.number().positive(),
  provinceValues: z.record(z.string(), z.number().finite().nonnegative()).optional(),
  protectedProvinceIds: z.array(provinceId).optional(), recipientProvinceCount: z.number().int().nonnegative().optional() });
