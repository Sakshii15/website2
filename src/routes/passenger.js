const express = require('express');
const { query } = require('express-validator');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * @swagger
 * /api/passenger/services:
 *   get:
 *     summary: Get passenger services and QR codes
 *     tags: [Passenger]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: pnr
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Passenger services retrieved successfully
 */
router.get('/services',
  requireRole(['passenger', 'admin']),
  [
    query('pnr').notEmpty()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { pnr } = req.query;

    // Get passenger and their services
    const passenger = await knex('passengers')
      .where('pnr', pnr)
      .first();

    if (!passenger) {
      throw new ValidationError('Passenger not found');
    }

    // Get all service bookings for the passenger
    const services = await knex('service_bookings')
      .join('bookings', 'service_bookings.booking_id', 'bookings.id')
      .where('service_bookings.passenger_id', passenger.id)
      .orderBy('service_bookings.created_at', 'desc');

    res.json({
      success: true,
      data: {
        passenger: {
          id: passenger.id,
          pnr: passenger.pnr,
          firstName: passenger.first_name,
          lastName: passenger.last_name,
          email: passenger.email,
          phone: passenger.phone
        },
        services: services.map(service => ({
          id: service.id,
          serviceType: service.service_type,
          serviceReference: service.service_reference,
          status: service.status,
          qrCode: service.qr_code,
          qrCodeExpiry: service.qr_code_expiry,
          qrCodeUsed: service.qr_code_used,
          requestedStartTime: service.requested_start_time,
          requestedEndTime: service.requested_end_time,
          confirmedStartTime: service.confirmed_start_time,
          confirmedEndTime: service.confirmed_end_time,
          actualStartTime: service.actual_start_time,
          actualEndTime: service.actual_end_time,
          quotedPrice: service.quoted_price,
          finalPrice: service.final_price,
          createdAt: service.created_at
        }))
      }
    });
  })
);

module.exports = router;
