#!/bin/bash

echo "🚀 SS Aviation Services Platform - Quick Deployment Script"
echo "=========================================================="
echo ""

# Check if git is initialized
if [ ! -d ".git" ]; then
    echo "❌ Git repository not found. Initializing..."
    git init
    git add .
    git commit -m "Initial commit: SS Aviation Services Platform"
fi

echo "✅ Git repository ready"
echo ""

echo "📋 Next Steps to Deploy:"
echo "========================="
echo ""
echo "1️⃣  Create a new repository on GitHub:"
echo "   - Go to https://github.com/new"
echo "   - Name: ss-aviation-platform"
echo "   - Make it public"
echo "   - Don't initialize with README"
echo ""
echo "2️⃣  Push to GitHub:"
echo "   git remote add origin https://github.com/YOUR_USERNAME/ss-aviation-platform.git"
echo "   git branch -M main"
echo "   git push -u origin main"
echo ""
echo "3️⃣  Deploy to Railway:"
echo "   - Go to https://railway.app"
echo "   - Sign up with GitHub"
echo "   - Click 'New Project'"
echo "   - Select 'Deploy from GitHub repo'"
echo "   - Choose your repository"
echo "   - Wait for deployment"
echo ""
echo "4️⃣  Set Environment Variables in Railway:"
echo "   NODE_ENV=production"
echo "   PORT=3000"
echo "   JWT_SECRET=ss-aviation-super-secret-key-2024"
echo "   JWT_EXPIRES_IN=24h"
echo "   JWT_REFRESH_SECRET=ss-aviation-refresh-secret-2024"
echo "   JWT_REFRESH_EXPIRES_IN=7d"
echo ""
echo "🎉 Your website will be live at: https://your-app-name.railway.app"
echo ""
echo "📚 For detailed instructions, see QUICK_DEPLOY.md"
echo ""
echo "🚀 Ready to deploy? Let's go!"
