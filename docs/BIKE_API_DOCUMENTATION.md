# AutoDeal4U Bike API Specification & Documentation

> **Version:** 1.0.0  
> **Target Audience:** Frontend Web & Mobile (Flutter/React/Next.js) Developers, Backend Engineers, QA  
> **Base URL:** `/api/v1/bikes` (with `/api/bikes` aliases supported)  
> **Auth:** JWT Bearer Token (`Authorization: Bearer <token>`)

---

## Table of Contents
1. [Architectural Overview & Standards](#1-architectural-overview--standards)
2. [Data Model & Allowed Values](#2-data-model--allowed-values)
3. [Bike Catalog & Taxonomy (Types, Brands, Models)](#3-bike-catalog--taxonomy)
4. [Listing Management (Create, Update, Delete, Sell)](#4-listing-management)
5. [Public Discovery, Search & Filtering](#5-public-discovery-search--filtering)
6. [Media Management (Images, Video, Engine Audio)](#6-media-management)
7. [Similar & Recommended Bikes](#7-similar--recommended-bikes)
8. [Views & Lead Enquiries (Call, WhatsApp, Chat)](#8-views--lead-enquiries)
9. [Dealer Showroom Endpoints](#9-dealer-showroom-endpoints)
10. [Polymorphic Integrations (Wishlist, Reports, Requirements)](#10-polymorphic-integrations)
11. [Admin Moderation Endpoints](#11-admin-moderation-endpoints)

---

## 1. Architectural Overview & Standards

* **Polymorphic Vehicle Ecosystem:** Bikes operate as a first-class vehicle type alongside Cars and Commercial Vehicles with full feature parity across views, wishlists, lead generation, requirements matching, and dealer showrooms.
* **Dual Identifiers:** Single bike resources can be fetched by UUID (e.g., `8f1e2d3c-4b5a-6789-0123-abcdef456789`) or unique SEO slug (e.g., `yamaha-yzf-r15-v4-2023-8f1e2d3c`).
* **Cloudinary Media Streaming:** All images, video walk-arounds, and engine exhaust audio files are validated and stored in Cloudinary (`https://res.cloudinary.com/...`).
* **Authentication Standards:**
  * Public endpoints: No token required, but accepts `optionalAuth` to personalize `is_wishlisted`, dealer context, or seller ownership.
  * Protected endpoints: Requires `Authorization: Bearer <jwt_token>` header.

---

## 2. Data Model & Allowed Values

### 2.1 Bike Attributes

| Field | Type | Required | Description / Allowed Values |
| :--- | :--- | :--- | :--- |
| `id` | UUIDv4 | Read-only | Unique identifier |
| `user_id` | UUIDv4 | Read-only | ID of seller (Customer or Dealer) |
| `brand_id` | UUID / String | **Yes** | Brand identifier (or name) |
| `model_id` | UUID / String | **Yes** | Model identifier (or name) |
| `vehicle_type_id` | UUID / String | Optional | Bike type (Motorcycle, Scooter, Cruiser, etc.) |
| `title` | String(200) | Optional | Custom listing title |
| `year` | Integer | **Yes** | Registration / manufacturing year (`1900` to `currentYear + 1`) |
| `price` | Decimal(10,2) | **Yes** | Selling price in INR (`> 0`) |
| `price_negotiable` | Boolean | Optional | `true` \| `false` (default: `false`) |
| `km_driven` | Integer | **Yes** | Odometer reading in km (`>= 0`) |
| `fuel_type` | Enum | **Yes** | `'Petrol'`, `'Electric'`, `'CNG'`, `'Hybrid'`, `'Others'` |
| `ownership` | Enum | Optional | `'1st Owner'`, `'2nd Owner'`, `'3rd Owner'`, `'4th+ Owner'` (default: `'1st Owner'`) |
| `b2b_listing` | Boolean | Optional | Dealer-to-dealer trade flag (default: `false`) |
| `prior_appointments` | Boolean | Optional | Appointment required for inspection (default: `false`) |
| `insurance_type` | String | Optional | `'Comprehensive'`, `'Third Party'`, `'Not Insured'` (default: `'Not Insured'`) |
| `insurance_expiry_date`| Date (ISO) | Optional | `YYYY-MM-DD` |
| `description` | Text | Optional | Freeform bike description |
| `status` | Enum | Read-only / Update | `'active'`, `'sold'`, `'deleted'`, `'expired'` (default: `'active'`) |
| `state_id`, `district_id`, `city_id` | UUIDv4 | Optional | Location hierarchy references |
| `video_url` | String(500) | Optional | Cloudinary video URL |
| `audio_url` | String(500) | Optional | Cloudinary audio URL (exhaust sound) |
| `images` | Array | **Yes** | Array of bike image objects (minimum 1 primary image) |

---

## 3. Bike Catalog & Taxonomy

Retrieve vehicle types, brands, and models specific to motorcycles and scooters.

### 3.1 Get Bike Vehicle Types
Returns all bike categories (e.g., Commuter, Sports, Cruiser, Scooter, Electric Scooter, Adventure).

* **Method / Endpoint:** `GET /api/v1/bikes/vehicle-types` (Alias: `GET /api/v1/bikes/types`)
* **Auth:** Public

#### Response (`200 OK`)
```json
{
  "status": "success",
  "data": {
    "types": [
      {
        "id": "11111111-2222-3333-4444-555555555555",
        "name": "Sports Bike",
        "slug": "sports-bike",
        "icon_url": "https://res.cloudinary.com/autodeal4u/icons/sports_bike.png",
        "bike_count": 42
      },
      {
        "id": "22222222-3333-4444-5555-666666666666",
        "name": "Scooter",
        "slug": "scooter",
        "icon_url": "https://res.cloudinary.com/autodeal4u/icons/scooter.png",
        "bike_count": 68
      }
    ]
  }
}
```

---

### 3.2 Get Bike Brands
* **Method / Endpoint:** `GET /api/v1/bikes/brands`
* **Optional Sub-resource:** `GET /api/v1/bikes/types/:typeId/brands`
* **Auth:** Public

#### Response (`200 OK`)
```json
{
  "status": "success",
  "data": {
    "brands": [
      {
        "id": "33333333-4444-5555-6666-777777777777",
        "name": "Yamaha",
        "slug": "yamaha",
        "logo_url": "https://res.cloudinary.com/autodeal4u/brands/yamaha.png",
        "bike_count": 35
      },
      {
        "id": "44444444-5555-6666-7777-888888888888",
        "name": "Royal Enfield",
        "slug": "royal-enfield",
        "logo_url": "https://res.cloudinary.com/autodeal4u/brands/re.png",
        "bike_count": 54
      }
    ]
  }
}
```

---

### 3.3 Get Bike Models by Brand
* **Method / Endpoint:** `GET /api/v1/bikes/brands/:brandId/models`
* **Auth:** Public

#### Response (`200 OK`)
```json
{
  "status": "success",
  "data": {
    "models": [
      {
        "id": "55555555-6666-7777-8888-999999999999",
        "brand_id": "33333333-4444-5555-6666-777777777777",
        "name": "YZF R15 V4",
        "slug": "yzf-r15-v4",
        "bike_count": 14
      },
      {
        "id": "66666666-7777-8888-9999-000000000000",
        "brand_id": "33333333-4444-5555-6666-777777777777",
        "name": "MT-15 V2",
        "slug": "mt-15-v2",
        "bike_count": 18
      }
    ]
  }
}
```

---

## 4. Listing Management

### 4.1 Create Bike Listing
Supports both **`multipart/form-data`** (direct file uploads to Cloudinary) and **`application/json`** (pre-uploaded Cloudinary URLs).

* **Method / Endpoint:** `POST /api/v1/bikes`
* **Auth:** Required (Customer or Dealer)
* **Headers:** `Authorization: Bearer <token>`, `Content-Type: multipart/form-data` (or `application/json`)

#### Multipart Payload Example:
```
brand_id: 33333333-4444-5555-6666-777777777777
model_id: 55555555-6666-7777-8888-999999999999
vehicle_type_id: 11111111-2222-3333-4444-555555555555
year: 2023
price: 185000
price_negotiable: true
km_driven: 12000
fuel_type: petrol
ownership: 1st owner
b2b_listing: false
prior_appointments: false
insurance_type: Comprehensive
insurance_expiry_date: 2027-08-15
state: Tamil Nadu
district: Coimbatore
city: Gandhipuram
description: Single owner Yamaha R15 V4 in pristine condition. All service records available at authorized Yamaha service center.
primary_image: [BINARY FILE] (or Cloudinary URL)
secondary_images: [BINARY FILE 1, BINARY FILE 2, ...]
video: [OPTIONAL MP4/MOV FILE]
audio: [OPTIONAL MP3/WAV FILE]
```

#### Success Response (`201 Created`)
```json
{
  "status": "success",
  "message": "Bike listed successfully.",
  "data": {
    "bike": {
      "id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
      "slug": "yamaha-yzf-r15-v4-2023-8f1e2d3c",
      "user_id": "99999999-8888-7777-6666-555555555555",
      "brand_id": "33333333-4444-5555-6666-777777777777",
      "model_id": "55555555-6666-7777-8888-999999999999",
      "vehicle_type_id": "11111111-2222-3333-4444-555555555555",
      "year": 2023,
      "price": 185000,
      "price_negotiable": true,
      "km_driven": 12000,
      "fuel_type": "Petrol",
      "ownership": "1st Owner",
      "b2b_listing": false,
      "prior_appointments": false,
      "insurance_type": "Comprehensive",
      "insurance_expiry_date": "2027-08-15",
      "status": "active",
      "views_count": 0,
      "video_url": null,
      "audio_url": null,
      "primary_image": "https://res.cloudinary.com/autodeal4u/bikes/primary_8f1e.jpg",
      "images": [
        {
          "id": "aaaa1111-bb22-cc33-dd44-ee55ff667788",
          "image_url": "https://res.cloudinary.com/autodeal4u/bikes/primary_8f1e.jpg",
          "is_primary": true,
          "sort_order": 0
        },
        {
          "id": "aaaa2222-bb33-cc44-dd55-ee66ff778899",
          "image_url": "https://res.cloudinary.com/autodeal4u/bikes/side_8f1e.jpg",
          "is_primary": false,
          "sort_order": 1
        }
      ],
      "seller": {
        "id": "99999999-8888-7777-6666-555555555555",
        "full_name": "Karthik Raja",
        "role": "dealer",
        "dealerProfile": {
          "company_name": "Raja Two Wheelers",
          "city": "Coimbatore"
        }
      }
    }
  }
}
```

---

### 4.2 Update Bike Listing
* **Method / Endpoint:** `PUT /api/v1/bikes/:id` or `PATCH /api/v1/bikes/:id`
* **Auth:** Required (Owner or Admin)
* **Headers:** `Authorization: Bearer <token>`
* **Body:** JSON or Multipart form data with any fields to update (e.g., `price`, `km_driven`, `description`, etc.).

---

### 4.3 Mark Bike as Sold
Quick status shortcut to change listing status from `active` to `sold`.

* **Method / Endpoint:** `PATCH /api/v1/bikes/:id/sell`
* **Auth:** Required (Owner or Admin)

#### Response (`200 OK`)
```json
{
  "status": "success",
  "message": "Bike marked as sold.",
  "data": {
    "bike": {
      "id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
      "status": "sold"
    }
  }
}
```

---

### 4.4 Delete Bike Listing (Soft Delete)
* **Method / Endpoint:** `DELETE /api/v1/bikes/:id`
* **Auth:** Required (Owner or Admin)

#### Response (`200 OK`)
```json
{
  "status": "success",
  "message": "Bike deleted successfully."
}
```

---

### 4.5 Get Current Seller's Own Bikes (`/me`)
Returns all bikes posted by the authenticated user across all statuses (`active`, `sold`, `expired`, `deleted`).

* **Method / Endpoint:** `GET /api/v1/bikes/me`
* **Auth:** Required (`Bearer <token>`)
* **Query Params:**
  * `status`: `'active'` \| `'sold'` \| `'expired'` \| `'deleted'` \| `'all'`
  * `page`: `1` (default)
  * `limit`: `20` (default)

---

## 5. Public Discovery, Search & Filtering

### 5.1 Browse / Search Bike Listings
* **Method / Endpoint:** `GET /api/v1/bikes`
* **Auth:** Public (`optionalAuth` sets `is_wishlisted`)

#### Supported Query Parameters

| Parameter | Type | Example | Description |
| :--- | :--- | :--- | :--- |
| `page` | Integer | `1` | Page number |
| `limit` | Integer | `20` | Results per page (max 100) |
| `sort_by` | String | `price` | Sort key: `created_at`, `price`, `km_driven`, `year`, `views_count` |
| `sort_order` | String | `DESC` | `ASC` \| `DESC` |
| `q` / `search` | String | `Yamaha R15` | Full-text title, brand, model, description search |
| `brand_id` / `brand` | String | `Yamaha` | Filter by brand ID or name |
| `model_id` / `model` | String | `MT-15` | Filter by model ID or name |
| `vehicle_type_id` | UUID | `...` | Filter by vehicle category |
| `min_price`, `max_price` | Number | `min_price=50000&max_price=200000` | Price range in INR |
| `min_km`, `max_km` | Number | `max_km=25000` | Kilometer driven range |
| `min_year`, `max_year` | Integer | `min_year=2021` | Year range |
| `fuel_type` / `fuel_types` | String / Array | `fuel_type=petrol` | Filter by fuel type |
| `ownership` | String | `1st Owner` | Filter by owner count |
| `b2b` / `b2b_listing` | Boolean | `true` | Filter dealer B2B listings |
| `state_id`, `district_id`, `city_id` | UUID | `...` | Location hierarchy filters |
| `state`, `district`, `city` | String | `city=Coimbatore` | Case-insensitive location name filters |
| `posted_by_type` | String | `dealer` \| `customer` | Filter by seller role |

#### Response (`200 OK`)
```json
{
  "status": "success",
  "data": {
    "bikes": [
      {
        "id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
        "slug": "yamaha-yzf-r15-v4-2023-8f1e2d3c",
        "title": "Yamaha YZF R15 V4 Racing Blue",
        "year": 2023,
        "price": 185000,
        "price_negotiable": true,
        "km_driven": 12000,
        "fuel_type": "Petrol",
        "ownership": "1st Owner",
        "b2b_listing": false,
        "primary_image": "https://res.cloudinary.com/autodeal4u/bikes/primary_8f1e.jpg",
        "views_count": 142,
        "is_wishlisted": false,
        "brand": { "id": "...", "name": "Yamaha" },
        "model": { "id": "...", "name": "YZF R15 V4" },
        "vehicleType": { "id": "...", "name": "Sports Bike" },
        "city": { "id": "...", "name": "Gandhipuram" },
        "district": { "id": "...", "name": "Coimbatore" },
        "state": { "id": "...", "name": "Tamil Nadu" },
        "seller": {
          "id": "...",
          "full_name": "Raja Two Wheelers",
          "role": "dealer"
        }
      }
    ],
    "pagination": {
      "total": 54,
      "page": 1,
      "limit": 20,
      "totalPages": 3
    }
  }
}
```

---

### 5.2 Get Bike by ID or Slug
* **Method / Endpoint:** `GET /api/v1/bikes/:id`
* **Auth:** Public (`optionalAuth` sets `is_wishlisted` and owner indicators)
* **Parameter:** `:id` accepts UUID or SEO slug string

---

## 6. Media Management

Bikes support up to 12 high-resolution photos, 1 walk-around video, and 1 engine/exhaust audio clip.

### 6.1 Upload Additional Images
* **Method / Endpoint:** `POST /api/v1/bikes/:id/images`
* **Auth:** Required (Owner or Admin)
* **Form Field:** `images` (array of file attachments)

### 6.2 Set Primary Display Image
* **Method / Endpoint:** `PATCH /api/v1/bikes/:id/images/:imageId/primary`
* **Auth:** Required (Owner or Admin)

### 6.3 Delete Bike Image
* **Method / Endpoint:** `DELETE /api/v1/bikes/:id/images/:imageId`
* **Auth:** Required (Owner or Admin)

### 6.4 Upload Video Walk-around
* **Method / Endpoint:** `POST /api/v1/bikes/:id/video`
* **Auth:** Required (Owner or Admin)
* **Form Field:** `video` (MP4/MOV, max 50MB)

### 6.5 Upload Engine Sound Audio
* **Method / Endpoint:** `POST /api/v1/bikes/:id/audio`
* **Auth:** Required (Owner or Admin)
* **Form Field:** `audio` (MP3/WAV/M4A, max 10MB)

---

## 7. Similar & Recommended Bikes

### 7.1 Similar Bikes
Finds bikes in the same category, brand, or price bracket (`±25%`).
* **Method / Endpoint:** `GET /api/v1/bikes/:id/similar`
* **Query:** `limit=6` (default)

### 7.2 Recommended Bikes
Finds recommended alternatives in the same geographic district/city.
* **Method / Endpoint:** `GET /api/v1/bikes/:id/recommended`
* **Query:** `limit=6` (default)

---

## 8. Views & Lead Enquiries

### 8.1 Record Bike View
Increments view counter with 24-hour IP deduplication.
* **Method / Endpoint:** `POST /api/v1/bikes/:id/view` (or `GET /api/v1/bikes/:id/view`)
* **Auth:** Optional

### 8.2 Direct Lead Enquiry (Call / WhatsApp / Message)
Generates an active lead for the seller and returns the seller's contact numbers.

* **Method / Endpoint:** `POST /api/v1/bikes/:id/enquire` (Alias: `POST /api/v1/bikes/:id/interact`)
* **Auth:** **Required** (Logged-in customer)
* **Body:**
  ```json
  {
    "type": "whatsapp"
  }
  ```
  *(Allowed `type`: `'call'`, `'whatsapp'`, `'message'`, `'enquiry'` - default: `'whatsapp'`)*

#### Response (`200 OK`)
```json
{
  "status": "success",
  "message": "Enquiry registered successfully.",
  "data": {
    "lead_id": "99aabbcc-1122-3344-5566-778899aabbcc",
    "target_type": "bike",
    "bike_id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
    "seller_contact": {
      "name": "Raja Two Wheelers",
      "phone": "9876543210",
      "whatsapp": "9876543210"
    }
  }
}
```

---

## 9. Dealer Showroom Endpoints

Display a specific dealer's two-wheeler inventory.

* **Endpoints:**
  * `GET /api/v1/locations/dealers/:dealerId/bikes`
  * `GET /api/v1/dealers/:dealerId/bikes`
* **Auth:** Public (`optionalAuth`)
* **Response Contract:** Returns unified `vehicles` array matching car and commercial showroom standards.

```json
{
  "status": "success",
  "data": {
    "dealer": {
      "id": "dealer-uuid",
      "business_name": "Raja Two Wheelers",
      "city": "Coimbatore"
    },
    "vehicles": [
      {
        "id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
        "target_type": "bike",
        "title": "Yamaha YZF R15 V4",
        "price": 185000,
        "year": 2023,
        "km_driven": 12000,
        "primary_image": "https://res.cloudinary.com/..."
      }
    ],
    "pagination": {
      "total": 12,
      "page": 1,
      "limit": 20,
      "totalPages": 1
    }
  }
}
```

---

## 10. Polymorphic Integrations

### 10.1 Wishlist
Add or remove bikes from customer wishlist.

* **Add to Wishlist:** `POST /api/v1/wishlist`
  ```json
  {
    "target_type": "bike",
    "target_id": "8f1e2d3c-4b5a-6789-0123-abcdef456789"
  }
  ```
  *(Alias: `{ "bike_id": "8f1e2d3c-4b5a-6789-0123-abcdef456789" }`)*

* **Get Customer's Wishlisted Bikes:**
  `GET /api/v1/wishlist?target_type=bike`

* **Remove from Wishlist:**
  `DELETE /api/v1/wishlist/bike/:id` (or `DELETE /api/v1/wishlist/:wishlistId`)

---

### 10.2 Listing Reports
Report inappropriate or fraudulent bike listings.

* **Endpoint:** `POST /api/v1/car-reports` or `POST /api/v1/reports`
* **Payload:**
  ```json
  {
    "target_type": "bike",
    "target_id": "8f1e2d3c-4b5a-6789-0123-abcdef456789",
    "reason": "incorrect_price",
    "description": "Seller is quoting higher price than listed."
  }
  ```

---

### 10.3 Buyer Requirements & Auto-Matching
Post a two-wheeler purchase requirement and match available dealer inventory.

* **Create Bike Requirement:** `POST /api/v1/requirements`
  ```json
  {
    "target_type": "bike",
    "brand_id": "33333333-4444-5555-6666-777777777777",
    "model_id": "55555555-6666-7777-8888-999999999999",
    "min_year": 2020,
    "max_price": 150000,
    "city_id": "city-uuid"
  }
  ```
* **Match Bikes for Requirement:**
  `GET /api/v1/requirements/:id/match-bikes`

---

## 11. Admin Moderation Endpoints

Dedicated admin routes for two-wheeler (non-scooter) catalog and inventory oversight:

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/admin/bikes` | List all bikes (excludes `Scooty` scooters) with admin filters |
| `GET` | `/api/v1/admin/bikes/:id` | View full bike audit record (`404` for scooter IDs) |
| `POST` | `/api/v1/admin/bikes` | Create official listing on behalf of seller |
| `PUT` / `PATCH` | `/api/v1/admin/bikes/:id` | Edit details, approve, reject, or feature bike |
| `PATCH` | `/api/v1/admin/bikes/:id/sell` | Mark bike as sold |
| `DELETE`| `/api/v1/admin/bikes/:id` | Soft delete bike listing |
| `GET` | `/api/v1/admin/dealers/:dealerId/bikes` | All non-scooter bikes for a specific dealer |
| `GET` | `/api/v1/admin/enquiries/bikes` | Buyer leads for bikes only |
| `GET` | `/api/v1/admin/requirements/bikes` | Buyer requirements for bikes only |
| `GET` | `/api/v1/admin/reports/bikes` | Flagged reports on bikes only |
| `GET` | `/api/v1/admin/listings/pending/bikes` | Pending moderation bikes only |
| `GET` | `/api/v1/admin/traffic/bikes` | Traffic & listing stats for bikes only |

See [ADMIN_API_INTEGRATION_REPORT.md](ADMIN_API_INTEGRATION_REPORT.md) for all overall and category-specific Admin endpoints.
