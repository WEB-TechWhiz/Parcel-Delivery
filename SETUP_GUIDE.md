# Parcel Delivery Platform - Complete Setup Guide

This guide walks you through setting up and running both the backend API and frontend application.

## Prerequisites

- **Node.js**: 18+ (check with `node --version`)
- **npm**: 9+ (check with `npm --version`)
- **PostgreSQL**: 12+ (for database)
- **Git**: For version control (optional)

## Backend Setup (API)

### 1. Install Backend Dependencies

```bash
cd api
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the `api/` directory:

```bash
# Copy the example
cp .env.example .env
```

Edit `api/.env` with your configuration:

```env
NODE_ENV=development
PORT=3000
DATABASE_URL=postgres://user:password@localhost:5432/parcel_delivery

JWT_SECRET=replace-with-at-least-32-characters
JWT_ISSUER=parcel-delivery
JWT_AUDIENCE=parcel-api

PII_ENCRYPTION_KEY=base64-encoded-32-byte-key
PII_INDEX_KEY=replace-with-at-least-32-characters
PII_KEY_VERSION=1

AWS_REGION=ap-south-1
POD_BUCKET=parcel-pod
POD_UPLOAD_TTL_SECONDS=300
POD_DOWNLOAD_TTL_SECONDS=60
S3_ENDPOINT=
S3_FORCE_PATH_STYLE=false
```

### 3. Generate Secure Keys

Generate a PII encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Generate JWT secret (32+ characters):

```bash
openssl rand -base64 32
```

### 4. Database Setup

#### Create PostgreSQL Database

```bash
# On your PostgreSQL server
createdb parcel_delivery
```

#### Apply Database Migrations

```bash
# From the project root
psql "$DATABASE_URL" -f database/logistics_db_schema.sql
psql "$DATABASE_URL" -f database/002_security_rbac_pod.sql
```

### 5. Bootstrap Admin User

Set up the initial admin user for testing:

**Bash/Mac/Linux**:
```bash
cd api
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='MySecurePassword123!' npm run bootstrap:admin
```

**PowerShell (Windows)**:
```powershell
cd api
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="MySecurePassword123!"
npm run bootstrap:admin
```

**Note**: Use a strong password (at least 8 characters, mix of uppercase, lowercase, numbers)

### 6. Start the Backend API

```bash
cd api
npm run dev
```

You should see:
```
listening on http://localhost:3000
```

### 7. Test the API

```bash
# Health check
curl http://localhost:3000/health

# Should return: {"status":"ok"}
```

---

## Frontend Setup

### 1. Install Frontend Dependencies

```bash
cd frontend
npm install
```

### 2. Configure Environment Variables

Create a `.env.local` file in the `frontend/` directory:

```bash
# Copy the example
cp .env.example .env.local
```

Edit `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

### 3. Start the Development Server

```bash
cd frontend
npm run dev
```

You should see:
```
✓ Ready in 392ms

Local:         http://localhost:3000
Network:       http://100.64.13.239:3000
```

⚠️ **Note**: The frontend runs on port 3000 by default. If the API is also on 3000, you'll need to change one:
- **Option 1**: Change API port to 3001 and update `NEXT_PUBLIC_API_URL=http://localhost:3001`
- **Option 2**: Change frontend port with `next dev -p 3001`

### 4. Access the Application

Open your browser and go to:
```
http://localhost:3000
```

---

## Complete Startup Sequence

### Terminal 1 - Backend API

```bash
cd /vercel/share/v0-project/api
npm run dev
# Should output: listening on http://localhost:3000
```

### Terminal 2 - Frontend App

```bash
cd /vercel/share/v0-project/frontend
npm run dev
# Should output: Ready in XXms, Local: http://localhost:3001 (or 3000 if you changed API port)
```

### Terminal 3 - PostgreSQL (if running locally)

```bash
# Make sure PostgreSQL is running
psql -U postgres

# Or check if it's running
pg_isready
```

---

## Login to the Application

1. Open http://localhost:3000 (or your configured frontend URL)
2. You'll be redirected to `/login`
3. Enter credentials:
   - **Email**: `admin@example.com`
   - **Password**: The password you set during bootstrap
4. Click "Sign In"

### Expected Behavior

- ✅ Login success → Redirected to dashboard
- ✅ See user name in sidebar
- ✅ Access all dashboard pages
- ❌ Login fails → Check credentials and admin user bootstrap

---

## Troubleshooting

### Backend Issues

#### "Cannot connect to database"

```bash
# Check PostgreSQL is running
pg_isready

# Test connection string
psql "$DATABASE_URL" -c "SELECT 1;"

# Verify database exists
psql -U postgres -l | grep parcel_delivery
```

#### "PORT 3000 already in use"

Change API port in `api/.env`:
```env
PORT=3001
```

Then update frontend `NEXT_PUBLIC_API_URL`:
```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

#### "JWT_SECRET not set"

```bash
# Generate new secret
openssl rand -base64 32

# Add to api/.env
JWT_SECRET=your-generated-secret
```

#### "PII_ENCRYPTION_KEY invalid"

```bash
# Generate new key
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# Add to api/.env
PII_ENCRYPTION_KEY=your-generated-key
```

### Frontend Issues

#### "Cannot reach API"

1. Check API is running on correct port
2. Verify `NEXT_PUBLIC_API_URL` in `.env.local`
3. Check CORS configuration (may need to be enabled in API)
4. Try direct API call:
   ```bash
   curl http://localhost:3000/health
   ```

#### "Module not found"

```bash
# Clear Next.js cache
rm -rf .next

# Reinstall dependencies
rm -rf node_modules
npm install
```

#### "Build errors"

```bash
# Check TypeScript
npm run typecheck

# Check for lint errors
npm run lint
```

### Database Issues

#### "Migration failed"

```bash
# Check if database exists
psql -U postgres -l | grep parcel_delivery

# Recreate database
dropdb parcel_delivery
createdb parcel_delivery

# Reapply migrations
psql "$DATABASE_URL" -f database/logistics_db_schema.sql
psql "$DATABASE_URL" -f database/002_security_rbac_pod.sql
```

#### "Admin user already exists"

Bootstrap script is idempotent - it will update existing admin:

```bash
# This is safe to run multiple times
npm run bootstrap:admin
```

---

## Project Structure

```
parcel-delivery-platform/
├── api/                         # Backend TypeScript API
│   ├── src/
│   ├── package.json
│   └── tsconfig.json
├── frontend/                    # Frontend Next.js App
│   ├── app/
│   ├── components/
│   ├── lib/
│   ├── package.json
│   └── tsconfig.json
├── database/                    # Database migrations
│   ├── logistics_db_schema.sql
│   └── 002_security_rbac_pod.sql
├── services/                    # Microservices (future)
│   └── [various services]
├── shared/                      # Shared utilities
├── docker-compose.yml          # Docker setup (optional)
└── README.md                   # Main documentation
```

---

## Environment Variables Reference

### API (.env)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NODE_ENV` | Yes | development | Environment (development/production) |
| `PORT` | Yes | 3000 | API server port |
| `DATABASE_URL` | Yes | - | PostgreSQL connection string |
| `JWT_SECRET` | Yes | - | JWT signing key (32+ chars) |
| `JWT_ISSUER` | Yes | parcel-delivery | JWT issuer |
| `JWT_AUDIENCE` | Yes | parcel-api | JWT audience |
| `PII_ENCRYPTION_KEY` | Yes | - | Base64 encoded 32-byte key |
| `PII_INDEX_KEY` | Yes | - | HMAC key for blind index (32+ chars) |
| `PII_KEY_VERSION` | No | 1 | PII encryption key version |
| `AWS_REGION` | No | ap-south-1 | AWS region |
| `POD_BUCKET` | No | parcel-pod | S3 bucket name |
| `POD_UPLOAD_TTL_SECONDS` | No | 300 | Upload URL expiry |
| `POD_DOWNLOAD_TTL_SECONDS` | No | 60 | Download URL expiry |

### Frontend (.env.local)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NEXT_PUBLIC_API_URL` | Yes | http://localhost:3000 | Backend API URL |

---

## Running Tests (Future)

```bash
# Backend tests
cd api
npm test

# Frontend tests
cd frontend
npm test
```

---

## Building for Production

### Backend

```bash
cd api
npm run build
npm start
```

### Frontend

```bash
cd frontend
npm run build
npm start
```

---

## Deployment

### Deploy to Vercel

```bash
# Install Vercel CLI
npm install -g vercel

# Deploy frontend
cd frontend
vercel

# Set environment variables in Vercel dashboard
# NEXT_PUBLIC_API_URL=https://your-api.com
```

### Docker Deployment (Future)

```bash
# Build and run with Docker
docker-compose up --build
```

---

## Next Steps

1. ✅ Set up backend API
2. ✅ Set up frontend application
3. ✅ Bootstrap admin user
4. ✅ Test login functionality
5. 📝 Customize branding and colors
6. 🔐 Set up production environment
7. 🚀 Deploy to production
8. 📊 Configure analytics
9. 📧 Set up notifications
10. 🔔 Enable webhooks

---

## Support & Documentation

- **Backend API**: See `/api/README.md`
- **Frontend**: See `/frontend/README.md`
- **Architecture**: See `/FRONTEND_OVERVIEW.md`
- **Database**: See `database/` folder

---

## Quick Reference Commands

```bash
# Start everything (in separate terminals)
cd api && npm run dev
cd frontend && npm run dev

# Build for production
cd api && npm run build
cd frontend && npm run build

# Reset database
dropdb parcel_delivery && createdb parcel_delivery
psql "$DATABASE_URL" -f database/logistics_db_schema.sql
psql "$DATABASE_URL" -f database/002_security_rbac_pod.sql
npm run bootstrap:admin

# Check logs
# API: Check console output
# Frontend: Check browser console (F12)
# Database: psql "$DATABASE_URL" -c "SELECT * FROM app_user;"
```

---

## Security Checklist

- [ ] Strong `JWT_SECRET` (32+ random characters)
- [ ] Strong PII encryption key (base64, 32 bytes)
- [ ] Database password is strong and unique
- [ ] HTTPS enabled in production
- [ ] CORS properly configured
- [ ] Admin user password changed from default
- [ ] Environment variables secured (not in git)
- [ ] Regular backups configured
- [ ] Rate limiting enabled
- [ ] Error logging configured

---

Good luck! 🚀

If you encounter any issues, refer to the troubleshooting section or check the detailed README files in each directory.
