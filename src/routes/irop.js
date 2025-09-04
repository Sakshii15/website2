const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { requireRole } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * @swagger
 * /api/irop/cases:
 *   get:
 *     summary: Get IROP cases and their status
 *     tags: [IROP]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: airlineId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [open, in_progress, resolved, closed]
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [low, normal, high, urgent, critical]
 *     responses:
 *       200:
 *         description: IROP cases retrieved successfully
 */
router.get('/cases',
  requireRole(['airline_staff', 'admin']),
  [
    query('airlineId').optional().isUUID(),
    query('status').optional().isIn(['open', 'in_progress', 'resolved', 'closed']),
    query('priority').optional().isIn(['low', 'normal', 'high', 'urgent', 'critical'])
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { airlineId, status, priority } = req.query;

    // Build query for IROP cases
    let query = knex('bookings')
      .join('airlines', 'bookings.airline_id', 'airlines.id')
      .join('passengers', 'bookings.passenger_id', 'passengers.id')
      .select([
        'bookings.*',
        'airlines.name as airline_name',
        'airlines.iata_code',
        'passengers.first_name',
        'passengers.last_name',
        'passengers.email',
        'passengers.phone'
      ])
      .where('bookings.disruption_type', '!=', 'normal');

    if (airlineId) {
      query = query.where('bookings.airline_id', airlineId);
    }

    if (status) {
      query = query.where('bookings.status', status);
    }

    if (priority) {
      query = query.where('bookings.priority', priority);
    }

    const cases = await query
      .orderBy('bookings.created_at', 'desc');

    res.json({
      success: true,
      data: {
        cases: cases.map(caseItem => ({
          id: caseItem.id,
          bookingReference: caseItem.booking_reference,
          pnr: caseItem.pnr,
          airlineName: caseItem.airline_name,
          airlineCode: caseItem.iata_code,
          flightNumber: caseItem.flight_number,
          passengerName: `${caseItem.first_name} ${caseItem.last_name}`,
          passengerEmail: caseItem.email,
          passengerPhone: caseItem.phone,
          disruptionType: caseItem.disruption_type,
          disruptionReason: caseItem.disruption_reason,
          status: caseItem.status,
          priority: caseItem.priority,
          totalCost: caseItem.total_cost,
          createdAt: caseItem.created_at,
          disruptionTime: caseItem.disruption_time
        }))
      }
    });
  })
);

/**
 * @swagger
 * /api/irop/cases/{caseId}/update:
 *   put:
 *     summary: Update IROP case status and details
 *     tags: [IROP]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: caseId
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
 *               status:
 *                 type: string
 *                 enum: [open, in_progress, resolved, closed]
 *               priority:
 *                 type: string
 *                 enum: [low, normal, high, urgent, critical]
 *               notes:
 *                 type: string
 *               resolutionDetails:
 *                 type: object
 *     responses:
 *       200:
 *         description: IROP case updated successfully
 */
router.put('/cases/:caseId/update',
  requireRole(['airline_staff', 'admin']),
  [
    body('status').optional().isIn(['open', 'in_progress', 'resolved', 'closed']),
    body('priority').optional().isIn(['low', 'normal', 'high', 'urgent', 'critical']),
    body('notes').optional().isString(),
    body('resolutionDetails').optional().isObject()
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      throw new ValidationError('Validation failed', errors.array());
    }

    const { caseId } = req.params;
    const { status, priority, notes, resolutionDetails } = req.body;

    // Verify case exists
    const caseItem = await knex('bookings')
      .where('id', caseId)
      .first();

    if (!caseItem) {
      throw new NotFoundError('IROP case not found');
    }

    // Update case
    const updateData = {};
    if (status) updateData.status = status;
    if (priority) updateData.priority = priority;
    if (notes) updateData.notes = { ...caseItem.notes, [new Date().toISOString()]: notes };
    if (resolutionDetails) updateData.resolution_details = resolutionDetails;

    await knex('bookings')
      .where('id', caseId)
      .update(updateData);

    // Log case update
    logger.logAudit('IROP_CASE_UPDATED', req.user.id, 'irop', {
      caseId,
      previousStatus: caseItem.status,
      newStatus: status,
      priority,
      notes,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'IROP case updated successfully',
      data: {
        caseId,
        status: status || caseItem.status,
        priority: priority || caseItem.priority,
        updatedAt: new Date()
      }
    });
  })
);

module.exports = router;
