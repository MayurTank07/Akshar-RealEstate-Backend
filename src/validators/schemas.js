import { z } from "zod";
import { ALL_PERMISSION_VALUES } from "../config/permissions.js";
import { PROPERTY_OPTION_GROUPS } from "../config/propertyOptionDefaults.js";
import { normalizePropertyStatus } from "../config/propertyLifecycle.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const mediaString = z.string().min(1);
const stringArray = z.array(z.string().trim().min(1)).optional().default([]);
const mediaAssetSchema = z.object({
  url: z.string().trim().min(1),
  publicId: z.string().trim().optional().default(""),
  resourceType: z.string().trim().optional().default("image"),
  originalName: z.string().trim().optional().default(""),
  format: z.string().trim().optional().default(""),
  size: z.coerce.number().min(0).optional().default(0),
});
const assignableId = z.union([objectId, z.literal(""), z.null()]).optional().transform((value) => value || null);
const propertyTextLimit = 1000;
const maxSupportedInrAmount = 9999999999;
const propertyDescription = z.string().trim().max(propertyTextLimit, "Property description must be 1000 characters or less");
const nearbyLandmarksText = z.string().trim().max(propertyTextLimit, "Nearby landmarks must be 1000 characters or less");
const nullablePositiveNumber = z.preprocess(
  (value) => (value === "" || value === undefined ? null : value),
  z.coerce.number().min(0).nullable().optional().default(null)
);
const optionalText = (max = 180) => z.string().trim().max(max).optional().default("");
const bungalowDetailsSchema = z
  .object({
    plotArea: nullablePositiveNumber,
    plotAreaUnit: z.enum(["", "Square Feet", "Square Meter", "Square Yard", "Vaar", "Guntha"]).optional().default(""),
    plotLength: nullablePositiveNumber,
    plotWidth: nullablePositiveNumber,
    plotFacing: z.enum(["", "North", "South", "East", "West", "North-East", "North-West", "South-East", "South-West"]).optional().default(""),
    cornerPlot: z.coerce.boolean().optional().default(false),
    openSides: nullablePositiveNumber,
    totalConstructionArea: nullablePositiveNumber,
    constructionAreaUnit: z.enum(["", "Square Feet", "Square Meter", "Square Yard", "Vaar", "Guntha"]).optional().default(""),
    groundFloorConstructionArea: nullablePositiveNumber,
    firstFloorConstructionArea: nullablePositiveNumber,
    secondFloorConstructionArea: nullablePositiveNumber,
    otherFloorConstructionArea: nullablePositiveNumber,
    numberOfFloors: nullablePositiveNumber,
    constructionYear: nullablePositiveNumber,
    propertyAge: optionalText(80),
    constructionStatus: z.enum(["", "Ready to Move", "Under Construction", "Newly Constructed", "Resale", "Renovation Required"]).optional().default(""),
    structureType: z.enum(["", "RCC", "Load-Bearing", "Other"]).optional().default(""),
    bedrooms: nullablePositiveNumber,
    bathrooms: nullablePositiveNumber,
    balconies: nullablePositiveNumber,
    kitchens: nullablePositiveNumber,
    livingRooms: nullablePositiveNumber,
    storeRooms: nullablePositiveNumber,
    servantRoom: z.coerce.boolean().optional().default(false),
    poojaRoom: z.coerce.boolean().optional().default(false),
    studyRoom: z.coerce.boolean().optional().default(false),
    terrace: z.coerce.boolean().optional().default(false),
    basement: z.coerce.boolean().optional().default(false),
    garden: z.coerce.boolean().optional().default(false),
    privateParking: z.coerce.boolean().optional().default(false),
    carParkingSpaces: nullablePositiveNumber,
    twoWheelerParkingSpaces: nullablePositiveNumber,
    furnishingStatus: z.enum(["", "Unfurnished", "Semi-Furnished", "Fully Furnished"]).optional().default(""),
    waterAvailability: optionalText(120),
    electricityAvailability: optionalText(120),
    roadWidth: optionalText(80),
    boundaryWall: z.coerce.boolean().optional().default(false),
    gatedProperty: z.coerce.boolean().optional().default(false),
    municipalApproval: z.coerce.boolean().optional().default(false),
    loanAvailable: z.coerce.boolean().optional().default(false),
    additionalConstructionDetails: z.string().trim().max(propertyTextLimit).optional().default(""),
  })
  .optional()
  .default({});
const ownerProofDocumentSchema = z
  .object({
    documentType: z.enum(["Ownership Proof", "Electricity Bill", "Tax Bill", "Index Copy", "Other"]),
    customDocumentName: z.string().trim().max(80, "Custom document name must be 80 characters or less").optional().default(""),
    originalName: z.string().trim().min(1),
    mimeType: z.string().trim().min(1),
    resourceType: z.string().trim().optional().default("image"),
    format: z.string().trim().optional().default(""),
    size: z.coerce.number().min(0).optional().default(0),
    url: z.string().trim().min(1),
    publicId: z.string().trim().optional().default(""),
    status: z.enum(["uploaded", "verified", "rejected"]).optional().default("uploaded"),
    uploadedAt: z.union([z.coerce.date(), z.string()]).optional(),
  })
  .refine((value) => value.documentType !== "Other" || Boolean(value.customDocumentName), {
    message: "Custom document name is required when owner proof type is Others",
    path: ["customDocumentName"],
  });

export const idParamSchema = z.object({
  params: z.object({ id: objectId }),
});

const noteContentFields = {
  title: z.string().trim().min(1, "Note title is required").max(160),
  description: z.string().trim().min(1, "Note description is required").max(10000),
  priority: z.enum(["normal", "high", "urgent"]).optional().default("normal"),
};

export const noteCreateSchema = z.object({
  body: z.object({
    ...noteContentFields,
    recipientType: z.enum(["admin", "supervisor", "all_supervisors"]),
    supervisorId: objectId.optional(),
    clientRequestId: z.string().uuid().optional(),
  }).strict(),
});

export const noteUpdateSchema = z.object({
  body: z.object(noteContentFields).strict(),
});

export const noteListSchema = z.object({
  query: z.object({
    tab: z.enum(["all", "received", "sent", "unread"]).optional().default("all"),
    search: z.string().trim().max(160).optional().default(""),
    supervisorId: objectId.optional(),
    priority: z.enum(["normal", "high", "urgent"]).optional(),
    readStatus: z.enum(["read", "unread"]).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    order: z.enum(["asc", "desc"]).optional().default("desc"),
  }),
});

export const propertyOptionCreateSchema = z.object({
  body: z.object({
    group: z.enum(PROPERTY_OPTION_GROUPS),
    value: z.string().trim().min(1, "Option value is required").max(80),
  }),
});

const formDraftIdentitySchema = {
  formType: z.string().trim().min(2, "Form type is required").max(80),
  mode: z.string().trim().min(2, "Draft mode is required").max(40),
  recordId: z.string().trim().max(120).optional().default("new"),
};

export const formDraftQuerySchema = z.object({
  query: z.object({
    formType: formDraftIdentitySchema.formType,
    mode: formDraftIdentitySchema.mode,
    recordId: formDraftIdentitySchema.recordId,
  }),
});

export const formDraftListQuerySchema = z.object({
  query: z.object({
    formType: z.string().trim().max(80).optional(),
  }),
});

export const formDraftSaveSchema = z.object({
  body: z.object({
    ...formDraftIdentitySchema,
    payload: z.record(z.any()).optional().default({}),
    schemaVersion: z.coerce.number().int().min(1).max(20).optional().default(1),
  }),
});

export const locationCreateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, "Location name is required").max(120),
    gujaratiName: z.string().trim().max(120).optional().default(""),
    slug: z.string().trim().max(140).optional().default(""),
    city: z.string().trim().max(120).optional().default(""),
    district: z.string().trim().max(120).optional().default(""),
    taluka: z.string().trim().max(120).optional().default(""),
    state: z.string().trim().max(120).optional().default("Gujarat"),
    country: z.string().trim().max(120).optional().default("India"),
    pinCode: z.string().trim().max(12).optional().default(""),
    latitude: z.coerce.number().nullable().optional().default(null),
    longitude: z.coerce.number().nullable().optional().default(null),
    parentRegion: z.string().trim().max(120).optional().default(""),
    locationType: z.enum(["country", "state", "district", "taluka", "city", "region", "locality", "road", "project", "landmark"]).optional().default("locality"),
    seoTitle: z.string().trim().max(180).optional().default(""),
    metaDescription: z.string().trim().max(220).optional().default(""),
    shortDescription: z.string().trim().max(500).optional().default(""),
    longDescription: z.string().trim().max(3000).optional().default(""),
    primaryKeyword: z.string().trim().max(160).optional().default(""),
    secondaryKeywords: z.array(z.string().trim().min(1).max(120)).optional().default([]),
    isActive: z.coerce.boolean().optional().default(true),
    isIndexable: z.coerce.boolean().optional().default(false),
    verificationStatus: z.enum(["verified", "needsVerification"]).optional().default("needsVerification"),
  }),
});

export const staffLoginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
  }),
});

export const userRegisterSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2),
    email: z.string().email(),
    phone: z.string().trim().min(8),
    password: z.string().min(8),
  }),
});

export const userLoginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(6),
  }),
});

export const userGoogleAuthSchema = z.object({
  body: z.object({
    credential: z.string().trim().min(20, "Google credential is required"),
  }),
});

export const userWishlistItemSchema = z.object({
  body: z
    .object({
      _id: z.string().optional(),
      id: z.union([z.string(), z.number()]).optional(),
      source: z.string().trim().optional().default("property"),
      title: z.string().trim().optional().default(""),
      location: z.string().trim().optional().default(""),
      city: z.string().trim().optional().default(""),
      area: z.union([z.string(), z.number()]).optional().default(""),
      image: z.string().trim().optional().default(""),
      price: z.union([z.string(), z.number()]).optional().default(""),
      priceAmount: z.coerce.number().optional().default(0),
      beds: z.coerce.number().optional().default(0),
      baths: z.coerce.number().optional().default(0),
      sqft: z.coerce.number().optional().default(0),
      type: z.string().trim().optional().default(""),
      tag: z.string().trim().optional().default(""),
      badge: z.string().trim().optional().default(""),
      badgeColor: z.string().trim().optional().default(""),
    })
    .passthrough()
    .refine((value) => value._id || value.id, "Property id is required"),
});

export const profileUpdateSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    phone: z.string().optional().default(""),
    whatsapp: z.string().optional().default(""),
    designation: z.string().optional(),
    avatar: z.string().optional(),
  }),
});

export const passwordChangeSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(6),
    newPassword: z.string().min(8),
  }),
});

export const propertySchema = z.object({
  body: z.object({
    title: z.string().min(2),
    slug: z.string().trim().max(140).optional().default(""),
    seoTitle: z.string().trim().max(90, "SEO title should stay under 90 characters. Recommended length is 50-70 characters.").optional().default(""),
    metaDescription: z.string().trim().max(180, "Meta description should stay under 180 characters. Recommended length is 120-160 characters.").optional().default(""),
    canonicalUrl: z.string().trim().optional().default(""),
    locationRef: assignableId.optional().nullable(),
    locationId: assignableId.optional().nullable(),
    locationSlug: z.string().trim().optional().default(""),
    location: z.string().min(2),
    city: z.string().optional().default(""),
    district: z.string().optional().default(""),
    type: z.string().min(2),
    propertyType: z.string().optional().default(""),
    dealType: z.string().optional().default(""),
    listingType: z.enum(["", "sale", "rent"]).optional().default(""),
    developerName: z.string().optional().default(""),
    topProject: z.string().optional().default(""),
    projectName: z.string().optional().default(""),
    societyName: z.string().optional().default(""),
    topDeveloper: z.string().optional().default(""),
    price: z.string().min(1),
    priceAmount: z.coerce.number().min(0).max(maxSupportedInrAmount, "Amount is too large for the supported INR formatter.").optional().default(0),
    priceUnit: z.string().optional().default(""),
    bhk: z.coerce.number().int().min(0).optional().default(0),
    beds: z.coerce.number().int().min(0).default(0),
    baths: z.coerce.number().int().min(0).default(0),
    sqft: z.coerce.number().int().min(0).default(0),
    carpetArea: z.coerce.number().min(0).optional().default(0),
    builtUpArea: z.coerce.number().min(0).optional().default(0),
    plotArea: z.coerce.number().min(0).optional().default(0),
    measurement: z
      .object({
        value: z.coerce.number().min(0).optional().default(0),
        unit: z.string().trim().min(1).optional().default("sqft"),
      })
      .optional()
      .default({ value: 0, unit: "sqft" }),
    area: z.string().optional().default(""),
    tag: z.string().trim().min(1).default("Standard"),
    badge: z.string().optional().default(""),
    badgeColor: z.string().optional().default("bg-blue-600"),
    status: z.string().trim().min(1, "Listing status is required").transform((value) => normalizePropertyStatus(value)).default("active"),
    propertyStatus: z.string().trim().min(1, "Property status is required").default("Ready"),
    category: z.string().optional().default(""),
    availability: z.string().optional().default(""),
    constructionStatus: z.string().optional().default(""),
    possessionStatus: z.string().optional().default(""),
    brokerageType: z.string().optional().default(""),
    facing: z.string().optional().default(""),
    ownership: z.string().optional().default(""),
    visibility: z.enum(["public", "private"]).optional().default("public"),
    featured: z.coerce.boolean().optional().default(false),
    isFeatured: z.coerce.boolean().optional().default(false),
    isIndexable: z.coerce.boolean().optional().default(true),
    ownerName: z.string().optional().default("Akshar Estate"),
    ownerSellerName: z.string().trim().max(120, "Owner / Seller name must be 120 characters or less").optional().default(""),
    sellerName: z.string().trim().max(120).optional().default(""),
    image: mediaString,
    gallery: z.array(mediaString).optional().default([]),
    images: z.array(mediaString).optional().default([]),
    imageAltTexts: z.array(z.string().trim().max(180)).optional().default([]),
    media: z.array(mediaAssetSchema).optional().default([]),
    description: propertyDescription.min(20, "Property description is required and should be at least 20 characters."),
    nearbyLandmarks: nearbyLandmarksText.optional().default(""),
    videoUrl: z.string().optional().default(""),
    amenities: stringArray,
    features: stringArray,
    facilities: stringArray,
    highlights: stringArray,
    parking: z.string().optional().default(""),
    floor: z.string().optional().default(""),
    floorNumber: z.string().optional().default(""),
    totalFloors: z.string().optional().default(""),
    furnishing: z.string().optional().default(""),
    kitchen: z.string().optional().default(""),
    balcony: z.string().optional().default(""),
    landArea: z.string().optional().default(""),
    plotSize: z.string().optional().default(""),
    roadAccess: z.string().optional().default(""),
    waterAvailability: z.string().optional().default(""),
    electricityAvailability: z.string().optional().default(""),
    zoning: z.string().optional().default(""),
    frontage: z.string().optional().default(""),
    washrooms: z.string().optional().default(""),
    businessSuitability: z.string().optional().default(""),
    pantry: z.string().optional().default(""),
    loadingAccess: z.string().optional().default(""),
    legalNotes: z.string().optional().default(""),
    propertyAge: z.string().optional().default(""),
    ageOfProperty: z.string().optional().default(""),
    propertyTags: stringArray,
    isNewProject: z.coerce.boolean().optional().default(false),
    isPreLeased: z.coerce.boolean().optional().default(false),
    isBarter: z.coerce.boolean().optional().default(false),
    roi: z.string().optional().default(""),
    contact: z
      .object({
        name: z.string().optional().default(""),
        phone: z.string().optional().default(""),
        email: z.union([z.string().email(), z.literal("")]).optional().default(""),
      })
      .optional()
      .default({ name: "", phone: "", email: "" }),
    map: z
      .object({
        address: z.string().optional().default(""),
        area: z.string().optional().default(""),
        city: z.string().optional().default(""),
        state: z.string().optional().default(""),
        pincode: z.string().optional().default(""),
        latitude: z.coerce.number().nullable().optional().default(null),
        longitude: z.coerce.number().nullable().optional().default(null),
        placeId: z.string().optional().default(""),
        embedUrl: z.string().optional().default(""),
      })
      .optional()
      .default({ address: "", area: "", city: "", state: "", pincode: "", latitude: null, longitude: null, placeId: "", embedUrl: "" }),
    bungalowDetails: bungalowDetailsSchema,
    seo: z
      .object({
        metaTitle: z.string().optional().default(""),
        metaDescription: z.string().optional().default(""),
        slug: z.string().optional().default(""),
      })
      .optional()
      .default({ metaTitle: "", metaDescription: "", slug: "" }),
    yearBuilt: z.coerce.number().int().nullable().optional().default(null),
    propertyCode: z.string().optional().default(""),
    finalPrice: z.string().optional().default(""),
    finalPriceAmount: z.coerce.number().min(0).optional().default(0),
    commission: z.string().optional().default(""),
    commissionAmount: z.coerce.number().min(0).optional().default(0),
    paymentDetails: z.string().optional().default(""),
    statusRemarks: z.string().optional().default(""),
    dealSource: z.enum(["", "manual", "enquiry"]).optional().default(""),
    dealEnquiryId: assignableId.optional().nullable(),
    dealCustomerName: z.string().optional().default(""),
    dealCustomerPhone: z.string().optional().default(""),
    dealCustomerEmail: z.union([z.string().email(), z.literal("")]).optional().default(""),
    dealCustomerAddress: z.string().optional().default(""),
    dealDate: z.union([z.coerce.date(), z.literal(""), z.null()]).optional().default(null),
    address: z.string().optional().default(""),
    latitude: z.coerce.number().nullable().optional().default(null),
    longitude: z.coerce.number().nullable().optional().default(null),
    assignedTo: assignableId,
    assignedSupervisor: assignableId.optional().nullable(),
    ownerUserId: assignableId.optional().nullable(),
    ownerRequestId: assignableId.optional().nullable(),
    publishedAt: z.union([z.coerce.date(), z.literal(""), z.null()]).optional().default(null),
    lastModifiedAt: z.union([z.coerce.date(), z.literal(""), z.null()]).optional().default(null),
    source: z.enum(["home", "pricing", "admin_added", "supervisor_added", "seller_owner"]).default("pricing"),
  }).refine((value) => value.locationRef || value.locationId || value.locationSlug, {
    message: "Master location is required",
    path: ["locationRef"],
  }).refine((value) => Boolean(value.image || value.gallery?.length || value.images?.length), {
    message: "At least one property image is required",
    path: ["image"],
  }),
});

export const enquiryCreateSchema = z.object({
  body: z.object({
    name: z.string().trim().max(100).optional(),
    email: z.string().email().or(z.literal("")).optional(),
    preferredContact: z.enum(["phone", "whatsapp"]).optional(),
    marketingConsent: z.boolean().optional(),
    landingPage: z.string().max(300).optional(),
    campaignSource: z.string().max(100).optional(),
    countryCode: z.string().trim().regex(/^\+\d{1,4}$/, "Country code must start with + and contain digits").optional().default("+91"),
    phone: z.string().min(8),
    age: z.coerce.number().optional(),
    preferredLocation: z.string().optional().default(""),
    location: z.string().optional(),
    budget: z.union([z.string(), z.number()]).optional().default(""),
    budgetAmount: z.coerce.number().min(0).optional().default(0),
    budgetLabel: z.string().optional().default(""),
    propertyType: z.string().optional(),
    type: z.string().optional(),
    propertyTitle: z.string().optional().default(""),
    propertyId: objectId.optional(),
    message: z.string().trim().max(1000).optional().default(""),
    source: z.enum(["website", "property-detail", "guest", "admin"]).optional().default("website"),
    status: z.enum(["new", "in-progress", "closed"]).optional().default("new"),
  }),
});

export const analyticsEventSchema = z.object({
  body: z.object({
    eventName: z.enum([
      "property_page_view",
      "search_performed",
      "location_selected",
      "filter_applied",
      "property_image_opened",
      "call_button_clicked",
      "whatsapp_button_clicked",
      "inquiry_form_opened",
      "inquiry_form_submitted",
      "supervisor_contacted",
      "property_shared",
      "map_opened",
    ]),
    propertyId: assignableId.optional().nullable(),
    propertySlug: z.string().trim().max(180).optional().default(""),
    slug: z.string().trim().max(180).optional().default(""),
    propertyTitle: z.string().trim().max(180).optional().default(""),
    location: z.string().trim().max(120).optional().default(""),
    city: z.string().trim().max(120).optional().default(""),
    propertyType: z.string().trim().max(120).optional().default(""),
    bhk: z.coerce.number().min(0).optional().default(0),
    listingType: z.string().trim().max(80).optional().default(""),
    assignedSupervisor: z
      .object({
        id: z.string().trim().max(80).optional().default(""),
        name: z.string().trim().max(120).optional().default(""),
        companyName: z.string().trim().max(120).optional().default(""),
      })
      .optional()
      .default({ id: "", name: "", companyName: "" }),
    pagePath: z.string().trim().max(300).optional().default(""),
    pageTitle: z.string().trim().max(180).optional().default(""),
    referrer: z.string().trim().max(300).optional().default(""),
    source: z.string().trim().max(120).optional().default(""),
    campaign: z
      .object({
        utmSource: z.string().trim().max(180).optional().default(""),
        utmMedium: z.string().trim().max(180).optional().default(""),
        utmCampaign: z.string().trim().max(180).optional().default(""),
        utmTerm: z.string().trim().max(180).optional().default(""),
        utmContent: z.string().trim().max(180).optional().default(""),
        gclid: z.string().trim().max(180).optional().default(""),
        fbclid: z.string().trim().max(180).optional().default(""),
        ref: z.string().trim().max(180).optional().default(""),
        supervisor: z.string().trim().max(180).optional().default(""),
      })
      .optional()
      .default({}),
    metadata: z.record(z.any()).optional().default({}),
  }),
});

export const enquiryUpdateSchema = z.object({
  body: enquiryCreateSchema.shape.body.partial().extend({
    assignedTo: objectId.optional().nullable(),
    buyerStage: z.enum(["received", "qualified", "visited"]).optional(),
    note: z.string().optional(),
    conversionType: z.enum(["sold", "rented", "no-conversion", ""]).optional(),
    finalPrice: z.string().optional(),
    finalPriceAmount: z.coerce.number().min(0).optional(),
    commission: z.string().optional(),
    commissionAmount: z.coerce.number().min(0).optional(),
    paymentDetails: z.string().optional(),
    closingDate: z.union([z.coerce.date(), z.literal(""), z.null()]).optional(),
    followUpDate: z.union([z.coerce.date(), z.literal(""), z.null()]).optional(),
    remarks: z.string().optional(),
  }),
});

const permissionSchema = z.array(z.enum(ALL_PERMISSION_VALUES)).optional().default([]);

export const staffCreateSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    email: z.string().email(),
    password: z.string().min(8),
    role: z.enum(["admin", "supervisor"]),
    phone: z.string().optional().default(""),
    whatsapp: z.string().optional().default(""),
    designation: z.string().optional().default(""),
    companyName: z.string().trim().max(120).optional().default(""),
    avatar: z.string().optional().default(""),
    coverImage: z.string().optional().default(""),
    permissions: permissionSchema,
    status: z.enum(["active", "disabled"]).optional().default("active"),
    propertiesManaged: z.coerce.number().int().min(0).optional().default(0),
  }),
});

export const staffUpdateSchema = z.object({
  body: staffCreateSchema.shape.body.omit({ password: true }).partial().extend({
    password: z.string().min(8).optional(),
  }),
});

export const ownerStatusSchema = z.object({
  body: z.object({
    status: z.enum(["pending", "approved", "rejected", "needs_changes"]),
    remarks: z.string().optional().default(""),
  }),
});

export const ownerDeleteRequestSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(5, "Delete request reason is required"),
  }),
});

export const ownerDeleteReviewSchema = z.object({
  body: z.object({
    deleteStatus: z.enum(["approved", "rejected"]),
    remarks: z.string().trim().optional().default(""),
  }),
});

const ownerDeclarationSchema = z.object({
  ownerOrAuthorized: z.coerce.boolean(),
  accurateDetails: z.coerce.boolean(),
  mediaBelongsToProperty: z.coerce.boolean(),
  understandsRemoval: z.coerce.boolean(),
  agreesContact: z.coerce.boolean(),
});

const ownerPropertyDetailsSchema = z.object({
  title: z.string().trim().min(2),
  type: z.string().trim().min(2),
  purpose: z.enum(["sale", "rent", "pre-leased", "other"]).optional().default("sale"),
  city: z.string().trim().min(2),
  area: z.string().trim().min(2),
  address: z.string().trim().optional().default(""),
  bhk: z.string().trim().optional().default(""),
  rooms: z.string().trim().optional().default(""),
  carpetArea: z.coerce.number().min(0).optional().default(0),
  builtUpArea: z.coerce.number().min(0).optional().default(0),
  areaUnit: z.string().trim().optional().default("sqft"),
  floorNumber: z.string().trim().optional().default(""),
  totalFloors: z.string().trim().optional().default(""),
  furnishing: z.string().trim().optional().default(""),
  parking: z.string().trim().optional().default(""),
  facing: z.string().trim().optional().default(""),
  ageOfProperty: z.string().trim().optional().default(""),
  constructionYear: z.coerce
    .number()
    .int()
    .min(1900)
    .max(new Date().getFullYear())
    .optional()
    .nullable()
    .default(null),
  expectedPrice: z.coerce.number().min(1, "Expected price/rent is required"),
  negotiable: z.coerce.boolean().optional().default(false),
  maintenanceCharges: z.coerce.number().min(0).optional().default(0),
  amenities: z.array(z.string().trim().min(1)).optional().default([]),
  description: propertyDescription.min(20, "Property description must be at least 20 characters"),
  nearbyLandmarks: nearbyLandmarksText.optional().default(""),
  availability: z.string().trim().optional().default(""),
  map: z
    .object({
      address: z.string().optional().default(""),
      area: z.string().optional().default(""),
      city: z.string().optional().default(""),
      state: z.string().optional().default(""),
      pincode: z.string().optional().default(""),
      latitude: z.coerce.number().nullable().optional().default(null),
      longitude: z.coerce.number().nullable().optional().default(null),
      placeId: z.string().optional().default(""),
    })
    .optional()
    .default({ address: "", area: "", city: "", state: "", pincode: "", latitude: null, longitude: null, placeId: "" }),
  notes: z.string().trim().optional().default(""),
});

export const ownerRequestSchema = z.object({
  body: z.object({
    ownerDetails: z.object({
      name: z.string().trim().min(2),
      email: z.string().email(),
      phone: z.string().trim().min(8),
      alternatePhone: z.string().trim().optional().default(""),
      ownershipType: z.string().trim().min(2),
    }),
    propertyDetails: ownerPropertyDetailsSchema,
    media: z
      .object({
        photos: z.array(z.string().trim().min(1)).min(4, "At least 4 property photos are required").max(10, "Maximum 10 property photos are allowed"),
        videos: z.array(z.string().trim().min(1)).optional().default([]),
        documents: z.array(z.string().trim().min(1)).optional().default([]),
        ownerProofs: z
          .array(ownerProofDocumentSchema)
          .min(1, "At least one owner proof document is required"),
      })
      .default({ photos: [], videos: [], documents: [], ownerProofs: [] }),
    declaration: ownerDeclarationSchema.refine((value) => Object.values(value).every(Boolean), "All declaration checkboxes must be accepted"),
  }),
});

export const ownerAdminUpdateSchema = z.object({
  body: z.object({
    ownerDetails: z
      .object({
        name: z.string().trim().min(2).optional(),
        email: z.string().email().optional(),
        phone: z.string().trim().min(8).optional(),
        alternatePhone: z.string().trim().optional(),
        ownershipType: z.string().trim().min(2).optional(),
      })
      .optional(),
    propertyDetails: ownerPropertyDetailsSchema.partial().optional(),
    media: z
      .object({
        photos: z.array(z.string().trim().min(1)).optional(),
        videos: z.array(z.string().trim().min(1)).optional(),
        documents: z.array(z.string().trim().min(1)).optional(),
      })
      .optional(),
  }),
});

export const userStatusSchema = z.object({
  body: z.object({
    status: z.enum(["active", "disabled"]),
  }),
});

export const contentUpdateSchema = z.object({
  body: z.object({
    value: z.any(),
  }),
});

export const blogSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3, "Blog title is required").max(180),
    slug: z.string().trim().max(180).optional().default(""),
    excerpt: z.string().trim().max(500).optional().default(""),
    body: z.string().trim().max(30000).optional().default(""),
    featuredImage: z.string().trim().max(1000).optional().default(""),
    metaTitle: z.string().trim().max(90, "Meta title should stay under 90 characters").optional().default(""),
    metaDescription: z.string().trim().max(180, "Meta description should stay under 180 characters").optional().default(""),
    reviewedBy: z.string().trim().max(120).optional(),
    reviewedAt: z.coerce.date().nullable().optional(),
    localEvidence: z.string().trim().max(1500).optional(),
    author: z.string().trim().max(120).optional().default("Akshar Estate Editorial Team"),
    publishedAt: z.union([z.coerce.date(), z.literal(""), z.null()]).optional().default(null),
    category: z.string().trim().max(120).optional().default("Buying Guide"),
    relatedLocations: z.array(z.string().trim().min(1).max(120)).optional().default([]),
    status: z.enum(["draft", "published"]).optional().default("draft"),
    isIndexable: z.coerce.boolean().optional().default(false),
  }),
});

export const certificationCreateSchema = z.object({
  body: z.object({
    title: z.string().trim().optional().default(""),
    description: z.string().trim().optional().default(""),
    image: z.string().trim().min(1, "Certification image is required"),
    publicId: z.string().trim().optional().default(""),
    displayOrder: z.coerce.number().int().min(0).optional().default(0),
    isActive: z.coerce.boolean().optional().default(true),
  }),
});

export const certificationUpdateSchema = z.object({
  body: certificationCreateSchema.shape.body.partial(),
});
