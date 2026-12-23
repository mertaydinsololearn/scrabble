import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { getSessionUser } from "@/lib/auth";
import LogoutButton from "@/components/LogoutButton";

export const metadata: Metadata = {
  title: "Türkçe Scrabble",
  description: "Arkadaşlarınla 10 kişiye kadar çevrimiçi Türkçe Scrabble oyna. Kelimeler TDK sözlüğünden kontrol edilir.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1f4a39",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  return (
    <html lang="tr">
      <body>
        <header className="site-header">
          <Link href="/" className="brand">
            <span className="brand-tile">S</span>
            Türkçe Scrabble
          </Link>
          <nav className="nav">
            <Link href="/siralama">Sıralama</Link>
            <Link href="/kurallar">Kurallar</Link>
            {user ? (
              <>
                <span className="who">{user.username}</span>
                <LogoutButton />
              </>
            ) : (
              <Link href="/giris">Giriş yap</Link>
            )}
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
