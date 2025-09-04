const express = require('express');
const passport = require('passport');
const { body, validationResult } = require('express-validator');
const { asyncHandler, ValidationError, AuthenticationError } = require('../middleware/errorHandler');
const { generateToken, generateRefreshToken, verifyRefreshToken, hashPassword, comparePassword } = require('../middleware/auth');
const { knex } = require('../database');
const logger = require('../utils/logger');
const QRCode = require('qrcode');

const router = express.Router();

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - firstName
 *               - lastName
 *               - role
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 8
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               phone:
 *                 type: string
 *               role:
 *                 type: string
 *                 enum: [admin, airline_staff, hotel_staff, transport_staff, food_vendor, passenger]
 *     responses:
 *       201:
 *         description: User registered successfully
 *       400:
 *         description: Validation error
 *       409:
 *         description: User already exists
 */
router.post('/register', [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }),
  body('firstName').trim().isLength({ min: 2 }),
  body('lastName').trim().isLength({ min: 2 }),
  body('role').isIn(['admin', 'airline_staff', 'hotel_staff', 'transport_staff', 'food_vendor', 'passenger']),
  body('phone').optional().isMobilePhone()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, password, firstName, lastName, phone, role } = req.body;

  // Check if user already exists
  const existingUser = await knex('users')
    .where('email', email.toLowerCase())
    .first();

  if (existingUser) {
    throw new ValidationError('User with this email already exists');
  }

  // Hash password
  const passwordHash = await hashPassword(password);

  // Create user
  const [user] = await knex('users')
    .insert({
      email: email.toLowerCase(),
      password_hash: passwordHash,
      first_name: firstName,
      last_name: lastName,
      phone,
      role,
      email_verification_token: require('crypto').randomBytes(32).toString('hex')
    })
    .returning(['id', 'email', 'first_name', 'last_name', 'role', 'is_active']);

  // Generate tokens
  const accessToken = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  // Update user with refresh token
  await knex('users')
    .where('id', user.id)
    .update({
      refresh_token: refreshToken,
      refresh_token_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
    });

  // Log registration
  logger.logAudit('USER_REGISTRATION', user.id, 'auth', {
    email: user.email,
    role: user.role,
    ip: req.ip
  });

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    data: {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role
      },
      accessToken,
      refreshToken
    }
  });
}));

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Login successful
 *       401:
 *         description: Invalid credentials
 */
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, password } = req.body;

  // Find user
  const user = await knex('users')
    .where('email', email.toLowerCase())
    .where('is_active', true)
    .first();

  if (!user) {
    throw new AuthenticationError('Invalid credentials');
  }

  // Check if user is blocked
  if (user.is_blocked) {
    throw new AuthenticationError('Account is blocked. Please contact support.');
  }

  // Verify password
  const isPasswordValid = await comparePassword(password, user.password_hash);
  if (!isPasswordValid) {
    throw new AuthenticationError('Invalid credentials');
  }

  // Generate tokens
  const accessToken = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  // Update user
  await knex('users')
    .where('id', user.id)
    .update({
      last_login_at: new Date(),
      refresh_token: refreshToken,
      refresh_token_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });

  // Log successful login
  logger.logAudit('USER_LOGIN', user.id, 'auth', {
    email: user.email,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  res.json({
    success: true,
    message: 'Login successful',
    data: {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        isActive: user.is_active
      },
      accessToken,
      refreshToken
    }
  });
}));

/**
 * @swagger
 * /api/auth/refresh:
 *   post:
 *     summary: Refresh access token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - refreshToken
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *       401:
 *         description: Invalid refresh token
 */
router.post('/refresh', [
  body('refreshToken').notEmpty()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { refreshToken } = req.body;

  try {
    // Verify refresh token
    const payload = verifyRefreshToken(refreshToken);

    // Find user
    const user = await knex('users')
      .where('id', payload.id)
      .where('is_active', true)
      .where('refresh_token', refreshToken)
      .where('refresh_token_expires_at', '>', new Date())
      .first();

    if (!user) {
      throw new AuthenticationError('Invalid refresh token');
    }

    // Generate new tokens
    const newAccessToken = generateToken(user);
    const newRefreshToken = generateRefreshToken(user);

    // Update user with new refresh token
    await knex('users')
      .where('id', user.id)
      .update({
        refresh_token: newRefreshToken,
        refresh_token_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      });

    res.json({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken
      }
    });
  } catch (error) {
    throw new AuthenticationError('Invalid refresh token');
  }
}));

/**
 * @swagger
 * /api/auth/logout:
 *   post:
 *     summary: Logout user
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logout successful
 */
router.post('/logout', asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  if (refreshToken) {
    // Invalidate refresh token
    await knex('users')
      .where('refresh_token', refreshToken)
      .update({
        refresh_token: null,
        refresh_token_expires_at: null
      });
  }

  res.json({
    success: true,
    message: 'Logout successful'
  });
}));

/**
 * @swagger
 * /api/auth/forgot-password:
 *   post:
 *     summary: Request password reset
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Password reset email sent
 */
router.post('/forgot-password', [
  body('email').isEmail().normalizeEmail()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email } = req.body;

  // Find user
  const user = await knex('users')
    .where('email', email.toLowerCase())
    .where('is_active', true)
    .first();

  if (user) {
    // Generate reset token
    const resetToken = require('crypto').randomBytes(32).toString('hex');
    const resetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await knex('users')
      .where('id', user.id)
      .update({
        password_reset_token: resetToken,
        password_reset_expires_at: resetExpiry
      });

    // TODO: Send password reset email
    logger.logAudit('PASSWORD_RESET_REQUESTED', user.id, 'auth', {
      email: user.email,
      ip: req.ip
    });
  }

  // Always return success to prevent email enumeration
  res.json({
    success: true,
    message: 'If an account with that email exists, a password reset link has been sent'
  });
}));

/**
 * @swagger
 * /api/auth/reset-password:
 *   post:
 *     summary: Reset password using token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *               - password
 *             properties:
 *               token:
 *                 type: string
 *               password:
 *                 type: string
 *                 minLength: 8
 *     responses:
 *       200:
 *         description: Password reset successful
 */
router.post('/reset-password', [
  body('token').notEmpty(),
  body('password').isLength({ min: 8 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { token, password } = req.body;

  // Find user with valid reset token
  const user = await knex('users')
    .where('password_reset_token', token)
    .where('password_reset_expires_at', '>', new Date())
    .where('is_active', true)
    .first();

  if (!user) {
    throw new ValidationError('Invalid or expired reset token');
  }

  // Hash new password
  const passwordHash = await hashPassword(password);

  // Update user
  await knex('users')
    .where('id', user.id)
    .update({
      password_hash: passwordHash,
      password_changed_at: new Date(),
      password_reset_token: null,
      password_reset_expires_at: null
    });

  // Log password reset
  logger.logAudit('PASSWORD_RESET_COMPLETED', user.id, 'auth', {
    email: user.email,
    ip: req.ip
  });

  res.json({
    success: true,
    message: 'Password reset successful'
  });
}));

/**
 * @swagger
 * /api/auth/profile:
 *   get:
 *     summary: Get user profile
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile retrieved successfully
 */
router.get('/profile', asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const user = await knex('users')
    .select([
      'id', 'email', 'first_name', 'last_name', 'phone', 'role',
      'is_active', 'email_verified', 'phone_verified', 'profile_picture',
      'preferences', 'timezone', 'language', 'last_login_at', 'created_at'
    ])
    .where('id', userId)
    .first();

  if (!user) {
    throw new ValidationError('User not found');
  }

  res.json({
    success: true,
    data: {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        role: user.role,
        isActive: user.is_active,
        emailVerified: user.email_verified,
        phoneVerified: user.phone_verified,
        profilePicture: user.profile_picture,
        preferences: user.preferences,
        timezone: user.timezone,
        language: user.language,
        lastLoginAt: user.last_login_at,
        createdAt: user.created_at
      }
    }
  });
}));

/**
 * @swagger
 * /api/auth/update-profile:
 *   put:
 *     summary: Update user profile
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               phone:
 *                 type: string
 *               preferences:
 *                 type: object
 *               timezone:
 *                 type: string
 *               language:
 *                 type: string
 *     responses:
 *       200:
 *         description: Profile updated successfully
 */
router.put('/update-profile', [
  body('firstName').optional().trim().isLength({ min: 2 }),
  body('lastName').optional().trim().isLength({ min: 2 }),
  body('phone').optional().isMobilePhone(),
  body('timezone').optional().isString(),
  body('language').optional().isString()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const userId = req.user.id;
  const { firstName, lastName, phone, preferences, timezone, language } = req.body;

  const updateData = {};
  if (firstName) updateData.first_name = firstName;
  if (lastName) updateData.last_name = lastName;
  if (phone) updateData.phone = phone;
  if (preferences) updateData.preferences = preferences;
  if (timezone) updateData.timezone = timezone;
  if (language) updateData.language = language;

  await knex('users')
    .where('id', userId)
    .update(updateData);

  // Log profile update
  logger.logAudit('PROFILE_UPDATED', userId, 'auth', {
    updatedFields: Object.keys(updateData),
    ip: req.ip
  });

  res.json({
    success: true,
    message: 'Profile updated successfully'
  });
}));

/**
 * @swagger
 * /api/auth/change-password:
 *   post:
 *     summary: Change password
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - currentPassword
 *               - newPassword
 *             properties:
 *               currentPassword:
 *                 type: string
 *               newPassword:
 *                 type: string
 *                 minLength: 8
 *     responses:
 *       200:
 *         description: Password changed successfully
 */
router.post('/change-password', [
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 8 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const userId = req.user.id;
  const { currentPassword, newPassword } = req.body;

  // Get current user
  const user = await knex('users')
    .where('id', userId)
    .first();

  // Verify current password
  const isCurrentPasswordValid = await comparePassword(currentPassword, user.password_hash);
  if (!isCurrentPasswordValid) {
    throw new ValidationError('Current password is incorrect');
  }

  // Hash new password
  const newPasswordHash = await hashPassword(newPassword);

  // Update password
  await knex('users')
    .where('id', userId)
    .update({
      password_hash: newPasswordHash,
      password_changed_at: new Date()
    });

  // Log password change
  logger.logAudit('PASSWORD_CHANGED', userId, 'auth', {
    ip: req.ip
  });

  res.json({
    success: true,
    message: 'Password changed successfully'
  });
}));

module.exports = router;
