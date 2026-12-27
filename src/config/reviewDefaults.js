import { readFileSync } from "node:fs";
const snapshot = JSON.parse(readFileSync(new URL("./googleReviews.json", import.meta.url), "utf8"));
export const googleReviewSectionDefault = {
  eyebrow: "Customer experiences", title: "Property advice.", titleAccent: "In our customers’ words.",
  subtitle: "From comparing properties to buying and selling, read what customers have shared about working with Akshar Estate.",
  enabled: true, showGoogleSummary: true,
  rating: snapshot.rating, totalReviews: snapshot.totalReviews, profileUrl: snapshot.profileUrl, checkedAt: snapshot.checkedAt,
  items: snapshot.reviews.map((review, index) => ({ ...review, id: `google-${index + 1}`, source: "google", enabled: true })),
};
