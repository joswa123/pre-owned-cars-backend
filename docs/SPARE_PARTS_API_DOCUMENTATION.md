# AutoDeal4U Spare Parts API Specification & Documentation

> **Version:** 1.0.0  
> **Target Audience:** Frontend Web & Mobile (Flutter/React/Next.js) Developers, Backend Engineers, QA  
> **Base URL:** `/api/v1/spare-parts` *(alias: `/api/spare-parts`)*  
> **Polymorphic `target_type`:** `spare_part`  
> **Auth:** JWT Bearer Token (`Authorization: Bearer <token>`)

---

## Table of Contents
1. [Architectural Overview & Isolation](#1-architectural-overview--isolation)
2. [Data Model & Allowed Values](#2-data-model--allowed-values)
3. [Spare Parts Catalog & Filters (Categories & Types)](#3-spare-parts-catalog--filters)
4. [Listing Management (Create, Update, Sold, Delete)](#4-listing-management)
5. [Public Discovery, Search & Type Filtering](#5-public-discovery-search--type-filtering)
6. [Media Management (Images)](#6-media-management)
7. [Similar & Recommended Spare Parts](#7-similar--recommended-spare-parts)
8. [Views & Lead Enquiries](#8-views--lead-enquiries)
9. [Dealer Showroom Endpoints](#9-dealer-showroom-endpoints)
10. [Polymorphic Integrations (Wishlist, Requirements, Matching, Reports, Search, Dashboard)](#10-polymorphic-integrations)
11. [Admin Endpoints (Overall & Spare-Parts Isolated)](#11-admin-endpoints)

---

## 1. Architectural Overview & Isolation

* **Dedicated Table Pair:** Spare Parts are stored in dedicated `spare_parts` and `spare_part_images` tables under category `Spare parts` (`categories.slug = 'spare-parts'`), rather than sharing `cars` or `bikes`.
* **Strict Route Isolation:** Spare part listings are strictly excluded from `GET /api/v1/cars`, `GET /api/v1/bikes`, `GET /api/v1/scooters`, and `GET /api/v1/commercial`.
* **Dual Identifiers:** Single spare parts can be fetched via UUID (`4c2096bc-...`) or unique SEO slug (`michelin-15-inch-car-alloy-tyres-...`).
* **Cloudinary Images:** Uploaded images are validated (`https://res.cloudinary.com/...`) and stored in `autodeal4u/spare-parts/{sparePartId}` (max 12 images per listing).

---

## 2. Data Model & Allowed Values

| Field | Type | Required | Allowed Values / Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUIDv4 | Read-only | Unique identifier |
| `user_id` | UUIDv4 | Read-only | Seller ID (Customer or Dealer) |
| `vehicle_type_id` *(aliases: `vehicle_type`, `vehicleType`, `vehicleTypeId`, `type_id`)* | UUID / Slug / Name | Optional | Target vehicle category from `car_types` under `Spare parts` (`Cars`, `Bikes`, `Scooty`, `Commercial`). Auto-synced with `vehicle_category` if provided |
| `part_type` *(aliases: `partType`, `type`)* | Enum | **Yes** | `'wheels-and-tyres'` \| `'audio-and-other-accessories'` \| `'other-spare-parts'` |
| `vehicle_category` *(aliases: `vehicleCategory`, `compatible_category`, `category`)* | Enum | Optional | `'all'` *(default)*, `'car'`, `'bike'`, `'scooty'`, `'commercial'` |
| `brand_name` *(aliases: `brandName`, `brand`)* | String(100) | Optional | Free-text brand (e.g., `Michelin`, `MRF`, `Sony`) |
| `condition` | Enum | Optional | `'new'` \| `'used'` |
| `title` | String(200) | **Yes** | Listing title (min 2 chars; mention brand, model, age, specs) |
| `description` | Text(2000) | Optional | Detailed description & key features |
| `video_url` *(file field: `video`)* | String(500) / Video File | Optional | Cloudinary video URL (`https://res.cloudinary.com/...`) or video file upload (MP4/WebM/MOV/MKV/3GP/M4V/AVI, up to 100MB) |
| `audio_url` *(file field: `audio`)* | String(500) / Audio File | Optional | Cloudinary audio URL (`https://res.cloudinary.com/...`) or audio clip upload (MP3/WAV/AAC/M4A/OGG/FLAC, up to 20MB) |
| `price` | Decimal(10,2) | **Yes** | Price in INR (`> 0`) |
| `price_negotiable` | Boolean | Optional | `true` \| `false` (default: `false`) |
| `state_id`, `district_id`, `city_id` | UUIDv4 | Optional | Location FKs *(auto-populated from seller profile if omitted)* |
| `posted_by_type` | Enum | Read-only | `'customer'` \| `'dealer'` |
| `b2b_listing` | Boolean | Optional | Dealer-only B2B flag (default: `false`) |
| `status` | Enum | Read-only / Update | `'active'`, `'sold'`, `'deleted'`, `'expired'` (default: `'active'`) |
| `slug` | String(255) | Read-only | Auto-generated unique URL slug |
| `views_count` | Integer | Read-only | Auto-incremented unique/guest views |
| `approved_at`, `approved_by`, `rejection_reason` | Moderation | Read-only | Managed via Admin moderation endpoints |

---

## 3. Spare Parts Catalog & Filters

### 3.1 Vehicle Category Types (`car_types` under `categories.slug = 'spare-parts'`)
Returned by `GET /api/v1/types?category=spare-parts` and `GET /api/v1/spare-parts/categories`:
| Name | Slug | Auto-synced `vehicle_category` |
| :--- | :--- | :--- |
| **Cars** | `cars` | `car` |
| **Bikes** | `bikes` | `bike` |
| **Scooty** | `scooty` | `scooty` |
| **Commercial** | `commercial` | `commercial` |

### 3.2 Spare Part Item Types (`spare_parts.part_type`)
Returned by `GET /api/v1/spare-parts/types` *(aliases: `/api/v1/spare-parts/part-types`, `/api/v1/spare-parts/vehicle-types`)*:
| Name | Slug | Notes |
| :--- | :--- | :--- |
| **Wheels & Tyres** | `wheels-and-tyres` | Alloys, steel rims, car/bike tyres, tubes |
| **Audio & Other Accessories** | `audio-and-other-accessories` | Car stereos, speakers, helmet audio, mounts |
| **Other Spare Parts** | `other-spare-parts` | Engine, electrical, body, and general spare parts |

### 3.3 Get Vehicle Category Types vs Part Types (with Active Counts)
* **Vehicle Categories for Spare Parts (`car_types`):**
  * `GET /api/v1/types?category=spare-parts`
  * `GET /api/v1/spare-parts/categories`
* **Spare Part Item Types (`part_type`):**
  * `GET /api/v1/spare-parts/types` *(aliases: `/part-types`, `/vehicle-types`)*
* **Query Parameters:**
  * `include_empty`: `'true'` *(default)* \| `'false'`
  * `vehicle_category` *(on `/spare-parts/types`)*: `'all'` \| `'car'` \| `'bike'` \| `'scooty'` \| `'commercial'`
* **Response (`200 OK` on `/api/v1/spare-parts/types`):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "wheels-and-tyres",
      "name": "Wheels & Tyres",
      "slug": "wheels-and-tyres",
      "order": 1,
      "spare_part_count": 12,
      "vehicles_count": 12
    },
    {
      "id": "audio-and-other-accessories",
      "name": "Audio & Other Accessories",
      "slug": "audio-and-other-accessories",
      "order": 2,
      "spare_part_count": 8,
      "vehicles_count": 8
    },
    {
      "id": "other-spare-parts",
      "name": "Other Spare Parts",
      "slug": "other-spare-parts",
      "order": 3,
      "spare_part_count": 5,
      "vehicles_count": 5
    }
  ]
}
```

### 3.4 Get Spare Parts Filter Facets
* **Endpoint:** `GET /api/v1/spare-parts/filters`
* **Response (`200 OK`):**
```json
{
  "status": "success",
  "data": {
    "categories": [
      { "id": "<car-type-uuid>", "name": "Cars", "slug": "cars", "spare_part_count": 10 },
      { "id": "<car-type-uuid>", "name": "Bikes", "slug": "bikes", "spare_part_count": 6 },
      { "id": "<car-type-uuid>", "name": "Scooty", "slug": "scooty", "spare_part_count": 2 },
      { "id": "<car-type-uuid>", "name": "Commercial", "slug": "commercial", "spare_part_count": 1 }
    ],
    "types": [
      { "id": "wheels-and-tyres", "name": "Wheels & Tyres", "slug": "wheels-and-tyres", "spare_part_count": 12 }
    ],
    "vehicle_categories": [
      { "value": "all", "label": "All Vehicles" },
      { "value": "car", "label": "Cars" },
      { "value": "bike", "label": "Bikes" },
      { "value": "scooty", "label": "Scooty" },
      { "value": "commercial", "label": "Commercial" }
    ],
    "conditions": [
      { "value": "new", "label": "New" },
      { "value": "used", "label": "Used" }
    ],
    "price_range": { "min": 500, "max": 45000 }
  }
}
```

---

## 4. Listing Management

### 4.1 Create Spare Part Listing
* **Endpoint:** `POST /api/v1/spare-parts`
* **Auth:** Required (`protect`)
* **Content-Type:** `multipart/form-data` *(file fields: `primary_image`, `secondary_images[]`, `images[]`, `video`, `audio`)* OR `application/json` *(with Cloudinary URLs)*
* **Mandatory Fields Summary (API & Form):**
  * **Type (`part_type` or `type`):** Required (`wheels-and-tyres` | `audio-and-other-accessories` | `other-spare-parts`) — note `vehicle_type_id` is also accepted cleanly when mapping category (`Cars`, `Bikes`, `Scooty`, `Commercial`).
  * **Title (`title`):** Required (`2–200` chars).
  * **Price (`price`):** Required (`> 0`).
  * **Image (`primary_image` or at least 1 image in `images` / `secondary_images`):** Required (uploaded file or `https://res.cloudinary.com/...` URL).
  * **Recommended Form Fields (optional in API, auto-defaults/fallback supported):** Vehicle Category (`vehicle_type_id` / `vehicle_category`, defaults to `'all'`), Location (`state_id`, `district_id`, `city_id`, falls back to seller profile if omitted), `condition` (`new` | `used`), `brand_name`, `description`, `price_negotiable`, `video`/`video_url`, `audio`/`audio_url`.
* **JSON Example:**
```json
{
  "part_type": "wheels-and-tyres",
  "vehicle_type_id": "d870555f-3a61-4c56-b0ca-63769f421e18",
  "vehicle_category": "car",
  "brand_name": "Michelin",
  "condition": "used",
  "title": "Michelin 15-inch Car Alloy Tyres Set",
  "description": "Used 15-inch car tyres in excellent tread condition, 2 years old",
  "price": 18500,
  "price_negotiable": true,
  "state_id": "state-uuid",
  "district_id": "district-uuid",
  "city_id": "city-uuid",
  "primary_image": "https://res.cloudinary.com/demo/image/upload/v1/tyre1.jpg",
  "secondary_images": [
    "https://res.cloudinary.com/demo/image/upload/v1/tyre2.jpg"
  ]
}
```
* **Response (`201 Created`):** Returns `{ status: "success", success: true, message: "Spare part listed successfully.", data: { spare_part: {...}, sparePart: {...}, ... } }`.

### 4.2 Seller's Own Listings (`My Spare Parts`)
* **Endpoint:** `GET /api/v1/spare-parts/me`
* **Auth:** Required (`protect`)
* **Query Parameters:** `status` (`active|sold|expired|all`), `type` / `vehicle_type_id`, `vehicle_category`, `page`, `limit`

### 4.3 Update Spare Part
* **Endpoints:** `PUT /api/v1/spare-parts/:id` | `PATCH /api/v1/spare-parts/:id`
* **Auth:** Required (Owner or `admin`)
* **Optional Media & Image Controls on `PUT`/`PATCH /:id`:** `remove_image_ids`, `primary_image_id`, `primary_image`, `secondary_images`, `images`, `video`, `audio`, `video_url`, `audio_url`, `remove_video` (`true|false`), `remove_audio` (`true|false`)

### 4.4 Mark as Sold / Delete
* **Mark Sold:** `PATCH /api/v1/spare-parts/:id/sell` *(sets `status = 'sold'`)*
* **Soft Delete:** `DELETE /api/v1/spare-parts/:id` *(sets `status = 'deleted'`, `deleted_at`)*

---

## 5. Public Discovery, Search & Type Filtering

### 5.1 Browse & Filter Spare Parts
* **Endpoint:** `GET /api/v1/spare-parts`
* **Auth:** Optional (`optionalAuth` populates `isWishlist` / `is_wishlisted`)
* **Query Parameters:**
  * `part_type` / `partType` / `type` / `types` — `'wheels-and-tyres'` \| `'audio-and-other-accessories'` \| `'other-spare-parts'` *(supports comma-separated multi-select e.g. `?part_type=wheels-and-tyres,audio-and-other-accessories`)*
  * `vehicle_type_id` / `type_id` / `vehicle_types` — UUID, slug, name from `car_types` (`Cars`, `Bikes`, `Scooty`, `Commercial`)
  * `vehicle_category` / `compatible_category` — `'car'` | `'bike'` | `'scooty'` | `'commercial'` | `'all'`
  * `include_universal` — `'true'` | `'false'` *(when `true` alongside `?vehicle_category=car`, includes `'all'` listings too)*
  * `condition` — `'new'` | `'used'`
  * `brand_name` / `brand` — case-insensitive partial match *(e.g. `Sony`, `MRF`)*
  * `min_price`, `max_price`
  * `state_id`, `district_id`, `city_id`
  * `dealer_id` / `user_id`, `posted_by` (`customer|dealer|all`), `b2b_listing` (`true|false`), `status` (`active|sold|expired|all`)
  * `q` / `search` — token-aware search matching across `title`, `description`, and `brand_name`
  * `sort_by` (`created_at` | `price` | `views_count`), `sort_order` (`ASC` | `DESC`), `page`, `limit`

* **Response (`200 OK`):**
```json
{
  "status": "success",
  "data": {
    "spare_parts": [
      {
        "id": "4c2096bc-244a-4534-90e0-973664c30bf1",
        "target_type": "spare_part",
        "category": "spare-parts",
        "part_type": "wheels-and-tyres",
        "partTypeName": "Wheels & Tyres",
        "vehicle_type_id": "d870555f-3a61-4c56-b0ca-63769f421e18",
        "vehicleTypeName": "Cars",
        "typeName": "Wheels & Tyres",
        "typeSlug": "wheels-and-tyres",
        "vehicle_category": "car",
        "brand_name": "Michelin",
        "condition": "used",
        "title": "Michelin 15-inch Car Alloy Tyres Set",
        "price": 18500,
        "price_negotiable": true,
        "location_text": "Chennai, Tamil Nadu",
        "status": "active",
        "slug": "michelin-15-inch-car-alloy-tyres-set-4c2096bc",
        "views_count": 4,
        "wishlist_count": 2,
        "isWishlist": false,
        "leads_count": 1,
        "primary_image": "https://res.cloudinary.com/demo/image/upload/v1/tyre1.jpg",
        "images": [...]
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

### 5.2 Get Single Listing & Seller Public Listings
* `GET /api/v1/spare-parts/:id` *(UUID or slug)*
* `GET /api/v1/spare-parts/seller/:sellerId` *(alias `/api/v1/spare-parts/user/:userId`)*

---

## 6. Media Management (Images, Video & Audio)
* `POST /api/v1/spare-parts/:id/images` — Append images (`primary_image`, `secondary_images`, `images`) up to 12 total
* `DELETE /api/v1/spare-parts/:id/images/:imageId` — Remove image (cannot delete the sole remaining image)
* `PATCH /api/v1/spare-parts/:id/images/:imageId/primary` — Set primary image
* `POST /api/v1/spare-parts/:id/video` — Upload single video (`multipart/form-data` field `video`, max 100MB; stores under `autodeal4u/spare-parts/{id}/videos`)
* `DELETE /api/v1/spare-parts/:id/video` — Remove video from spare part listing
* `POST /api/v1/spare-parts/:id/audio` — Upload single audio clip (`multipart/form-data` field `audio`, max 20MB; stores under `autodeal4u/spare-parts/{id}/audio`)
* `DELETE /api/v1/spare-parts/:id/audio` — Remove audio clip from spare part listing

---

## 7. Similar & Recommended Spare Parts
* `GET /api/v1/spare-parts/:id/similar`
* `GET /api/v1/spare-parts/:id/recommended` *(or `/api/v1/spare-parts/recommended`)*
* `GET /api/v1/spare-parts/:id/similar-recommended` *(or `/api/v1/spare-parts/similar-recommended`)*

---

## 8. Views & Lead Enquiries
* **Record View:** `GET / POST /api/v1/spare-parts/:id/view` *(optional auth)*
* **Submit Enquiry:** `POST /api/v1/spare-parts/:id/enquire` *(alias `/interact`; auth required)*
  * Payload: `{ "source": "whatsapp" | "call" | "message", "message": "..." }`
  * Stored in `leads` with `target_type: 'spare_part'` and `target_id: <sparePartId>`.

---

## 9. Dealer Showroom Endpoints
* `GET /api/v1/dealers/:id/spare-parts` *(and `/api/v1/locations/dealers/:dealerId/spare-parts`)* — Supports type, `vehicle_category`, `condition`, price, and search filters alongside dealer showroom profile metadata.

---

## 10. Polymorphic Integrations

### 10.1 Wishlist (`/api/v1/wishlist`)
* `POST /api/v1/wishlist` & `POST /api/v1/wishlist/toggle` — `{ "target_id": "<sparePartId>", "target_type": "spare_part" }` *(also supports `spare_part_id` / `sparePartId`)*
* `GET /api/v1/wishlist?target_type=spare_part` *(or `target_type=all`)*
* `GET /api/v1/wishlist/spare-part/:id` — Seller wishlist viewer list
* `DELETE /api/v1/wishlist/spare-part/:id` *(or `DELETE /api/v1/wishlist/:id?target_type=spare_part`)*

### 10.2 Leads & Views Analytics
* **Leads:**
  * `POST /api/v1/leads` (`{ "target_id": "<sparePartId>", "target_type": "spare_part", "source": "whatsapp" }`)
  * `GET /api/v1/leads/seller?target_type=spare_part`
  * `GET /api/v1/leads/me?target_type=spare_part`
  * `GET /api/v1/leads/summary?target_type=spare_part` *(includes `by_target.spare_part`)*
  * `GET /api/v1/leads/spare-part/:id` *(alias `/api/v1/leads/seller/spare-part/:id`)*
* **Views:**
  * `GET /api/v1/views/spare-part/:id` *(seller owner analytics)*

### 10.3 Buyer Requirements & Real-Time Matching (`/api/v1/requirements`)
* **`brand_id` is OPTIONAL** for `target_type: 'spare_part'` requirements (requires at least `part_type`, `vehicle_type_id`, `vehicle_category`, `brand_name`, or `description`).
* **`brand_name` *(aliases: `brandName`, `brand`)*:** Optional free-text brand string (up to 100 chars, e.g. `Michelin`, `MRF`, `Sony`) stored on `requirements.brand_name` and matched against `spare_parts.brand_name` / `title` / `description`.
* **Create Requirement (`POST /api/v1/requirements`):**
```json
{
  "target_type": "spare_part",
  "part_type": "wheels-and-tyres",
  "vehicle_type_id": "d870555f-3a61-4c56-b0ca-63769f421e18",
  "vehicle_category": "car",
  "brand_name": "Michelin",
  "condition": "used",
  "max_price": 25000,
  "purchase_plan_days": 30,
  "description": "Need used 15-inch tyres"
}
```
* **Find Matching Spare Parts:** `GET /api/v1/requirements/:id/match-spare-parts` *(alias `/match-cars`, `/match-vehicles`)*
* **Automatic Push & DB Notification:** Creating/updating a spare part triggers `requirementMatchingService.matchRequirementsForSparePart(sparePartId)`, matching `part_type`, `vehicle_type_id`, `vehicle_category`, `brand_name`, `min_price`/`max_price`, optional `condition`, and keywords in `title`/`description`/`brand_name`.

### 10.4 Reports, Global Search & Seller Dashboard
* **Report Listing:** `POST /api/v1/car-reports` *(or `/api/v1/reports`)* with `{ "target_type": "spare_part", "target_id": "<sparePartId>", "reason": "...", "description": "..." }`
* **Global Search:** `GET /api/v1/search?target_type=spare_part&q=Michelin` *(also included in `target_type=all`)*
* **Seller/Buyer Dashboard:** `GET /api/v1/users/me/dashboard?category=spare-parts` *(returns isolated `spare_part` inventory, `leads_received`, and `requirements`)*

---

## 11. Admin Endpoints

* **Admin Spare Parts CRUD (Admin Only):**
  * `GET /api/v1/admin/spare-parts`
  * `GET /api/v1/admin/spare-parts/:id`
  * `POST /api/v1/admin/spare-parts`
  * `PUT/PATCH /api/v1/admin/spare-parts/:id`
  * `PATCH /api/v1/admin/spare-parts/:id/sell`
  * `DELETE /api/v1/admin/spare-parts/:id`
* **Category-Isolated Analytics, Moderation, Dealers, Enquiries & Reports:**
  * `GET /api/v1/admin/traffic/spare-parts` *(included in overall `/admin/traffic` `by_category.spare_parts` too)*
  * `GET /api/v1/admin/dealers?category=spare-parts` & `GET /api/v1/admin/dealers/:dealerId/spare-parts`
  * `GET /api/v1/admin/enquiries/spare-parts`
  * `GET /api/v1/admin/requirements/spare-parts`
  * `GET /api/v1/admin/listings/pending/spare-parts` *(plus `PATCH /admin/listings/:id/approve` and `/reject`)*
  * `GET /api/v1/admin/reports/spare-parts` & `GET /api/v1/admin/reports/spare-parts/unread-count`

*(See also [ADMIN_API_INTEGRATION_REPORT.md](ADMIN_API_INTEGRATION_REPORT.md) and [POLYMORPHIC_REPORTS_AND_LEADS_API.md](POLYMORPHIC_REPORTS_AND_LEADS_API.md).)*
