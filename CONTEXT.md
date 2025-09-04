# SS Aviation Platform - Context Documentation

## Current Issues & Fixes

### Issue 1: Database URL Configuration Warning
**Problem**: The application is showing a warning "database.url is not set. This may cause issues in production."

**Root Cause**: The `DATABASE_URL` environment variable is not configured in the production environment.

**Impact**: 
- Application may fail to connect to the database in production
- Database connection falls back to individual host/port/name/user/password configuration
- Potential connection issues in containerized environments

**Solution**: 
- Ensure `DATABASE_URL` is set in production environment variables
- The URL format should be: `postgresql://username:password@host:port/database_name`
- For Railway deployment, set this in the Railway dashboard environment variables

### Issue 2: Missing xlsx Module
**Problem**: Application crashes with error "Cannot find module 'xlsx'" when trying to process Excel files.

**Root Cause**: The `xlsx` package is not installed as a dependency but is being used in `src/routes/airline.js` for Excel file processing.

**Impact**:
- Airline passenger upload functionality is broken
- Cannot process Excel files (.xlsx, .xls) uploaded by airlines
- Only CSV files would work (if csv-parser is available)

**Solution**:
- Replaced `xlsx` with `exceljs` (more secure alternative)
- Added `csv-parser` package for CSV file processing
- Updated Excel parsing logic to use ExcelJS API
- Resolved security vulnerabilities

### Issue 3: Redis Connection Error (RESOLVED)
**Problem**: Application was showing Redis connection errors: "connect ECONNREFUSED 127.0.0.1:6379"

**Root Cause**: Redis server was not installed or running on the local development environment.

**Impact**:
- Application could not connect to Redis for caching and session management
- Potential performance issues due to lack of caching
- Application startup was interrupted by connection retry loops

**Solution**:
- Installed Redis server: `sudo apt install redis-server`
- Started Redis service: `sudo systemctl start redis-server`
- Redis is now running and accepting connections on localhost:6379
- Application successfully connects to Redis without errors

## Codebase Structure

### Core Architecture
- **Framework**: Express.js with Node.js
- **Database**: PostgreSQL with Knex.js ORM
- **Authentication**: JWT-based with role-based access control
- **File Processing**: Multer for file uploads, ExcelJS for Excel parsing (secure alternative to xlsx)
- **Caching**: Redis for session management and data caching
- **Real-time**: Socket.io for live updates
- **Documentation**: Swagger/OpenAPI for API documentation

### Key Modules

#### 1. Airline Module (`src/routes/airline.js`)
**Purpose**: Handle airline operations including passenger list uploads and service bookings

**Critical Dependencies**:
- `exceljs`: For parsing Excel files (.xlsx, .xls) - secure alternative to xlsx
- `csv-parser`: For parsing CSV files
- `multer`: For file upload handling
- `qrcode`: For generating QR codes

**Key Features**:
- Passenger list upload via Excel/CSV files
- Real-time service availability checking
- Bulk booking confirmation
- Cost estimation with GST breakdown
- Booking modification and cancellation

#### 2. Configuration Module (`src/config/index.js`)
**Purpose**: Centralized configuration management with environment variable support

**Database Configuration**:
```javascript
database: {
  url: process.env.DATABASE_URL,  // Primary connection string
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 5432,
  name: process.env.DB_NAME || 'ss_aviation',
  user: process.env.DB_USER || 'username',
  password: process.env.DB_PASSWORD || 'password',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
}
```

**Required Environment Variables**:
- `DATABASE_URL`: Primary database connection string
- `JWT_SECRET`: JWT signing secret
- `JWT_REFRESH_SECRET`: JWT refresh token secret

### File Processing Flow

#### Excel File Processing (Airline Passenger Upload)
1. **File Upload**: Multer middleware handles file upload to memory
2. **File Type Detection**: Checks MIME type for Excel files
3. **Excel Parsing**: Uses `exceljs` library to read Excel buffer (secure alternative to xlsx)
4. **Data Extraction**: Converts worksheet rows to JSON array with header mapping
5. **Validation**: Validates required passenger fields
6. **Database Storage**: Creates passenger and booking records

#### CSV File Processing
1. **File Upload**: Same multer configuration
2. **CSV Parsing**: Uses `csv-parser` to parse CSV content
3. **Data Extraction**: Converts CSV rows to JSON objects
4. **Validation**: Same validation as Excel files
5. **Database Storage**: Same storage process

### Environment Configuration

#### Development Environment
- Uses `env.example` as template
- Local PostgreSQL database
- Local Redis instance
- File-based logging

#### Production Environment
- Environment variables set in deployment platform
- Cloud database (PostgreSQL)
- Cloud Redis instance
- Structured logging with monitoring

### Deployment Considerations

#### Railway Deployment
- Environment variables must be set in Railway dashboard
- `DATABASE_URL` should point to Railway's PostgreSQL service
- `REDIS_URL` should point to Railway's Redis service
- All secrets should be properly configured

#### Docker Deployment
- Environment variables passed via docker-compose or Dockerfile
- Database and Redis services should be properly linked
- Volume mounts for file uploads and logs

## Fixes Applied

### 1. Package Dependencies Fix
**File**: `package.json`
**Changes**: Added missing dependencies and resolved security issues
- `exceljs`: For Excel file processing (replaced vulnerable xlsx package)
- `csv-parser`: For CSV file processing
- Resolved all security vulnerabilities

### 2. Environment Configuration
**File**: `env.example`
**Status**: Template is correct, needs proper configuration in production

**Required Production Variables**:
```
DATABASE_URL=postgresql://username:password@host:port/database_name
REDIS_URL=redis://username:password@host:port
JWT_SECRET=your-super-secret-jwt-key
JWT_REFRESH_SECRET=your-refresh-secret-key
```

### 3. Error Handling
**File**: `src/routes/airline.js`
**Status**: Proper error handling is in place for file processing

## Testing Recommendations

### File Upload Testing
1. Test Excel file upload with various formats (.xlsx, .xls) using secure ExcelJS parser
2. Test CSV file upload with different delimiters
3. Test file size limits (10MB max)
4. Test invalid file types (should be rejected)
5. Test missing required fields in uploaded data
6. Test Excel files with multiple worksheets (first worksheet is used)

### Database Connection Testing
1. Test with `DATABASE_URL` set
2. Test fallback to individual database parameters
3. Test SSL connection in production
4. Test connection pooling configuration

## Monitoring and Logging

### Error Monitoring
- File processing errors are logged with context
- Database connection errors are logged
- Authentication and authorization failures are tracked

### Performance Monitoring
- File upload processing time
- Database query performance
- API response times
- Memory usage during file processing

## Security Considerations

### File Upload Security
- File type validation via MIME type
- File size limits enforced
- Content validation before processing
- Secure file storage (memory-based for processing)

### Database Security
- Connection string encryption in production
- SSL/TLS encryption for database connections
- Parameterized queries to prevent SQL injection
- Role-based access control

## Next Steps

1. **Immediate**: Install missing dependencies and configure environment variables
2. **Short-term**: Add comprehensive error handling for file processing edge cases
3. **Medium-term**: Implement file processing queue for large uploads
4. **Long-term**: Add file processing progress tracking and cancellation support

## Related Files Impacted by Changes

### Direct Dependencies
- `src/routes/airline.js`: Uses exceljs and csv-parser modules (updated from xlsx)
- `src/config/index.js`: Database configuration validation
- `package.json`: Dependency management with security fixes

### Indirect Dependencies
- `src/server.js`: Route registration
- `src/middleware/errorHandler.js`: Error handling for file processing
- `src/database/index.js`: Database connection using config
- `src/utils/logger.js`: Logging for file processing errors

### Configuration Files
- `env.example`: Environment variable template
- `Dockerfile`: Container configuration
- `railway.json`: Railway deployment configuration
