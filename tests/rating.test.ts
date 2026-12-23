import { describe, expect, it } from "vitest";
import { expectedScore, kFactor, ratingChanges, RatingPlayer } from "../lib/rating";

const p = (rating: number, score: number, extra: Partial<RatingPlayer> = {}): RatingPlayer => ({
  rating,
  ratedGames: 30, // yerleşik oyuncu, K = 20
  score,
  left: false,
  team: null,
  ...extra,
});

describe("Elo temel", () => {
  it("beklenen sonuç: 200 puan fark ≈ %76", () => {
    expect(expectedScore(1500, 1300)).toBeCloseTo(0.76, 2);
    expect(expectedScore(1200, 1200)).toBe(0.5);
  });
  it("K: ilk 15 oyunda 40, sonra 20", () => {
    expect(kFactor(0)).toBe(40);
    expect(kFactor(14)).toBe(40);
    expect(kFactor(15)).toBe(20);
  });
});

describe("1'e 1", () => {
  it("favori kazanırsa az, sürpriz galibiyette çok puan", () => {
    expect(ratingChanges([p(1500, 300), p(1300, 250)], [0], false)).toEqual([5, -5]);
    expect(ratingChanges([p(1500, 250), p(1300, 300)], [1], false)).toEqual([-15, 15]);
  });
  it("beraberlik: eşit puanlılarda değişim yok", () => {
    expect(ratingChanges([p(1200, 300), p(1200, 300)], [0, 1], false)).toEqual([0, 0]);
  });
  it("puan farkı önemli değil, sadece sonuç", () => {
    expect(ratingChanges([p(1200, 500), p(1200, 100)], [0], false)).toEqual(ratingChanges([p(1200, 301), p(1200, 300)], [0], false));
  });
});

describe("çok oyunculu", () => {
  it("4 kişi, herkes 1200: 1. +10, 2. +3, 3. −3, 4. −10 (1'e 1 galibiyetle aynı ölçek)", () => {
    expect(ratingChanges([p(1200, 400), p(1200, 300), p(1200, 200), p(1200, 100)], [0], false)).toEqual([10, 3, -3, -10]);
  });
  it("ayrılan oyuncu herkese karşı kaybetmiş sayılır", () => {
    const d = ratingChanges([p(1200, 50), p(1200, 300, { left: true }), p(1200, 100)], [2], false);
    expect(d[1]).toBe(-10);
    expect(d[2]).toBeGreaterThan(d[0]);
  });
});

describe("takım modu: kazanan takımın herkesi kazanır, miktarı takım gücü (ortalama puan) belirler", () => {
  it("eşit takımlar: kazananlar +10, kaybedenler −10", () => {
    const players = [p(1200, 100, { team: 0 }), p(1200, 90, { team: 1 }), p(1200, 10, { team: 0 }), p(1200, 80, { team: 1 })];
    expect(ratingChanges(players, [0, 2], true)).toEqual([10, -10, 10, -10]);
  });
  it("zayıf takım güçlü takımı yenerse çok, güçlü takım zayıfı yenerse az kazanılır", () => {
    // Mavi ortalama 1000, Turuncu ortalama 1400
    const weak = [p(900, 0, { team: 0 }), p(1400, 0, { team: 1 }), p(1100, 0, { team: 0 }), p(1400, 0, { team: 1 })];
    const upset = ratingChanges(weak, [0, 2], true);
    const expected = ratingChanges(weak, [1, 3], true);
    expect(upset[0]).toBe(18); // 20 × (1 − 0.09)
    expect(upset[2]).toBe(18); // takım içinde herkes aynı (aynı K)
    expect(expected[1]).toBe(2); // güçlü takım beklenen galibiyetten az kazanır
    expect(expected[0]).toBe(-2);
  });
  it("kazanan takımın her oyuncusu, takım içi skoru ne olursa olsun kazanır", () => {
    const players = [p(1200, 300, { team: 0 }), p(1200, 100, { team: 1 }), p(1200, 0, { team: 0 }), p(1200, 100, { team: 1 })];
    const d = ratingChanges(players, [0, 2], true);
    expect(d[0]).toBeGreaterThan(0);
    expect(d[2]).toBe(d[0]);
  });
  it("yeni oyuncu (ilk 15 oyun) aynı sonuçta iki kat değişir", () => {
    const players = [p(1200, 0, { team: 0, ratedGames: 3 }), p(1200, 0, { team: 1 }), p(1200, 0, { team: 0 }), p(1200, 0, { team: 1 })];
    expect(ratingChanges(players, [0, 2], true)).toEqual([20, -10, 10, -10]);
  });
  it("takımdan ayrılan oyuncu, takımı kazansa bile kaybeder", () => {
    const players = [p(1200, 100, { team: 0, left: true }), p(1200, 50, { team: 1 }), p(1200, 200, { team: 0 }), p(1200, 50, { team: 1 })];
    const d = ratingChanges(players, [0, 2], true);
    expect(d[0]).toBe(-10);
    expect(d[2]).toBe(10);
  });
  it("beraberlikte eşit takımlarda değişim yok", () => {
    const players = [p(1200, 0, { team: 0 }), p(1200, 0, { team: 1 }), p(1200, 0, { team: 0 }), p(1200, 0, { team: 1 })];
    expect(ratingChanges(players, [0, 1, 2, 3], true)).toEqual([0, 0, 0, 0]);
  });
});
