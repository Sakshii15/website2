const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');
const QRCode = require('qrcode');

const router = express.Router();

/**
 * @swagger
 * /api/hotel/inventory:
 *   get:
 *     summary: Get real-time room inventory
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: hotelId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: roomType
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [available, booked, maintenance, out_of_service]
 *     responses:
 *       200:
 *         description: Inventory retrieved successfully
 */
router.get('/inventory',
  requireRole(['hotel_staff', 'admin']),
  [
    query('hotelId').isUUID(),
    query('roomType').optional().isString(),
    query('status').optional().isIn(['available', 'booked', 'maintenance', 'out_of_service'])
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { hotelId, roomType, status } = req.query;

    // Build query
    let query = knex('rooms')
      .select([
        'id', 'room_number', 'room_type', 'room_category', 'max_occupancy',
        'bed_count', 'bed_type', 'room_size_sqm', 'amenities', 'features',
        'base_price', 'current_price', 'total_rooms', 'available_rooms',
        'booked_rooms', 'maintenance_rooms', 'status', 'is_active'
      ])
      .where('hotel_id', hotelId);

    if (roomType) {
      query = query.where('room_type', roomType);
    }

    if (status) {
      query = query.where('status', status);
    }

    const rooms = await query.orderBy('room_type', 'asc');

    // Calculate summary statistics
    const summary = {
      totalRooms: rooms.reduce((sum, room) => sum + room.total_rooms, 0),
      availableRooms: rooms.reduce((sum, room) => sum + room.available_rooms, 0),
      bookedRooms: rooms.reduce((sum, room) => sum + room.booked_rooms, 0),
      maintenanceRooms: rooms.reduce((sum, room) => sum + room.maintenance_rooms, 0),
      occupancyRate: 0
    };

    if (summary.totalRooms > 0) {
      summary.occupancyRate = ((summary.bookedRooms / summary.totalRooms) * 100).toFixed(2);
    }

    res.json({
      success: true,
      data: {
        hotelId,
        summary,
        rooms: rooms.map(room => ({
          id: room.id,
          roomNumber: room.room_number,
          roomType: room.room_type,
          roomCategory: room.room_category,
          maxOccupancy: room.max_occupancy,
          bedCount: room.bed_count,
          bedType: room.bed_type,
          roomSize: room.room_size_sqm,
          amenities: room.amenities,
          features: room.features,
          basePrice: room.base_price,
          currentPrice: room.current_price,
          totalRooms: room.total_rooms,
          availableRooms: room.available_rooms,
          bookedRooms: room.booked_rooms,
          maintenanceRooms: room.maintenance_rooms,
          status: room.status,
          isActive: room.is_active
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/hotel/inventory/update:
 *   put:
 *     summary: Update room inventory in real time
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - hotelId
 *               - roomId
 *               - action
 *             properties:
 *               hotelId:
 *                 type: string
 *               roomId:
 *                 type: string
 *               action:
 *                 type: string
 *                 enum: [book, release, maintenance, activate]
 *               quantity:
 *                 type: integer
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Inventory updated successfully
 */
router.put('/inventory/update',
  requireRole(['hotel_staff', 'admin']),
  [
    body('hotelId').isUUID(),
    body('roomId').isUUID(),
    body('action').isIn(['book', 'release', 'maintenance', 'activate']),
    body('quantity').optional().isInt({ min: 1 }),
    body('reason').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { hotelId, roomId, action, quantity = 1, reason } = req.body;

    // Verify room exists and belongs to hotel
    const room = await knex('rooms')
      .where('id', roomId)
      .where('hotel_id', hotelId)
      .first();

    if (!room) {
      throw new NotFoundError('Room not found');
    }

    let updateData = {};

    switch (action) {
      case 'book':
        if (room.available_rooms < quantity) {
          throw new ValidationError('Insufficient available rooms');
        }
        updateData = {
          available_rooms: room.available_rooms - quantity,
          booked_rooms: room.booked_rooms + quantity,
          status: room.available_rooms - quantity === 0 ? 'booked' : room.status
        };
        break;

      case 'release':
        if (room.booked_rooms < quantity) {
          throw new ValidationError('Insufficient booked rooms to release');
        }
        updateData = {
          available_rooms: room.available_rooms + quantity,
          booked_rooms: room.booked_rooms - quantity,
          status: room.booked_rooms - quantity === 0 ? 'available' : room.status
        };
        break;

      case 'maintenance':
        if (room.available_rooms < quantity) {
          throw new ValidationError('Insufficient available rooms for maintenance');
        }
        updateData = {
          available_rooms: room.available_rooms - quantity,
          maintenance_rooms: room.maintenance_rooms + quantity,
          status: room.available_rooms - quantity === 0 ? 'maintenance' : room.status
        };
        break;

      case 'activate':
        if (room.maintenance_rooms < quantity) {
          throw new ValidationError('Insufficient maintenance rooms to activate');
        }
        updateData = {
          available_rooms: room.available_rooms + quantity,
          maintenance_rooms: room.maintenance_rooms - quantity,
          status: room.maintenance_rooms - quantity === 0 ? 'available' : room.status
        };
        break;
    }

    // Update room inventory
    await knex('rooms')
      .where('id', roomId)
      .update(updateData);

    // Log inventory update
    logger.logAudit('ROOM_INVENTORY_UPDATED', req.user.id, 'hotel', {
      hotelId,
      roomId,
      action,
      quantity,
      reason,
      previousStatus: room.status,
      newStatus: updateData.status || room.status,
      ip: req.ip
    });

    res.json({
      success: true,
      message: `Room inventory updated successfully`,
      data: {
        roomId,
        action,
        quantity,
        newStatus: updateData.status || room.status,
        availableRooms: updateData.available_rooms || room.available_rooms,
        bookedRooms: updateData.booked_rooms || room.booked_rooms,
        maintenanceRooms: updateData.maintenance_rooms || room.maintenance_rooms
      }
    });
  })
);

/**
 * @swagger
 * /api/hotel/bookings:
 *   get:
 *     summary: Get automatic booking requests from airlines
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: hotelId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, confirmed, in_progress, completed, cancelled]
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           format: date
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
 *         description: Bookings retrieved successfully
 */
router.get('/bookings',
  requireRole(['hotel_staff', 'admin']),
  [
    query('hotelId').isUUID(),
    query('status').optional().isIn(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled']),
    query('date').optional().isISO8601(),
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const {
      hotelId,
      status,
      date,
      page = 1,
      limit = 20
    } = req.query;

    const offset = (page - 1) * limit;

    // Build query for service bookings
    let query = knex('service_bookings')
      .join('bookings', 'service_bookings.booking_id', 'bookings.id')
      .join('passengers', 'service_bookings.passenger_id', 'passengers.id')
      .join('airlines', 'bookings.airline_id', 'airlines.id')
      .select([
        'service_bookings.*',
        'bookings.booking_reference',
        'bookings.pnr',
        'bookings.flight_number',
        'bookings.origin_airport',
        'bookings.destination_airport',
        'bookings.flight_departure_time',
        'bookings.flight_arrival_time',
        'passengers.first_name',
        'passengers.last_name',
        'passengers.email',
        'passengers.phone',
        'passengers.special_requirements',
        'airlines.name as airline_name',
        'airlines.iata_code'
      ])
      .where('service_bookings.service_provider_id', hotelId)
      .where('service_bookings.service_provider_type', 'hotel')
      .where('service_bookings.service_type', 'hotel');

    if (status) {
      query = query.where('service_bookings.status', status);
    }

    if (date) {
      const searchDate = new Date(date);
      query = query.where('service_bookings.requested_start_time', '>=', searchDate)
        .where('service_bookings.requested_start_time', '<', new Date(searchDate.getTime() + 24 * 60 * 60 * 1000));
    }

    // Get total count
    const [{ count }] = await query.clone().count('* as count');

    // Get paginated results
    const bookings = await query
      .orderBy('service_bookings.created_at', 'desc')
      .limit(limit)
      .offset(offset);

    res.json({
      success: true,
      data: {
        hotelId,
        bookings: bookings.map(b => ({
          id: b.id,
          serviceReference: b.service_reference,
          bookingReference: b.booking_reference,
          pnr: b.pnr,
          flightNumber: b.flight_number,
          originAirport: b.origin_airport,
          destinationAirport: b.destination_airport,
          departureTime: b.flight_departure_time,
          arrivalTime: b.flight_arrival_time,
          passengerName: `${b.first_name} ${b.last_name}`,
          passengerEmail: b.email,
          passengerPhone: b.phone,
          specialRequirements: b.special_requirements,
          airlineName: b.airline_name,
          airlineCode: b.iata_code,
          serviceDetails: b.service_details,
          requestedStartTime: b.requested_start_time,
          requestedEndTime: b.requested_end_time,
          status: b.status,
          priority: b.priority,
          quotedPrice: b.quoted_price,
          qrCode: b.qr_code,
          qrCodeExpiry: b.qr_code_expiry,
          createdAt: b.created_at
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
 * /api/hotel/bookings/{bookingId}/assign-room:
 *   post:
 *     summary: Assign rooms to passengers automatically or manually
 *     tags: [Hotel]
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
 *             required:
 *               - hotelId
 *               - roomId
 *               - assignmentType
 *             properties:
 *               hotelId:
 *                 type: string
 *               roomId:
 *                 type: string
 *               assignmentType:
 *                 type: string
 *                 enum: [automatic, manual]
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Room assigned successfully
 */
router.post('/bookings/:bookingId/assign-room',
  requireRole(['hotel_staff', 'admin']),
  [
    body('hotelId').isUUID(),
    body('roomId').isUUID(),
    body('assignmentType').isIn(['automatic', 'manual']),
    body('notes').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { bookingId } = req.params;
    const { hotelId, roomId, assignmentType, notes } = req.body;

    // Verify service booking exists
    const serviceBooking = await knex('service_bookings')
      .where('id', bookingId)
      .where('service_provider_id', hotelId)
      .where('service_provider_type', 'hotel')
      .first();

    if (!serviceBooking) {
      throw new NotFoundError('Service booking not found');
    }

    // Verify room exists and is available
    const room = await knex('rooms')
      .where('id', roomId)
      .where('hotel_id', hotelId)
      .where('status', 'available')
      .where('available_rooms', '>', 0)
      .first();

    if (!room) {
      throw new ValidationError('Room not available for assignment');
    }

    // Update service booking with room assignment
    await knex('service_bookings')
      .where('id', bookingId)
      .update({
        assigned_resource_id: roomId,
        assigned_resource_type: 'room',
        assignment_details: {
          roomNumber: room.room_number,
          roomType: room.room_type,
          roomCategory: room.room_category,
          maxOccupancy: room.max_occupancy,
          assignmentType,
          assignedBy: req.user.id,
          assignedAt: new Date().toISOString(),
          notes
        },
        status: 'confirmed',
        confirmed_start_time: serviceBooking.requested_start_time,
        confirmed_end_time: serviceBooking.requested_end_time
      });

    // Update room inventory
    await knex('rooms')
      .where('id', roomId)
      .update({
        available_rooms: room.available_rooms - 1,
        booked_rooms: room.booked_rooms + 1,
        status: room.available_rooms - 1 === 0 ? 'booked' : room.status
      });

    // Log room assignment
    logger.logAudit('ROOM_ASSIGNED', req.user.id, 'hotel', {
      hotelId,
      roomId,
      bookingId,
      assignmentType,
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Room assigned successfully',
      data: {
        bookingId,
        roomId,
        roomNumber: room.room_number,
        roomType: room.room_type,
        assignmentType,
        status: 'confirmed'
      }
    });
  })
);

/**
 * @swagger
 * /api/hotel/checkin/{qrCode}:
 *   post:
 *     summary: Check-in passengers using QR codes
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: qrCode
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - hotelId
 *             properties:
 *               hotelId:
 *                 type: string
 *               checkinTime:
 *                 type: string
 *                 format: date-time
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Check-in successful
 */
router.post('/checkin/:qrCode',
  requireRole(['hotel_staff', 'admin']),
  [
    body('hotelId').isUUID(),
    body('checkinTime').optional().isISO8601(),
    body('notes').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { qrCode } = req.params;
    const { hotelId, checkinTime, notes } = req.body;

    // Find service booking by QR code
    const serviceBooking = await knex('service_bookings')
      .where('qr_code', qrCode)
      .where('service_provider_id', hotelId)
      .where('service_provider_type', 'hotel')
      .where('status', 'confirmed')
      .first();

    if (!serviceBooking) {
      throw new NotFoundError('Invalid QR code or booking not found');
    }

    // Check if QR code is expired
    if (new Date() > new Date(serviceBooking.qr_code_expiry)) {
      throw new ValidationError('QR code has expired');
    }

    // Check if already used
    if (serviceBooking.qr_code_used) {
      throw new ValidationError('QR code has already been used');
    }

    // Update service booking
    await knex('service_bookings')
      .where('id', serviceBooking.id)
      .update({
        qr_code_used: true,
        qr_code_used_at: new Date(),
        status: 'in_progress',
        actual_start_time: checkinTime || new Date(),
        status_updates: [
          ...(serviceBooking.status_updates || []),
          {
            status: 'checked_in',
            timestamp: new Date().toISOString(),
            updatedBy: req.user.id,
            notes
          }
        ]
      });

    // Log check-in
    logger.logAudit('PASSENGER_CHECKED_IN', req.user.id, 'hotel', {
      hotelId,
      bookingId: serviceBooking.booking_id,
      passengerId: serviceBooking.passenger_id,
      qrCode,
      checkinTime: checkinTime || new Date(),
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Check-in successful',
      data: {
        bookingId: serviceBooking.booking_id,
        serviceReference: serviceBooking.service_reference,
        checkinTime: checkinTime || new Date(),
        status: 'checked_in'
      }
    });
  })
);

/**
 * @swagger
 * /api/hotel/checkout/{qrCode}:
 *   post:
 *     summary: Check-out passengers with QR scan
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: qrCode
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - hotelId
 *             properties:
 *               hotelId:
 *                 type: string
 *               checkoutTime:
 *                 type: string
 *                 format: date-time
 *               notes:
 *                 type: string
 *               additionalCharges:
 *                 type: object
 *     responses:
 *       200:
 *         description: Check-out successful
 */
router.post('/checkout/:qrCode',
  requireRole(['hotel_staff', 'admin']),
  [
    body('hotelId').isUUID(),
    body('checkoutTime').optional().isISO8601(),
    body('notes').optional().isString(),
    body('additionalCharges').optional().isObject()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { qrCode } = req.params;
    const { hotelId, checkoutTime, notes, additionalCharges } = req.body;

    // Find service booking by QR code
    const serviceBooking = await knex('service_bookings')
      .where('qr_code', qrCode)
      .where('service_provider_id', hotelId)
      .where('service_provider_type', 'hotel')
      .where('status', 'in_progress')
      .first();

    if (!serviceBooking) {
      throw new NotFoundError('Invalid QR code or booking not in progress');
    }

    // Calculate final price with additional charges
    let finalPrice = serviceBooking.quoted_price || 0;
    if (additionalCharges) {
      Object.values(additionalCharges).forEach(charge => {
        finalPrice += parseFloat(charge) || 0;
      });
    }

    // Update service booking
    await knex('service_bookings')
      .where('id', serviceBooking.id)
      .update({
        status: 'completed',
        actual_end_time: checkoutTime || new Date(),
        final_price: finalPrice,
        additional_charges: additionalCharges || {},
        status_updates: [
          ...(serviceBooking.status_updates || []),
          {
            status: 'checked_out',
            timestamp: new Date().toISOString(),
            updatedBy: req.user.id,
            notes,
            additionalCharges
          }
        ]
      });

    // Release room back to inventory
    if (serviceBooking.assigned_resource_id) {
      await knex('rooms')
        .where('id', serviceBooking.assigned_resource_id)
        .increment('available_rooms', 1)
        .decrement('booked_rooms', 1)
        .modify(queryBuilder => {
          queryBuilder.where('booked_rooms', '>', 0);
        });
    }

    // Log check-out
    logger.logAudit('PASSENGER_CHECKED_OUT', req.user.id, 'hotel', {
      hotelId,
      bookingId: serviceBooking.booking_id,
      passengerId: serviceBooking.passenger_id,
      qrCode,
      checkoutTime: checkoutTime || new Date(),
      finalPrice,
      additionalCharges,
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Check-out successful',
      data: {
        bookingId: serviceBooking.booking_id,
        serviceReference: serviceBooking.service_reference,
        checkoutTime: checkoutTime || new Date(),
        finalPrice,
        additionalCharges,
        status: 'completed'
      }
    });
  })
);

/**
 * @swagger
 * /api/hotel/reports/inventory:
 *   get:
 *     summary: Generate reports on rooms allocated vs. available
 *     tags: [Hotel]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: hotelId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: reportType
 *         schema:
 *           type: string
 *           enum: [daily, weekly, monthly, custom]
 *     responses:
 *       200:
 *         description: Report generated successfully
 */
router.get('/reports/inventory',
  requireRole(['hotel_staff', 'admin']),
  [
    query('hotelId').isUUID(),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
    query('reportType').optional().isIn(['daily', 'weekly', 'monthly', 'custom'])
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { hotelId, startDate, endDate, reportType } = req.query;

    // Set date range based on report type
    let dateRange = {};
    const now = new Date();

    switch (reportType) {
      case 'daily':
        dateRange.startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        dateRange.endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        break;
      case 'weekly':
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - now.getDay());
        dateRange.startDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate());
        dateRange.endDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
        break;
      case 'monthly':
        dateRange.startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        dateRange.endDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        break;
      case 'custom':
        dateRange.startDate = startDate ? new Date(startDate) : new Date(now.getFullYear(), now.getMonth(), 1);
        dateRange.endDate = endDate ? new Date(endDate) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
        break;
      default:
        dateRange.startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        dateRange.endDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    }

    // Get current inventory status
    const currentInventory = await knex('rooms')
      .select([
        'room_type',
        'room_category',
        knex.raw('SUM(total_rooms) as total_rooms'),
        knex.raw('SUM(available_rooms) as available_rooms'),
        knex.raw('SUM(booked_rooms) as booked_rooms'),
        knex.raw('SUM(maintenance_rooms) as maintenance_rooms')
      ])
      .where('hotel_id', hotelId)
      .groupBy(['room_type', 'room_category']);

    // Get booking statistics for the period
    const bookingStats = await knex('service_bookings')
      .join('rooms', 'service_bookings.assigned_resource_id', 'rooms.id')
      .select([
        'rooms.room_type',
        'rooms.room_category',
        knex.raw('COUNT(*) as total_bookings'),
        knex.raw('COUNT(CASE WHEN service_bookings.status = \'completed\' THEN 1 END) as completed_bookings'),
        knex.raw('COUNT(CASE WHEN service_bookings.status = \'cancelled\' THEN 1 END) as cancelled_bookings'),
        knex.raw('AVG(service_bookings.final_price) as average_price')
      ])
      .where('service_bookings.service_provider_id', hotelId)
      .where('service_bookings.service_provider_type', 'hotel')
      .where('service_bookings.created_at', '>=', dateRange.startDate)
      .where('service_bookings.created_at', '<', dateRange.endDate)
      .groupBy(['rooms.room_type', 'rooms.room_category']);

    // Get revenue data
    const revenueData = await knex('service_bookings')
      .join('rooms', 'service_bookings.assigned_resource_id', 'rooms.id')
      .select([
        knex.raw('DATE(service_bookings.created_at) as date'),
        knex.raw('SUM(service_bookings.final_price) as daily_revenue'),
        knex.raw('COUNT(*) as daily_bookings')
      ])
      .where('service_bookings.service_provider_id', hotelId)
      .where('service_bookings.service_provider_type', 'hotel')
      .where('service_bookings.status', 'completed')
      .where('service_bookings.created_at', '>=', dateRange.startDate)
      .where('service_bookings.created_at', '<', dateRange.endDate)
      .groupBy(knex.raw('DATE(service_bookings.created_at)'))
      .orderBy('date');

    res.json({
      success: true,
      data: {
        hotelId,
        reportType: reportType || 'monthly',
        dateRange,
        currentInventory: currentInventory.map(inv => ({
          roomType: inv.room_type,
          roomCategory: inv.room_category,
          totalRooms: parseInt(inv.total_rooms),
          availableRooms: parseInt(inv.available_rooms),
          bookedRooms: parseInt(inv.booked_rooms),
          maintenanceRooms: parseInt(inv.maintenance_rooms),
          occupancyRate: ((parseInt(inv.booked_rooms) / parseInt(inv.total_rooms)) * 100).toFixed(2)
        })),
        bookingStats: bookingStats.map(stat => ({
          roomType: stat.room_type,
          roomCategory: stat.room_category,
          totalBookings: parseInt(stat.total_bookings),
          completedBookings: parseInt(stat.completed_bookings),
          cancelledBookings: parseInt(stat.cancelled_bookings),
          averagePrice: parseFloat(stat.average_price) || 0,
          completionRate: ((parseInt(stat.completed_bookings) / parseInt(stat.total_bookings)) * 100).toFixed(2)
        })),
        revenueData: revenueData.map(rev => ({
          date: rev.date,
          dailyRevenue: parseFloat(rev.daily_revenue) || 0,
          dailyBookings: parseInt(rev.daily_bookings)
        })),
        summary: {
          totalRevenue: revenueData.reduce((sum, rev) => sum + (parseFloat(rev.daily_revenue) || 0), 0),
          totalBookings: revenueData.reduce((sum, rev) => sum + (parseInt(rev.daily_bookings) || 0), 0),
          averageDailyRevenue: revenueData.length > 0 ? 
            (revenueData.reduce((sum, rev) => sum + (parseFloat(rev.daily_revenue) || 0), 0) / revenueData.length).toFixed(2) : 0
        }
      }
    });
  })
);

module.exports = router;
