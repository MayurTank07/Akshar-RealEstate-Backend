import assert from "node:assert/strict";
import test from "node:test";
import { Property } from "../src/models/Property.js";
import { applyPropertySeoFields, buildMetaDescription, buildSeoTitle } from "../src/services/propertySeoService.js";

const admin = { role: "admin" };
const demo = {
  location: "Vigagam",
  city: "Ahmedabad",
  slug: "demo-city-map-check",
  seoTitle: "Apartments for Rent in ABC Blg, Gandhinagar | ₹1",
  propertyType: "Apartments",
  listingType: "rent",
  priceAmount: 1,
};

test("editing either saved location field replaces the old title and keeps the URL", async (t) => {
  t.mock.method(Property, "exists", async () => null);
  for (const changes of [{ location: "Viramgam" }, { city: "Viramgam" }]) {
    const updated = await applyPropertySeoFields({ ...demo, ...changes }, { existing: demo, user: admin });
    assert.equal(updated.seoTitle, buildSeoTitle({ ...demo, ...changes }));
    assert.equal(updated.seo.metaTitle, updated.seoTitle);
    assert.equal(updated.slug, demo.slug);
  }
});

test("the generated title survives a repeated update and accepts a new admin override", async (t) => {
  t.mock.method(Property, "exists", async () => null);
  const edit = { ...demo, location: "Viramgam", city: "Viramgam", seoTitle: "" };
  const updated = await applyPropertySeoFields({ ...edit }, { existing: demo, user: admin });
  const repeated = await applyPropertySeoFields({ ...edit }, { existing: updated, user: admin });
  assert.equal(repeated.seoTitle, updated.seoTitle);
  const title = "Demo listing in Viramgam";
  const withOverride = await applyPropertySeoFields({ ...edit, seoTitle: title }, { existing: demo, user: admin });
  assert.equal(withOverride.seoTitle, title);
});

test("an unrelated edit preserves the existing title", async (t) => {
  t.mock.method(Property, "exists", async () => null);
  const updated = await applyPropertySeoFields({ ...demo, priceAmount: 2, seoTitle: "" }, { existing: demo, user: admin });
  assert.equal(updated.seoTitle, demo.seoTitle);
});


test("generated descriptions use a complete city fallback for long location labels", () => {
  const description = buildMetaDescription({
    propertyType: "Bungalow",
    listingType: "sale",
    city: "Ahmedabad",
    location: "An unusually long building and road label ".repeat(6),
  });
  assert.match(description, /bungalow for sale in Ahmedabad\./);
  assert.ok(description.length <= 160);
  assert.match(description, /contact details\.$/);
});
