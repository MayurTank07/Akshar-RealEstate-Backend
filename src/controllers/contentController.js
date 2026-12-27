import { reviewContentSchema } from "../validators/reviewContent.js";
import { legacyTestimonials } from "../config/legacyTestimonials.js";
import { SiteContent } from "../models/SiteContent.js";
import { siteContentDefaults } from "../config/siteDefaults.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { deleteLocalVideoFile, localVideoPublicPath } from "../utils/localVideoStorage.js";

function isPlainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function mergeMissingDefaults(defaultValue, currentValue) {
  if (!isPlainObject(defaultValue) || !isPlainObject(currentValue)) {
    return currentValue === undefined || currentValue === null ? defaultValue : currentValue;
  }
  return Object.fromEntries(
    Object.entries(defaultValue).map(([key, value]) => [
      key,
      mergeMissingDefaults(value, currentValue[key]),
    ]).concat(
      Object.entries(currentValue).filter(([key]) => !(key in defaultValue))
    )
  );
}

async function ensureDefaultContent() {
  const defaults = await Promise.all(
    siteContentDefaults.map((item) =>
      SiteContent.findOneAndUpdate(
        { key: item.key },
        { $setOnInsert: item },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      )
    )
  );
  await Promise.all(defaults.map((content) => {
    const defaultItem = siteContentDefaults.find((item) => item.key === content.key);
    if (!defaultItem || !isPlainObject(defaultItem.value)) return null;
    const mergedValue = mergeMissingDefaults(defaultItem.value, content.value);
    if (content.key === "homeSectionsContent") {
      const existing = content.value?.testimonials;
      // Replace only the exact untouched starter set, never customised or empty lists.
      if (Array.isArray(existing?.items) && existing.items.length === legacyTestimonials.items.length
        && existing.items.every((item, i) => JSON.stringify(item) === JSON.stringify(legacyTestimonials.items[i]))
        && Object.keys(existing).length === Object.keys(legacyTestimonials).length
        && ["title", "eyebrow", "subtitle"].every(key => existing[key] === legacyTestimonials[key])) {
        mergedValue.testimonials = defaultItem.value.testimonials;
      }
    }
    if (JSON.stringify(mergedValue) === JSON.stringify(content.value)) return null;
    // Do not overwrite an admin edit made after this GET loaded the document.
    return SiteContent.updateOne({ _id: content._id, updatedAt: content.updatedAt }, { $set: { value: mergedValue } });
  }));
}

function uploadedHomeVideoPaths(value) {
  const items = value?.videos?.items;
  if (!Array.isArray(items)) return new Set();
  return new Set(
    items
      .map((item) => localVideoPublicPath(item?.filePath || item?.url || ""))
      .filter(Boolean)
  );
}

export const publicContent = asyncHandler(async (_req, res) => {
  await ensureDefaultContent();
  const content = await SiteContent.find().sort({ section: 1, key: 1 });
  res.set("Cache-Control", "no-store");
  res.json({ success: true, data: content });
});

export const updateContent = asyncHandler(async (req, res) => {
  const content = await SiteContent.findById(req.validated.params.id);
  if (!content) throw new ApiError(404, "Content item not found");
  if (!content.isEditable) throw new ApiError(403, "This content item cannot be edited");

  const staleVideoPaths = [];
  if (content.key === "homeSectionsContent") {
    if (req.validated.body.value?.testimonials !== undefined) {
      req.validated.body.value.testimonials = reviewContentSchema.parse(req.validated.body.value.testimonials);
    }
    const previousPaths = uploadedHomeVideoPaths(content.value);
    const nextPaths = uploadedHomeVideoPaths(req.validated.body.value);
    previousPaths.forEach((filePath) => {
      if (!nextPaths.has(filePath)) staleVideoPaths.push(filePath);
    });
  }

  content.value = req.validated.body.value;
  await content.save();

  await Promise.all(staleVideoPaths.map((filePath) => deleteLocalVideoFile(filePath)));

  res.json({ success: true, data: content });
});
