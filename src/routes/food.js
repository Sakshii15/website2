const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * @swagger
 * /api/food/orders:
 *   get:
 *     summary: Get assigned meal orders per passenger
 *     tags: [Food]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: vendorId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, confirmed, in_progress, completed, cancelled]
 *       - in: query
 *         name: mealType
 *         schema:
 *           type: string
 *           enum: [breakfast, lunch, dinner, snack]
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           format: date
 *     responses:
 *       200:
 *         description: Meal orders retrieved successfully
 */
router.get('/orders',
  requireRole(['food_vendor', 'admin']),
  [
    query('vendorId').isUUID(),
    query('status').optional().isIn(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled']),
    query('mealType').optional().isIn(['breakfast', 'lunch', 'dinner', 'snack']),
    query('date').optional().isISO8601()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { vendorId, status, mealType, date } = req.query;

    // Build query for meal orders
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
        'passengers.dietary_restrictions',
        'airlines.name as airline_name',
        'airlines.iata_code'
      ])
      .where('service_bookings.service_provider_id', vendorId)
      .where('service_bookings.service_provider_type', 'food_vendor')
      .where('service_bookings.service_type', 'food');

    if (status) {
      query = query.where('service_bookings.status', status);
    }

    if (mealType) {
      query = query.whereRaw("service_bookings.service_details->>'mealType' = ?", [mealType]);
    }

    if (date) {
      const searchDate = new Date(date);
      query = query.where('service_bookings.requested_start_time', '>=', searchDate)
        .where('service_bookings.requested_start_time', '<', new Date(searchDate.getTime() + 24 * 60 * 60 * 1000));
    }

    const orders = await query
      .orderBy('service_bookings.requested_start_time', 'asc');

    res.json({
      success: true,
      data: {
        vendorId,
        orders: orders.map(order => ({
          id: order.id,
          serviceReference: order.service_reference,
          bookingReference: order.booking_reference,
          pnr: order.pnr,
          flightNumber: order.flight_number,
          passengerName: `${order.first_name} ${order.last_name}`,
          passengerEmail: order.email,
          passengerPhone: order.phone,
          dietaryRestrictions: order.dietary_restrictions,
          airlineName: order.airline_name,
          airlineCode: order.iata_code,
          serviceDetails: order.service_details,
          mealType: order.service_details?.mealType,
          mealCount: order.service_details?.mealCount,
          specialDiet: order.service_details?.specialDiet,
          requestedStartTime: order.requested_start_time,
          requestedEndTime: order.requested_end_time,
          status: order.status,
          priority: order.priority,
          quotedPrice: order.quoted_price,
          qrCode: order.qr_code,
          qrCodeExpiry: order.qr_code_expiry,
          createdAt: order.created_at
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/food/orders/{orderId}/update-status:
 *   put:
 *     summary: Update meal order status
 *     tags: [Food]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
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
 *               - vendorId
 *               - status
 *             properties:
 *               vendorId:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [confirmed, in_progress, completed, cancelled]
 *               notes:
 *                 type: string
 *               estimatedCompletionTime:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Order status updated successfully
 */
router.put('/orders/:orderId/update-status',
  requireRole(['food_vendor', 'admin']),
  [
    body('vendorId').isUUID(),
    body('status').isIn(['confirmed', 'in_progress', 'completed', 'cancelled']),
    body('notes').optional().isString(),
    body('estimatedCompletionTime').optional().isISO8601()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { orderId } = req.params;
    const { vendorId, status, notes, estimatedCompletionTime } = req.body;

    // Verify order exists and belongs to vendor
    const order = await knex('service_bookings')
      .where('id', orderId)
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .first();

    if (!order) {
      throw new NotFoundError('Order not found');
    }

    // Update order status
    const updateData = {
      status,
      status_updates: [
        ...(order.status_updates || []),
        {
          status,
          timestamp: new Date().toISOString(),
          updatedBy: req.user.id,
          notes,
          estimatedCompletionTime
        }
      ]
    };

    if (status === 'confirmed') {
      updateData.confirmed_start_time = order.requested_start_time;
      updateData.confirmed_end_time = order.requested_end_time;
    } else if (status === 'completed') {
      updateData.actual_end_time = new Date();
    }

    await knex('service_bookings')
      .where('id', orderId)
      .update(updateData);

    // Log status update
    logger.logAudit('MEAL_ORDER_STATUS_UPDATED', req.user.id, 'food', {
      vendorId,
      orderId,
      previousStatus: order.status,
      newStatus: status,
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Order status updated successfully',
      data: {
        orderId,
        status,
        updatedAt: new Date()
      }
    });
  })
);

/**
 * @swagger
 * /api/food/redemption/{qrCode}:
 *   post:
 *     summary: Redeem meals via QR code scans
 *     tags: [Food]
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
 *               - vendorId
 *             properties:
 *               vendorId:
 *                 type: string
 *               redemptionTime:
 *                 type: string
 *                 format: date-time
 *               notes:
 *                 type: string
 *               mealDetails:
 *                 type: object
 *     responses:
 *       200:
 *         description: Meal redemption successful
 */
router.post('/redemption/:qrCode',
  requireRole(['food_vendor', 'admin']),
  [
    body('vendorId').isUUID(),
    body('redemptionTime').optional().isISO8601(),
    body('notes').optional().isString(),
    body('mealDetails').optional().isObject()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { qrCode } = req.params;
    const { vendorId, redemptionTime, notes, mealDetails } = req.body;

    // Find order by QR code
    const order = await knex('service_bookings')
      .where('qr_code', qrCode)
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('status', 'confirmed')
      .first();

    if (!order) {
      throw new NotFoundError('Invalid QR code or order not found');
    }

    // Check if QR code is expired
    if (new Date() > new Date(order.qr_code_expiry)) {
      throw new ValidationError('QR code has expired');
    }

    // Check if already used
    if (order.qr_code_used) {
      throw new ValidationError('QR code has already been used');
    }

    // Update order
    await knex('service_bookings')
      .where('id', order.id)
      .update({
        qr_code_used: true,
        qr_code_used_at: new Date(),
        status: 'completed',
        actual_end_time: redemptionTime || new Date(),
        final_price: order.quoted_price,
        status_updates: [
          ...(order.status_updates || []),
          {
            status: 'redeemed',
            timestamp: new Date().toISOString(),
            updatedBy: req.user.id,
            notes,
            mealDetails
          }
        ]
      });

    // Log redemption
    logger.logAudit('MEAL_REDEEMED', req.user.id, 'food', {
      vendorId,
      orderId: order.id,
      qrCode,
      redemptionTime: redemptionTime || new Date(),
      notes,
      mealDetails,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Meal redemption successful',
      data: {
        orderId: order.id,
        serviceReference: order.service_reference,
        redemptionTime: redemptionTime || new Date(),
        status: 'redeemed'
      }
    });
  })
);

/**
 * @swagger
 * /api/food/capacity:
 *   get:
 *     summary: Track total meals served vs. pending
 *     tags: [Food]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: vendorId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           format: date
 *     responses:
 *       200:
 *         description: Capacity information retrieved successfully
 */
router.get('/capacity',
  requireRole(['food_vendor', 'admin']),
  [
    query('vendorId').isUUID(),
    query('date').optional().isISO8601()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { vendorId, date } = req.query;
    const searchDate = date ? new Date(date) : new Date();

    // Get vendor capacity
    const vendor = await knex('food_vendors')
      .select(['daily_capacity', 'current_capacity'])
      .where('id', vendorId)
      .first();

    if (!vendor) {
      throw new NotFoundError('Vendor not found');
    }

    // Get meal statistics for the date
    const mealStats = await knex('service_bookings')
      .select([
        knex.raw('COUNT(*) as total_orders'),
        knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as served_meals'),
        knex.raw('COUNT(CASE WHEN status = \'pending\' THEN 1 END) as pending_meals'),
        knex.raw('COUNT(CASE WHEN status = \'confirmed\' THEN 1 END) as confirmed_meals'),
        knex.raw('COUNT(CASE WHEN status = \'cancelled\' THEN 1 END) as cancelled_meals')
      ])
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('service_type', 'food')
      .where('created_at', '>=', new Date(searchDate.getFullYear(), searchDate.getMonth(), searchDate.getDate()))
      .where('created_at', '<', new Date(searchDate.getFullYear(), searchDate.getMonth(), searchDate.getDate() + 1));

    // Get meal type breakdown
    const mealTypeBreakdown = await knex('service_bookings')
      .select([
        knex.raw("service_details->>'mealType' as meal_type"),
        knex.raw('COUNT(*) as count'),
        knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as served')
      ])
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('service_type', 'food')
      .where('created_at', '>=', new Date(searchDate.getFullYear(), searchDate.getMonth(), searchDate.getDate()))
      .where('created_at', '<', new Date(searchDate.getFullYear(), searchDate.getMonth(), searchDate.getDate() + 1))
      .groupBy(knex.raw("service_details->>'mealType'"));

    const stats = mealStats[0];

    res.json({
      success: true,
      data: {
        vendorId,
        date: searchDate,
        capacity: {
          dailyCapacity: vendor.daily_capacity,
          currentCapacity: vendor.current_capacity,
          remainingCapacity: vendor.current_capacity,
          utilizationRate: vendor.daily_capacity > 0 ? 
            ((vendor.daily_capacity - vendor.current_capacity) / vendor.daily_capacity * 100).toFixed(2) : 0
        },
        orders: {
          total: parseInt(stats.total_orders) || 0,
          served: parseInt(stats.served_meals) || 0,
          pending: parseInt(stats.pending_meals) || 0,
          confirmed: parseInt(stats.confirmed_meals) || 0,
          cancelled: parseInt(stats.cancelled_meals) || 0
        },
        mealTypeBreakdown: mealTypeBreakdown.map(meal => ({
          mealType: meal.meal_type || 'unknown',
          total: parseInt(meal.count) || 0,
          served: parseInt(meal.served) || 0,
          pending: parseInt(meal.count) - parseInt(meal.served)
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/food/capacity/update:
 *   put:
 *     summary: Update meal availability in real time
 *     tags: [Food]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - vendorId
 *               - action
 *               - quantity
 *             properties:
 *               vendorId:
 *                 type: string
 *               action:
 *                 type: string
 *                 enum: [increase, decrease, set]
 *               quantity:
 *                 type: integer
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Capacity updated successfully
 */
router.put('/capacity/update',
  requireRole(['food_vendor', 'admin']),
  [
    body('vendorId').isUUID(),
    body('action').isIn(['increase', 'decrease', 'set']),
    body('quantity').isInt({ min: 1 }),
    body('reason').optional().isString()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { vendorId, action, quantity, reason } = req.body;

    // Get current vendor capacity
    const vendor = await knex('food_vendors')
      .where('id', vendorId)
      .first();

    if (!vendor) {
      throw new NotFoundError('Vendor not found');
    }

    let newCapacity = vendor.current_capacity;

    switch (action) {
      case 'increase':
        newCapacity = vendor.current_capacity + quantity;
        break;
      case 'decrease':
        newCapacity = Math.max(0, vendor.current_capacity - quantity);
        break;
      case 'set':
        newCapacity = quantity;
        break;
    }

    // Update vendor capacity
    await knex('food_vendors')
      .where('id', vendorId)
      .update({
        current_capacity: newCapacity
      });

    // Log capacity update
    logger.logAudit('VENDOR_CAPACITY_UPDATED', req.user.id, 'food', {
      vendorId,
      action,
      quantity,
      previousCapacity: vendor.current_capacity,
      newCapacity,
      reason,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Capacity updated successfully',
      data: {
        vendorId,
        action,
        quantity,
        previousCapacity: vendor.current_capacity,
        newCapacity,
        dailyCapacity: vendor.daily_capacity
      }
    });
  })
);

/**
 * @swagger
 * /api/food/reports/summary:
 *   get:
 *     summary: Get meal service summary and analytics
 *     tags: [Food]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: vendorId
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
 *     responses:
 *       200:
 *         description: Summary report generated successfully
 */
router.get('/reports/summary',
  requireRole(['food_vendor', 'admin']),
  [
    query('vendorId').isUUID(),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { vendorId, startDate, endDate } = req.query;

    // Set date range
    const start = startDate ? new Date(startDate) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = endDate ? new Date(endDate) : new Date();

    // Get order statistics
    const orderStats = await knex('service_bookings')
      .select([
        knex.raw('COUNT(*) as total_orders'),
        knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as completed_orders'),
        knex.raw('COUNT(CASE WHEN status = \'cancelled\' THEN 1 END) as cancelled_orders'),
        knex.raw('SUM(CASE WHEN status = \'completed\' THEN final_price ELSE 0 END) as total_revenue'),
        knex.raw('AVG(CASE WHEN status = \'completed\' THEN final_price ELSE NULL END) as average_order_value')
      ])
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('service_type', 'food')
      .where('created_at', '>=', start)
      .where('created_at', '<', end);

    // Get daily order trends
    const dailyTrends = await knex('service_bookings')
      .select([
        knex.raw('DATE(created_at) as date'),
        knex.raw('COUNT(*) as daily_orders'),
        knex.raw('SUM(CASE WHEN status = \'completed\' THEN final_price ELSE 0 END) as daily_revenue')
      ])
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('service_type', 'food')
      .where('created_at', '>=', start)
      .where('created_at', '<', end)
      .groupBy(knex.raw('DATE(created_at)'))
      .orderBy('date');

    // Get meal type preferences
    const mealTypePreferences = await knex('service_bookings')
      .select([
        knex.raw("service_details->>'mealType' as meal_type"),
        knex.raw('COUNT(*) as count'),
        knex.raw('AVG(final_price) as average_price')
      ])
      .where('service_provider_id', vendorId)
      .where('service_provider_type', 'food_vendor')
      .where('service_type', 'food')
      .where('status', 'completed')
      .where('created_at', '>=', start)
      .where('created_at', '<', end)
      .groupBy(knex.raw("service_details->>'mealType'"));

    const stats = orderStats[0];

    res.json({
      success: true,
      data: {
        vendorId,
        dateRange: { start, end },
        summary: {
          totalOrders: parseInt(stats.total_orders) || 0,
          completedOrders: parseInt(stats.completed_orders) || 0,
          cancelledOrders: parseInt(stats.cancelled_orders) || 0,
          completionRate: stats.total_orders > 0 ? 
            ((parseInt(stats.completed_orders) / parseInt(stats.total_orders)) * 100).toFixed(2) : 0,
          totalRevenue: parseFloat(stats.total_revenue) || 0,
          averageOrderValue: parseFloat(stats.average_order_value) || 0
        },
        dailyTrends: dailyTrends.map(trend => ({
          date: trend.date,
          dailyOrders: parseInt(trend.daily_orders),
          dailyRevenue: parseFloat(trend.daily_revenue) || 0
        })),
        mealTypePreferences: mealTypePreferences.map(pref => ({
          mealType: pref.meal_type || 'unknown',
          count: parseInt(pref.count),
          averagePrice: parseFloat(pref.average_price) || 0
        }))
      }
    });
  })
);

module.exports = router;
