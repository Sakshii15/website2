const express = require('express');
const multer = require('multer');
const { body, validationResult, query } = require('express-validator');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { requireAirlineAccess } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');
const QRCode = require('qrcode');
const ExcelJS = require('exceljs');
const csv = require('csv-parser');
const fs = require('fs');

const router = express.Router();

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 1
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        file.mimetype === 'text/csv' ||
        file.mimetype === 'application/vnd.ms-excel') {
      cb(null, true);
    } else {
      cb(new ValidationError('Only Excel and CSV files are allowed'));
    }
  }
});

/**
 * @swagger
 * /api/airline/upload-passengers:
 *   post:
 *     summary: Upload passenger list (Excel/CSV/API)
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - file
 *               - airlineId
 *               - flightNumber
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *               airlineId:
 *                 type: string
 *               flightNumber:
 *                 type: string
 *               originAirport:
 *                 type: string
 *               destinationAirport:
 *                 type: string
 *               departureTime:
 *                 type: string
 *                 format: date-time
 *               arrivalTime:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Passenger list uploaded successfully
 */
router.post('/upload-passengers', 
  requireAirlineAccess(),
  upload.single('file'),
  [
    body('airlineId').isUUID(),
    body('flightNumber').notEmpty(),
    body('originAirport').optional().isString(),
    body('destinationAirport').optional().isString(),
    body('departureTime').optional().isISO8601(),
    body('arrivalTime').optional().isISO8601()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    if (!req.file) {
      throw new ValidationError('No file uploaded');
    }

    const {
      airlineId,
      flightNumber,
      originAirport,
      destinationAirport,
      departureTime,
      arrivalTime
    } = req.body;

    let passengers = [];

    try {
      if (req.file.mimetype === 'text/csv') {
        // Parse CSV
        const csvText = req.file.buffer.toString();
        const lines = csvText.split('\n');
        const headers = lines[0].split(',').map(h => h.trim());
        
        for (let i = 1; i < lines.length; i++) {
          if (lines[i].trim()) {
            const values = lines[i].split(',').map(v => v.trim());
            const passenger = {};
            headers.forEach((header, index) => {
              passenger[header] = values[index] || '';
            });
            passengers.push(passenger);
          }
        }
      } else {
        // Parse Excel using ExcelJS
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(req.file.buffer);
        const worksheet = workbook.getWorksheet(1); // Get first worksheet
        
        if (!worksheet) {
          throw new ValidationError('No worksheet found in Excel file');
        }

        const headers = [];
        const rows = [];

        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) {
            // First row contains headers
            row.eachCell((cell, colNumber) => {
              headers[colNumber - 1] = cell.value ? cell.value.toString().trim() : '';
            });
          } else {
            // Data rows
            const rowData = {};
            row.eachCell((cell, colNumber) => {
              const header = headers[colNumber - 1];
              if (header) {
                rowData[header] = cell.value ? cell.value.toString().trim() : '';
              }
            });
            if (Object.keys(rowData).length > 0) {
              rows.push(rowData);
            }
          }
        });

        passengers = rows;
      }

      if (passengers.length === 0) {
        throw new ValidationError('No passengers found in file');
      }

      // Validate passenger data structure
      const requiredFields = ['firstName', 'lastName', 'pnr'];
      const missingFields = passengers.some(passenger => 
        requiredFields.some(field => !passenger[field])
      );

      if (missingFields) {
        throw new ValidationError('Missing required fields in passenger data');
      }

      // Create booking records for each passenger
      const bookingPromises = passengers.map(async (passenger) => {
        // Create or find passenger
        let [existingPassenger] = await knex('passengers')
          .where('pnr', passenger.pnr)
          .returning('*');

        if (!existingPassenger) {
          [existingPassenger] = await knex('passengers')
            .insert({
              pnr: passenger.pnr,
              first_name: passenger.firstName,
              last_name: passenger.lastName,
              email: passenger.email,
              phone: passenger.phone,
              nationality: passenger.nationality,
              passport_number: passenger.passportNumber,
              special_requirements: passenger.specialRequirements ? [passenger.specialRequirements] : [],
              dietary_restrictions: passenger.dietaryRestrictions ? [passenger.dietaryRestrictions] : []
            })
            .returning('*');
        }

        // Create booking
        const [booking] = await knex('bookings')
          .insert({
            airline_id: airlineId,
            passenger_id: existingPassenger.id,
            booking_reference: `BK${Date.now()}${Math.random().toString(36).substr(2, 5).toUpperCase()}`,
            pnr: passenger.pnr,
            flight_number: flightNumber,
            origin_airport: originAirport,
            destination_airport: destinationAirport,
            flight_departure_time: departureTime,
            flight_arrival_time: arrivalTime,
            disruption_type: 'delay', // Default, can be updated
            status: 'pending'
          })
          .returning('*');

        return {
          passenger: existingPassenger,
          booking
        };
      });

      const results = await Promise.all(bookingPromises);

      // Log the upload
      logger.logAudit('PASSENGER_LIST_UPLOADED', req.user.id, 'airline', {
        airlineId,
        flightNumber,
        passengerCount: passengers.length,
        ip: req.ip
      });

      res.json({
        success: true,
        message: `Successfully uploaded ${passengers.length} passengers`,
        data: {
          totalPassengers: passengers.length,
          bookings: results.map(r => ({
            passengerId: r.passenger.id,
            bookingId: r.booking.id,
            pnr: r.passenger.pnr,
            name: `${r.passenger.first_name} ${r.passenger.last_name}`,
            bookingReference: r.booking.booking_reference
          }))
        }
      });

    } catch (error) {
      logger.logError(error, req);
      throw new ValidationError(`Error processing file: ${error.message}`);
    }
  })
);

/**
 * @swagger
 * /api/airline/passengers:
 *   get:
 *     summary: Get passenger list for an airline
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: airlineId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, confirmed, in_progress, completed, cancelled]
 *       - in: query
 *         name: flightNumber
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: Passenger list retrieved successfully
 */
router.get('/passengers',
  requireAirlineAccess(),
  [
    query('airlineId').isUUID(),
    query('status').optional().isIn(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled']),
    query('flightNumber').optional().isString(),
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const {
      airlineId,
      status,
      flightNumber,
      page = 1,
      limit = 20
    } = req.query;

    const offset = (page - 1) * limit;

    // Build query
    let query = knex('bookings')
      .join('passengers', 'bookings.passenger_id', 'passengers.id')
      .select([
        'bookings.*',
        'passengers.first_name',
        'passengers.last_name',
        'passengers.email',
        'passengers.phone',
        'passengers.special_requirements',
        'passengers.dietary_restrictions'
      ])
      .where('bookings.airline_id', airlineId);

    if (status) {
      query = query.where('bookings.status', status);
    }

    if (flightNumber) {
      query = query.where('bookings.flight_number', flightNumber);
    }

    // Get total count
    const [{ count }] = await query.clone().count('* as count');

    // Get paginated results
    const passengers = await query
      .orderBy('bookings.created_at', 'desc')
      .limit(limit)
      .offset(offset);

    res.json({
      success: true,
      data: {
        passengers: passengers.map(p => ({
          id: p.id,
          pnr: p.pnr,
          bookingReference: p.booking_reference,
          firstName: p.first_name,
          lastName: p.last_name,
          email: p.email,
          phone: p.phone,
          flightNumber: p.flight_number,
          originAirport: p.origin_airport,
          destinationAirport: p.destination_airport,
          departureTime: p.flight_departure_time,
          arrivalTime: p.flight_arrival_time,
          disruptionType: p.disruption_type,
          status: p.status,
          priority: p.priority,
          totalCost: p.total_cost,
          specialRequirements: p.special_requirements,
          dietaryRestrictions: p.dietary_restrictions,
          createdAt: p.created_at
        })),
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.ceil(count / limit)
        }
      }
    });
  })
);

/**
 * @swagger
 * /api/airline/services/availability:
 *   get:
 *     summary: Get real-time availability of hotels, meals, and transport
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: city
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: serviceType
 *         schema:
 *           type: string
 *           enum: [hotel, transport, food]
 *       - in: query
 *         name: capacity
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Service availability retrieved successfully
 */
router.get('/services/availability',
  requireAirlineAccess(),
  [
    query('city').notEmpty(),
    query('date').isISO8601(),
    query('serviceType').optional().isIn(['hotel', 'transport', 'food']),
    query('capacity').optional().isInt({ min: 1 }).toInt()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { city, date, serviceType, capacity } = req.query;
    const searchDate = new Date(date);

    let availability = {};

    if (!serviceType || serviceType === 'hotel') {
      // Get hotel availability
      const hotels = await knex('hotels')
        .join('rooms', 'hotels.id', 'rooms.hotel_id')
        .select([
          'hotels.id as hotel_id',
          'hotels.name as hotel_name',
          'hotels.star_rating',
          'hotels.address',
          'hotels.amenities',
          'rooms.id as room_id',
          'rooms.room_type',
          'rooms.room_category',
          'rooms.max_occupancy',
          'rooms.available_rooms',
          'rooms.current_price',
          'rooms.amenities as room_amenities'
        ])
        .where('hotels.city', city)
        .where('hotels.status', 'active')
        .where('rooms.status', 'available')
        .where('rooms.available_rooms', '>', 0)
        .modify(queryBuilder => {
          if (capacity) {
            queryBuilder.where('rooms.max_occupancy', '>=', capacity);
          }
        });

      availability.hotels = hotels.map(h => ({
        hotelId: h.hotel_id,
        hotelName: h.hotel_name,
        starRating: h.star_rating,
        address: h.address,
        amenities: h.amenities,
        rooms: [{
          roomId: h.room_id,
          roomType: h.room_type,
          roomCategory: h.room_category,
          maxOccupancy: h.max_occupancy,
          availableRooms: h.available_rooms,
          price: h.current_price,
          roomAmenities: h.room_amenities
        }]
      }));
    }

    if (!serviceType || serviceType === 'transport') {
      // Get transport availability
      const vehicles = await knex('transport_providers')
        .join('vehicles', 'transport_providers.id', 'vehicles.transport_provider_id')
        .select([
          'transport_providers.id as provider_id',
          'transport_providers.company_name',
          'transport_providers.contact_phone',
          'vehicles.id as vehicle_id',
          'vehicles.vehicle_type',
          'vehicles.vehicle_category',
          'vehicles.seating_capacity',
          'vehicles.current_price_per_km',
          'vehicles.amenities',
          'vehicles.status'
        ])
        .where('transport_providers.city', city)
        .where('transport_providers.status', 'active')
        .where('vehicles.status', 'available')
        .modify(queryBuilder => {
          if (capacity) {
            queryBuilder.where('vehicles.seating_capacity', '>=', capacity);
          }
        });

      availability.transport = vehicles.map(v => ({
        providerId: v.provider_id,
        companyName: v.company_name,
        contactPhone: v.contact_phone,
        vehicleId: v.vehicle_id,
        vehicleType: v.vehicle_type,
        vehicleCategory: v.vehicle_category,
        seatingCapacity: v.seating_capacity,
        pricePerKm: v.current_price_per_km,
        amenities: v.amenities
      }));
    }

    if (!serviceType || serviceType === 'food') {
      // Get food vendor availability
      const vendors = await knex('food_vendors')
        .select([
          'id',
          'vendor_name',
          'cuisine_types',
          'meal_types',
          'dietary_options',
          'daily_capacity',
          'current_capacity',
          'contact_phone',
          'operating_hours'
        ])
        .where('city', city)
        .where('status', 'active')
        .where('current_capacity', '>', 0);

      availability.food = vendors.map(v => ({
        vendorId: v.id,
        vendorName: v.vendor_name,
        cuisineTypes: v.cuisine_types,
        mealTypes: v.meal_types,
        dietaryOptions: v.dietary_options,
        dailyCapacity: v.daily_capacity,
        currentCapacity: v.current_capacity,
        contactPhone: v.contact_phone,
        operatingHours: v.operating_hours
      }));
    }

    res.json({
      success: true,
      data: {
        city,
        date: searchDate,
        availability
      }
    });
  })
);

/**
 * @swagger
 * /api/airline/bookings/bulk-confirm:
 *   post:
 *     summary: Confirm bookings in bulk for all passengers
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - airlineId
 *               - bookingIds
 *               - services
 *             properties:
 *               airlineId:
 *                 type: string
 *               bookingIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               services:
 *                 type: object
 *                 properties:
 *                   hotel:
 *                     type: object
 *                   transport:
 *                     type: object
 *                   food:
 *                     type: object
 *     responses:
 *       200:
 *         description: Bulk booking confirmation successful
 */
router.post('/bookings/bulk-confirm',
  requireAirlineAccess(),
  [
    body('airlineId').isUUID(),
    body('bookingIds').isArray({ min: 1 }),
    body('bookingIds.*').isUUID(),
    body('services').isObject()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { airlineId, bookingIds, services } = req.body;

    // Verify all bookings belong to the airline
    const bookings = await knex('bookings')
      .whereIn('id', bookingIds)
      .where('airline_id', airlineId)
      .where('status', 'pending');

    if (bookings.length !== bookingIds.length) {
      throw new ValidationError('Some bookings not found or not accessible');
    }

    // Process each booking
    const results = await Promise.all(bookings.map(async (booking) => {
      const serviceBookings = [];

      // Create service bookings for each requested service
      for (const [serviceType, serviceDetails] of Object.entries(services)) {
        if (serviceDetails && Object.keys(serviceDetails).length > 0) {
          const serviceBooking = await createServiceBooking(
            booking.id,
            booking.passenger_id,
            serviceType,
            serviceDetails
          );
          serviceBookings.push(serviceBooking);
        }
      }

      // Update main booking status
      await knex('bookings')
        .where('id', booking.id)
        .update({
          status: 'confirmed',
          booking_confirmation_time: new Date(),
          services_confirmed: services
        });

      return {
        bookingId: booking.id,
        pnr: booking.pnr,
        serviceBookings: serviceBookings.map(sb => ({
          serviceType: sb.service_type,
          serviceReference: sb.service_reference,
          status: sb.status
        }))
      };
    }));

    // Log bulk confirmation
    logger.logAudit('BULK_BOOKING_CONFIRMATION', req.user.id, 'airline', {
      airlineId,
      bookingCount: bookingIds.length,
      services: Object.keys(services),
      ip: req.ip
    });

    res.json({
      success: true,
      message: `Successfully confirmed ${bookings.length} bookings`,
      data: {
        confirmedBookings: results
      }
    });
  })
);

/**
 * @swagger
 * /api/airline/bookings/{bookingId}/modify:
 *   put:
 *     summary: Modify/cancel service bookings
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: bookingId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [modify, cancel]
 *               modifications:
 *                 type: object
 *               cancellationReason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Booking modified/cancelled successfully
 */
router.put('/bookings/:bookingId/modify',
  requireAirlineAccess(),
  [
    body('action').isIn(['modify', 'cancel']),
    body('modifications').optional().isObject(),
    body('cancellationReason').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { bookingId } = req.params;
    const { action, modifications, cancellationReason } = req.body;

    // Verify booking exists and belongs to airline
    const booking = await knex('bookings')
      .where('id', bookingId)
      .where('airline_id', req.body.airlineId)
      .first();

    if (!booking) {
      throw new NotFoundError('Booking not found');
    }

    if (action === 'modify') {
      // Update booking with modifications
      await knex('bookings')
        .where('id', bookingId)
        .update({
          ...modifications,
          updated_at: new Date()
        });

      // Log modification
      logger.logAudit('BOOKING_MODIFIED', req.user.id, 'airline', {
        bookingId,
        modifications,
        ip: req.ip
      });

      res.json({
        success: true,
        message: 'Booking modified successfully'
      });
    } else if (action === 'cancel') {
      // Cancel booking
      await knex('bookings')
        .where('id', bookingId)
        .update({
          status: 'cancelled',
          updated_at: new Date()
        });

      // Cancel associated service bookings
      await knex('service_bookings')
        .where('booking_id', bookingId)
        .update({
          status: 'cancelled',
          updated_at: new Date()
        });

      // Log cancellation
      logger.logAudit('BOOKING_CANCELLED', req.user.id, 'airline', {
        bookingId,
        reason: cancellationReason,
        ip: req.ip
      });

      res.json({
        success: true,
        message: 'Booking cancelled successfully'
      });
    }
  })
);

/**
 * @swagger
 * /api/airline/bookings/{bookingId}/cost-estimate:
 *   get:
 *     summary: Get cost estimate before confirming bookings
 *     tags: [Airline]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: bookingId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: services
 *         required: true
 *         schema:
 *           type: string
 *           description: JSON string of requested services
 *     responses:
 *       200:
 *         description: Cost estimate retrieved successfully
 */
router.get('/bookings/:bookingId/cost-estimate',
  requireAirlineAccess(),
  asyncHandler(async (req, res) => {
    const { bookingId } = req.params;
    const { services } = req.query;

    if (!services) {
      throw new ValidationError('Services parameter is required');
    }

    let requestedServices;
    try {
      requestedServices = JSON.parse(services);
    } catch (error) {
      throw new ValidationError('Invalid services JSON format');
    }

    // Get booking details
    const booking = await knex('bookings')
      .where('id', bookingId)
      .first();

    if (!booking) {
      throw new NotFoundError('Booking not found');
    }

    // Calculate cost estimates for each service
    const costEstimates = {};
    let totalEstimatedCost = 0;

    for (const [serviceType, serviceDetails] of Object.entries(requestedServices)) {
      const estimate = await calculateServiceCost(serviceType, serviceDetails);
      costEstimates[serviceType] = estimate;
      totalEstimatedCost += estimate.totalCost;
    }

    // Add GST calculation
    const gstRate = 0.18; // 18% GST
    const gstAmount = totalEstimatedCost * gstRate;
    const totalWithGST = totalEstimatedCost + gstAmount;

    res.json({
      success: true,
      data: {
        bookingId,
        pnr: booking.pnr,
        costEstimates,
        subtotal: totalEstimatedCost,
        gstRate: gstRate * 100,
        gstAmount,
        totalWithGST,
        currency: 'INR'
      }
    });
  })
);

// Helper function to create service booking
async function createServiceBooking(bookingId, passengerId, serviceType, serviceDetails) {
  const serviceReference = `${serviceType.toUpperCase()}${Date.now()}${Math.random().toString(36).substr(2, 5).toUpperCase()}`;
  
  // Generate QR code
  const qrData = {
    serviceType,
    serviceReference,
    passengerId,
    bookingId,
    timestamp: new Date().toISOString()
  };
  
  const qrCode = await QRCode.toDataURL(JSON.stringify(qrData));

  const [serviceBooking] = await knex('service_bookings')
    .insert({
      booking_id: bookingId,
      passenger_id: passengerId,
      service_type: serviceType,
      service_provider_id: serviceDetails.providerId,
      service_provider_type: getServiceProviderType(serviceType),
      service_reference: serviceReference,
      service_details: serviceDetails,
      requested_start_time: serviceDetails.startTime || new Date(),
      requested_end_time: serviceDetails.endTime || new Date(Date.now() + 24 * 60 * 60 * 1000),
      pickup_location: serviceDetails.pickupLocation || {},
      dropoff_location: serviceDetails.dropoffLocation || {},
      quoted_price: serviceDetails.estimatedPrice || 0,
      qr_code: qrCode,
      qr_code_expiry: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours
    })
    .returning('*');

  return serviceBooking;
}

// Helper function to get service provider type
function getServiceProviderType(serviceType) {
  const mapping = {
    hotel: 'hotel',
    transport: 'transport_provider',
    food: 'food_vendor'
  };
  return mapping[serviceType] || 'unknown';
}

// Helper function to calculate service cost
async function calculateServiceCost(serviceType, serviceDetails) {
  let baseCost = 0;
  let additionalCharges = 0;

  switch (serviceType) {
    case 'hotel':
      // Get room pricing
      const room = await knex('rooms')
        .where('id', serviceDetails.roomId)
        .first();
      
      if (room) {
        baseCost = room.current_price;
        // Add additional charges for extra services
        if (serviceDetails.extraBed) additionalCharges += 500;
        if (serviceDetails.earlyCheckin) additionalCharges += 200;
        if (serviceDetails.lateCheckout) additionalCharges += 200;
      }
      break;

    case 'transport':
      // Calculate transport cost based on distance
      const distance = serviceDetails.distance || 10; // Default 10km
      const vehicle = await knex('vehicles')
        .where('id', serviceDetails.vehicleId)
        .first();
      
      if (vehicle) {
        baseCost = vehicle.current_price_per_km * distance;
        // Add additional charges
        if (serviceDetails.waitingTime) additionalCharges += 100; // 100 per hour
        if (serviceDetails.tollCharges) additionalCharges += serviceDetails.tollCharges;
      }
      break;

    case 'food':
      // Calculate food cost
      const mealCount = serviceDetails.mealCount || 1;
      const mealType = serviceDetails.mealType || 'standard';
      
      const mealPricing = {
        breakfast: 200,
        lunch: 300,
        dinner: 350,
        standard: 250
      };
      
      baseCost = mealPricing[mealType] * mealCount;
      
      // Add special dietary requirements charges
      if (serviceDetails.specialDiet) additionalCharges += 50;
      if (serviceDetails.packaging) additionalCharges += 25;
      break;
  }

  const totalCost = baseCost + additionalCharges;

  return {
    baseCost,
    additionalCharges,
    totalCost,
    currency: 'INR'
  };
}

module.exports = router;
