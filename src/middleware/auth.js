const jwt = require('jsonwebtoken');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const { Strategy: LocalStrategy } = require('passport-local');
const bcrypt = require('bcryptjs');
const config = require('../config');
const logger = require('../utils/logger');
const { AuthenticationError, AuthorizationError } = require('./errorHandler');
const { knex } = require('../database');

// JWT Strategy configuration
passport.use(new JwtStrategy({
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: config.jwt.secret,
  passReqToCallback: true
}, async (req, payload, done) => {
  try {
    // Check if token is expired
    if (payload.exp < Date.now() / 1000) {
      return done(new AuthenticationError('Token expired'), false);
    }

    // Get user from database
    const user = await knex('users')
      .where('id', payload.id)
      .where('is_active', true)
      .first();

    if (!user) {
      return done(new AuthenticationError('User not found'), false);
    }

    // Check if user is blocked
    if (user.is_blocked) {
      return done(new AuthenticationError('User account is blocked'), false);
    }

    // Add user to request
    req.user = user;
    
    // Log successful authentication
    logger.logAudit('JWT_AUTH_SUCCESS', user.id, 'auth', {
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });

    return done(null, user);
  } catch (error) {
    logger.logError(error, req);
    return done(error, false);
  }
}));

// Local Strategy for username/password authentication
passport.use(new LocalStrategy({
  usernameField: 'email',
  passwordField: 'password'
}, async (email, password, done) => {
  try {
    // Find user by email
    const user = await knex('users')
      .where('email', email.toLowerCase())
      .where('is_active', true)
      .first();

    if (!user) {
      return done(new AuthenticationError('Invalid credentials'), false);
    }

    // Check if user is blocked
    if (user.is_blocked) {
      return done(new AuthenticationError('User account is blocked'), false);
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return done(new AuthenticationError('Invalid credentials'), false);
    }

    // Log successful authentication
    logger.logAudit('LOCAL_AUTH_SUCCESS', user.id, 'auth', {
      email: user.email,
      ip: req?.ip
    });

    return done(null, user);
  } catch (error) {
    logger.logError(error);
    return done(error, false);
  }
}));

// Serialize user for session
passport.serializeUser((user, done) => {
  done(null, user.id);
});

// Deserialize user from session
passport.deserializeUser(async (id, done) => {
  try {
    const user = await knex('users')
      .where('id', id)
      .where('is_active', true)
      .first();
    
    done(null, user);
  } catch (error) {
    done(error, null);
  }
});

// Middleware to require authentication
const requireAuth = (req, res, next) => {
  passport.authenticate('jwt', { session: false }, (err, user, info) => {
    if (err) {
      logger.logError(err, req);
      return next(err);
    }

    if (!user) {
      return next(new AuthenticationError('Authentication required'));
    }

    req.user = user;
    next();
  })(req, res, next);
};

// Middleware to require specific roles
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AuthenticationError('Authentication required'));
    }

    if (!roles.includes(req.user.role)) {
      logger.logSecurity('UNAUTHORIZED_ACCESS', {
        userId: req.user.id,
        userRole: req.user.role,
        requiredRoles: roles,
        path: req.path,
        method: req.method
      });
      
      return next(new AuthorizationError('Insufficient permissions'));
    }

    next();
  };
};

// Middleware to require specific permissions
const requirePermission = (permissions) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return next(new AuthenticationError('Authentication required'));
      }

      // Get user permissions from database
      const userPermissions = await knex('user_permissions')
        .join('permissions', 'user_permissions.permission_id', 'permissions.id')
        .where('user_permissions.user_id', req.user.id)
        .pluck('permissions.name');

      const hasPermission = permissions.some(permission => 
        userPermissions.includes(permission)
      );

      if (!hasPermission) {
        logger.logSecurity('INSUFFICIENT_PERMISSIONS', {
          userId: req.user.id,
          userRole: req.user.role,
          requiredPermissions: permissions,
          userPermissions,
          path: req.path,
          method: req.method
        });
        
        return next(new AuthorizationError('Insufficient permissions'));
      }

      next();
    } catch (error) {
      logger.logError(error, req);
      next(error);
    }
  };
};

// Middleware to check if user owns the resource
const requireOwnership = (resourceTable, resourceIdField = 'id') => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return next(new AuthenticationError('Authentication required'));
      }

      const resourceId = req.params[resourceIdField] || req.body[resourceIdField];
      
      if (!resourceId) {
        return next(new Error('Resource ID not found'));
      }

      // Check if user owns the resource
      const resource = await knex(resourceTable)
        .where(resourceIdField, resourceId)
        .where('user_id', req.user.id)
        .first();

      if (!resource) {
        logger.logSecurity('RESOURCE_ACCESS_DENIED', {
          userId: req.user.id,
          resourceTable,
          resourceId,
          path: req.path,
          method: req.method
        });
        
        return next(new AuthorizationError('Access denied to this resource'));
      }

      req.resource = resource;
      next();
    } catch (error) {
      logger.logError(error, req);
      next(error);
    }
  };
};

// Middleware to check if user can access airline data
const requireAirlineAccess = () => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return next(new AuthenticationError('Authentication required'));
      }

      const airlineId = req.params.airlineId || req.body.airlineId || req.query.airlineId;
      
      if (!airlineId) {
        return next(new Error('Airline ID not found'));
      }

      // Check if user has access to this airline
      const hasAccess = await knex('user_airlines')
        .where('user_id', req.user.id)
        .where('airline_id', airlineId)
        .first();

      if (!hasAccess && req.user.role !== 'admin') {
        logger.logSecurity('AIRLINE_ACCESS_DENIED', {
          userId: req.user.id,
          airlineId,
          path: req.path,
          method: req.method
        });
        
        return next(new AuthorizationError('Access denied to this airline'));
      }

      next();
    } catch (error) {
      logger.logError(error, req);
      next(error);
    }
  };
};

// Generate JWT token
const generateToken = (user) => {
  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24) // 24 hours
  };

  return jwt.sign(payload, config.jwt.secret);
};

// Generate refresh token
const generateRefreshToken = (user) => {
  const payload = {
    id: user.id,
    type: 'refresh',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24 * 7) // 7 days
  };

  return jwt.sign(payload, config.jwt.refreshSecret);
};

// Verify refresh token
const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, config.jwt.refreshSecret);
  } catch (error) {
    throw new AuthenticationError('Invalid refresh token');
  }
};

// Hash password
const hashPassword = async (password) => {
  const saltRounds = config.security.bcryptRounds;
  return await bcrypt.hash(password, saltRounds);
};

// Compare password
const comparePassword = async (password, hash) => {
  return await bcrypt.compare(password, hash);
};

module.exports = {
  passport,
  requireAuth,
  requireRole,
  requirePermission,
  requireOwnership,
  requireAirlineAccess,
  generateToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashPassword,
  comparePassword
};
