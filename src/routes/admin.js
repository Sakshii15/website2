const express = require('express');
const { query } = require('express-validator');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * @swagger
 * /api/admin/dashboard:
 *   get:
 *     summary: Get centralized dashboard of all airlines, hotels, transport, and passengers
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard data retrieved successfully
 */
router.get('/dashboard',
  requireRole(['admin']),
  asyncHandler(async (req, res) => {
    // Get system overview statistics
    const [
      totalAirlines,
      totalHotels,
      totalTransportProviders,
      totalFoodVendors,
      totalPassengers,
      totalBookings,
      activeBookings
    ] = await Promise.all([
      knex('airlines').count('* as count').first(),
      knex('hotels').count('* as count').first(),
      knex('transport_providers').count('* as count').first(),
      knex('food_vendors').count('* as count').first(),
      knex('passengers').count('* as count').first(),
      knex('bookings').count('* as count').first(),
      knex('bookings').where('status', 'in', ['pending', 'confirmed', 'in_progress']).count('* as count').first()
    ]);

    // Get recent activity
    const recentBookings = await knex('bookings')
      .join('airlines', 'bookings.airline_id', 'airlines.id')
      .join('passengers', 'bookings.passenger_id', 'passengers.id')
      .select([
        'bookings.*',
        'airlines.name as airline_name',
        'passengers.first_name',
        'passengers.last_name'
      ])
      .orderBy('bookings.created_at', 'desc')
      .limit(10);

    // Get service utilization
    const serviceUtilization = await knex('service_bookings')
      .select([
        'service_type',
        knex.raw('COUNT(*) as total'),
        knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as completed'),
        knex.raw('COUNT(CASE WHEN status = \'pending\' THEN 1 END) as pending')
      ])
      .groupBy('service_type');

    res.json({
      success: true,
      data: {
        overview: {
          airlines: parseInt(totalAirlines.count),
          hotels: parseInt(totalHotels.count),
          transportProviders: parseInt(totalTransportProviders.count),
          foodVendors: parseInt(totalFoodVendors.count),
          passengers: parseInt(totalPassengers.count),
          totalBookings: parseInt(totalBookings.count),
          activeBookings: parseInt(activeBookings.count)
        },
        recentBookings: recentBookings.map(booking => ({
          id: booking.id,
          bookingReference: booking.booking_reference,
          pnr: booking.pnr,
          airlineName: booking.airline_name,
          passengerName: `${booking.first_name} ${booking.last_name}`,
          status: booking.status,
          disruptionType: booking.disruption_type,
          createdAt: booking.created_at
        })),
        serviceUtilization: serviceUtilization.map(service => ({
          serviceType: service.service_type,
          total: parseInt(service.total),
          completed: parseInt(service.completed),
          pending: parseInt(service.pending),
          completionRate: service.total > 0 ? 
            ((parseInt(service.completed) / parseInt(service.total)) * 100).toFixed(2) : 0
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/admin/reports/usage:
 *   get:
 *     summary: Generate usage and cost reports by airline, vendor, and passenger
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *         name: groupBy
 *         schema:
 *           type: string
 *           enum: [airline, vendor, passenger, service_type]
 *     responses:
 *       200:
 *         description: Usage report generated successfully
 */
router.get('/reports/usage',
  requireRole(['admin']),
  [
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
    query('groupBy').optional().isIn(['airline', 'vendor', 'passenger', 'service_type'])
  ],
  asyncHandler(async (req, res) => {
    const { startDate, endDate, groupBy = 'airline' } = req.query;

    // Set date range
    const start = startDate ? new Date(startDate) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = endDate ? new Date(endDate) : new Date();

    let reportData;

    switch (groupBy) {
      case 'airline':
        reportData = await knex('service_bookings')
          .join('bookings', 'service_bookings.booking_id', 'bookings.id')
          .join('airlines', 'bookings.airline_id', 'airlines.id')
          .select([
            'airlines.id',
            'airlines.name as airline_name',
            'airlines.iata_code',
            knex.raw('COUNT(*) as total_services'),
            knex.raw('COUNT(CASE WHEN service_bookings.status = \'completed\' THEN 1 END) as completed_services'),
            knex.raw('SUM(CASE WHEN service_bookings.status = \'completed\' THEN service_bookings.final_price ELSE 0 END) as total_cost'),
            knex.raw('AVG(CASE WHEN service_bookings.status = \'completed\' THEN service_bookings.final_price ELSE NULL END) as average_cost')
          ])
          .where('service_bookings.created_at', '>=', start)
          .where('service_bookings.created_at', '<', end)
          .groupBy(['airlines.id', 'airlines.name', 'airlines.iata_code'])
          .orderBy('total_cost', 'desc');
        break;

      case 'vendor':
        reportData = await knex('service_bookings')
          .select([
            'service_provider_id',
            'service_provider_type',
            knex.raw('COUNT(*) as total_services'),
            knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as completed_services'),
            knex.raw('SUM(CASE WHEN status = \'completed\' THEN final_price ELSE 0 END) as total_revenue'),
            knex.raw('AVG(CASE WHEN status = \'completed\' THEN final_price ELSE NULL END) as average_revenue')
          ])
          .where('created_at', '>=', start)
          .where('created_at', '<', end)
          .groupBy(['service_provider_id', 'service_provider_type'])
          .orderBy('total_revenue', 'desc');
        break;

      case 'service_type':
        reportData = await knex('service_bookings')
          .select([
            'service_type',
            knex.raw('COUNT(*) as total_services'),
            knex.raw('COUNT(CASE WHEN status = \'completed\' THEN 1 END) as completed_services'),
            knex.raw('SUM(CASE WHEN status = \'completed\' THEN final_price ELSE 0 END) as total_revenue'),
            knex.raw('AVG(CASE WHEN status = \'completed\' THEN final_price ELSE NULL END) as average_revenue')
          ])
          .where('created_at', '>=', start)
          .where('created_at', '<', end)
          .groupBy('service_type')
          .orderBy('total_revenue', 'desc');
        break;

      default:
        throw new ValidationError('Invalid groupBy parameter');
    }

    res.json({
      success: true,
      data: {
        groupBy,
        dateRange: { start, end },
        report: reportData.map(item => ({
          ...item,
          totalServices: parseInt(item.total_services) || 0,
          completedServices: parseInt(item.completed_services) || 0,
          totalCost: parseFloat(item.total_cost || item.total_revenue) || 0,
          averageCost: parseFloat(item.average_cost || item.average_revenue) || 0,
          completionRate: item.total_services > 0 ? 
            ((parseInt(item.completed_services) / parseInt(item.total_services)) * 100).toFixed(2) : 0
        }))
      }
    });
  })
);

module.exports = router;
