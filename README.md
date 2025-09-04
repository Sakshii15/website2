# SS Aviation Services - Integrated Operations Platform

## Overview
A comprehensive platform for managing hotel accommodation, transport coordination, meal management, crew handling, and IROP (Irregular Operations) with strong emphasis on data protection, security, and performance.

## Features
- **Airline Module**: Passenger list management, service booking, real-time tracking
- **Hotel Module**: Room inventory management, QR-based check-in/out
- **Food Module**: Meal ordering and redemption via QR codes
- **Transport Module**: Vehicle allocation and passenger tracking
- **Passenger Module**: Single QR code for all services
- **Admin Module**: Centralized monitoring and reporting

## Tech Stack
- **Backend**: Node.js with Express.js
- **Database**: PostgreSQL with PostGIS, Redis
- **Frontend**: React.js with TypeScript
- **Mobile**: Flutter (cross-platform)
- **Security**: JWT, OAuth2.0, AES-256 encryption
- **Real-time**: Socket.io, WebSockets
- **Cloud**: AWS-ready architecture

## Quick Start

### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- Redis 6+
- Docker (optional)

### Installation
```bash
# Clone the repository
git clone <repository-url>
cd ss-aviation-platform

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env

# Start the application
npm run dev
```

### Environment Variables
```env
# Database
DATABASE_URL=postgresql://username:password@localhost:5432/ss_aviation
REDIS_URL=redis://localhost:6379

# JWT
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=24h

# External APIs
GOOGLE_MAPS_API_KEY=your-google-maps-key
TWILIO_ACCOUNT_SID=your-twilio-sid
TWILIO_AUTH_TOKEN=your-twilio-token

# File Upload
MAX_FILE_SIZE=10485760
UPLOAD_PATH=./uploads
```

## API Documentation
The API documentation is available at `/api-docs` when the server is running.

## Architecture
- **Microservices**: Modular design for scalability
- **Event-driven**: Kafka-like event streaming
- **Real-time**: WebSocket connections for live updates
- **Security**: Role-based access control (RBAC)
- **Audit**: Comprehensive logging for compliance

## Development
```bash
# Run tests
npm test

# Run linting
npm run lint

# Build for production
npm run build

# Start production server
npm start
```

## Contributing
Please read CONTRIBUTING.md for details on our code of conduct and the process for submitting pull requests.

## License
This project is proprietary software for SS Aviation Services.
