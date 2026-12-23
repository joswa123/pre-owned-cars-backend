# Admin API Integration Report & Specification for Frontend

> **Target Audience:** Frontend Engineers (`React`, `Vue`, `Next.js`, Flutter, etc.)  
> **Backend Service:** Pre-Owned Cars Backend  
> **API Version:** v1 (`/api/v1/...` and `/api/...` aliases supported)  
> **Auth Scheme:** JWT Bearer Token (`Authorization: Bearer <token>`)  
> **Required Role:** `admin`

---

## 1. Overview & General Standards

### 1.1 Base URLs
- **Local Development:** `http://localhost:5000/api/v1` (or `http://localhost:5000/api`)
- **Staging / Production:** `https://your-domain.com/api/v1`

### 1.2 Authentication & Headers
All Admin endpoints are protected by `protect` and `adminOnly` middlewares.
```http
Authorization: Bearer <admin_jwt_token>
Content-Type: application/json
```
For file uploads (Banners, Brand Logos), use:
```http
Authorization: Bearer <admin_jwt_token>
Content-Type: multipart/form-data
```

### 1.3 Standard Response Format
**Success Response:**
```json
{
  "status": "success",
  "data": { ... }
}
```
*(Note: Some controllers also include `"success": true` or `"message": "..."`)*

**Error Response:**
```json
{
  "status": "fail" | "error",
  "message": "Descriptive error message"
}
```
Common HTTP Status Codes:
- `200 OK` / `201 Created` / `204 No Content`
- `400 Bad Request` (Joi validation failure / invalid inputs)
- `401 Unauthorized` (Missing or expired JWT)
- `403 Forbidden` (User is not an `admin`)
- `404 Not Found` (Resource does not exist)

---

## 2. Admin API Endpoints Summary

> **Category Isolation Rule:** All vehicle-facing Admin endpoints work in **two modes**:
> 1. **Overall mode** (`/admin/traffic`, `/admin/dealers`, `/admin/enquiries`, `/admin/requirements`, `/admin/reports`, `/admin/listings/pending`): returns platform-wide totals/lists or accepts `?category=cars|commercial|bikes|scooters|spare-parts|bicycles` (plus `all`).
> 2. **Category-specific mode**: dedicated endpoints like `/admin/cars`, `/admin/commercial`, `/admin/bikes`, `/admin/scooters`, `/admin/spare-parts`, `/admin/bicycles`, `/admin/dealers/:dealerId/bikes`, `/admin/enquiries/cars`, etc. return **strictly that category's records only** (`bike` never includes `scooter`, `scooter` never includes `bike`, `spare-parts` are isolated to `spare_parts`, and `bicycles` are isolated to `bicycles`).

### 2.1 Overall & Cross-Category Admin Endpoints

| Method | Endpoint | Description | Content-Type |
| :--- | :--- | :--- | :--- |
| **GET** | `/admin/traffic` | Overall stats + `by_category` breakdown (supports `?category=`) | `application/json` |
| **GET** | `/admin/users/pending/count` | Total count of users awaiting approval | `application/json` |
| **GET** | `/admin/users/pending` | Paginated list of pending user accounts | `application/json` |
| **PATCH**| `/admin/users/:id/approve` | Approve a pending user account | `application/json` |
| **PATCH**| `/admin/users/:id/reject` | Reject a user account with optional reason | `application/json` |
| **GET** | `/admin/dealers` | Paginated dealers (supports `?category=` & `?with_counts=true`) | `application/json` |
| **GET** | `/admin/dealers/:id` | Single dealer full profile | `application/json` |
| **GET** | `/admin/dealers/:dealerId/listings` | Dealer inventory (supports `?category=all\|cars\|commercial\|bikes\|scooters\|spare-parts\|bicycles`) | `application/json` |
| **GET** | `/admin/enquiries` | Buyer leads across platform (supports `?category=`, `?target_type=`) | `application/json` |
| **GET** | `/admin/requirements` | Buyer requirements across platform (supports `?category=`, `?target_type=`) | `application/json` |
| **GET** | `/admin/listings/pending` | Pending moderation listings (`?category=all\|car\|commercial\|bike\|scooter\|spare_part\|bicycle`) | `application/json` |
| **PATCH**| `/admin/listings/:id/approve` | Approve a pending listing (`car`, `commercial`, `bike`/`scooter`, `spare_part`, `bicycle`) | `application/json` |
| **PATCH**| `/admin/listings/:id/reject` | Reject a listing with reason | `application/json` |
| **GET** | `/admin/reports` *(or `/admin/car-reports`)* | Flagged listing reports (`?category=`, `?target_type=`) | `application/json` |
| **GET** | `/admin/reports/unread-count` *(or `/car-reports/unread-count`)* | Count of pending reports (`?category=` supported) | `application/json` |
| **GET** | `/admin/reports/:id` *(or `/admin/car-reports/:id`)* | Single flagged report details | `application/json` |
| **PATCH**| `/admin/reports/:id` *(or `/admin/car-reports/:id`)* | Update report status & resolution notes | `application/json` |
| **GET** | `/admin/subscriptions` | All seller subscriptions overview | `application/json` |
| **GET** | `/admin/payments` | Completed subscription payments audit | `application/json` |

### 2.2 Category-Specific Endpoints (Strictly Isolated)

Replace `{category}` with **`cars`**, **`commercial`**, **`bikes`**, **`scooters`** *(alias: `scooty`)*, **`spare-parts`** *(alias: `spare_part`)*, or **`bicycles`** *(alias: `bicycle`)*:

| Domain | Endpoints | Isolated Scope |
| :--- | :--- | :--- |
| **Traffic** | `GET /admin/traffic/{category}` | Returns ONLY `{category}` counts + enquiries |
| **Dealer Inventory** | `GET /admin/dealers/:dealerId/cars`<br>`GET /admin/dealers/:dealerId/commercial`<br>`GET /admin/dealers/:dealerId/bikes`<br>`GET /admin/dealers/:dealerId/scooters` *(`/scooty`)*<br>`GET /admin/dealers/:dealerId/spare-parts`<br>`GET /admin/dealers/:dealerId/bicycles` | Returns ONLY that dealer's listings in that category |
| **Enquiries / Leads** | `GET /admin/enquiries/{category}` | Returns ONLY leads belonging to that category |
| **Requirements** | `GET /admin/requirements/{category}` | Returns ONLY buyer requirements for that category |
| **Pending Moderation** | `GET /admin/listings/pending/{category}` | Returns ONLY pending listings in that category |
| **Reports** | `GET /admin/reports/{category}` & `/admin/car-reports/{category}`<br>`GET /admin/reports/{category}/unread-count` | Returns ONLY flagged reports in that category |

### 2.3 Category-Specific Vehicle CRUD (Admin Only)

| Category | Endpoints | Notes |
| :--- | :--- | :--- |
| **Cars** | `GET /admin/cars`, `GET /admin/cars/stats`, `GET /admin/cars/:id`, `POST /admin/cars`, `PUT/PATCH /admin/cars/:id`, `PATCH /admin/cars/:id/status`, `PATCH /admin/cars/:id/featured`, `DELETE /admin/cars/:id` | Cars only; admin can edit/delete any user's car |
| **Commercial** | `GET /admin/commercial`, `GET /admin/commercial/:id`, `POST /admin/commercial`, `PUT/PATCH /admin/commercial/:id`, `PATCH /admin/commercial/:id/sell`, `DELETE /admin/commercial/:id` | Commercial vehicles only |
| **Bikes** | `GET /admin/bikes`, `GET /admin/bikes/:id`, `POST /admin/bikes`, `PUT/PATCH /admin/bikes/:id`, `PATCH /admin/bikes/:id/sell`, `DELETE /admin/bikes/:id` | Bikes / motorcycles only (`404` for scooter IDs) |
| **Scooters** | `GET /admin/scooters`, `GET /admin/scooters/:id`, `POST /admin/scooters`, `PUT/PATCH /admin/scooters/:id`, `PATCH /admin/scooters/:id/sell`, `DELETE /admin/scooters/:id` *(and `/admin/scooty/*` aliases)* | Scooty category only (`404` for bike IDs) |
| **Spare Parts** | `GET /admin/spare-parts`, `GET /admin/spare-parts/:id`, `POST /admin/spare-parts`, `PUT/PATCH /admin/spare-parts/:id`, `PATCH /admin/spare-parts/:id/sell`, `DELETE /admin/spare-parts/:id` | Spare parts only (`Wheels & Tyres`, `Audio & Other Accessories`, `Other Spare Parts`) |
| **Bicycles** | `GET /admin/bicycles`, `GET /admin/bicycles/:id`, `POST /admin/bicycles`, `PUT/PATCH /admin/bicycles/:id`, `PATCH /admin/bicycles/:id/sell`, `DELETE /admin/bicycles/:id` | Bicycles only (`bicycles` table, 19 OLX bicycle brands via `brand_types`) |

### 2.4 Taxonomy, Config, Banners & Highlights (Admin Routes)

| Resource | Endpoints | Content-Type |
| :--- | :--- | :--- |
| **Report Reasons** | `GET /admin/report-reasons`, `GET /admin/report-reasons/:id`, `POST /admin/report-reasons`, `PATCH /admin/report-reasons/:id`, `DELETE /admin/report-reasons/:id` | `application/json` |
| **Banners** | `GET /admin/banners`, `POST /admin/banners`, `PUT /admin/banners/:id`, `POST /admin/banners/reorder`, `DELETE /admin/banners/:id` | `multipart/form-data` / `json` |
| **Highlights** | `GET /admin/highlights`, `GET /admin/highlights/:id`, `POST /admin/highlights`, `PUT /admin/highlights/:id`, `PATCH /admin/highlights/:id`, `DELETE /admin/highlights/:id` | `application/json` |
| **Categories** | `GET /admin/categories`, `GET /admin/categories/:id`, `POST /admin/categories`, `PUT /admin/categories/:id`, `DELETE /admin/categories/:id` | `multipart/form-data` / `json` |
| **Vehicle Types** | `GET /admin/types`, `GET /admin/types/:typeId/brands`, `GET /admin/types/:id`, `POST /admin/types`, `PUT /admin/types/:id`, `DELETE /admin/types/:id` *(legacy alias: `/admin/car-types`)* | `multipart/form-data` / `json` |
| **Brands & Sync** | `GET /admin/brands`, `GET /admin/brands/:id`, `POST /admin/brands`, `PUT /admin/brands/:id`, `DELETE /admin/brands/:id`, `POST /catalog/brands`, `POST /catalog/sync` | `multipart/form-data` / `json` |

---

## 3. Module Details & Payload Specifications

### 3.1 Dashboard & Traffic Analytics

#### Overall: `GET /api/v1/admin/traffic`
Returns platform-wide stats plus `by_category` breakdown (`cars`, `commercial`, `bikes`, `scooters`, `spare_parts`, `bicycles`).

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "users": {
      "total": 1250,
      "dealers": 180,
      "customers": 1070,
      "registered_today": 12,
      "registered_this_week": 85,
      "registered_this_month": 340
    },
    "enquiries": {
      "total": 450,
      "from_registered_users": 380,
      "from_guests": 70,
      "today": 15,
      "this_week": 92
    },
    "cars": { "total": 310, "active": 280, "inactive": 30 },
    "commercial": { "total": 45, "active": 40, "inactive": 5 },
    "bikes": { "total": 90, "active": 82, "inactive": 8 },
    "scooters": { "total": 60, "active": 55, "inactive": 5 },
    "by_category": {
      "cars": { "listings": { "total": 310, "active": 280, "inactive": 30 }, "enquiries": { "total": 320, "from_registered_users": 270, "from_guests": 50, "today": 10, "this_week": 60 } },
      "commercial": { "listings": { "total": 45, "active": 40, "inactive": 5 }, "enquiries": { "total": 50, "from_registered_users": 45, "from_guests": 5, "today": 2, "this_week": 12 } },
      "bikes": { "listings": { "total": 90, "active": 82, "inactive": 8 }, "enquiries": { "total": 50, "from_registered_users": 40, "from_guests": 10, "today": 2, "this_week": 12 } },
      "scooters": { "listings": { "total": 60, "active": 55, "inactive": 5 }, "enquiries": { "total": 30, "from_registered_users": 25, "from_guests": 5, "today": 1, "this_week": 8 } }
    }
  }
}
```

#### Category-Specific: `GET /api/v1/admin/traffic/bikes` *(or `?category=cars|commercial|bikes|scooters`)*
Returns **only** that category's listings & enquiries:
```json
{
  "success": true,
  "data": {
    "category": "bike",
    "users": { "total": 1250, "dealers": 180, "customers": 1070, "registered_today": 12, "registered_this_week": 85, "registered_this_month": 340 },
    "enquiries": { "total": 50, "from_registered_users": 40, "from_guests": 10, "today": 2, "this_week": 12 },
    "listings": { "total": 90, "active": 82, "inactive": 8 }
  }
}
```

---

### 3.2 User Approval Workflow

#### `GET /api/v1/admin/users/pending/count`
Returns the badge count of users awaiting admin review.
**Response `200 OK`:**
```json
{
  "status": "success",
  "data": {
    "count": 7
  }
}
```

#### `GET /api/v1/admin/users/pending`
Returns a paginated list of pending users with attached customer and dealer profiles.

**Query Parameters:**
- `page` (optional, default `1`): page number
- `limit` (optional, default `20`): items per page
- `search` (optional): search by `full_name`, `phone`, or `email`

**Response `200 OK`:**
```json
{
  "status": "success",
  "data": {
    "users": [
      {
        "id": "c76f0d3b-9e4a-44fa-8cf6-b788a1835759",
        "full_name": "Rajesh Kumar",
        "email": "rajesh@autodealer.com",
        "phone": "+919876543210",
        "role": "dealer",
        "status": "pending",
        "city": "Bengaluru",
        "state": "Karnataka",
        "created_at": "2026-10-14T08:30:00.000Z",
        "dealerProfile": {
          "dealership_name": "Kumar Pre-Owned Motors",
          "gst_number": "29ABCDE1234F1Z5",
          "address": "MG Road, Indiranagar"
        },
        "customerProfile": null
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 7,
      "totalPages": 1
    }
  }
}
```

#### `PATCH /api/v1/admin/users/:id/approve`
Approves a user account, changing status to `approved`.
- **Path Param:** `:id` (User UUID)
- **Body:** None

**Response `200 OK`:**
```json
{
  "status": "success",
  "message": "User approved successfully",
  "data": {
    "user": {
      "id": "c76f0d3b-9e4a-44fa-8cf6-b788a1835759",
      "status": "approved"
    }
  }
}
```

#### `PATCH /api/v1/admin/users/:id/reject`
Rejects a user account, changing status to `rejected`.
- **Path Param:** `:id` (User UUID)
- **Body (`application/json`):**
```json
{
  "reason": "Invalid or unverified GST number provided."
}
```

**Response `200 OK`:**
```json
{
  "status": "success",
  "message": "User rejected successfully",
  "data": {
    "user": {
      "id": "c76f0d3b-9e4a-44fa-8cf6-b788a1835759",
      "status": "rejected"
    },
    "rejection_reason": "Invalid or unverified GST number provided."
  }
}
```

---

### 3.3 Dealer Management (Overall & Category-Specific)

#### `GET /api/v1/admin/dealers`
**Query Parameters:**
- `page` (number, default `1`)
- `limit` (number, default `20`)
- `status` (`approved` | `pending` | `rejected`)
- `search` (searches `full_name`, `phone`, `email`)
- `category` (`all` | `cars` | `commercial` | `bikes` | `scooters` | `spare-parts` | `bicycles` — filters to dealers active in that category and attaches `inventory_counts`)
- `with_counts` (`true` | `false` — attaches `{ cars, commercial, bikes, scooters, spare_parts, bicycles }` counts per dealer when `category=all`)

#### `GET /api/v1/admin/dealers/:id`
Returns single dealer profile with complete dealership info.

#### Category-Isolated Dealer Inventory Endpoints
- `GET /api/v1/admin/dealers/:dealerId/cars` → `{ category: "car", cars: [...] }`
- `GET /api/v1/admin/dealers/:dealerId/commercial` → `{ category: "commercial", vehicles: [...], pagination: {...} }`
- `GET /api/v1/admin/dealers/:dealerId/bikes` → `{ category: "bike", bikes: [...], pagination: {...} }` *(motorcycles only)*
- `GET /api/v1/admin/dealers/:dealerId/scooters` *(alias `/scooty`)* → `{ category: "scooter", scooters: [...], bikes: [...], pagination: {...} }` *(scooters only)*
- `GET /api/v1/admin/dealers/:dealerId/spare-parts` → `{ category: "spare_part", spare_parts: [...], pagination: {...} }` *(spare parts only)*
- `GET /api/v1/admin/dealers/:dealerId/bicycles` → `{ category: "bicycle", bicycles: [...], pagination: {...} }` *(bicycles only)*
- `GET /api/v1/admin/dealers/:dealerId/listings?category=all|cars|commercial|bikes|scooters|spare-parts|bicycles` → Returns only the requested category, or `{ category: "all", cars, commercial, bikes, scooters, spare_parts, bicycles }` when `all`.

---

### 3.4 Enquiries & Leads (Overall & Category-Specific)

#### `GET /api/v1/admin/enquiries` *(or `/admin/enquiries/:category`)*
Platform-wide or category-scoped list of buyer inquiries.
- **Category-specific paths:** `/admin/enquiries/cars`, `/admin/enquiries/commercial`, `/admin/enquiries/bikes`, `/admin/enquiries/scooters`, `/admin/enquiries/spare-parts`, `/admin/enquiries/bicycles`

**Query Parameters:**
- `category` / `target_type`: `all` | `cars` | `commercial` | `bikes` | `scooters` | `spare-parts` | `bicycles`
- `page` (default `1`), `limit` (default `20`)
- `status` (`new`, `contacted`, `closed`)
- `seller_id` (UUID), `target_id` / `car_id` (UUID)
- `start_date`, `end_date` (ISO date)
- `search` (buyer name, phone, email, contact phone)

---

### 3.5 Buying Requirements (Overall & Category-Specific)

#### `GET /api/v1/admin/requirements` *(or `/admin/requirements/:category`)*
- **Category-specific paths:** `/admin/requirements/cars`, `/admin/requirements/commercial`, `/admin/requirements/bikes`, `/admin/requirements/scooters`, `/admin/requirements/spare-parts`, `/admin/requirements/bicycles`

**Query Parameters:**
- `category` / `target_type`: `all` | `cars` | `commercial` | `bikes` | `scooters` | `spare-parts` | `bicycles`
- `page`, `limit`, `status` (`active`, `inactive`/`expired`, `bought`/`sold`, `deleted`, `all`)
- `user_id`, `brand_id`, `vehicle_type_id`, `model_id`, `start_date`, `end_date`

---

### 3.6 Flagged Reports & Listing Moderation

#### Pending Moderation (`GET /api/v1/admin/listings/pending` & `/pending/:category`)
- `GET /api/v1/admin/listings/pending?category=all|cars|commercial|bikes|scooters|spare-parts|bicycles&page=1&limit=20`
- Category paths: `/admin/listings/pending/cars`, `/pending/commercial`, `/pending/bikes`, `/pending/scooters`, `/pending/spare-parts`, `/pending/bicycles`
- Approve / Reject:
  - `PATCH /api/v1/admin/listings/:id/approve` *(optional `{ "target_type": "car" | "commercial" | "bike" | "spare_part" | "bicycle" }`)*
  - `PATCH /api/v1/admin/listings/:id/reject` *(required `{ "reason": "..." }`)*

#### `GET /api/v1/admin/car-reports` *(Aliased at `/api/v1/admin/reports` and `/reports/:category`)*
**Query Parameters:**
- `page` (default `1`), `limit` (default `20`, max `100`)
- `status` (`pending`, `in_review`, `resolved`, `dismissed`)
- `category` / `target_type` (`cars` | `commercial` | `bikes` | `scooters` | `spare-parts` | `bicycles` | `all`)
- `target_id` / `car_id` (UUID), `dealer_id` (UUID), `reason`, `sortBy`, `sortOrder`
- **Unread Count:** `GET /api/v1/admin/reports/unread-count` & `GET /api/v1/admin/reports/{category}/unread-count`

**Response `200 OK` (Polymorphic Support for Cars & Commercial Vehicles):**
```json
{
  "status": "success",
  "success": true,
  "data": {
    "total": 8,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "reports": [
      {
        "id": "report-uuid-1",
        "target_type": "car",
        "target_id": "car-uuid-1",
        "car_id": "car-uuid-1",
        "reason": "car_sold_out",
        "description": "Dealer informed on phone that car was already sold last week.",
        "status": "pending",
        "reporter_name": "Vikram",
        "reporter_phone": "9876543210",
        "admin_notes": null,
        "created_at": "2026-10-15T07:10:00.000Z",
        "car": {
          "id": "car-uuid",
          "price": 850000,
          "year": 2019,
          "status": "active",
          "brand": { "name": "Honda" },
          "carModel": { "name": "City" },
          "images": [{ "image_url": "https://res.cloudinary.com/...", "is_primary": true }]
        },
        "commercialVehicle": null,
        "dealer": {
          "id": "dealer-uuid",
          "full_name": "Star Cars",
          "phone": "+919876512345"
        }
      },
      {
        "id": "report-uuid-2",
        "target_type": "commercial",
        "target_id": "comm-uuid-2",
        "car_id": null,
        "reason": "fraudulent_listing",
        "description": "Seller demanding deposit before vehicle inspection.",
        "status": "pending",
        "reporter_name": "Ravi",
        "reporter_phone": "9876543211",
        "admin_notes": null,
        "created_at": "2026-11-17T03:00:00.000Z",
        "car": null,
        "commercialVehicle": {
          "id": "comm-uuid-2",
          "price": 1450000,
          "year": 2021,
          "status": "active",
          "brand": { "name": "Tata" },
          "vehicleType": { "name": "Mini Truck" },
          "images": [{ "image_url": "https://res.cloudinary.com/...", "is_primary": true }]
        },
        "dealer": {
          "id": "dealer-uuid-2",
          "full_name": "City Auto",
          "phone": "+919876599999"
        }
      }
    ]
  }
}
```

#### `GET /api/v1/admin/car-reports/:id`
Returns single report details.

#### `PATCH /api/v1/admin/car-reports/:id`
Updates resolution status or adds notes.

**Request Body (`application/json`):**
```json
{
  "status": "resolved",
  "admin_notes": "Contacted seller; marked car as sold in database."
}
```
*Allowed statuses: `pending`, `in_review`, `resolved`, `dismissed`.*

---

### 3.7 Report Reasons (Configuration CRUD)

#### `GET /api/v1/admin/report-reasons`
**Query Parameters:**
- `page`, `limit`
- `search`
- `is_active` / `isActive` (`true` or `false`)

#### `POST /api/v1/admin/report-reasons`
Creates a new option for users when reporting listings.

**Request Body (`application/json`):**
```json
{
  "label": "Odometer Tampered",
  "value": "odometer_tampered",
  "is_active": true,
  "sort_order": 5,
  "description": "Car has suspicious mileage discrepancy"
}
```
*Note: `value` MUST be lowercase snake_case (e.g. `car_sold_out`).*

#### `PATCH /api/v1/admin/report-reasons/:id`
Updates any field (`label`, `value`, `is_active`, `sort_order`, `description`).

#### `DELETE /api/v1/admin/report-reasons/:id`
Deletes a report reason.

---

### 3.8 Promotional Banners Management

#### `GET /api/v1/admin/banners`
Returns all banners ordered by `order ASC`.
```json
{
  "status": "success",
  "data": [
    {
      "id": "banner-uuid",
      "image_url": "https://res.cloudinary.com/.../banner1.webp",
      "title": "Diwali Mega Sale",
      "link_url": "https://autodeal4u.com/sale",
      "order": 0,
      "is_active": true
    }
  ]
}
```

#### `POST /api/v1/admin/banners`
Creates a promotional banner with file upload.
- **Content-Type:** `multipart/form-data`
- **Fields:**
  - `image` *(File, required)*: JPEG, PNG, or WEBP.
  - `title` *(string, optional)*
  - `link_url` *(string, optional URL)*
  - `order` *(integer >= 0, optional)*
  - `is_active` *(boolean, optional, default `true`)*

#### `PUT /api/v1/admin/banners/:id`
Updates banner metadata and optionally replaces the image.
- **Content-Type:** `multipart/form-data`
- **Fields:** `image` *(File, optional)*, `title`, `link_url`, `order`, `is_active`.

#### `POST /api/v1/admin/banners/reorder`
Reorders multiple banners in bulk for slider ordering.
- **Content-Type:** `application/json`
```json
{
  "orders": [
    { "id": "banner-uuid-1", "order": 0 },
    { "id": "banner-uuid-2", "order": 1 }
  ]
}
```

#### `DELETE /api/v1/admin/banners/:id`
Deletes the banner from the database and Cloudinary.

---

### 3.9 Vehicle Highlights Tags

Highlights are feature tags (e.g., `"Sunroof"`, `"Single Owner"`, `"Non-Accidental"`) used to tag car listings.

#### `GET /api/v1/admin/highlights`
Returns all highlight tags.

#### `POST /api/v1/admin/highlights`
**Request Body (`application/json`):**
```json
{
  "name": "360 Degree Camera",
  "is_active": true
}
```

#### `PUT /api/v1/admin/highlights/:id`
Updates name or active status.
```json
{
  "name": "360 Panoramic Camera",
  "is_active": true
}
```

#### `PATCH /api/v1/admin/highlights/:id`
Quick boolean status toggle (whitelist: only `is_active` allowed).
```json
{
  "is_active": false
}
```

#### `DELETE /api/v1/admin/highlights/:id`
Removes highlight tag.

---

### 3.10 Catalog Management

#### `POST /api/v1/catalog/brands`
Adds a new brand with a brand logo image.
- **Headers:** `Authorization: Bearer <admin_token>`
- **Content-Type:** `multipart/form-data`
- **Fields:**
  - `name` *(string, required)*
  - `logo` *(File, required)*: Image file (JPEG, PNG, SVG, WEBP)

#### `POST /api/v1/catalog/sync`
Triggers full synchronization of vehicle catalog (brands, models, variants) against master external catalog datasets.
- **Headers:** `Authorization: Bearer <admin_token>`
- **Response `200 OK`:**
```json
{
  "status": "success",
  "message": "Vehicle catalog synchronization completed successfully.",
  "data": {
    "brandsAdded": 2,
    "modelsAdded": 14,
    "variantsAdded": 52
  }
}
```

---

### 3.11 Subscriptions & Payments Overview (Read-Only)

#### `GET /api/v1/admin/subscriptions`
Lists all seller subscription records.

#### `GET /api/v1/admin/payments`
Lists successful payments (`payment_id`, `amount_paid`, `created_at`, `seller_id`).

---

## 4. Frontend Integration Guide & Code Samples

### 4.1 Axios Client Configuration
```javascript
import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor to inject Admin JWT Token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor for handling global auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    } else if (error.response?.status === 403) {
      alert('Access Denied: Admin privileges required.');
    }
    return Promise.reject(error);
  }
);

export default api;
```

### 4.2 Helper API Service Methods
```javascript
import api from './api';

// Traffic Stats (Overall or ?category=cars|commercial|bikes|scooters|spare-parts|bicycles)
export const fetchTrafficStats = (category = 'all') =>
  category && category !== 'all' ? api.get(`/admin/traffic/${category}`) : api.get('/admin/traffic');

// User Approval Flow
export const fetchPendingUsersCount = () => api.get('/admin/users/pending/count');
export const fetchPendingUsers = (params) => api.get('/admin/users/pending', { params });
export const approveUser = (id) => api.patch(`/admin/users/${id}/approve`);
export const rejectUser = (id, reason) => api.patch(`/admin/users/${id}/reject`, { reason });

// Dealer Management (Overall & Category-Specific Inventory)
export const fetchDealers = (params) => api.get('/admin/dealers', { params });
export const fetchDealerById = (id) => api.get(`/admin/dealers/${id}`);
export const fetchDealerCars = (dealerId) => api.get(`/admin/dealers/${dealerId}/cars`);
export const fetchDealerCommercial = (dealerId, params) => api.get(`/admin/dealers/${dealerId}/commercial`, { params });
export const fetchDealerBikes = (dealerId, params) => api.get(`/admin/dealers/${dealerId}/bikes`, { params });
export const fetchDealerScooters = (dealerId, params) => api.get(`/admin/dealers/${dealerId}/scooters`, { params });
export const fetchDealerSpareParts = (dealerId, params) => api.get(`/admin/dealers/${dealerId}/spare-parts`, { params });
export const fetchDealerBicycles = (dealerId, params) => api.get(`/admin/dealers/${dealerId}/bicycles`, { params });
export const fetchDealerListings = (dealerId, category = 'all') =>
  api.get(`/admin/dealers/${dealerId}/listings`, { params: { category } });

// Enquiries & Requirements (Overall or Category-Specific)
export const fetchAllEnquiries = (params) => api.get('/admin/enquiries', { params });
export const fetchCategoryEnquiries = (category, params) => api.get(`/admin/enquiries/${category}`, { params });
export const fetchCategoryRequirements = (category, params) => api.get(`/admin/requirements/${category}`, { params });

// Category-Isolated Vehicle CRUD
export const fetchAdminVehicles = (category, params) => api.get(`/admin/${category}`, { params }); // cars|commercial|bikes|scooters|spare-parts|bicycles

// Reports & Pending Moderation
export const fetchPendingListings = (category = 'all', params) =>
  category && category !== 'all'
    ? api.get(`/admin/listings/pending/${category}`, { params })
    : api.get('/admin/listings/pending', { params });
export const fetchReports = (category = 'all', params) =>
  category && category !== 'all'
    ? api.get(`/admin/reports/${category}`, { params })
    : api.get('/admin/reports', { params });
export const updateReportStatus = (id, data) => api.patch(`/admin/reports/${id}`, data);

// Banners (Multipart File Upload)
export const createBanner = (formData) =>
  api.post('/admin/banners', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

export const updateBanner = (id, formData) =>
  api.put(`/admin/banners/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

export const reorderBanners = (orders) => api.post('/admin/banners/reorder', { orders });
export const deleteBanner = (id) => api.delete(`/admin/banners/${id}`);

// Highlights
export const fetchHighlights = () => api.get('/admin/highlights');
export const createHighlight = (data) => api.post('/admin/highlights', data);
export const toggleHighlight = (id, is_active) => api.patch(`/admin/highlights/${id}`, { is_active });
export const deleteHighlight = (id) => api.delete(`/admin/highlights/${id}`);
```
