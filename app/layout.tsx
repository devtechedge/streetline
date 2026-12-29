import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://streetline-overdrive.vercel.app'),
  title: 'STREETLINE: OVERDRIVE',
  description:
    '3D arcade street racing across Bayshore with 7 modes, Heat 1-5 police pursuits, deep vehicle customization, and procedural WebGL2 graphics and audio.',
  alternates: { canonical: '/' },
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: 'any' }],
  },
  openGraph: {
    title: 'STREETLINE: OVERDRIVE',
    description:
      '3D arcade street racing across Bayshore with 7 modes, Heat 1-5 police pursuits, deep vehicle customization, and procedural WebGL2 graphics and audio.',
    type: 'website',
    images: ['/social-preview.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'STREETLINE: OVERDRIVE',
    description:
      '3D arcade street racing across Bayshore with 7 modes, Heat 1-5 police pursuits, and procedural WebGL2 graphics.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#0c0e12',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/theme-boot.js" />
      </head>
      <body
        suppressHydrationWarning
        className="bg-[#0c0e12] text-[#f4f6f8] overflow-hidden select-none antialiased"
      >
        {children}
      </body>
    </html>
  );
}
