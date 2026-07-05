# Parcel Delivery Platform - Frontend

A modern, responsive frontend for the Parcel Delivery Platform built with Next.js 16, React 19, TypeScript, and Tailwind CSS.

## Features

- **Authentication**: Secure login with JWT token management
- **Dashboard**: Overview of delivery metrics and quick actions
- **Orders Management**: View, search, and filter orders with detailed information
- **Proof of Delivery**: Upload and manage delivery photos and signatures
- **Order Tracking**: Real-time tracking of deliveries with timeline visualization
- **Role-Based Access Control**: Secure access based on user permissions
- **Responsive Design**: Mobile-first design that works on all devices

## Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript 5.6
- **Styling**: Tailwind CSS 4 + Custom Components
- **State Management**: Zustand
- **HTTP Client**: Axios
- **Data Fetching**: SWR
- **Icons**: Lucide React
- **UI Components**: Custom built with semantic HTML

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

```bash
cd frontend
npm install
```

### Environment Setup

Copy `.env.example` to `.env.local` and update the values:

```bash
cp .env.example .env.local
```

**Default Configuration:**
```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

### Development

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. The page will auto-update when you make changes.

### Build

Create a production build:

```bash
npm run build
npm start
```

## Project Structure

```
frontend/
├── app/                          # Next.js App Router
│   ├── dashboard/               # Protected dashboard routes
│   │   ├── page.tsx            # Dashboard home
│   │   ├── orders/             # Orders management
│   │   ├── proof-of-delivery/  # POD uploads
│   │   └── tracking/           # Order tracking
│   ├── login/                  # Login page
│   ├── globals.css             # Global styles
│   ├── layout.tsx              # Root layout
│   └── page.tsx                # Redirect to dashboard
├── components/                  # Reusable React components
│   ├── sidebar.tsx             # Navigation sidebar
│   ├── stat-card.tsx           # Statistics display
│   └── quick-actions.tsx       # Quick action buttons
├── lib/                         # Utility functions and stores
│   ├── api.ts                  # API client with endpoints
│   ├── auth-store.ts           # Zustand auth store
│   └── types.ts                # TypeScript types
├── public/                      # Static assets
├── package.json
├── tsconfig.json
├── next.config.ts
└── tailwind.config.ts
```

## Key Components

### Authentication (`lib/api.ts`, `lib/auth-store.ts`)

- JWT-based authentication
- Secure token management
- Role-based access control

### Dashboard (`app/dashboard/`)

- Overview of delivery metrics
- Recent orders list
- Quick actions

### Orders (`app/dashboard/orders/`)

- Search and filter orders
- Order status tracking
- Recipient information (with PII masking)

### Proof of Delivery (`app/dashboard/proof-of-delivery/`)

- Drag-and-drop file upload
- Upload history
- File management

### Tracking (`app/dashboard/tracking/`)

- Real-time order tracking
- Timeline visualization
- Location updates

## API Integration

The frontend integrates with the backend API endpoints:

- `POST /v1/auth/login` - User authentication
- `GET /v1/orders/:orderId` - Get order details (with PII masking)
- `POST /v1/delivery-tasks/:taskId/pod/upload` - Request POD upload
- `POST /v1/delivery-tasks/:taskId/pod/:assetId/complete` - Complete POD upload
- `GET /v1/delivery-tasks/:taskId/pod/:assetId/url` - Get POD download URL

## Development Guidelines

### Adding New Pages

1. Create a new route in `app/dashboard/new-page/page.tsx`
2. Add navigation item to sidebar in `components/sidebar.tsx`
3. Follow the existing component structure and styling

### Creating Components

- Keep components small and focused
- Use TypeScript for type safety
- Follow semantic HTML practices
- Use Tailwind CSS utility classes
- Add proper ARIA labels for accessibility

### Styling

- Use Tailwind CSS utility classes
- Custom styles defined in `globals.css`
- Color system defined in `tailwind.config.ts`
- No inline styles

## Security

- JWT tokens stored in localStorage (protected in production)
- API calls include Bearer token authentication
- PII data is masked by default (only revealed with permission)
- HTTPS recommended for production

## Performance

- Next.js built-in optimizations (code splitting, image optimization)
- Component-level code splitting
- Efficient state management with Zustand
- SWR for data fetching and caching

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## Deployment

### Vercel (Recommended)

```bash
# Push to GitHub
git push origin main

# Vercel automatically detects and deploys
```

### Other Platforms

```bash
npm run build
# Deploy the `out` directory
```

## Troubleshooting

### Cannot connect to API
- Verify `NEXT_PUBLIC_API_URL` is correct
- Ensure backend API is running
- Check CORS configuration on backend

### Login fails
- Verify admin user was created with `npm run bootstrap:admin` in the backend
- Check credentials are correct
- Verify JWT secret is set in backend

### Build errors
- Clear `.next` directory: `rm -rf .next`
- Reinstall dependencies: `rm -rf node_modules && npm install`
- Check Node.js version: `node --version`

## License

MIT

## Support

For issues or questions, please refer to the main project README or open an issue in the repository.
