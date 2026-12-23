import { LETTER_DISTRIBUTION } from "@/lib/game/constants";

export const metadata = { title: "Kurallar · Türkçe Scrabble" };

export default function RulesPage() {
  const byPoints = new Map<number, string[]>();
  for (const [l, [count, pts]] of Object.entries(LETTER_DISTRIBUTION)) {
    const label = l === "?" ? "Joker" : l;
    byPoints.set(pts, [...(byPoints.get(pts) ?? []), `${label} ×${count}`]);
  }
  const rows = [...byPoints.entries()].sort((a, b) => a[0] - b[0]);

  return (
    <main className="page">
      <div className="card rules">
        <h2>Oyun kuralları</h2>
        <ol>
          <li>Oyun 2 ile 10 kişi arasında oynanır. Başlarken her oyuncu torbadan bir taş çeker; alfabede başa en yakın harfi çeken ilk oynar ve oturma sırası buna göre belirlenir (joker en öndedir).</li>
          <li>Her oyuncu 7 taşla başlar ve her hamleden sonra rafını yeniden 7 taşa tamamlar.</li>
          <li>İlk kelime ortadaki yıldızdan geçmelidir ve yıldız karesi kelimenin puanını 2 katına çıkarır.</li>
          <li>Taşlar tek bir satır ya da sütuna, aralarında boşluk kalmadan dizilir ve tahtadaki taşlara bağlanır. Oluşan bütün yeni kelimeler puanlanır.</li>
          <li>Rafındaki 7 taşın hepsini tek hamlede kullanan oyuncu kelime puanına ek olarak 50 puan bonus alır.</li>
          <li>Ödüllü kareler (harf/kelime 2-3 katı) yalnızca üzerine taş konduğu hamlede sayılır.</li>
          <li>Joker (boş taş) istenen harfin yerine geçer, puanı yoktur ve konduktan sonra değiştirilemez.</li>
          <li>Taş değiştirmek isteyen oyuncu seçtiği taşları torbaya geri koyar, aynı sayıda yeni taş çeker ve o turu oynamamış olur.</li>
          <li>Tahtaya konan taşlar geri alınamaz; yalnızca itiraz sonucunda geçersiz sayılan kelimeler geri alınır.</li>
          <li>
            Sözlükte (TDK Güncel Türkçe Sözlük) bulunan kelimeler geçerlidir. Büyük harfle başlayan özel isimler, ekler/takılar ve kısaltmalar kabul edilmez.
            Sözlükte madde olarak geçmeyen çekimli biçimler (ör. &quot;kalemler&quot;) de geçersizdir.
          </li>
          <li>
            <strong>Otomatik kontrol</strong> modunda her hamle oynanmadan önce TDK&apos;dan kontrol edilir. <strong>İtiraz usulü</strong> modunda sözlüğe yalnızca bir oyuncu itiraz
            ettiğinde bakılır: kelime geçerliyse itiraz eden, kelimenin puanı kadar puan kaybeder; geçersizse kelimeyi yazan taşlarını geri alır ve sırasını kaybeder.
            İtiraz, sıradaki oyuncu hamlesini yapana kadar yapılabilir. Oyunu bitiren son hamle her iki modda da otomatik kontrol edilir.
          </li>
          <li>Torbadaki bütün taşlar çekildikten sonra bir oyuncu elindeki tüm taşları bitirdiğinde ya da bütün oyuncular arka arkaya iki kez pas geçtiğinde oyun biter.</li>
          <li>Oyun sonunda her oyuncunun elinde kalan taşların puanı toplamından düşülür. Oyunu taşlarını bitirerek sonlandıran oyuncuya diğerlerinin kalan taş puanları eklenir.</li>
          <li>
            <strong>En iyi hamle bonusu:</strong> Oyun boyunca tek turda en çok puan alan hamleyi yapan oyuncu, oyun sonunda +10 puan alır. Hamlenin puanı
            o turda oluşan bütün kelimelerin toplamıdır; 7 taş bonusu (+50) sayılmaz. Eşitlikte bütün sahipleri +10 alır. İtirazla geri alınan hamleler ve oyundan ayrılanların hamleleri sayılmaz.
          </li>
          <li>
            <strong>Puan (Elo):</strong> Bütün oyunlar puanlıdır. Herkes 1200 ile başlar; kazanınca puan artar, kaybedince azalır. Değişimin büyüklüğü
            rakiplerin gücüne bağlıdır: güçlü rakibi yenmek çok, zayıf rakibi yenmek az puan getirir. Sadece kazanma, beraberlik ya da kaybetme sayılır,
            puan farkı sayılmaz. İlk 15 oyunda puan iki kat hızlı değişir.
            <ul>
              <li>3 ve daha fazla oyunculu oyunlarda her oyuncu, önünde bitirdiği oyunculara karşı kazanmış, arkasında kaldıklarına karşı kaybetmiş sayılır.</li>
              <li>Takım oyunlarında takımların kayıtlı puanı yoktur. Kazanan takımın her oyuncusu puan kazanır, kaybedenin her oyuncusu kaybeder; miktarı iki takımın oyuncularının ortalama puanı belirler.</li>
              <li>Oyundan ayrılan oyuncu, oyunda kalan herkese karşı kaybetmiş sayılır (takımı kazansa bile).</li>
              <li>4'ten az kelime oynanan oyunlar puanları değiştirmez.</li>
            </ul>
          </li>
          <li>Hamle süresi seçildiyse süresi dolan oyuncu otomatik olarak pas geçmiş sayılır. (Kurallarda ilk tur için 2 dakika öngörülür.)</li>
          <li>5 ve daha fazla oyunculu oyunlarda taşların yetmesi için torbaya iki set (200 taş) konur.</li>
          <li>
            <strong>Takım modu (2v2, 3v3, 4v4):</strong> Mavi ve Turuncu takımlar sırayla oynar. Her oyuncunun kendi rafı vardır; takımın puanı
            üyelerinin puanlarının toplamıdır. Takım arkadaşları birbirinin rafını görebilir ve takım sohbetinden konuşabilir. Yalnızca rakip takım
            itiraz edebilir. Bir takımın bütün oyuncuları ayrılırsa diğer takım kazanır.
          </li>
        </ol>
        <h2>Harfler ve puanları (bir set, 100 taş)</h2>
        <table>
          <thead>
            <tr>
              <th>Puan</th>
              <th>Harfler (adet)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([pts, letters]) => (
              <tr key={pts}>
                <td>{pts}</td>
                <td>{letters.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
