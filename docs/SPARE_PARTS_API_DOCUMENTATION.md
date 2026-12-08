# Spare Parts API Documentation

**Base Path:** `/api/v1/spare-parts` *(alias: `/api/spare-parts`)*  
**Polymorphic `target_type`:** `spare_part`

---

## 1. Taxonomy & Catalog

Spare Parts live under the `Spare parts` category (`categories.slug = 'spare-parts'`) with dedicated `spare_parts` and `spare_part_images` tables.

### Seeded Types (`car_types` under `Spare parts`)
| Name | Slug | Notes |
| :--- | :--- | :--- |
| **Wheels & Tyres** | `wheels-and-tyres` | Alloys, steel rims, car/bike tyres, tubes |
| **Audio & Other Accessories** | `audio-and-other-accessories` | Car stereos, speakers, intercoms, cameras, mounts |
| **Other Spare Parts** | `other-spare-parts` | Engine/body/electrical spares and general parts |

### Get Spare Part Types (with Active Counts)
- **Endpoint:** `GET /api/v1/spare-parts/types` *(alias: `/api/v1/spare-parts/vehicle-types`, `/api/v1/types?category=spare-parts`)*
- **Query Params:** `include_empty` (`true` | `false`, default `true`), `vehicle_category` (`all` | `car` | `bike` | `scooty` | `commercial`)

### Get Filter Metadata
- **Endpoint:** `GET /api/v1/spare-parts/filters`
- **Response (`200 OK`):** Returns `types` (with counts), `vehicle_categories` (`all`, `car`, `bike`, `scooty`, `commercial`), `conditions` (`new`, `used`), and `price_range` (`min`, `max`).

---

## 2. Create, List, Filter & Manage Spare Parts

### Create Listing (`POST /api/v1/spare-parts`)
- **Auth:** Required (`Bearer <token>`)
- **Content-Type:** `multipart/form-data` or `application/json` (Cloudinary HTTPS URLs)
- **Fields:**
  - `vehicle_type_id` / `type` *(required)* — UUID, slug, or name of an active type under `Spare parts`
  - `vehicle_category` *(optional, default `'all'`)* — `all` | `car` | `bike` | `scooty` | `commercial`
  - `title` *(required)* — e.g. `"Michelin 15-inch Car Alloy Tyres Set"`
  - `description` *(optional)* — key features (brand, model, age, specs)
  - `brand_name` *(optional)* — free-text brand (e.g. `MRF`, `Sony`, `Michelin`)
  - `condition` *(optional)* — `new` | `used`
  - `price` *(required)*, `price_negotiable` *(optional boolean)*
  - `state_id`, `district_id`, `city_id` *(optional UUIDs; auto-filled from user profile when omitted)*
  - `primary_image` + `secondary_images` / `images` *(at least 1 image required; max 12)*

### Browse & Filter (`GET /api/v1/spare-parts`)
- **Query Parameters:**
  - `type` / `type_id` / `vehicle_type_id` — UUID, slug, or comma-separated slugs/UUIDs (e.g. `?type=wheels-and-tyres`)
  - `vehicle_category` — `car` | `bike` | `scooty` | `commercial` | `all` *(pass `include_universal=true` to also include `'all'` listings)*
  - `condition` — `new` | `used`
  - `brand_name` / `brand` — case-insensitive partial match
  - `min_price`, `max_price`
  - `state_id`, `district_id`, `city_id`
  - `dealer_id` / `user_id`, `posted_by` (`customer` | `dealer`), `b2b_listing`, `status`
  - `q` / `search` — token-aware search across `title`, `description`, `brand_name`
  - `sort_by` (`created_at` | `price` | `views_count`), `sort_order` (`ASC` | `DESC`), `page`, `limit`

### Seller & Dealer Endpoints
- `GET /api/v1/spare-parts/me` *(Auth required — logged-in seller's listings)*
- `GET /api/v1/spare-parts/seller/:sellerId` *(alias `/user/:userId`)*
- `GET /api/v1/dealers/:id/spare-parts` *(and `/api/v1/locations/dealers/:dealerId/spare-parts`)*
- `GET /api/v1/spare-parts/:id` *(UUID or slug)*
- `GET /api/v1/spare-parts/:id/similar`, `/:id/recommended`, `/:id/similar-recommended`
- `PUT/PATCH /api/v1/spare-parts/:id`, `PATCH /api/v1/spare-parts/:id/sell`, `DELETE /api/v1/spare-parts/:id`
- `POST /api/v1/spare-parts/:id/images`, `DELETE /:id/images/:imageId`, `PATCH /:id/images/:imageId/primary`
- `POST /api/v1/spare-parts/:id/view`, `POST /api/v1/spare-parts/:id/enquire`

> **Isolation Rule:** Spare parts live in `spare_parts` and are strictly excluded from `GET /api/v1/cars`, `GET /api/v1/bikes`, `GET /api/v1/scooters`, and `GET /api/v1/commercial`.

---

## 3. Polymorphic Sync (`target_type: 'spare_part'`)

- **Wishlist:** `POST /api/v1/wishlist` / `POST /api/v1/wishlist/toggle` (`{ target_id, target_type: 'spare_part' }`), `GET /api/v1/wishlist?target_type=spare_part`, `GET /api/v1/wishlist/spare-part/:id`, `DELETE /api/v1/wishlist/spare-part/:id`
- **Leads / Enquiries:** `POST /api/v1/leads` (`target_type: 'spare_part'`), `GET /api/v1/leads/seller?target_type=spare_part`, `GET /api/v1/leads/me?target_type=spare_part`, `GET /api/v1/leads/summary?target_type=spare_part`, `GET /api/v1/leads/spare-part/:id`
- **Views:** `GET /api/v1/views/spare-part/:id` *(owner analytics)*
- **Requirements (`brand_id` optional):** `POST /api/v1/requirements` supports `target_type: 'spare_part'` without `brand_id` (using `vehicle_type_id`, `vehicle_category`, `condition`, `min_price`/`max_price`, `description`, `purchase_plan_days`). Matching endpoint: `GET /api/v1/requirements/:id/match-spare-parts`. Automatic notification matching runs on `sparePartId` creation/update.
- **Reports:** `POST /api/v1/car-reports` with `{ target_type: 'spare_part', target_id, reason, description }`
- **Global Search & Dashboard:** `GET /api/v1/search?target_type=spare_part&q=...` and `GET /api/v1/users/me/dashboard?category=spare-parts`
- **Admin Endpoints:** `/api/v1/admin/spare-parts/*`, `/admin/traffic/spare-parts`, `/admin/dealers?category=spare-parts`, `/admin/dealers/:dealerId/spare-parts`, `/admin/enquiries/spare-parts`, `/admin/requirements/spare-parts`, `/admin/listings/pending/spare-parts`, `/admin/reports/spare-parts`
