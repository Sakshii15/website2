const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * @swagger
 * /api/transport/bookings:
 *   get:
 *     summary: Get booking requests from airlines for buses/cars
 *     tags: [Transport]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: providerId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, confirmed, in_progress, completed, cancelled]
 *     responses:
 *       200:
 *         description: Transport bookings retrieved successfully
 */
router.get('/bookings',
  requireRole(['transport_staff', 'admin']),
  [
    query('providerId').isUUID(),
    query('status').optional().isIn(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'])
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { providerId, status } = req.query;

    // Build query for transport bookings
    let query = knex('service_bookings')
      .join('bookings', 'service_bookings.booking_id', 'bookings.id')
      .join('passengers', 'service_bookings.passenger_id', 'passengers.id')
      .join('airlines', 'bookings.airline_id', 'airlines.id')
      .select([
        'service_bookings.*',
        'bookings.booking_reference',
        'bookings.pnr',
        'bookings.flight_number',
        'passengers.first_name',
        'passengers.last_name',
        'passengers.email',
        'passengers.phone',
        'passengers.accessibility_needs',
        'airlines.name as airline_name',
        'airlines.iata_code'
      ])
      .where('service_bookings.service_provider_id', providerId)
      .where('service_bookings.service_provider_type', 'transport_provider')
      .where('service_bookings.service_type', 'transport');

    if (status) {
      query = query.where('service_bookings.status', status);
    }

    const bookings = await query
      .orderBy('service_bookings.requested_start_time', 'asc');

    res.json({
      success: true,
      data: {
        providerId,
        bookings: bookings.map(booking => ({
          id: booking.id,
          serviceReference: booking.service_reference,
          bookingReference: booking.booking_reference,
          pnr: booking.pnr,
          flightNumber: booking.flight_number,
          passengerName: `${booking.first_name} ${booking.last_name}`,
          passengerEmail: booking.email,
          passengerPhone: booking.phone,
          accessibilityNeeds: booking.accessibility_needs,
          airlineName: booking.airline_name,
          airlineCode: booking.iata_code,
          serviceDetails: booking.service_details,
          pickupLocation: booking.pickup_location,
          dropoffLocation: booking.dropoff_location,
          requestedStartTime: booking.requested_start_time,
          requestedEndTime: booking.requested_end_time,
          status: booking.status,
          priority: booking.priority,
          quotedPrice: booking.quoted_price,
          qrCode: booking.qr_code,
          qrCodeExpiry: booking.qr_code_expiry,
          createdAt: booking.created_at
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/transport/vehicles/assign:
 *   post:
 *     summary: Assign vehicles to passengers
 *     tags: [Transport]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - providerId
 *               - bookingId
 *               - vehicleId
 *             properties:
 *               providerId:
 *                 type: string
 *               bookingId:
 *                 type: string
 *               vehicleId:
 *                 type: string
 *               driverId:
 *                 type: string
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Vehicle assigned successfully
 */
router.post('/vehicles/assign',
  requireRole(['transport_staff', 'admin']),
  [
    body('providerId').isUUID(),
    body('bookingId').isUUID(),
    body('vehicleId').isUUID(),
    body('driverId').optional().isUUID(),
    body('notes').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { providerId, bookingId, vehicleId, driverId, notes } = req.body;

    // Verify booking exists
    const booking = await knex('service_bookings')
      .where('id', bookingId)
      .where('service_provider_id', providerId)
      .where('service_provider_type', 'transport_provider')
      .first();

    if (!booking) {
      throw new NotFoundError('Booking not found');
    }

    // Verify vehicle exists and is available
    const vehicle = await knex('vehicles')
      .where('id', vehicleId)
      .where('transport_provider_id', providerId)
      .where('status', 'available')
      .first();

    if (!vehicle) {
      throw new ValidationError('Vehicle not available for assignment');
    }

    // Update service booking with vehicle assignment
    await knex('service_bookings')
      .where('id', bookingId)
      .update({
        assigned_resource_id: vehicleId,
        assigned_resource_type: 'vehicle',
        assignment_details: {
          vehicleNumber: vehicle.vehicle_number,
          vehicleType: vehicle.vehicle_type,
          vehicleCategory: vehicle.vehicle_category,
          seatingCapacity: vehicle.seating_capacity,
          driverId,
          assignedBy: req.user.id,
          assignedAt: new Date().toISOString(),
          notes
        },
        status: 'confirmed',
        confirmed_start_time: booking.requested_start_time,
        confirmed_end_time: booking.requested_end_time
      });

    // Update vehicle status
    await knex('vehicles')
      .where('id', vehicleId)
      .update({
        status: 'booked'
      });

    // Log vehicle assignment
    logger.logAudit('VEHICLE_ASSIGNED', req.user.id, 'transport', {
      providerId,
      vehicleId,
      bookingId,
      driverId,
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Vehicle assigned successfully',
      data: {
        bookingId,
        vehicleId,
        vehicleNumber: vehicle.vehicle_number,
        vehicleType: vehicle.vehicle_type,
        status: 'confirmed'
      }
    });
  })
);

/**
 * @swagger
 * /api/transport/boarding/{qrCode}:
 *   post:
 *     summary: Validate passengers boarding with QR codes
 *     tags: [Transport]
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
 *               - providerId
 *             properties:
 *               providerId:
 *                 type: string
 *               boardingTime:
 *                 type: string
 *                 format: date-time
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Passenger boarding validated successfully
 */
router.post('/boarding/:qrCode',
  requireRole(['transport_staff', 'admin']),
  [
    body('providerId').isUUID(),
    body('boardingTime').optional().isISO8601(),
    body('notes').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { qrCode } = req.params;
    const { providerId, boardingTime, notes } = req.body;

    // Find booking by QR code
    const booking = await knex('service_bookings')
      .where('qr_code', qrCode)
      .where('service_provider_id', providerId)
      .where('service_provider_type', 'transport_provider')
      .where('status', 'confirmed')
      .first();

    if (!booking) {
      throw new NotFoundError('Invalid QR code or booking not found');
    }

    // Check if QR code is expired
    if (new Date() > new Date(booking.qr_code_expiry)) {
      throw new ValidationError('QR code has expired');
    }

    // Check if already used
    if (booking.qr_code_used) {
      throw new ValidationError('QR code has already been used');
    }

    // Update booking
    await knex('service_bookings')
      .where('id', booking.id)
      .update({
        qr_code_used: true,
        qr_code_used_at: new Date(),
        status: 'in_progress',
        actual_start_time: boardingTime || new Date(),
        status_updates: [
          ...(booking.status_updates || []),
          {
            status: 'boarded',
            timestamp: new Date().toISOString(),
            updatedBy: req.user.id,
            notes
          }
        ]
      });

    // Log boarding
    logger.logAudit('PASSENGER_BOARDED', req.user.id, 'transport', {
      providerId,
      bookingId: booking.booking_id,
      passengerId: booking.passenger_id,
      qrCode,
      boardingTime: boardingTime || new Date(),
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Passenger boarding validated successfully',
      data: {
        bookingId: booking.booking_id,
        serviceReference: booking.service_reference,
        boardingTime: boardingTime || new Date(),
        status: 'boarded'
      }
    });
  })
);

/**
 * @swagger
 * /api/transport/vehicles/occupancy:
 *   get:
 *     summary: Track real-time occupancy of each vehicle
 *     tags: [Transport]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: providerId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: vehicleId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Vehicle occupancy information retrieved successfully
 */
router.get('/vehicles/occupancy',
  requireRole(['transport_staff', 'admin']),
  [
    query('providerId').isUUID(),
    query('vehicleId').optional().isUUID()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { providerId, vehicleId } = req.query;

    // Build query for vehicle occupancy
    let query = knex('vehicles')
      .leftJoin('service_bookings', function() {
        this.on('vehicles.id', '=', 'service_bookings.assigned_resource_id')
          .andOn('service_bookings.assigned_resource_type', '=', knex.raw('?', ['vehicle']))
          .andOn('service_bookings.status', 'in', knex.raw('?', [['confirmed', 'in_progress']]));
      })
      .select([
        'vehicles.*',
        knex.raw('COUNT(service_bookings.id) as current_passengers'),
        knex.raw('SUM(CASE WHEN service_bookings.status = \'in_progress\' THEN 1 ELSE 0 END) as boarded_passengers')
      ])
      .where('vehicles.transport_provider_id', providerId)
      .groupBy('vehicles.id');

    if (vehicleId) {
      query = query.where('vehicles.id', vehicleId);
    }

    const vehicles = await query;

    res.json({
      success: true,
      data: {
        providerId,
        vehicles: vehicles.map(vehicle => ({
          id: vehicle.id,
          vehicleNumber: vehicle.vehicle_number,
          vehicleType: vehicle.vehicle_type,
          vehicleCategory: vehicle.vehicle_category,
          seatingCapacity: vehicle.seating_capacity,
          currentPassengers: parseInt(vehicle.current_passengers) || 0,
          boardedPassengers: parseInt(vehicle.boarded_passengers) || 0,
          availableSeats: vehicle.seating_capacity - (parseInt(vehicle.current_passengers) || 0),
          occupancyRate: vehicle.seating_capacity > 0 ? 
            (((parseInt(vehicle.current_passengers) || 0) / vehicle.seating_capacity) * 100).toFixed(2) : 0,
          status: vehicle.status,
          currentLocation: vehicle.current_location,
          lastLocationUpdate: vehicle.last_location_update
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/transport/vehicles/{vehicleId}/location:
 *   put:
 *     summary: Update vehicle location for real-time tracking
 *     tags: [Transport]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: vehicleId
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
 *               - providerId
 *               - latitude
 *               - longitude
 *             properties:
 *               providerId:
 *                 type: string
 *               latitude:
 *                 type: number
 *               longitude:
 *                 type: number
 *               address:
 *                 type: string
 *               speed:
 *                 type: number
 *               heading:
 *                 type: number
 *     responses:
 *       200:
 *         description: Vehicle location updated successfully
 */
router.put('/vehicles/:vehicleId/location',
  requireRole(['transport_staff', 'admin']),
  [
    body('providerId').isUUID(),
    body('latitude').isFloat({ min: -90, max: 90 }),
    body('longitude').isFloat({ min: -180, max: 180 }),
    body('address').optional().isString(),
    body('speed').optional().isFloat({ min: 0 }),
    body('heading').optional().isFloat({ min: 0, max: 360 })
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { vehicleId } = req.params;
    const { providerId, latitude, longitude, address, speed, heading } = req.body;

    // Verify vehicle exists and belongs to provider
    const vehicle = await knex('vehicles')
      .where('id', vehicleId)
      .where('transport_provider_id', providerId)
      .first();

    if (!vehicle) {
      throw new NotFoundError('Vehicle not found');
    }

    // Update vehicle location
    await knex('vehicles')
      .where('id', vehicleId)
      .update({
        current_latitude: latitude,
        current_longitude: longitude,
        current_location: {
          latitude,
          longitude,
          address,
          speed,
          heading,
          timestamp: new Date().toISOString()
        },
        last_location_update: new Date()
      });

    // Log location update
    logger.logAudit('VEHICLE_LOCATION_UPDATED', req.user.id, 'transport', {
      providerId,
      vehicleId,
      latitude,
      longitude,
      address,
      speed,
      heading,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Vehicle location updated successfully',
      data: {
        vehicleId,
        location: {
          latitude,
          longitude,
          address,
          speed,
          heading,
          timestamp: new Date()
        }
      }
    });
  })
);

/**
 * @swagger
 * /api/transport/reports/trips:
 *   get:
 *     summary: View trip logs and service history
 *     tags: [Transport]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: providerId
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
 *         name: vehicleId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Trip logs retrieved successfully
 */
router.get('/reports/trips',
  requireRole(['transport_staff', 'admin']),
  [
    query('providerId').isUUID(),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
    query('vehicleId').optional().isUUID()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { providerId, startDate, endDate, vehicleId } = req.query;

    // Set date range
    const start = startDate ? new Date(startDate) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = endDate ? new Date(endDate) : new Date();

    // Build query for trip logs
    let query = knex('service_bookings')
      .join('vehicles', 'service_bookings.assigned_resource_id', 'vehicles.id')
      .join('bookings', 'service_bookings.booking_id', 'bookings.id')
      .join('passengers', 'service_bookings.passenger_id', 'passengers.id')
      .select([
        'service_bookings.*',
        'vehicles.vehicle_number',
        'vehicles.vehicle_type',
        'vehicles.vehicle_category',
        'bookings.flight_number',
        'passengers.first_name',
        'passengers.last_name'
      ])
      .where('service_bookings.service_provider_id', providerId)
      .where('service_bookings.service_provider_type', 'transport_provider')
      .where('service_bookings.service_type', 'transport')
      .where('service_bookings.created_at', '>=', start)
      .where('service_bookings.created_at', '<', end);

    if (vehicleId) {
      query = query.where('vehicles.id', vehicleId);
    }

    const trips = await query
      .orderBy('service_bookings.created_at', 'desc');

    // Get summary statistics
    const summary = await knex('service_bookings')
      .join('vehicles', 'service_bookings.assigned_resource_id', 'vehicles.id')
      .select([
        knex.raw('COUNT(*) as total_trips'),
        knex.raw('COUNT(CASE WHEN service_bookings.status = \'completed\' THEN 1 END) as completed_trips'),
        knex.raw('COUNT(CASE WHEN service_bookings.status = \'cancelled\' THEN 1 END) as cancelled_trips'),
        knex.raw('SUM(CASE WHEN service_bookings.status = \'completed\' THEN service_bookings.final_price ELSE 0 END) as total_revenue'),
        knex.raw('AVG(CASE WHEN service_bookings.status = \'completed\' THEN service_bookings.final_price ELSE NULL END) as average_trip_value')
      ])
      .where('service_bookings.service_provider_id', providerId)
      .where('service_bookings.service_provider_type', 'transport_provider')
      .where('service_bookings.service_type', 'transport')
      .where('service_bookings.created_at', '>=', start)
      .where('service_bookings.created_at', '<', end);

    const stats = summary[0];

    res.json({
      success: true,
      data: {
        providerId,
        dateRange: { start, end },
        summary: {
          totalTrips: parseInt(stats.total_trips) || 0,
          completedTrips: parseInt(stats.completed_trips) || 0,
          cancelledTrips: parseInt(stats.cancelled_trips) || 0,
          completionRate: stats.total_trips > 0 ? 
            ((parseInt(stats.completed_trips) / parseInt(stats.total_trips)) * 100).toFixed(2) : 0,
          totalRevenue: parseFloat(stats.total_revenue) || 0,
          averageTripValue: parseFloat(stats.average_trip_value) || 0
        },
        trips: trips.map(trip => ({
          id: trip.id,
          serviceReference: trip.service_reference,
          vehicleNumber: trip.vehicle_number,
          vehicleType: trip.vehicle_type,
          vehicleCategory: trip.vehicle_category,
          flightNumber: trip.flight_number,
          passengerName: `${trip.first_name} ${trip.last_name}`,
          pickupLocation: trip.pickup_location,
          dropoffLocation: trip.dropoff_location,
          requestedStartTime: trip.requested_start_time,
          requestedEndTime: trip.requested_end_time,
          actualStartTime: trip.actual_start_time,
          actualEndTime: trip.actual_end_time,
          status: trip.status,
          quotedPrice: trip.quoted_price,
          finalPrice: trip.final_price,
          createdAt: trip.created_at
        }))
      }
    });
  })
);

module.exports = router;
