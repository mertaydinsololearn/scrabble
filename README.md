# Türkçe Scrabble

Next.js ile yazılmış, Vercel'de çalışan çevrimiçi Türkçe Scrabble.

- Kullanıcı adı + şifre ile hesap (e-posta ve e-posta doğrulaması yok)
- Bir oyunda 2–10 oyuncu; kod ya da davet bağlantısıyla katılma, açık oyunlar listesi
- Kelimeler TDK Güncel Türkçe Sözlük'ten (`sozluk.gov.tr/gts`, ernbaltaci/tdk-api'nin kullandığı uç nokta) kontrol edilir
- İki kontrol modu: **otomatik** (her hamle kontrol edilir) ya da **itiraz usulü** (kurallardaki gibi, sözlüğe yalnızca itirazda bakılır)
- İsteğe bağlı hamle süresi (30 sn – 24 saat; süre dolunca otomatik pas)
- Takım modu: 2v2, 3v3, 4v4 (Mavi – Turuncu; dönüşümlü sıra, ortak takım puanı, takım arkadaşının rafı görünür)
- Oyun içi sohbet (herkese ya da yalnızca takıma) ve hamlelere emoji tepkileri
- Sıra uyarıları: ses, tarayıcı bildirimi (izin verilirse), yanıp sönen sekme başlığı, son 10/5 saniye uyarısı
- Kalan harfler listesi (torba + rakip rafları)
- Mobil uyumlu tahta; dokun-yerleştir ve masaüstünde sürükle-bırak

## Vercel'e kurulum

1. Bu klasörü bir GitHub reposuna yükle.
2. vercel.com → **Add New → Project** → repoyu seç. Deploy'a basmadan önce **Environment Variables** bölümüne `AUTH_SECRET` ekle; değeri en az 32 karakterlik rastgele bir metin olsun (ör. terminalde `openssl rand -base64 32`). Sonra **Deploy**.
3. Proje sayfasında **Storage** sekmesi → **Neon** (Postgres) → **Create / Install**. Bölge olarak **Frankfurt (eu-central-1)** seç ve projeye bağla. Bu adım `DATABASE_URL` değişkenini otomatik ekler.
4. **Deployments** → son deploy → **⋯ → Redeploy** (yeni değişkenlerin devreye girmesi için).
5. Siteyi aç, hesap oluştur, oyun kur ve kodu arkadaşlarına gönder.

Tablolar ilk istekte otomatik oluşturulur, migration çalıştırmana gerek yok. Sunucu fonksiyonları `vercel.json` ile Frankfurt'ta (`fra1`) çalışır.

## Yerelde çalıştırma

```bash
npm install
cp .env.example .env.local   # DATABASE_URL ve AUTH_SECRET'ı doldur
npm run dev                   # http://localhost:3000
npm test                      # oyun motoru testleri
```

## Kurallar ve uygulamadaki karşılıkları

Kurallar `/kurallar` sayfasında da var.

- Sıra kurası: herkes bir taş çeker, alfabe başına en yakın olan başlar, sıra buna göre belirlenir.
- 7 taşın hepsini kullanmaya +50, ilk kelimede yıldız karesi ×2.
- En iyi hamle bonusu: tek turda en çok puan alan hamleyi yapan(lar)a oyun sonunda +10 (o turdaki bütün kelimelerin toplamı, 7 taş bonusu hariç; bu uygulamaya özel kural).
- Joker 0 puan; seçilen harf değiştirilemez.
- İtiraz: kelime geçerliyse itiraz eden kelimenin puanı kadar kaybeder; geçersizse taşlar geri alınır ve oyuncu sırasını kaybeder. İtiraz, sıradaki oyuncu hamlesini yapana kadar yapılabilir.
- Oyun sonu: torba boşken taşlarını bitiren olursa ya da herkes art arda iki kez pas geçerse biter; kalan taşlar düşülür, bitirene eklenir.
- Özel isimler (TDK `ozel_mi`), ekler (`-lik` gibi), kısaltmalar ve birleşik maddeler kabul edilmez. Şapkalı harfler düzleştirilir (`kâr` = `KAR`).
- 5 ve daha fazla oyuncuda torbaya iki set (200 taş) konur.

## Bilinmesi gerekenler

- **TDK erişimi:** sozluk.gov.tr resmî bir API değildir; zaman zaman yavaşlayabilir ya da yurt dışı IP'leri engelleyebilir. TDK'ya ulaşılamazsa oyuncu "TDK sözlüğüne ulaşılamıyor" uyarısı alır ve hamle yapılmaz. Kontrol edilen kelimeler `word_cache` tablosunda saklanır, aynı kelime için TDK'ya ikinci kez gidilmez.
- **Çekimli kelimeler:** TDK'da yalnızca sözlük maddeleri olduğundan "kalemler", "geldi" gibi çekimli biçimler geçersiz sayılır. Kurallardaki "sözlükte bulunan her kelime kabul edilir" maddesine uygun.
- **Şifre sıfırlama yok:** E-posta alınmadığı için unutulan şifre kurtarılamaz.
- **Gerçek zamanlılık:** Oyun ekranı 2,5 saniyede bir sunucuyu yoklar (sekme arka plandayken 8 saniyede bir). Ek bir servis gerekmez.

## Puan (Elo)

Bütün oyunlar puanlıdır (`lib/rating.ts`). Herkes 1200 ile başlar; ilk 15 oyunda K = 40, sonra K = 20.
Sadece kazanma/beraberlik/kaybetme sayılır.

- 2 oyuncu: klasik Elo.
- 3–10 oyuncu: bitiş sırasına göre ikili karşılaşmalar; toplam, rakip sayısına bölünür.
- Takım oyunu: takımın kayıtlı puanı yok. Kazanan takımın her oyuncusu kazanır, kaybedenin her oyuncusu kaybeder;
  beklenen sonuç iki takımın oyuncularının ortalama puanından hesaplanır, her oyuncu kendi K'sıyla.
- Oyundan ayrılan, oyunda kalanların hepsine karşı kaybetmiş sayılır. 4'ten az kelime oynanan oyunlar puanlanmaz.
- Puanlar oyun bittiği anda bir kez işlenir; `rating_history` tablosu oyunlar silinse de kalır.

## Otomatik temizlik

Veritabanı kendiliğinden temizlenir; ayrı bir zamanlanmış görev (cron) gerekmez. Birisi ana sayfayı açtığında,
yanıt gönderildikten sonra arka planda ve en fazla 15 dakikada bir kez çalışır (`lib/cleanup.ts`):

- Başlatılmamış lobiler: 1 saat hiç hareket olmazsa (katılma, takım değiştirme ve sohbet hareket sayılır)
- Biten oyunlar: bittikten 3 saat sonra
- Terk edilmiş oyunlar (30 gün hiç hamle yapılmamış): 30 gün sonra
- Silinen oyunların oyuncu kayıtları, sohbet mesajları ve tepkileri de birlikte silinir. Kullanıcı hesaplarına dokunulmaz.
- Eski kurallarla kaydedilmiş kelime kontrol sonuçları

Süreleri değiştirmek için `lib/cleanup.ts` dosyasının başındaki sayıları düzenlemen yeterli.

## Proje yapısı

```
lib/game/constants.ts   harf seti, puanlar, tahta düzeni
lib/game/engine.ts      saf oyun motoru (yerleştirme, puan, pas, değiştirme, itiraz, bitiş)
lib/tdk.ts              TDK sözlük kontrolü + önbellek
lib/games.ts            oyun servisleri (veritabanı, iyimser kilit)
lib/auth.ts, lib/db.ts  oturum (JWT çerez, bcrypt) ve Postgres
app/api/...             API uçları
components/             arayüz (lobi, tahta, raf)
tests/engine.test.ts    motor testleri
```
