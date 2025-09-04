#!/bin/bash

echo "🚀 SS Aviation Services Platform - Docker Build"
echo "================================================"
echo ""

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    echo "❌ Docker is not installed. Please install Docker first."
    exit 1
fi

echo "✅ Docker found"
echo ""

# Build the Docker image
echo "🔨 Building Docker image..."
docker build -t ss-aviation-platform .

if [ $? -eq 0 ]; then
    echo "✅ Docker build successful!"
    echo ""
    echo "🚀 To run the container:"
    echo "   docker run -p 3000:3000 ss-aviation-platform"
    echo ""
    echo "🌐 Access your application at: http://localhost:3000"
    echo ""
    echo "🎉 Ready for deployment!"
else
    echo "❌ Docker build failed!"
    exit 1
fi
