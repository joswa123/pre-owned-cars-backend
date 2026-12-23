# AutoDeal4U Bicycles API Specification & Documentation

> **Version:** 1.0.0  
> **Target Audience:** Frontend Web & Mobile (React/Next.js/Flutter) Developers, Backend Engineers, QA  
> **Base URL:** `/api/v1/bicycles` *(alias: `/api/bicycles`)*  
> **Polymorphic `target_type`:** `bicycle`  
> **Auth:** JWT Bearer Token (`Authorization: Bearer <token>`)

---

## Table of Contents
1. [Architectural Overview & Brand Isolation](#1-architectural-overview--brand-isolation)
2. [Data Model, Media Limits & Allowed Values](#2-data-model-media-limits--allowed-values)
3. [Bicycle Catalog, 19 OLX Brands & Filter Counts](#3-bicycle-catalog-19-olx-brands--filter-counts)
4. [Listing Management (Create, Update, Sold, Delete)](#4-listing-management)
5. [Public Discovery, Search & Brand Filtering](#5-public-discovery-search--brand-filtering)
6. [Media Management (Images, Video & Audio)](#6-media-management-images-video--audio)
7. [Similar & Recommended Bicycles](#7-similar--recommended-bicycles)
8. [Views & Lead Enquiries](#8-views--lead-enquiries)
9. [Dealer Showroom Endpoints](#9-dealer-showroom-endpoints)
10. [Polymorphic Integrations (Wishlist, Requirements, Matching, Reports, Search, Dashboard)](#10-polymorphic-integrations)
11. [Admin Endpoints (Overall & Bicycle-Isolated)](#11-admin-endpoints)

---

## 1. Architectural Overview & Brand Isolation

* **Dedicated Table Pair:** Bicycles are stored in dedicated `bicycles` and `bicycle_images` tables under category `Bicycles` (`categories.slug = 'bicycles'`), rather than mixing into `bikes` (which enforces engine/fuel/year/km fields).
* **Strict Category & Route Isolation:** Bicycle listings are strictly isolated from `GET /api/v1/cars`, `GET /api/v1/bikes`, `GET /api/v1/scooters`, `GET /api/v1/commercial`, and `GET /api/v1/spare-parts`.
* **Strict Shared-Brand Isolation (`brand_types`):** Brands such as **Hero** and **BSA** exist in both motorcycles and bicycles. `GET /api/v1/bicycles/brands` and bicycle creation validation strictly enforce membership via the `brand_types` junction table linked to the `Bicycles` `CarType`. Filtering bicycles by `Hero` never returns Hero motorcycles, and vice versa.
* **Dual Identifiers:** Single bicycles can be fetched via UUID (`...`) or auto-generated SEO slug (`trek-marlin-7-mtb-...`).
* **Media Storage & Limits:** Uploaded media is validated in `src/middlewares/upload.js` and stored in Cloudinary folder `autodeal4u/bicycles/{bicycleId}`:
  * **Images:** Up to `12` images (`1` `primary_image` + `secondary_images` / `images`), max `10MB` per file.
  * **Audio Clip:** Optional (`audio` file field or Cloudinary `audio_url`), max `20MB`.
  * **Walkaround Video:** Optional (`video` file field or Cloudinary `video_url`), max `100MB`.
  * Exceeding file size limits returns **`413 Payload Too Large`** (`code: "FILE_TOO_LARGE"`).

---

## 2. Data Model, Media Limits & Allowed Values

| Field | Type | Required | Allowed Values / Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUIDv4 | Read-only | Unique identifier |
| `user_id` | UUIDv4 | Read-only | Seller ID (Customer or Dealer) |
| `brand_id` *(aliases: `brand`, `brandName`)* | UUID / Slug / Name | **Yes** | Must belong to the 19 `Bicycles` brands mapped in `brand_types` |
| `brand_name` | String(100) | Optional | Custom brand name label (useful when selecting `Other Brands`, e.g., `Decathlon Rockrider`) |
| `vehicle_type_id` *(aliases: `vehicle_type`, `vehicleType`, `vehicleTypeId`, `type_id`, `type`)* | UUID / Slug / Name | Optional | Auto-resolved to active `Bicycles` `CarType` if omitted |
| `condition` | Enum | Optional | `'new'` \| `'used'` |
| `title` | String(200) | **Yes** | Min 2 chars (model, frame size, gearing, etc.) |
| `description` | Text(2000) | Optional | Detailed description & features |
| `price` | Decimal(10,2) | **Yes** | Price in INR (`> 0`, max `100000000`) |
| `price_negotiable` | Boolean | Optional | `true` \| `false` (default: `false`) |
| `primary_image` | File / URL | **Yes** *(at least 1 image total)* | Uploaded file or Cloudinary URL (`https://res.cloudinary.com/...`) |
| `secondary_images` / `images` | Files / URLs | Optional | Up to `11` secondary images (`12` total max) |
| `video_url` *(file field: `video`)* | String(500) / File | Optional | MP4/WebM/MOV/MKV/3GP/M4V/AVI (`<= 100MB`) or `https://res.cloudinary.com/...` |
| `audio_url` *(file field: `audio`)* | String(500) / File | Optional | MP3/WAV/AAC/M4A/OGG/FLAC/WebM/3GP (`<= 20MB`) or `https://res.cloudinary.com/...` |
| `state_id`, `district_id`, `city_id` | UUIDv4 | Optional | Location FKs *(auto-populated from seller profile if omitted)* |
| `posted_by_type` | Enum | Read-only | `'customer'` \| `'dealer'` |
| `b2b_listing` | Boolean | Optional | Dealer-only B2B flag (default: `false`) |
| `status` | Enum | Read-only / Update | `'active'`, `'sold'`, `'deleted'`, `'expired'` (default: `'active'`) |
| `slug` | String(255) | Read-only | Auto-generated unique SEO slug |
| `views_count` | Integer | Read-only | Auto-incremented views count |
| `approved_at`, `approved_by`, `rejection_reason` | Moderation | Read-only | Managed via Admin moderation endpoints |

---

## 3. Bicycle Catalog, 19 OLX Brands & Filter Counts

### 3.1 Seeded OLX Bicycle Brands (19)
`Hercules`, `Hero`, `Adrenix`, `Atlas`, `BSA`, `BTwin`, `Firefox`, `G Sports`, `Giant`, `HRX`, `Keysto`, `Leader`, `Montra`, `Ninety one`, `Scott`, `Trek`, `Triban`, `Vector 91`, `Other Brands`.

### 3.2 Get Bicycle Brands with Active Cycle Counts (Endpoint 1)
- **GET** `/api/v1/bicycles/brands` *(also `/api/v1/bicycles/vehicle-types/:vehicleTypeId/brands`, `/api/v1/bicycles/types/:typeId/brands`)*
- **Query Params:**
  - `include_empty`: `'true'` (default) | `'false'` (return only brands with `bicycle_count > 0`)
  - `condition`: `'new'` | `'used'`
  - `state_id`, `district_id`, `city_id`
  - `min_price`, `max_price`
  - `posted_by_type`: `'dealer'` | `'customer'`
  - `vehicle_type_id` / `type_id`
- **Response (`200 OK`):** `{ status: "success", count: <brandCount>, data: [...] }` — Array of bicycle-only brands sorted by cycle count DESC then name ASC. Each brand includes `id`, `name`, `slug`, `logo`, `logo_url`, `bicycle_count`, `cycle_count`, `count`, and `vehicles_count`.

### 3.2b Get Cycles List for a Chosen Brand (Endpoint 2)
- **GET** `/api/v1/bicycles/brands/:brandId` *(aliases: `/api/v1/bicycles/brands/:brandId/list`, `/api/v1/bicycles/brands/:brandId/bicycles`, `/api/v1/bicycles/brands/:brandId/cycles`)*
- **Path Param:** `:brandId` — Accepts Bicycle brand UUID, slug (e.g., `trek`, `hero`), or exact name (`404` if brand is not mapped to Bicycles).
- **Query Params:** All listing filters (`condition`, `min_price`, `max_price`, `state_id`, `district_id`, `city_id`, `search`/`q`, `sort_by`/`sortBy`, `sort_order`/`sortOrder`, `page`, `limit`).
- **Response (`200 OK`):** `{ status: "success", data: { brand: { id, name, slug, logo, bicycle_count, cycle_count, count }, bicycles: [...], cycles: [...], vehicles: [...], pagination: { ... } } }`.

### 3.3 Get Bicycle Types & Filter Metadata
- **GET** `/api/v1/bicycles/types` *(alias: `/api/v1/bicycles/vehicle-types`, or `GET /api/v1/types?category=bicycles`)*
- **GET** `/api/v1/types/:typeId/brands` — Also strictly scoped by `brand_types`.
- **GET** `/api/v1/bicycles/filters` — Returns filter metadata:
  - `vehicle_types`
  - `brands` (19 bicycle brands with live active `bicycle_count`)
  - `conditions` (`[{ value: 'new', label: 'New' }, { value: 'used', label: 'Used' }]`)
  - `price_range` (`{ min, max }`)
  - `sort_options` (`created_at`, `price`, `views_count`)

---

## 4. Listing Management

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| **POST** | `/api/v1/bicycles` | Required | `multipart/form-data` (files: `primary_image`, `secondary_images`/`images`, `video`, `audio`) or `application/json` with Cloudinary URLs |
| **GET** | `/api/v1/bicycles/me` | Required | Seller's own bicycles (`?status=active|sold|expired|deleted|all`, `?condition=`, `?brand=`) |
| **PATCH / PUT** | `/api/v1/bicycles/:id` | Owner / Admin | Update fields, upload/replace media, or clear optional media (`remove_video: true`, `remove_audio: true`) |
| **PATCH** | `/api/v1/bicycles/:id/sell` | Owner / Admin | Marks listing as `'sold'` |
| **DELETE** | `/api/v1/bicycles/:id` | Owner / Admin | Soft-deletes listing (`status = 'deleted'`) |

---

## 5. Public Discovery, Search & Brand Filtering

- **GET** `/api/v1/bicycles`
  - **Query Params:**
    - `brand` / `brand_id` / `brands` (comma-separated UUIDs or brand names/slugs, e.g., `?brand=trek` or `?brands=<uuid1>,<uuid2>`)
    - `vehicle_type_id` / `type_id` / `type`
    - `condition`: `'new'` | `'used'`
    - `search` / `q`: Searches `title`, `description`, `brand_name`, and associated `brand.name`
    - `min_price`, `max_price`
    - `state_id`, `district_id`, `city_id`
    - `posted_by_type`: `'dealer'` | `'customer'`
    - `b2b_listing`: `'true'` | `'false'`
    - `sortBy`: `'created_at'` | `'price'` | `'views_count'`
    - `sortOrder`: `'ASC'` | `'DESC'`
    - `page`, `limit` (max 100)
- **GET** `/api/v1/bicycles/seller/:sellerId` *(alias: `/api/v1/bicycles/user/:userId`)* — Public seller bicycle listings
- **GET** `/api/v1/bicycles/:id` — Single bicycle detail by UUID or `slug`

---

## 6. Media Management (Images, Video & Audio)

- **POST** `/api/v1/bicycles/:id/images` — Append images (`multipart/form-data` or JSON Cloudinary URLs; total limit `12`)
- **DELETE** `/api/v1/bicycles/:id/images/:imageId` — Remove an image (`>= 1` image must remain on listing)
- **PATCH** `/api/v1/bicycles/:id/images/:imageId/primary` — Set primary display image
- **POST** `/api/v1/bicycles/:id/video` — Upload/replace walkaround video (file field `video`, max `100MB`)
- **DELETE** `/api/v1/bicycles/:id/video` — Remove video & delete from Cloudinary
- **POST** `/api/v1/bicycles/:id/audio` — Upload/replace sound clip (file field `audio`, max `20MB`)
- **DELETE** `/api/v1/bicycles/:id/audio` — Remove audio & delete from Cloudinary

---

## 7. Similar & Recommended Bicycles

- **GET** `/api/v1/bicycles/:id/similar` — Similar brand/price-range active bicycles
- **GET** `/api/v1/bicycles/:id/recommended` *(or `/api/v1/bicycles/recommended`)*
- **GET** `/api/v1/bicycles/:id/similar-recommended` *(or `/api/v1/bicycles/similar-recommended`)*

---

## 8. Views & Lead Enquiries

- **GET / POST** `/api/v1/bicycles/:id/view` — Records a unique/guest view in `views` (`target_type: 'bicycle'`) and increments `views_count`
- **GET** `/api/v1/views/bicycle/:id` — Seller-only view analytics (`data.meta.total_views`, `views[]`)
- **POST** `/api/v1/bicycles/:id/enquire` *(alias: `/api/v1/bicycles/:id/interact`)* — Protected route; creates a `Lead` (`target_type: 'bicycle'`) and returns `201` with `data: lead`
- Polymorphic leads endpoints also support `target_type: 'bicycle'`:
  - `POST /api/v1/leads` (`{ target_type: 'bicycle', target_id: '<bicycleUuid>', ... }`)
  - `GET /api/v1/leads/seller?target_type=bicycle`
  - `GET /api/v1/leads/me?target_type=bicycle`
  - `GET /api/v1/leads/bicycle/:bicycleId`
  - `GET /api/v1/leads/summary` (`data.summary.by_target.bicycle`)

---

## 9. Dealer Showroom Endpoints

- **GET** `/api/v1/dealers/:id/bicycles` — Public active bicycles belonging to the specified dealer
- **GET** `/api/v1/locations/dealers/:dealerId/bicycles` — Location router alias for the same dealer showroom endpoint

---

## 10. Polymorphic Integrations

- **Wishlist (`target_type: 'bicycle'`):**
  - `POST /api/v1/wishlist/toggle` (`{ target_type: 'bicycle', target_id }` -> top-level `is_wishlisted: boolean`)
  - `POST /api/v1/wishlist` & `DELETE /api/v1/wishlist` (`target_type: 'bicycle'`)
  - `DELETE /api/v1/wishlist/bicycle/:bicycleId`
  - `GET /api/v1/wishlist?target_type=bicycle`
  - `GET /api/v1/wishlist/bicycle/:bicycleId` *(seller analytics: `total_wishlists`, `wishlists[]`)*
- **Requirements & Automatic Matching Notification:**
  - `POST /api/v1/requirements` with `target_type: 'bicycle'`:
    - Explicitly nullifies/ignores `model_id`, `year`, and `vehicle_type_id`.
    - Accepts `brand_id` (or `brand_name` / `brand`), optional `condition` (`new` | `used`), `min_price`, `max_price`, `purchase_plan_days` / `purchase_plan`, and `description`.
  - `GET /api/v1/requirements/:id/match-bicycles` — Returns matched active bicycles (`bicycles`, `vehicles`, `listings`, `data`).
  - Newly posted/activated bicycles enqueue `notificationQueue.add({ bicycleId })`, running `matchRequirementsForBicycle` and creating `Notification` records with `target_type: 'bicycle'`.
- **Listing Reports:**
  - `POST /api/v1/car-reports` with `{ target_type: 'bicycle', target_id, reason, description }`.
- **Global Search (Category-Grouped Isolation):**
  - `GET /api/v1/search?q=Hero&target_type=all` returns grouped results under `data.by_category` (`cars`, `commercial`, `bikes`, `scooters`, `spare_parts`, `bicycles`) plus `counts_by_category`, keeping Hero motorcycles under `by_category.bikes` and Hero bicycles under `by_category.bicycles`.
  - `GET /api/v1/search?q=Trek&target_type=bicycle` searches only bicycles (`data.bicycles` + `data.results`).
- **User Dashboard:**
  - `GET /api/v1/users/me/dashboard` includes `bicycles` in overall summary and supports `?category=bicycles` for isolated bicycle seller/buyer metrics.

---

## 11. Admin Endpoints

All endpoints under `/api/v1/admin/*` require `admin` JWT auth (`protect`, `adminOnly`). Accepts category slug segments `bicycles` or `bicycle`:

- **Bicycle Inventory CRUD:**
  - `GET /api/v1/admin/bicycles`, `GET /api/v1/admin/bicycles/:id`
  - `POST /api/v1/admin/bicycles`, `PUT/PATCH /api/v1/admin/bicycles/:id`
  - `PATCH /api/v1/admin/bicycles/:id/sell`, `DELETE /api/v1/admin/bicycles/:id`
- **Traffic & Analytics:**
  - `GET /api/v1/admin/traffic` (`data.bicycles` and `data.by_category.bicycles`)
  - `GET /api/v1/admin/traffic/bicycles` (`category: 'bicycle'` strictly isolated)
- **Dealers:**
  - `GET /api/v1/admin/dealers?category=bicycles`
  - `GET /api/v1/admin/dealers/:dealerId/bicycles`
  - `GET /api/v1/admin/dealers/:dealerId/listings?category=bicycles` (and included in `?category=all`)
- **Enquiries, Requirements, Moderation & Reports:**
  - `GET /api/v1/admin/enquiries/bicycles`
  - `GET /api/v1/admin/requirements/bicycles`
  - `GET /api/v1/admin/listings/pending/bicycles`
  - `PATCH /api/v1/admin/listings/:id/approve` & `PATCH /api/v1/admin/listings/:id/reject`
  - `GET /api/v1/admin/reports/bicycles` & `GET /api/v1/admin/reports/bicycles/unread-count`
