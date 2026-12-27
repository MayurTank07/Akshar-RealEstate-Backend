import { z } from "zod";
const googleUrl = z.string().max(2048).refine(value => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "google.com" || url.hostname.endsWith(".google.com") || ["maps.app.goo.gl", "g.page"].includes(url.hostname));
  } catch { return false; }
}, "Use a valid HTTPS Google review or profile link");
const item = z.object({
  id: z.string().max(100).optional(), name: z.string().trim().min(1).max(100),
  text: z.string().trim().max(2000).optional(), rating: z.coerce.number().min(1).max(5).multipleOf(0.5),
  source: z.enum(["google", "customer"]).optional(), profileUrl: googleUrl.optional(),
  enabled: z.boolean().optional(), isExcerpt: z.boolean().optional(),
}).passthrough().refine(value => value.source !== "google" || Boolean(value.profileUrl), { message: "Google reviews need a source link", path: ["profileUrl"] });
export const reviewContentSchema = z.object({
  enabled: z.boolean().optional(), eyebrow: z.string().max(100).optional(), title: z.string().max(160).optional(),
  titleAccent: z.string().max(160).optional(), subtitle: z.string().max(600).optional(),
  showGoogleSummary: z.boolean().optional(), rating: z.coerce.number().min(1).max(5).optional(),
  totalReviews: z.coerce.number().int().min(0).max(1000000).optional(), profileUrl: googleUrl.optional(),
  checkedAt: z.string().refine(value => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value), "Enter a valid review-check date").optional(),
  items: z.array(item).max(1000),
}).passthrough();
