# AutoDeal4U Scooter API Specification & Documentation

> **Version:** 1.0.0  
> **Architecture:** Unified Two-Wheeler Storage (Modified Option B — shared `bikes` table scoped by `Scooty` category & `vehicle_type_id`, preserving full polymorphic parity for Leads, Wishlists, Views, Reports & Requirements)  
> **Base URLs:** `/api/v1/scooters`, `/api/scooters`, `/api/v1/scooty`, `/api/scooty`  
> **Auth:** JWT Bearer Token (`Authorization: Bearer <token>`)

---

## Table of Contents
1. [Architectural Overview & Category Scoping](#1-architectural-overview--category-scoping)
2. [Scooter Vehicle Types, Brands & Yamaha Models](#2-scooter-vehicle-types-brands--yamaha-models)
3. [Scooter Catalog Endpoints (Types, Brands, Models)](#3-scooter-catalog-endpoints)
4. [Listing Management (Create, Update, Sell, Delete)](#4-listing-management)
5. [Public Discovery, Search & Filtering](#5-public-discovery-search--filtering)
6. [Media Management (Images, Video, Audio)](#6-media-management)
7. [Similar & Recommended Scooters](#7-similar--recommended-scooters)
8. [Views & Lead Enquiries](#8-views--lead-enquiries)
9. [Dashboard Split (`?category=scooters` / `?scooty`)](#9-dashboard-split)
10. [Polymorphic Integrations](#10-polymorphic-integrations)

---

## 1. Architectural Overview & Category Scoping

* **Zero Code Duplication:** Scooter routes delegate to the battle-tested two-wheeler engine (`bikeService`) with strict category scoping (`categorySlug: 'scooty'`).
* **Complete Listing Separation:**
  * `GET /api/v1/scooters` and `/api/v1/scooty` return **only** listings whose `vehicle_type_id` belongs to the `Scooty` category (`Petrol Scooters`, `Electric Scooters`, `Maxi Scooters`).
  * `GET /api/v1/bikes` excludes `Scooty`-category vehicle types so motorcycles and scooters stay cleanly separated.
  * `GET /api/v1/scooters/:id` returns `404` if given a Motorcycle ID.
* **Shared Polymorphic Contract:** Enquiries (`leads`), Wishlists (`wishlists`), Views (`views`), Reports (`car_reports`), and Requirements (`requirements`) continue using `target_type: "bike"` without DB `ENUM` fragmentation. Payloads mirror [Bike API Documentation](BIKE_API_DOCUMENTATION.md), returning both `scooter` / `scooters` and `bike` / `bikes` keys for seamless client compatibility.

---

## 2. Scooter Vehicle Types, Brands & Yamaha Models

### 2.1 Vehicle Types (Category: `Scooty`, slug: `scooty`)
| Name | Slug | Order |
|---|---|---|
| Petrol Scooters | `petrol-scooters` | 1 |
| Electric Scooters | `electric-scooters` | 2 |
| Maxi Scooters | `maxi-scooters` | 3 |

### 2.2 Seeded Scooter Brands (46 Normalized Brands)
`22Kymco`, `Ampere`, `Aprilia`, `Avan Motors`, `Bajaj`, `Benling`, `BGauss`, `BMW`, `Bounce`, `Chetak`, `EeVe`, `Eider`, `Evolet`, `Gemopai`, `Hero`, `Hero Electric`, `Hero Honda`, `Honda`, `Hop Electric`, `Husqvarna`, `Hyosung`, `iVOOMi`, `Joy e-bike`, `Kinetic`, `Lambretta`, `LML`, `Mahindra`, `Numeros`, `Odysse` *(merged `Odysee`)*, `Okaya`, `OLA`, `Okinawa`, `Other Brands` *(merged `Other`)*, `Piaggio`, `PURE EV`, `River`, `Simple Energy`, `Suzuki`, `Techo Electra`, `TVS`, `Twenty Two Motors`, `UM`, `Vespa`, `Vida`, `Yamaha`, `Yo`.

> Non-scooter brands (e.g., `Harley-Davidson`, `Royal Enfield`, `Ducati`) are excluded from scooter types.

### 2.3 Seeded Yamaha Scooter Models (15 Normalized Models)
`Fascino 125`, `RayZR 125 Fi Hybrid`, `Ray [2016]`, `Ray Z`, `Alpha`, `Fascino 110`, `Cygnus Ray ZR`, `RayZR 125` *(normalized `Ray ZR 125`)*, `150cc Scooter`, `D'eLight`, `Neo` *(dropped `yamaha-neo`)*, `Ray 125`, `Fascino`, `Nmax 155`, `Aerox 155`.

---

## 3. Scooter Catalog Endpoints

### 3.1 Get Scooter Vehicle Types
* **Endpoint:** `GET /api/v1/scooters/vehicle-types` *(Alias: `GET /api/v1/scooters/types`)*
* **Query Params:** `include_empty` (`true`|`false`), `include_brands` (`true`|`false`)
* **Auth:** Public
* **Response (`200 OK`):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "3a762207-ff8d-44d0-9c1e-293748618bc3",
      "name": "Petrol Scooters",
      "slug": "petrol-scooters",
      "icon_url": null,
      "order": 1,
      "bike_count": 12,
      "vehicles_count": 12,
      "scooter_count": 12
    }
  ]
}
```

### 3.2 Get Scooter Brands (with `model_count` & `scooter_count`)
* **Endpoint:** `GET /api/v1/scooters/brands`
* **Scoped by Type:** `GET /api/v1/scooters/vehicle-types/:vehicleTypeId/brands` *(or `/types/:typeId/brands`)*
* **Query Params:** `vehicle_type_id` / `type_id` (UUID or slug), `include_empty` (`true`|`false`)
* **Auth:** Public
* **Response (`200 OK`):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "...",
      "name": "Yamaha",
      "slug": "yamaha",
      "logo": null,
      "logo_url": null,
      "bike_count": 4,
      "vehicles_count": 4,
      "scooter_count": 4,
      "model_count": 15,
      "models_count": 15
    }
  ]
}
```

### 3.3 Get Scooter Models by Brand (with `scooter_count`)
* **Endpoint:** `GET /api/v1/scooters/brands/:brandId/models`
* **Identifier (`:brandId`):** UUID, numeric `external_id`, brand `slug` (e.g. `yamaha`), or exact name.
* **Query Params:** `vehicle_type_id` / `type_id`, `include_empty` (`true`|`false`)
* **Response (`200 OK`):**
```json
{
  "status": "success",
  "brand": { "id": "...", "name": "Yamaha", "slug": "yamaha" },
  "data": [
    {
      "id": "...",
      "brandId": "...",
      "name": "Fascino 125",
      "body_type": "Scooter",
      "image_url": null,
      "bike_count": 2,
      "vehicles_count": 2,
      "scooter_count": 2
    }
  ]
}
```

---

## 4. Listing Management

Uses the exact same payload fields as [Bike API Documentation](BIKE_API_DOCUMENTATION.md):
* `POST /api/v1/scooters` *(Auth: Required)* — Creates a scooter listing. If `vehicle_type_id` is omitted, automatically assigns `Electric Scooters` (for `fuel_type: "Electric"`), `Maxi Scooters` (for Maxi Scooter models like `Aerox 155`/`Nmax 155`), or `Petrol Scooters`. Passing a non-scooter `vehicle_type_id` returns `400`.
* `GET /api/v1/scooters/me` *(Auth: Required)* — Seller's own scooter listings.
* `PATCH /api/v1/scooters/:id` & `PUT /api/v1/scooters/:id` *(Auth: Required, owner/admin)*
* `PATCH /api/v1/scooters/:id/sell` *(Auth: Required, owner/admin)*
* `DELETE /api/v1/scooters/:id` *(Auth: Required, owner/admin)*

---

## 5. Public Discovery, Search & Filtering

* **Endpoint:** `GET /api/v1/scooters` *(Optional Auth)*
* **Supported Query Filters:** `brand_id`/`brand`, `model_id`/`model`, `vehicle_type_id`/`vehicle_type`, `fuel_type` (`Petrol`, `Electric`, `Hybrid`, `CNG`, `Others`), `ownership`, `min_price`, `max_price`, `min_year`, `max_year`, `min_km`, `max_km`, `state_id`/`state`, `district_id`/`district`, `city_id`/`city`, `b2b_listing`, `q`/`search`, `sort_by` (`created_at`, `price`, `km_driven`, `year`, `views_count`), `sort_order` (`ASC`|`DESC`), `page`, `limit`.
* **Seller Public Showrooms:** `GET /api/v1/scooters/seller/:sellerId` *(Alias: `/user/:userId`)*
* **Single Listing Detail:** `GET /api/v1/scooters/:id` *(UUID or slug)*

---

## 6. Media Management

* `POST /api/v1/scooters/:id/images` — Upload/attach up to 12 Cloudinary images
* `DELETE /api/v1/scooters/:id/images/:imageId`
* `PATCH /api/v1/scooters/:id/images/:imageId/primary`
* `POST /api/v1/scooters/:id/video`
* `POST /api/v1/scooters/:id/audio`

---

## 7. Similar & Recommended Scooters

* `GET /api/v1/scooters/similar-recommended` & `GET /api/v1/scooters/:id/similar-recommended`
* `GET /api/v1/scooters/recommended` & `GET /api/v1/scooters/:id/recommended`
* `GET /api/v1/scooters/:id/similar`

---

## 8. Views & Lead Enquiries

* `POST /api/v1/scooters/:id/view` *(Alias: `GET /api/v1/scooters/:id/view`)*
* `POST /api/v1/scooters/:id/enquire` *(Alias: `POST /api/v1/scooters/:id/interact`, Auth: Required; `source`: `call` | `whatsapp` | `message`)* — Verifies scooter scope and creates a Lead with `target_type: "bike"`.

---

## 9. Dashboard Split

* **Endpoint:** `GET /api/v1/users/me/dashboard?category=scooters` *(Aliases: `?category=scooty`, `?category=scooter`, `?scooters`, `?scooty`, `?scooter`)*
* Returns **strictly** scooter-scoped `inventory`, `leads_received`, `requirements`, and `enquiries_sent` without returning cars, commercial vehicles, or motorcycle data:
```json
{
  "status": "success",
  "data": {
    "category": "scooter",
    "seller": {
      "inventory": { "total": 1, "active": 1, "sold": 0, "deleted": 0, "expired": 0 },
      "leads_received": { "total": 1, "active_inventory": 1, "deleted_inventory": 0, "by_source": { "whatsapp": 1, "call": 0, "message": 0 } }
    },
    "buyer": {
      "requirements": { "total": 1, "active": 1, "expired": 0, "bought": 0, "deleted": 0 },
      "enquiries_sent": { "total": 0, "active_inventory": 0, "deleted_inventory": 0, "by_source": { "whatsapp": 0, "call": 0, "message": 0 } }
    },
    "inventory": { "total": 1, "active": 1, "sold": 0, "deleted": 0, "expired": 0 },
    "leads_received": { "total": 1, "active_inventory": 1, "deleted_inventory": 0, "by_source": { "whatsapp": 1, "call": 0, "message": 0 } },
    "requirements": { "total": 1, "active": 1, "expired": 0, "bought": 0, "deleted": 0 },
    "enquiries_sent": { "total": 0, "active_inventory": 0, "deleted_inventory": 0, "by_source": { "whatsapp": 0, "call": 0, "message": 0 } }
  }
}
```

---

## 10. Polymorphic Integrations

When integrating Wishlist, Reports, Views, Leads, or Requirements directly via unified endpoints (`/api/v1/wishlist`, `/api/v1/car-reports`, `/api/v1/leads`, `/api/v1/requirements`), pass:
* `"target_type": "bike"`
* `"target_id": "<scooter_uuid>"`
* For Requirements, include the scooter's `vehicle_type_id` (e.g. `petrol-scooters` or `electric-scooters` UUID) so requirement alerts and `?category=scooters` dashboard counts stay scoped to scooters.

---

## 11. Admin Moderation & Category-Isolated Endpoints

All scooter admin endpoints strictly scope to `Scooty` types (returning `404` for Motorcycle IDs):

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/admin/scooters` *(alias `/admin/scooty`)* | List all scooters with admin filters |
| `GET` | `/api/v1/admin/scooters/:id` | Single scooter detail (`404` for motorcycle IDs) |
| `POST` | `/api/v1/admin/scooters` | Create scooter listing |
| `PUT` / `PATCH` | `/api/v1/admin/scooters/:id` | Update scooter listing |
| `PATCH` | `/api/v1/admin/scooters/:id/sell` | Mark scooter as sold |
| `DELETE` | `/api/v1/admin/scooters/:id` | Soft delete scooter listing |
| `GET` | `/api/v1/admin/dealers/:dealerId/scooters` | All scooters belonging to a dealer |
| `GET` | `/api/v1/admin/enquiries/scooters` | Buyer leads for scooters only |
| `GET` | `/api/v1/admin/requirements/scooters` | Buyer requirements for scooters only |
| `GET` | `/api/v1/admin/reports/scooters` | Flagged reports on scooters only |
| `GET` | `/api/v1/admin/listings/pending/scooters` | Pending moderation scooters only |
| `GET` | `/api/v1/admin/traffic/scooters` | Traffic & listing stats for scooters only |

See [ADMIN_API_INTEGRATION_REPORT.md](ADMIN_API_INTEGRATION_REPORT.md) for the complete Admin API specification.
