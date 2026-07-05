import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Parcel Delivery Platform',
  description: 'Modern parcel delivery and logistics management system',
  viewport: 'width=device-width, initial-scale=1',
  icons: {
    icon: '/favicon.ico',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="bg-background">
      <body className="text-foreground">{children}</body>
    </html>
  );
}
