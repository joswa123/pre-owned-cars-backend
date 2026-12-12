const { Requirement, Notification, Car, CommercialVehicle, SparePart, Bicycle, Brand, Model, CarType, User } = require('../models');
const { Op } = require('sequelize');
const pushNotificationService = require('./pushNotificationService');
const { parseTransmissionList } = require('./requirementService');

/**
 * Matches active buying requirements against a newly created or updated car.
 * Uses a coarse SQL filter to fetch candidate requirements followed by an exact
 * JavaScript evaluation to prevent false substring matches (e.g. 'Manual' vs 'Clutchless Manual').
 *
 * @param {string} carId - The ID of the listed car
 */
exports.matchRequirementsForCar = async (carId) => {
  try {
    const car = await Car.findByPk(carId, {
      include: [
        { model: Brand, as: 'brand' },
        { model: Model, as: 'carModel' }
      ]
    });

    if (!car) {
      console.warn(`[Matching Service] Car not found with ID: ${carId}`);
      return;
    }

    const carTransmission = (car.transmission || '').trim();
    const carTransLower = carTransmission.toLowerCase();

    const whereConditions = {
      status: 'active',
      [Op.or]: [
        { target_type: 'car' },
        { target_type: null }
      ],
      expiry_date: {
        [Op.gt]: new Date()
      },
      user_id: { [Op.ne]: car.user_id },
      brand_id: car.brand_id,
      model_id: car.model_id,
      [Op.and]: [
        {
          [Op.or]: [
            { year: null },
            { year: car.year }
          ]
        },
        {
          [Op.or]: [
            { min_price: null },
            { min_price: { [Op.lte]: car.price } }
          ]
        },
        {
          [Op.or]: [
            { max_price: null },
            { max_price: { [Op.gte]: car.price } }
          ]
        },
        {
          [Op.or]: [
            { min_km: null },
            { min_km: { [Op.lte]: car.km_driven } }
          ]
        },
        {
          [Op.or]: [
            { max_km: null },
            { max_km: { [Op.gte]: car.km_driven } }
          ]
        },
        {
          [Op.or]: [
            { body_type: null },
            { body_type: '' },
            { body_type: 'Any' },
            { body_type: car.body_type }
          ]
        },
        {
          // Coarse SQL filter: wildcard requirements or substring match
          [Op.or]: [
            { transmission: null },
            { transmission: '' },
            { transmission: 'Any' },
            { transmission: { [Op.like]: `%${carTransmission}%` } },
            { transmission: { [Op.like]: `%${carTransLower}%` } }
          ]
        },
        {
          [Op.or]: [
            { board_type: null },
            { board_type: '' },
            { board_type: 'Any' },
            { board_type: car.board_type }
          ]
        }
      ]
    };

    const requirements = await Requirement.findAll({ where: whereConditions });

    if (!requirements.length) {
      return;
    }

    for (const req of requirements) {
      // 1. Multi-transmission precision check:
      // If the requirement specified one or more transmissions, ensure car's transmission is included.
      if (req.transmission && req.transmission.trim() !== '' && req.transmission.toLowerCase() !== 'any') {
        const parsedReqTrans = parseTransmissionList(req.transmission).map(t => t.toLowerCase());
        if (parsedReqTrans.length > 0 && !parsedReqTrans.includes(carTransLower)) {
          // Skip false positive (e.g. car 'Manual' matching requirement 'Clutchless Manual')
          continue;
        }
      }

      // 2. Global deduplication per user and car:
      // Avoid spamming buyer with multiple notifications if they have multiple matching requirements
      const existingNotification = await Notification.findOne({
        where: {
          user_id: req.user_id,
          car_id: car.id,
          type: 'requirement_match',
        }
      });

      if (!existingNotification) {
        const brandName = car.brand ? car.brand.name : 'A';
        const modelName = car.carModel ? car.carModel.name : 'car';
        const message = `A new car matching your requirement "${brandName} ${modelName}" has been listed.`;
        
        await Notification.create({
          user_id: req.user_id,
          requirement_id: req.id,
          car_id: car.id,
          target_type: 'car',
          target_id: car.id,
          type: 'requirement_match',
          message: message,
        });

        // Send push notification
        await pushNotificationService.sendPushToUser(
          req.user_id,
          'New Car Match! 🚗',
          message,
          { carId: car.id, requirementId: req.id, type: 'requirement_match' }
        );
      }
    }
  } catch (error) {
    console.error('[Matching Service] Error matching requirements:', error);
  }
};

/**
 * Matches active buying requirements against a newly created or updated commercial vehicle.
 * Coarse SQL filter fetches candidate requirements for target_type='commercial',
 * matching brand_id, vehicle_type_id, year, price range, and km range.
 *
 * @param {string} commercialVehicleId - The ID of the listed commercial vehicle
 */
exports.matchRequirementsForCommercialVehicle = async (commercialVehicleId) => {
  try {
    const vehicle = await CommercialVehicle.findByPk(commercialVehicleId, {
      include: [
        { model: Brand, as: 'brand' },
        { model: CarType, as: 'vehicleType' }
      ]
    });

    if (!vehicle) {
      console.warn(`[Matching Service] Commercial vehicle not found with ID: ${commercialVehicleId}`);
      return;
    }

    if (vehicle.status !== 'active') {
      return;
    }

    const whereConditions = {
      target_type: 'commercial',
      status: 'active',
      expiry_date: {
        [Op.gt]: new Date()
      },
      user_id: { [Op.ne]: vehicle.user_id },
      brand_id: vehicle.brand_id,
      vehicle_type_id: vehicle.vehicle_type_id,
      [Op.and]: [
        {
          [Op.or]: [
            { year: null },
            { year: vehicle.year }
          ]
        },
        {
          [Op.or]: [
            { min_price: null },
            { min_price: { [Op.lte]: vehicle.price } }
          ]
        },
        {
          [Op.or]: [
            { max_price: null },
            { max_price: { [Op.gte]: vehicle.price } }
          ]
        },
        {
          [Op.or]: [
            { min_km: null },
            { min_km: { [Op.lte]: vehicle.km_driven } }
          ]
        },
        {
          [Op.or]: [
            { max_km: null },
            { max_km: { [Op.gte]: vehicle.km_driven } }
          ]
        }
      ]
    };

    const requirements = await Requirement.findAll({ where: whereConditions });

    if (!requirements.length) {
      return;
    }

    for (const req of requirements) {
      // Global deduplication check: avoid duplicate notifications for same commercial vehicle & user
      const existingNotification = await Notification.findOne({
        where: {
          user_id: req.user_id,
          target_type: 'commercial',
          target_id: vehicle.id,
          type: 'requirement_match'
        }
      });

      if (!existingNotification) {
        const brandName = vehicle.brand ? vehicle.brand.name : 'Commercial';
        const typeName = vehicle.vehicleType ? vehicle.vehicleType.name : 'Vehicle';
        const message = `A new commercial vehicle matching your requirement "${brandName} ${typeName}" has been listed.`;

        await Notification.create({
          user_id: req.user_id,
          requirement_id: req.id,
          target_type: 'commercial',
          target_id: vehicle.id,
          type: 'requirement_match',
          message: message
        });

        // Send push notification
        await pushNotificationService.sendPushToUser(
          req.user_id,
          'New Commercial Vehicle Match! 🚚',
          message,
          {
            commercialVehicleId: vehicle.id,
            target_id: vehicle.id,
            target_type: 'commercial',
            requirementId: req.id,
            type: 'requirement_match'
          }
        );
      }
    }
  } catch (error) {
    console.error('[Matching Service] Error matching commercial requirements:', error);
  }
};

const STOP_WORDS = new Set(['need', 'want', 'looking', 'for', 'the', 'and', 'with', 'any', 'buy', 'spare', 'part', 'parts', 'item']);
const { PART_TYPE_LABELS } = require('../validations/sparePartValidation');

/**
 * Matches active buying requirements against a newly created or updated spare part listing.
 * Matches on part_type, vehicle_type_id, vehicle_category, brand_name, price range, optional condition, and description/title keywords.
 *
 * @param {string} sparePartId - The ID of the listed spare part
 */
exports.matchRequirementsForSparePart = async (sparePartId) => {
  try {
    const part = await SparePart.findByPk(sparePartId, {
      include: [{ model: CarType, as: 'vehicleType' }],
    });

    if (!part) {
      console.warn(`[Matching Service] Spare part not found with ID: ${sparePartId}`);
      return;
    }

    if (part.status !== 'active') return;

    const whereConditions = {
      target_type: 'spare_part',
      status: 'active',
      expiry_date: { [Op.gt]: new Date() },
      user_id: { [Op.ne]: part.user_id },
      [Op.and]: [
        {
          [Op.or]: [
            { min_price: null },
            { min_price: { [Op.lte]: part.price } },
          ],
        },
        {
          [Op.or]: [
            { max_price: null },
            { max_price: { [Op.gte]: part.price } },
          ],
        },
      ],
    };

    if (part.part_type) {
      whereConditions[Op.and].push({
        [Op.or]: [
          { part_type: null },
          { part_type: part.part_type },
        ],
      });
    }

    if (part.vehicle_type_id) {
      whereConditions[Op.and].push({
        [Op.or]: [
          { vehicle_type_id: null },
          { vehicle_type_id: part.vehicle_type_id },
        ],
      });
    }

    if (part.vehicle_category && part.vehicle_category !== 'all') {
      whereConditions[Op.and].push({
        [Op.or]: [
          { vehicle_category: null },
          { vehicle_category: 'all' },
          { vehicle_category: part.vehicle_category },
        ],
      });
    }

    const requirements = await Requirement.findAll({ where: whereConditions });
    if (!requirements.length) return;

    const partHaystack = [
      part.title,
      part.description,
      part.brand_name,
      part.condition,
      part.part_type ? PART_TYPE_LABELS[part.part_type] : null,
      part.vehicleType?.name,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    for (const req of requirements) {
      // Optional brand_name check (case-insensitive partial match against listing brand_name, title, or description)
      if (req.brand_name && req.brand_name.trim() !== '') {
        const reqBrand = req.brand_name.trim().toLowerCase();
        const brandMatch =
          (part.brand_name && part.brand_name.toLowerCase().includes(reqBrand)) ||
          (part.title && part.title.toLowerCase().includes(reqBrand)) ||
          (part.description && part.description.toLowerCase().includes(reqBrand));
        if (!brandMatch) {
          continue;
        }
      }

      // Optional condition check stored in body_type ('new' | 'used')
      if (req.body_type && ['new', 'used'].includes(req.body_type.toLowerCase())) {
        if (part.condition && part.condition.toLowerCase() !== req.body_type.toLowerCase()) {
          continue;
        }
      }

      // Keyword match against title + description
      if (req.description && req.description.trim() !== '') {
        const keywords = req.description
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
        if (keywords.length > 0 && !keywords.some((kw) => partHaystack.includes(kw))) {
          continue;
        }
      }

      const existingNotification = await Notification.findOne({
        where: {
          user_id: req.user_id,
          target_type: 'spare_part',
          target_id: part.id,
          type: 'requirement_match',
        },
      });

      if (!existingNotification) {
        const typeLabel = part.vehicleType?.name || 'Spare Part';
        const message = `A new spare part matching your requirement "${part.title}" (${typeLabel}) has been listed at ₹${part.price}.`;

        await Notification.create({
          user_id: req.user_id,
          requirement_id: req.id,
          car_id: null,
          target_type: 'spare_part',
          target_id: part.id,
          type: 'requirement_match',
          message,
        });

        await pushNotificationService.sendPushToUser(
          req.user_id,
          'New Spare Part Match! 🔧',
          message,
          {
            sparePartId: part.id,
            target_id: part.id,
            target_type: 'spare_part',
            requirementId: req.id,
            type: 'requirement_match',
          }
        ).catch(() => {});
      }
    }
  } catch (error) {
    console.error('[Matching Service] Error matching spare part requirements:', error);
  }
};

/**
 * Matches active buying requirements against a newly created or updated bicycle listing.
 * Matches on brand_id / brand_name, price range, optional condition, and description/title keywords.
 *
 * @param {string} bicycleId - The ID of the listed bicycle
 */
exports.matchRequirementsForBicycle = async (bicycleId) => {
  try {
    const bicycle = await Bicycle.findByPk(bicycleId, {
      include: [{ model: Brand, as: 'brand' }],
    });

    if (!bicycle) {
      console.warn(`[Matching Service] Bicycle not found with ID: ${bicycleId}`);
      return [];
    }

    if (bicycle.status !== 'active') return [];

    const whereConditions = {
      target_type: 'bicycle',
      status: 'active',
      expiry_date: { [Op.gt]: new Date() },
      user_id: { [Op.ne]: bicycle.user_id },
      [Op.and]: [
        {
          [Op.or]: [
            { brand_id: null },
            { brand_id: bicycle.brand_id },
          ],
        },
        {
          [Op.or]: [
            { min_price: null },
            { min_price: { [Op.lte]: bicycle.price } },
          ],
        },
        {
          [Op.or]: [
            { max_price: null },
            { max_price: { [Op.gte]: bicycle.price } },
          ],
        },
      ],
    };

    const requirements = await Requirement.findAll({ where: whereConditions });
    if (!requirements.length) return [];

    const bicycleHaystack = [
      bicycle.title,
      bicycle.description,
      bicycle.brand?.name,
      bicycle.brand_name,
      bicycle.condition,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const matchedUsers = [];

    for (const req of requirements) {
      if (req.brand_name && req.brand_name.trim() !== '' && !req.brand_id) {
        const reqBrand = req.brand_name.trim().toLowerCase();
        const brandMatch =
          (bicycle.brand?.name && bicycle.brand.name.toLowerCase().includes(reqBrand)) ||
          (bicycle.brand_name && bicycle.brand_name.toLowerCase().includes(reqBrand)) ||
          (bicycle.title && bicycle.title.toLowerCase().includes(reqBrand));
        if (!brandMatch) continue;
      }

      if (req.body_type && ['new', 'used'].includes(req.body_type.toLowerCase())) {
        if (bicycle.condition && bicycle.condition.toLowerCase() !== req.body_type.toLowerCase()) {
          continue;
        }
      }

      if (req.description && req.description.trim() !== '') {
        const keywords = req.description
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
        if (keywords.length > 0 && !keywords.some((kw) => bicycleHaystack.includes(kw))) {
          continue;
        }
      }

      const existingNotification = await Notification.findOne({
        where: {
          user_id: req.user_id,
          target_type: 'bicycle',
          target_id: bicycle.id,
          type: 'requirement_match',
        },
      });

      if (!existingNotification) {
        const brandLabel = bicycle.brand?.name || bicycle.brand_name || 'Bicycle';
        const message = `A new ${brandLabel} bicycle matching your requirement "${bicycle.title}" has been listed at ₹${bicycle.price}.`;

        await Notification.create({
          user_id: req.user_id,
          requirement_id: req.id,
          car_id: null,
          target_type: 'bicycle',
          target_id: bicycle.id,
          type: 'requirement_match',
          message,
        });

        await pushNotificationService.sendPushToUser(
          req.user_id,
          'New Bicycle Match! 🚲',
          message,
          {
            bicycleId: bicycle.id,
            target_id: bicycle.id,
            target_type: 'bicycle',
            requirementId: req.id,
            type: 'requirement_match',
          }
        ).catch(() => {});

        matchedUsers.push(req.user_id);
      }
    }

    return matchedUsers;
  } catch (error) {
    console.error('[Matching Service] Error matching bicycle requirements:', error);
    return [];
  }
};
