# 🚀 Deployment Guide - SS Aviation Services Platform

## Quick Deploy to Railway (Free Tier)

### Step 1: Prepare Your Repository
1. Push your code to GitHub
2. Ensure all files are committed

### Step 2: Deploy to Railway
1. Go to [Railway.app](https://railway.app)
2. Sign up/Login with GitHub
3. Click "New Project"
4. Select "Deploy from GitHub repo"
5. Choose your repository
6. Railway will automatically detect Node.js and deploy

### Step 3: Set Environment Variables
In Railway dashboard, add these environment variables:
```env
NODE_ENV=production
PORT=3000
JWT_SECRET=your-super-secret-jwt-key-change-in-production
JWT_EXPIRES_IN=24h
JWT_REFRESH_SECRET=your-refresh-secret-key
JWT_REFRESH_EXPIRES_IN=7d
```

### Step 4: Access Your Live Website
- Railway will provide a URL like: `https://your-app-name.railway.app`
- Your website will be live at that URL!

## Alternative Free Platforms

### Render.com
1. Go to [Render.com](https://render.com)
2. Create account and connect GitHub
3. New Web Service
4. Select your repository
5. Build Command: `npm install`
6. Start Command: `node src/server.js`

### Heroku (Limited Free Tier)
1. Go to [Heroku.com](https://heroku.com)
2. Create account and install CLI
3. `heroku create your-app-name`
4. `git push heroku main`

## Local Development Setup

### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- Redis 6+

### Installation
```bash
# Clone repository
git clone <your-repo-url>
cd ss-aviation-platform

# Install dependencies
npm install

# Copy environment file
cp .env.example .env

# Edit .env with your database credentials
nano .env

# Run database migrations
npm run db:migrate

# Start development server
npm run dev
```

### Database Setup
```bash
# Create PostgreSQL database
createdb ss_aviation

# Run migrations
npm run db:migrate

# Seed with sample data (optional)
npm run db:seed
```

## Production Deployment Checklist

### Security
- [ ] Change default JWT secrets
- [ ] Set NODE_ENV=production
- [ ] Configure HTTPS
- [ ] Set up rate limiting
- [ ] Enable CORS restrictions

### Performance
- [ ] Enable compression
- [ ] Set up Redis caching
- [ ] Configure database connection pooling
- [ ] Enable logging rotation

### Monitoring
- [ ] Set up health checks
- [ ] Configure error tracking
- [ ] Set up performance monitoring
- [ ] Enable audit logging

## Environment Variables Reference

### Required Variables
```env
NODE_ENV=production
PORT=3000
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=24h
```

### Database Variables
```env
DATABASE_URL=postgresql://user:pass@host:port/db
REDIS_URL=redis://localhost:6379
```

### Optional Variables
```env
CORS_ORIGIN=https://yourdomain.com
RATE_LIMIT_MAX=100
RATE_LIMIT_WINDOW_MS=900000
```

## Troubleshooting

### Common Issues
1. **Port already in use**: Change PORT in environment
2. **Database connection failed**: Check DATABASE_URL
3. **JWT errors**: Verify JWT_SECRET is set
4. **Static files not serving**: Check public folder exists

### Logs
- Check Railway/Render logs in dashboard
- Local logs in `logs/` directory
- Use `npm run dev` for detailed local logging

## Support

For deployment issues:
1. Check the logs in your platform dashboard
2. Verify environment variables are set correctly
3. Ensure all dependencies are in package.json
4. Check database connectivity

---

**Your SS Aviation Services platform will be live and accessible via the provided URL once deployed!** 🎉
